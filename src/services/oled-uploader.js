import { OLED_FRAME_BYTES, OLED_MAX_FRAMES, OLED_FPS, oledCrc32 } from '../oled-media.js';

export const OLED_ASSET_COMMAND = 0x1a;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** @brief Decode firmware progress without accepting truncated or future status layouts. */
export function parseOledAssetStatus(payload) {
  if (!(payload instanceof Uint8Array) || payload.length !== 32 || payload[0] !== 1 || payload[1] > 7) {
    throw new Error('Invalid OLED upload status.');
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return { state: payload[1], error: payload[2], kind: payload[3], frames: payload[4], fps: payload[5],
    received: view.getUint32(8, true), size: view.getUint32(12, true), crc: view.getUint32(16, true),
    session: view.getUint32(20, true), animationFrames: payload[24], imagePresent: !!payload[25] };
}

/** @brief Transfer one immutable asset through the shared command scheduler and verify commit. */
export async function uploadOledAsset(command, input, { onProgress = () => {}, signal, wait = sleep } = {}) {
  const bytes = input?.bytes instanceof Uint8Array ? input.bytes.slice() : null;
  const { kind, frames, fps } = input || {};
  if (!bytes || ![1, 2].includes(kind) || !Number.isInteger(frames) || frames < 1 || frames > OLED_MAX_FRAMES
    || bytes.length !== frames * OLED_FRAME_BYTES || (kind === 1 ? fps !== OLED_FPS : (frames !== 1 || fps !== 0))) {
    throw new Error('Invalid OLED media asset.');
  }
  const crc = oledCrc32(bytes);
  let session = 0;
  let completed = false;
  const checkCancelled = () => { if (signal?.aborted) throw new Error('OLED upload cancelled.'); };
  const request = async payload => {
    checkCancelled();
    const packet = await command(OLED_ASSET_COMMAND, payload);
    if (packet.status != null && packet.status !== 0) throw new Error(`OLED upload rejected (${packet.status}).`);
    return parseOledAssetStatus(packet.payload);
  };
  const checkSession = status => {
    if (status.session !== session || status.kind !== kind || status.frames !== frames || status.fps !== fps || status.size !== bytes.length || status.crc !== crc) {
      throw new Error('OLED upload session changed.');
    }
    if (status.state === 7) throw new Error(`OLED flash operation failed (${status.error}).`);
    return status;
  };
  const poll = async (status, predicate, phase) => {
    const deadline = Date.now() + 20000;
    for (;;) {
      checkCancelled();
      if (session) checkSession(status);
      onProgress({ phase, completed: status.received, total: bytes.length });
      if (predicate(status)) return status;
      if (Date.now() >= deadline) throw new Error('OLED upload timed out.');
      await wait(10);
      status = await request(new Uint8Array([0]));
    }
  };
  const sessionPacket = op => {
    const payload = new Uint8Array(5);payload[0] = op;
    new DataView(payload.buffer).setUint32(1, session, true);return payload;
  };
  try {
    let status = await request(new Uint8Array([0]));
    status = await poll(status, s => s.state !== 1, 'checking');
    if (![0, 7].includes(status.state)) throw new Error('Another OLED upload is already active.');
    const begin = new Uint8Array([1, kind, frames, fps, 0, 0, 0, 0, 0, 0, 0, 0]);
    const view = new DataView(begin.buffer);
    view.setUint32(4, bytes.length, true);view.setUint32(8, crc, true);
    status = await request(begin);session = status.session;
    if (!session) throw new Error('Invalid OLED upload session.');
    await poll(status, s => s.state === 3 && s.received === 0, 'erasing');
    for (let offset = 0; offset < bytes.length; offset += 44) {
      const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + 44));
      const payload = new Uint8Array(9 + chunk.length);payload[0] = 2;
      const chunkView = new DataView(payload.buffer);
      chunkView.setUint32(1, session, true);chunkView.setUint32(5, offset, true);payload.set(chunk, 9);
      status = await request(payload);
      await poll(status, s => s.state === 3 && s.received === offset + chunk.length, 'uploading');
    }
    status = await request(sessionPacket(3));
    status = await poll(status, s => s.state === 0, 'verifying');
    if (status.received !== bytes.length || (kind === 1 ? status.animationFrames !== frames : !status.imagePresent)) {
      throw new Error('OLED asset verification failed.');
    }
    completed = true;
    onProgress({ phase: 'complete', completed: bytes.length, total: bytes.length });
    return status;
  } finally {
    if (session && !completed) {
      // Abort uses the existing session token; never cancel another uploader.
      try { await command(OLED_ASSET_COMMAND, sessionPacket(4)); } catch { /* Firmware's inactivity timeout also releases maintenance. */ }
    }
  }
}
