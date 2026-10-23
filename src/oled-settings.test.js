import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConfigInfo, adcDepthFlags, FEATURE_OLED, CAPABILITY_OLED, CAPABILITY_OLED_MODES, oledSettingsFlags } from './protocol.js';

test('OLED capability gates old firmware and flag survives internal depth changes', () => {
  const payload = new Uint8Array(56);
  const view = new DataView(payload.buffer);
  assert.equal(parseConfigInfo(payload).oled_supported, false);
  assert.equal(parseConfigInfo(payload).oled_enabled, false);
  payload[55] = CAPABILITY_OLED | 3;
  for (const enabled of [false, true]) {
    const flags = adcDepthFlags(0x80000001 | (enabled ? FEATURE_OLED : 0), 14);
    view.setUint32(24, flags, true);
    const info = parseConfigInfo(payload);
    assert.equal(info.oled_supported, true);
    assert.equal(info.oled_enabled, enabled);
    assert.equal(info.adc_bits, 14);
    assert.equal(flags >>> 31, 1);
  }
  assert.equal(parseConfigInfo(payload.slice(0,52)).oled_supported, false);
});


test('every OLED content/yellow combination round-trips without changing unrelated flags', () => {
  for (const enabled of [true, false]) for (let content = 0; content < 4; content++) for (let yellow = 0; yellow < 3; yellow++) {
    const payload = new Uint8Array(56);
    payload[55] = CAPABILITY_OLED | CAPABILITY_OLED_MODES;
    const flags = oledSettingsFlags(0x80000087, { enabled, content, yellow });
    new DataView(payload.buffer).setUint32(24, flags, true);
    const parsed = parseConfigInfo(payload);
    assert.equal(parsed.oled_modes_supported, true);
    assert.equal(parsed.oled_enabled, enabled);
    assert.equal(parsed.oled_content, content);
    assert.equal(parsed.oled_yellow, yellow);
    assert.equal((flags & ~0xf40) >>> 0, 0x80000087);
  }
  for (const [content, yellow] of [[4, 0], [-1, 0], [1.5, 0], [0, 3], [0, NaN]]) {
    assert.throws(() => oledSettingsFlags(0, { enabled: true, content, yellow }));
  }
});

test('advanced OLED controls require both capability bits and the full info response', () => {
  const payload = new Uint8Array(56);
  for (const capabilities of [0, CAPABILITY_OLED, CAPABILITY_OLED_MODES]) {
    payload[55] = capabilities;
    assert.equal(parseConfigInfo(payload).oled_modes_supported, false);
  }
  payload[55] = CAPABILITY_OLED | CAPABILITY_OLED_MODES;
  assert.equal(parseConfigInfo(payload.slice(0, 52)).oled_modes_supported, false);
});
