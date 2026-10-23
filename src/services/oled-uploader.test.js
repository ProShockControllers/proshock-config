import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadOledAsset, parseOledAssetStatus, OLED_ASSET_COMMAND } from './oled-uploader.js';
import { oledCrc32 } from '../oled-media.js';

/** @brief Model the public firmware contract with delayed flash completion. */
function firmware({ fail = false, wrongSession = false, corruptCommit = false } = {}) {
  const calls = [];
  const state = { phase: 0, received: 0, size: 0, crc: 0, session: 0, kind: 0, frames: 0, fps: 0 };
  let storage, queued = 0;
  const command = async (id, p) => {
    assert.equal(id, OLED_ASSET_COMMAND);
    calls.push(p.slice());
    const v = new DataView(p.buffer, p.byteOffset, p.byteLength);
    if (p[0] === 1) {
      state.kind = p[1];state.frames = p[2];state.fps = p[3];state.size = v.getUint32(4, true);state.crc = v.getUint32(8, true);
      state.session = 42;state.phase = 2;storage = new Uint8Array(state.size);
    } else if (p[0] === 2) {
      assert.equal(v.getUint32(1, true), 42);
      assert.equal(v.getUint32(5, true), state.received);
      assert.ok(p.length <= 53 && p.length > 9 && (p.length - 9) % 4 === 0);
      storage.set(p.subarray(9), state.received);queued = p.length - 9;state.phase = 4;
    } else if (p[0] === 3) {
      assert.equal(state.received, state.size);assert.equal(oledCrc32(storage), state.crc);state.phase = 5;
    } else if (p[0] === 4) state.phase = 7;
    else if (p[0] === 0) {
      if (state.phase === 2) state.phase = 3;
      else if (state.phase === 4) { state.received += queued;state.phase = fail ? 7 : 3; }
      else if (state.phase === 5) state.phase = 0;
    }
    const payload = new Uint8Array(32);const out = new DataView(payload.buffer);
    payload[0] = 1;payload[1] = state.phase;payload[2] = state.phase === 7 ? 5 : 0;
    payload[3] = state.kind;payload[4] = state.frames;payload[5] = state.fps;
    out.setUint32(8, state.received, true);out.setUint32(12, state.size, true);out.setUint32(16, state.crc, true);
    out.setUint32(20, wrongSession && state.phase === 4 ? 43 : state.session, true);
    if (state.phase === 0 && state.size && !corruptCommit) {
      payload[24] = state.kind === 1 ? state.frames : 0;payload[25] = state.kind === 2 ? 1 : 0;
    }
    return { status: 0, payload };
  };
  return { command, calls, state, get bytes() { return storage; } };
}
const asset = frames => ({ kind: frames === 1 ? 2 : 1, frames, fps: frames === 1 ? 0 : 15,
  bytes: Uint8Array.from({ length: frames * 768 }, (_, i) => i * 19) });

test('uploads both still images and 45-frame animations and checks committed metadata', async () => {
  for (const count of [1, 45]) {
    const device = firmware();const media = asset(count);const progress = [];
    const status = await uploadOledAsset(device.command, media, { wait: async () => {}, onProgress: p => progress.push(p) });
    assert.deepEqual(device.bytes, media.bytes);
    assert.equal(status.received, count * 768);
    assert.equal(progress.at(-1).phase, 'complete');
    assert.equal(device.calls.some(p => p[0] === 4), false);
    assert.equal(device.calls.filter(p => p[0] === 2).length, Math.ceil(count * 768 / 44));
  }
});

test('invalid media is rejected before contacting a controller', async () => {
  let calls = 0;
  for (const change of [{ frames: 46 }, { fps: 60 }, { kind: 3 }, { bytes: new Uint8Array(767) }]) {
    await assert.rejects(uploadOledAsset(async () => { calls++; }, { ...asset(2), ...change }));
  }
  assert.equal(calls, 0);
});

test('flash errors, changed sessions and missing committed metadata abort the owned session', async () => {
  for (const options of [{ fail: true }, { wrongSession: true }, { corruptCommit: true }]) {
    const device = firmware(options);
    await assert.rejects(uploadOledAsset(device.command, asset(1), { wait: async () => {} }));
    assert.equal(device.calls.at(-1)[0], 4);
    assert.equal(new DataView(device.calls.at(-1).buffer).getUint32(1, true), 42);
  }
});

test('cancellation aborts after the in-flight command and never commits', async () => {
  const device = firmware();const controller = new AbortController();
  await assert.rejects(uploadOledAsset(device.command, asset(45), {
    wait: async () => {}, signal: controller.signal,
    onProgress: p => { if (p.phase === 'uploading') controller.abort(); },
  }), /cancelled/);
  assert.equal(device.calls.at(-1)[0], 4);
  assert.equal(device.calls.some(p => p[0] === 3), false);
});

test('status parsing rejects short, unknown-format and unknown-state responses', () => {
  assert.throws(() => parseOledAssetStatus(new Uint8Array(31)));
  const status = new Uint8Array(32);status[0] = 2;assert.throws(() => parseOledAssetStatus(status));
  status[0] = 1;status[1] = 8;assert.throws(() => parseOledAssetStatus(status));
});
