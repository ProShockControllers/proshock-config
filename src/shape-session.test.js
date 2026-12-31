import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Vue from 'vue';
import { createDefaultStickRc, createLinearResponse, Q15_ONE } from './protocol.js';
import { useStickTests } from './stick-tests.js';
import { createUserShapePreset } from './roundness-editor.js';
import { parse } from '@vue/compiler-sfc';

const { descriptor } = parse(fs.readFileSync(new URL('./components/StickRoundnessEditor.vue', import.meta.url), 'utf8'));
const imports = {};
for (const match of descriptor.scriptSetup.content.matchAll(/import\s+\{([^}]+)\}\s+from\s+"([^"]+)";/g)) {
  const module = match[2] === 'vue' ? Vue : await import(new URL(match[2].replace('../', './'), import.meta.url));
  for (const name of match[1].split(',').map(v => v.trim()).filter(Boolean)) imports[name] = module[name];
}
const source = descriptor.scriptSetup.content.replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, '');

/** @brief Exercise the Configurator-owned session with the real dual-column editor. */
function editor(t, left = createUserShapePreset('circle'), right = createUserShapePreset('square')) {
  const props = Vue.reactive({
    connected: true, canTest: true, selectedProfile: 0,
    raw: { adc: [0, 0, 0, 0] },
    snapshot: { runtime_generation: 1 },
    profile: {
      stick_shape: [{ scale_q15: left }, { scale_q15: right }],
      stick_response: [createLinearResponse(), createLinearResponse()],
      stick_rc: [createDefaultStickRc(), createDefaultStickRc()],
    },
  });
  const scope = Vue.effectScope();
  t.after(() => scope.stop());
  const sessions = scope.run(() => useStickTests(props));
  const context = vm.createContext({
    ...imports,
    defineProps: () => ({
      get profile() { return props.profile; },
      get targets() { return sessions.targets.value; },
    }),
    defineEmits: () => (_, { stickIndex, sector, scaleQ15 }) => {
      props.profile.stick_shape[stickIndex].scale_q15[sector] = scaleQ15;
    },
  });
  const api = scope.run(() => vm.runInContext(source +
    '\n({sticks, selectPreset, setOverflow, updateSector, commitNumber})', context));
  return { ...api, ...sessions, props };
}

test('dual capture survives preview changes, same-generation frames and a temporary pause', async (t) => {
  const { props, processed, raw } = editor(t);
  processed.toggle();
  for (const values of [[1, 0, 0, 0], [0, 1, 0, -1]]) {
    props.snapshot = { runtime_generation: 1 };
    await Vue.nextTick();
    processed.record(values);
  }
  assert.equal(processed.active.value, true);
  assert.deepEqual(processed.results.value.map(r => r.coverage), [2, 1]);
  processed.stop();
  raw.toggle();
  raw.record([0, 0, 1, 0]);
  raw.stop();
  assert.deepEqual(raw.results.value.map(r => r.coverage), [0, 1]);
  assert.equal(raw.results.value[1].target, undefined);
  assert.deepEqual(processed.results.value.map(r => r.coverage), [2, 1]);
  props.canTest = false;
  await Vue.nextTick();
  processed.toggle();
  assert.equal(processed.active.value, false);
  assert.equal(processed.results.value[0].coverage, 2);
  props.snapshot = { runtime_generation: 2 };
  await Vue.nextTick();
  assert.equal(processed.hasSamples.value, false);
  assert.equal(raw.hasSamples.value, true);
  props.selectedProfile = 1;
  await Vue.nextTick();
  assert.equal(raw.hasSamples.value, false);
});

test('clearing samples keeps capture active, stopping preserves the new samples', (t) => {
  const { processed } = editor(t);
  processed.toggle();
  processed.record([1, 0, 1, 0]);
  processed.clear();
  assert.equal(processed.hasSamples.value, false);
  assert.equal(processed.active.value, true);
  processed.record([0, 0, 0, -1]);
  processed.toggle();
  processed.record([1, 0, 0, 1]);
  assert.deepEqual(processed.results.value.map(r => r.coverage), [0, 1]);
});

test('stick draft changes invalidate processed results without discarding raw input', async (t) => {
  const { props, raw, processed } = editor(t);
  raw.toggle();
  raw.record([1, 0, 1, 0]);
  raw.stop();
  for (const change of [
    () => { props.profile.stick_rc[1].flags = 1; },
    () => { props.profile.stick_shape[0].scale_q15[2] = 33000; },
    () => { props.profile.stick_response[0].inner_deadzone_q15 = 250; },
  ]) {
    processed.toggle();
    processed.record([0, 1, 0, 1]);
    assert.equal(processed.hasSamples.value, true);
    change();
    await Vue.nextTick();
    assert.equal(processed.active.value, false);
    assert.equal(processed.hasSamples.value, false);
    assert.equal(raw.hasSamples.value, true);
  }
  props.connected = false;
  await Vue.nextTick();
  assert.equal(raw.hasSamples.value, false);
  raw.toggle();
  assert.equal(raw.active.value, false);
});

test('legacy ray edits preserve neighbors and compare against the actual reduced endpoint', async (t) => {
  const old = Array.from({ length: 16 }, (_, i) => [23170, 25080, 32768, 25080][i % 4]);
  const api = editor(t, old);
  const response = api.props.profile.stick_response[0];
  response.curve.output_q15 = response.curve.output_q15.map(x => Math.round(x * 0.4));
  assert.equal(api.sticks.value[0].preset, 'square');
  assert.equal(old[0], 23170);
  api.updateSector(0, 2, 35000);
  const expected = createUserShapePreset('square');
  expected[2] = 35000;
  assert.deepEqual(old, expected);
  api.commitNumber(0, 2, { valueAsNumber: 65535 });
  assert.equal(old[2], 46341);
  await Vue.nextTick();
  api.processed.toggle();
  for (let i = 0; i < 16; i++) {
    const angle = (i + 0.4) * Math.PI / 8;
    const scale = response.curve.output_q15[8] / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
    api.processed.record([Math.round(scale * Math.cos(angle)) / Q15_ONE, Math.round(scale * Math.sin(angle)) / Q15_ONE, 0, 0]);
  }
  const result = api.processed.results.value[0];
  assert.equal(result.target.pass, true);
  assert.ok(result.target.errorPercent < 0.01);
  assert.equal(result.errorPercent, null, 'a short endpoint cannot count as a full unit-circle test');
});

test('paired sector values are bounded by ray and preserve the unedited side', (t) => {
  const api = editor(t);
  const original = api.sticks.value[0].shape.slice();
  api.commitNumber(1, 0, { valueAsNumber: 34000 });
  assert.equal(api.sticks.value[1].shape[0], 32768);
  const field = { valueAsNumber: 34123 };
  api.commitNumber(1, 1, field);
  assert.equal(api.sticks.value[1].shape[1], 34123);
  assert.equal(api.sticks.value[1].preset, 'custom');
  api.commitNumber(1, 1, { valueAsNumber: NaN });
  assert.equal(api.sticks.value[1].shape[1], 34123);
  api.commitNumber(1, 1, { valueAsNumber: 65535 });
  assert.equal(api.sticks.value[1].shape[1], 35468);
  assert.deepEqual(api.sticks.value[0].shape, original);
});

test('preset sliders retain independent paths and entering custom preserves the current shape', async (t) => {
  const left = createUserShapePreset('circle');
  const right = createUserShapePreset('square');
  const api = editor(t, left, right);
  api.setOverflow(0, 50);
  assert.equal(api.sticks.value[0].preset, 'circle');
  assert.equal(api.sticks.value[0].overflow, 50);
  assert.equal(left[2], 39555);
  assert.deepEqual(right, createUserShapePreset('square'));
  api.selectPreset(1, 'octagon');
  api.setOverflow(1, 0);
  api.setOverflow(1, 28);
  assert.equal(api.sticks.value[1].preset, 'octagon');
  assert.deepEqual(right, createUserShapePreset('octagon'));
  const adjusted = left.slice();
  api.selectPreset(0, 'custom');
  api.setOverflow(0, 90);
  assert.equal(api.sticks.value[0].preset, 'custom');
  assert.deepEqual(left, adjusted);
  api.selectPreset(0, 'squircle');
  api.setOverflow(0, 80);
  api.selectPreset(0, 'restore');
  assert.deepEqual(left, createUserShapePreset('squircle'));
  api.updateSector(0, 2, 35000);
  assert.equal(api.sticks.value[0].preset, 'custom');
  assert.equal(left[2], 35000);
  api.props.profile = { stick_shape: [{ scale_q15: adjusted }] };
  await Vue.nextTick();
  assert.equal(api.sticks.value[0].preset, 'circle');
  assert.equal(api.sticks.value[0].overflow, 50);
});
