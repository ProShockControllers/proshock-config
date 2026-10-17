import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConfigInfo, adcDepthFlags, FEATURE_OLED, CAPABILITY_OLED } from './protocol.js';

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
