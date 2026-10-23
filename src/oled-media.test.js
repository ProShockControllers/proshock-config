import test from 'node:test';
import assert from 'node:assert/strict';
import { packOledFrame, oledVideoTimes, oledCrc32, OLED_FRAME_BYTES } from './oled-media.js';

test('blue-only SSD1315 page packing preserves edge pixels and transparency', () => {
  const rgba = new Uint8Array(128 * 48 * 4);
  for (const [x, y] of [[0, 0], [127, 47], [64, 8]]) rgba.set([255, 255, 255, 255], (y * 128 + x) * 4);
  rgba.set([255, 255, 255, 0], 4);
  const bytes = packOledFrame(rgba);
  assert.equal(bytes.length, OLED_FRAME_BYTES);
  assert.equal(bytes[0], 1);
  assert.equal(bytes[767], 128);
  assert.equal(bytes[128 + 64], 1);
  assert.equal(bytes.reduce((a, b) => a + b, 0), 130);
  assert.throws(() => packOledFrame(new Uint8Array(1024)));
});

test('15 fps conversion enforces three seconds and a maximum of 45 frames', () => {
  assert.equal(oledVideoTimes(3).length, 45);
  assert.equal(oledVideoTimes(3)[44], 44 / 15);
  assert.deepEqual(oledVideoTimes(0.01), [0]);
  assert.equal(oledVideoTimes(1).length, 15);
  for (const duration of [0, -1, NaN, Infinity, 3.001]) assert.throws(() => oledVideoTimes(duration));
});

test('asset CRC matches the published CRC32 check vector', () => {
  assert.equal(oledCrc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});
