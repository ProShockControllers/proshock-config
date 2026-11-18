import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConfigInfo, adcDepthFlags, FEATURE_OLED, CAPABILITY_OLED, CAPABILITY_OLED_MODES, CAPABILITY_OLED_EYES, CAPABILITY_OLED_EYE_BEHAVIOR, FEATURE_OLED_AUTOMATIC, oledEyeBehaviorFlags, oledSettingsFlags } from './protocol.js';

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


test('devil eyes require their explicit capability; old mode 3 remains labelled ripples', () => {
  const payload = new Uint8Array(56);
  for (const flags of [0, CAPABILITY_OLED_EYES, CAPABILITY_OLED | CAPABILITY_OLED_MODES]) {
    payload[55] = flags;
    assert.equal(parseConfigInfo(payload).oled_eyes_supported, false);
  }
  payload[55] = CAPABILITY_OLED | CAPABILITY_OLED_MODES | CAPABILITY_OLED_EYES;
  assert.equal(parseConfigInfo(payload).oled_eyes_supported, true);
  assert.equal(parseConfigInfo(payload.slice(0, 52)).oled_eyes_supported, false);
});


test('automatic eyes use one preserved flag and require the full behavior capability', () => {
  for (const automatic of [false, true]) {
    const payload = new Uint8Array(56);payload[55] = 0xf0;
    const flags = oledEyeBehaviorFlags(0x80000747, automatic);
    new DataView(payload.buffer).setUint32(24, flags, true);
    assert.equal(parseConfigInfo(payload).oled_automatic, automatic);
    assert.equal(parseConfigInfo(payload).oled_eye_behavior_supported, true);
    assert.equal((flags & ~FEATURE_OLED_AUTOMATIC) >>> 0, 0x80000747);
    assert.equal(oledSettingsFlags(flags, {enabled:true, content:3, yellow:1}) & FEATURE_OLED_AUTOMATIC, automatic ? FEATURE_OLED_AUTOMATIC : 0);
  }
  for (const capability of [0, CAPABILITY_OLED_EYE_BEHAVIOR, 0x70]) {
    const payload = new Uint8Array(56);payload[55] = capability;
    assert.equal(parseConfigInfo(payload).oled_eye_behavior_supported, false);
  }
  assert.throws(() => oledEyeBehaviorFlags(0, 2));
});


test('contrast preserves unknown flags, legacy defaults and all 256 byte values', async () => {
  const {oledContrastFlags,oledContrastFromFlags}=await import('./protocol.js');
  assert.equal(oledContrastFromFlags(0x80000746),255);
  assert.equal(oledContrastFlags(0x80000746,255),0x80000746);
  for(let value=0;value<256;value++) {
    const flags=oledContrastFlags(0x80000746,value);
    assert.equal(oledContrastFromFlags(flags),value);
    assert.equal((flags&~0x01ff0000)>>>0,0x80000746);
    const bytes=new Uint8Array(56);new DataView(bytes.buffer).setUint32(24,flags,true);
    assert.equal(parseConfigInfo(bytes).oled_contrast,value);
  }
  for(const bad of [-1,256,NaN,1.5,'128'])assert.throws(()=>oledContrastFlags(0,bad));
});
