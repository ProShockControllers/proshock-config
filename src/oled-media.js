/** OLED assets occupy only the 128 × 48 blue pixels below the yellow strip. */
export const OLED_WIDTH = 128;
export const OLED_HEIGHT = 48;
export const OLED_FRAME_BYTES = 768;
export const OLED_FPS = 15;
export const OLED_MAX_FRAMES = 45;

/** @brief Pack RGBA into SSD1315 page order, compositing alpha against black. */
export function packOledFrame(rgba, threshold = 128) {
  if (rgba.length !== OLED_WIDTH * OLED_HEIGHT * 4) throw new Error('Expected a 128 × 48 image.');
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 255) throw new Error('Invalid monochrome threshold.');
  const packed = new Uint8Array(OLED_FRAME_BYTES);
  for (let y = 0; y < OLED_HEIGHT; y++) {
    for (let x = 0; x < OLED_WIDTH; x++) {
      const i = (y * OLED_WIDTH + x) * 4;
      const luminance = (rgba[i] * 54 + rgba[i + 1] * 183 + rgba[i + 2] * 19) * rgba[i + 3] / (256 * 255);
      if (rgba[i + 3] && luminance >= threshold) packed[(y >> 3) * OLED_WIDTH + x] |= 1 << (y & 7);
    }
  }
  return packed;
}

/** @brief Produce a bounded 15 fps sample schedule, never including the end timestamp. */
export function oledVideoTimes(duration) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 3) throw new Error('Choose a video no longer than 3 seconds.');
  return Array.from({ length: Math.min(OLED_MAX_FRAMES, Math.ceil(duration * OLED_FPS)) }, (_, i) => i / OLED_FPS);
}

/** @brief CRC32/ISO-HDLC shared with the firmware asset verifier. */
export function oledCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** @brief Wait for one browser decoder event with bounded failure and listener cleanup. */
function mediaEvent(media, name, action) {
  return new Promise((resolve, reject) => {
    const done = (error) => {
      clearTimeout(timer);
      media.removeEventListener(name, success);
      media.removeEventListener('error', failure);
      error ? reject(error) : resolve();
    };
    const success = () => done();
    const failure = () => done(new Error('This media format could not be decoded.'));
    const timer = setTimeout(() => done(new Error('Media decoding timed out.')), 10000);
    media.addEventListener(name, success, { once: true });
    media.addEventListener('error', failure, { once: true });
    try { action(); } catch (error) { done(error); }
  });
}

/** @brief Convert a still image or short video locally; preserve aspect ratio with black bars. */
export async function convertOledMedia(file, kind, threshold = 128) {
  if (![1, 2].includes(kind)) throw new Error('Invalid OLED media type.');
  if (!file || file.size > 50 * 1024 * 1024) throw new Error('Choose a media file smaller than 50 MB.');
  const canvas = document.createElement('canvas');
  canvas.width = OLED_WIDTH; canvas.height = OLED_HEIGHT;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const url = URL.createObjectURL(file);
  let video;
  let bitmap;
  const capture = (source, width, height) => {
    if (!width || !height) throw new Error('Media has no image dimensions.');
    const scale = Math.min(OLED_WIDTH / width, OLED_HEIGHT / height);
    context.fillStyle = '#000'; context.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);
    context.drawImage(source, (OLED_WIDTH - width * scale) / 2, (OLED_HEIGHT - height * scale) / 2, width * scale, height * scale);
    return packOledFrame(context.getImageData(0, 0, OLED_WIDTH, OLED_HEIGHT).data, threshold);
  };
  try {
    let frames;
    if (kind === 2) {
      bitmap = await createImageBitmap(file);
      frames = [capture(bitmap, bitmap.width, bitmap.height)];
    } else {
      video = document.createElement('video');
      video.muted = true; video.preload = 'auto'; video.playsInline = true;
      await mediaEvent(video, 'loadeddata', () => { video.src = url; video.load(); });
      frames = [];
      for (const time of oledVideoTimes(video.duration)) {
        if (video.currentTime !== time) await mediaEvent(video, 'seeked', () => { video.currentTime = time; });
        frames.push(capture(video, video.videoWidth, video.videoHeight));
      }
    }
    const bytes = new Uint8Array(frames.length * OLED_FRAME_BYTES);
    frames.forEach((frame, index) => bytes.set(frame, index * OLED_FRAME_BYTES));
    return { kind, frames: frames.length, fps: kind === 1 ? OLED_FPS : 0, bytes, crc: oledCrc32(bytes) };
  } finally {
    bitmap?.close();
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
    URL.revokeObjectURL(url);
  }
}
