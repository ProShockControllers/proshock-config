import test from 'node:test';
import assert from 'node:assert/strict';
import { adcDepthFlags, parseConfigInfo, ADC_DEPTH_CODES } from './protocol.js';
import { externalAdcBits, externalAdcFlags, externalAdcSupported, EXTERNAL_ADC_PRESETS, parseExternalAdc } from './protocol.js';

test('external presets preserve boot backend, internal depth, OLED and reserved flags', () => {
  const original = 0x91ffefdf;
  for (const preset of EXTERNAL_ADC_PRESETS) {
    const flags = externalAdcFlags(original, preset.bits);
    assert.equal(externalAdcBits(flags), preset.bits);
    assert.equal((flags & ~0x06000000) >>> 0, (original & ~0x06000000) >>> 0);
  }
  assert.throws(() => externalAdcFlags(original, 12), /Unsupported/);
  assert.equal(externalAdcSupported({adc_external_supported:true}, 2026101701), false);
  assert.equal(externalAdcSupported({adc_external_supported:true}, 2026112201), true);
  assert.equal(externalAdcSupported({}, 2026112201), false);
});

test('external telemetry preserves signed raw24 and distinguishes fault from valid samples', () => {
  const payload = new Uint8Array(56), view = new DataView(payload.buffer);
  payload.set([1,7,2,1,24]); view.setInt32(32,-8388608,true);
  const adc = parseExternalAdc(payload);
  assert.equal(adc.raw[0], -8388608);
  assert.equal(adc.valid, false); assert.equal(adc.error, 2); assert.equal(adc.requested, true);
  assert.throws(() => parseExternalAdc(payload.slice(1)), /Invalid/);
  payload[0]=2; assert.throws(() => parseExternalAdc(payload), /Invalid/);
});

test('all internal depth codes round-trip through unchanged global flags and config metadata', () => {
  for (const bits of ADC_DEPTH_CODES) {
    const flags = adcDepthFlags(0x80000001, bits);
    assert.equal(flags & 0x80000001, 0x80000001 | 0);
    const payload = new Uint8Array(56);
    new DataView(payload.buffer).setUint32(24, flags, true);
    payload[55] = 3;
    const info = parseConfigInfo(payload);
    assert.equal(info.adc_bits, bits);
    assert.equal(info.adc_source, 'internal');
    assert.equal(info.adc_depth_supported, true);
  }
  assert.throws(() => adcDepthFlags(0,16), /Unsupported/);
  assert.throws(() => adcDepthFlags(0,18), /Unsupported/);
  assert.equal(parseConfigInfo(new Uint8Array(52)).adc_depth_supported, false);
  assert.equal(parseConfigInfo(new Uint8Array(56)).adc_bits, 12);
});
