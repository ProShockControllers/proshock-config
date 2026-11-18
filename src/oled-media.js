/** OLED assets occupy only the 128 × 48 blue pixels below the yellow strip. */
export const OLED_WIDTH = 128;
export const OLED_HEIGHT = 48;
export const OLED_FRAME_BYTES = 768;
export const OLED_FPS = 15;
export const OLED_MAX_FRAMES = 45;

/** @brief Clamp a crop to the source, with a blue-area 8:3 aspect by default. */
export function oledImageCrop(width, height, { aspect = OLED_WIDTH / OLED_HEIGHT, zoom = 1, x = 0.5, y = 0.5 } = {}) {
  if (![width, height, aspect, zoom, x, y].every(Number.isFinite) || width <= 0 || height <= 0 || aspect <= 0 || zoom < 1 || zoom > 4 || x < 0 || x > 1 || y < 0 || y > 1) throw new Error('Invalid image crop.');
  const w = Math.min(width, height * aspect) / zoom;
  const h = w / aspect;
  return { x: (width - w) * x, y: (height - h) * y, width: w, height: h };
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** @brief Sharpen target-resolution luminance, then pack the exact monochrome preview bytes. */
export function packOledFrame(rgba, threshold = 128, sharpness = 0, { invert = false, dither = false } = {}) {
  if (rgba.length !== OLED_WIDTH * OLED_HEIGHT * 4) throw new Error('Expected a 128 × 48 image.');
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 255) throw new Error('Invalid monochrome threshold.');
  if (!Number.isFinite(sharpness) || sharpness < 0 || sharpness > 2) throw new Error('Invalid sharpening amount.');
  const packed = new Uint8Array(OLED_FRAME_BYTES);
  const luma = new Float32Array(OLED_WIDTH * OLED_HEIGHT);
  for (let i = 0; i < luma.length; i++) {
    const j = i * 4;
    const luminance = (rgba[j] * 54 + rgba[j + 1] * 183 + rgba[j + 2] * 19) / 256;
    luma[i] = (invert ? 255 - luminance : luminance) * rgba[j + 3] / 255;
  }
  for (let y = 0; y < OLED_HEIGHT; y++) for (let x = 0; x < OLED_WIDTH; x++) {
    const i = y * OLED_WIDTH + x;
    let value = luma[i];
    if (sharpness) {
      let blur = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = Math.min(OLED_HEIGHT - 1, Math.max(0, y + dy));
        const xx = Math.min(OLED_WIDTH - 1, Math.max(0, x + dx));
        blur += luma[yy * OLED_WIDTH + xx] * (dy ? 1 : 2) * (dx ? 1 : 2);
      }
      value = Math.max(0, Math.min(255, value + sharpness * (value - blur / 16)));
    }
    const offset = dither ? (BAYER[(y % 4) * 4 + x % 4] - 7.5) * 16 : 0;
    const cutoff = Math.min(255, Math.max(1, threshold + offset));
    if (rgba[i * 4 + 3] && value > 0 && value >= (dither ? cutoff : threshold)) packed[(y >> 3) * OLED_WIDTH + x] |= 1 << (y & 7);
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

/** @brief Wait for a decoder event with cancellation, timeout and listener cleanup. */
function mediaEvent(media, name, action, signal) {
  return new Promise((resolve, reject) => {
    const done = (error) => {
      clearTimeout(timer);
      media.removeEventListener(name, success);
      media.removeEventListener('error', failure);
      signal?.removeEventListener('abort', abort);
      error ? reject(error) : resolve();
    };
    const success = () => done();
    const failure = () => done(new Error('This media format could not be decoded.'));
    const abort = () => done(new DOMException('Conversion cancelled.', 'AbortError'));
    const timer = setTimeout(() => done(new Error('Media decoding timed out.')), 10000);
    media.addEventListener(name, success, { once: true });
    media.addEventListener('error', failure, { once: true });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    try { action(); } catch (error) { done(error); }
  });
}

/** @brief Decode once; reuse the image bitmap or at most 45 small video frames for adjustments. */
export async function loadOledMedia(file, kind, { signal } = {}) {
  if (![1, 2].includes(kind)) throw new Error('Invalid OLED media type.');
  if (!file || file.size > 50 * 1024 * 1024) throw new Error('Choose a media file smaller than 50 MB.');
  const canvas = document.createElement('canvas');
  canvas.width = OLED_WIDTH; canvas.height = OLED_HEIGHT;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas is unavailable.');
  let video, bitmap, url;
  const frames = [];
  const releaseFrames = () => {
    for (const frame of frames) frame.bitmap.close();
    frames.length = 0;
  };
  let width, height, closed = false;
  const releaseBitmap = () => {
    if (bitmap?.close) bitmap.close();
    else bitmap?.removeAttribute('src');
    bitmap = null;
  };
  const capture = (source, w, h, crop = null) => {
    if (!w || !h) throw new Error('Media has no image dimensions.');
    const r = crop || { x: 0, y: 0, width: w, height: h };
    if (![r.x, r.y, r.width, r.height].every(Number.isFinite) || r.x < 0 || r.y < 0 || r.width <= 0 || r.height <= 0 || r.x + r.width > w + 0.001 || r.y + r.height > h + 0.001) throw new Error('Invalid image crop.');
    const scale = Math.min(OLED_WIDTH / r.width, OLED_HEIGHT / r.height);
    context.clearRect(0, 0, OLED_WIDTH, OLED_HEIGHT);
    context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
    context.drawImage(source, r.x, r.y, r.width, r.height, (OLED_WIDTH - r.width * scale) / 2, (OLED_HEIGHT - r.height * scale) / 2, r.width * scale, r.height * scale);
    return context.getImageData(0, 0, OLED_WIDTH, OLED_HEIGHT).data;
  };
  try {
    if (kind === 2) {
      try { bitmap = await createImageBitmap(file); }
      catch {
        signal?.throwIfAborted();
        // Some browser decoders accept SVG through <img> but not ImageBitmap(File).
        url = URL.createObjectURL(file); bitmap = document.createElement('img');
        await mediaEvent(bitmap, 'load', () => { bitmap.src = url; }, signal);
      }
      width = bitmap.naturalWidth || bitmap.width; height = bitmap.naturalHeight || bitmap.height;
    } else {
      url = URL.createObjectURL(file);
      video = document.createElement('video');
      video.muted = true; video.preload = 'auto'; video.playsInline = true;
      await mediaEvent(video, 'loadeddata', () => { video.src = url; video.load(); }, signal);
      width = video.videoWidth; height = video.videoHeight;
      // Keep uncropped sources for reframing, capped at 512 px per side.
      const scale = Math.min(1, 512 / Math.max(width, height));
      const resizeWidth = Math.max(1, Math.round(width * scale));
      const resizeHeight = Math.max(1, Math.round(height * scale));
      for (const time of oledVideoTimes(video.duration)) {
        signal?.throwIfAborted();
        if (video.currentTime !== time) await mediaEvent(video, 'seeked', () => { video.currentTime = time; }, signal);
        const fitted = capture(video, width, height);
        const sample = await createImageBitmap(video, { resizeWidth, resizeHeight, resizeQuality: 'high' });
        frames.push({ bitmap: sample, fitted });
      }
    }
    signal?.throwIfAborted();
    if (!width || !height) throw new Error('Media has no image dimensions.');
    return {
      kind, width, height, bitmap: bitmap || frames[0].bitmap,
      /** @brief Reprocess cached pixels; the returned bytes drive both preview and upload. */
      render({ threshold = 128, sharpness = 0, invert = false, dither = false, crop = null } = {}) {
        if (closed) throw new Error('Media has been released.');
        const count = kind === 2 ? 1 : frames.length;
        const bytes = new Uint8Array(count * OLED_FRAME_BYTES);
        let sampleCrop;
        if (kind === 1 && crop) {
          const sx = frames[0].bitmap.width / width, sy = frames[0].bitmap.height / height;
          sampleCrop = { x: crop.x * sx, y: crop.y * sy, width: crop.width * sx, height: crop.height * sy };
        }
        for (let i = 0; i < count; i++) {
          let rgba;
          if (kind === 2) rgba = capture(bitmap, width, height, crop);
          else if (sampleCrop) {
            const sample = frames[i].bitmap;
            rgba = capture(sample, sample.width, sample.height, sampleCrop);
          } else rgba = frames[i].fitted;
          bytes.set(packOledFrame(rgba, threshold, sharpness, { invert, dither }), i * OLED_FRAME_BYTES);
        }
        return { kind, frames: count, fps: kind === 1 ? OLED_FPS : 0, bytes, crc: oledCrc32(bytes) };
      },
      /** @brief Release retained decoder pixels after replacement or unmount. */
      close() { closed = true; releaseBitmap(); releaseFrames(); },
    };
  } catch (error) { releaseBitmap(); releaseFrames(); throw error; }
  finally {
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
    if (url) URL.revokeObjectURL(url);
  }
}

/** @brief One-shot conversion retained for callers that do not need an interactive editor. */
export async function convertOledMedia(file, kind, options = {}) {
  const source = await loadOledMedia(file, kind);
  try { return source.render(typeof options === 'number' ? { threshold: options } : options); }
  finally { source.close(); }
}
