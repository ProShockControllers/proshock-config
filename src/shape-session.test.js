import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Vue from 'vue';
import { createLinearResponse } from './protocol.js';
import { createUserShapePreset } from './roundness-editor.js';
import { parse } from '@vue/compiler-sfc';

const { descriptor } = parse(fs.readFileSync(new URL('./components/StickRoundnessEditor.vue', import.meta.url), 'utf8'));
const imports = {};
for (const match of descriptor.scriptSetup.content.matchAll(/import\s+\{([^}]+)\}\s+from\s+"([^"]+)";/g)) {
  const module = match[2] === 'vue' ? Vue : await import(new URL(match[2].replace('../', './'), import.meta.url));
  for (const name of match[1].split(',').map(v => v.trim()).filter(Boolean)) imports[name] = module[name];
}
const source = descriptor.scriptSetup.content.replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, '');

/** @brief Verify capture lifecycle using the real editor watchers and sample pipeline. */
test('new snapshots accumulate; stick switching preserves captures; runtime changes invalidate them', async () => {
  const props = Vue.reactive({
    canTest: true,
    profile: {stick_shape: [{scale_q15:Array(16).fill(32768)}, {scale_q15:Array(16).fill(32768)}]},
    snapshot: {runtime_generation:1, output_stick_q15:[0,0,0,0]},
  });
  const context = vm.createContext({ ...imports, onBeforeUnmount() {}, defineProps: () => props, defineEmits: () => () => {}, window: {requestAnimationFrame: () => 1, cancelAnimationFrame() {}} });
  const scope = Vue.effectScope();
  const api = scope.run(() => vm.runInContext(source + '\n({toggleTest, captures, testActive, selectedStick})', context));
  api.toggleTest();
  for (const values of [[32767,0,0,0], [0,32767,0,0]]) {
    props.snapshot = {runtime_generation:1, output_stick_q15:values};
    await Vue.nextTick();
  }
  assert.equal(api.testActive.value, true);
  assert.equal(api.captures.value[0].sampleCount, 2);
  assert.equal(api.captures.value[1].sampleCount, 0);
  api.selectedStick.value = 1;
  await Vue.nextTick();
  assert.equal(api.testActive.value, false);
  assert.equal(api.captures.value[0].sampleCount, 2);
  props.snapshot = {runtime_generation:2, output_stick_q15:[0,0,32767,0]};
  await Vue.nextTick();
  assert.equal(api.captures.value[0].sampleCount, 0);
  props.canTest = false;
  await Vue.nextTick();
  api.toggleTest();
  assert.equal(api.testActive.value, false);
  scope.stop();
});

/** @brief Test legacy editing and a reduced endpoint with off-center square rays. */
test('editing one legacy ray preserves its neighbors and measures the correct curve endpoint', async () => {
  const response = createLinearResponse();
  response.curve.output_q15 = response.curve.output_q15.map(x => Math.round(x * 0.4));
  const old = Array.from({length: 16}, (_, i) => [23170, 25080, 32768, 25080][i % 4]);
  const props = Vue.reactive({
    canTest: true,
    profile: {stick_shape: [{scale_q15:old}], stick_response: [response]},
    snapshot: {runtime_generation:1, output_stick_q15:[0,0,0,0]},
  });
  const context = vm.createContext({
    ...imports, onBeforeUnmount() {}, defineProps: () => props,
    defineEmits: () => (_, {sector, scaleQ15}) => { props.profile.stick_shape[0].scale_q15[sector] = scaleQ15; },
    window: {requestAnimationFrame: () => 1, cancelAnimationFrame() {}},
  });
  const scope = Vue.effectScope();
  const api = scope.run(() => vm.runInContext(source + '\n({toggleTest, captureResult, activePreset, updateSector, commitNumber})', context));
  assert.equal(api.activePreset.value, "square");
  assert.equal(old[0], 23170);
  api.updateSector(0, 2, 35000);
  const expected = createUserShapePreset("square");
  expected[2] = 35000;
  assert.deepEqual(old, expected);
  api.commitNumber(0, 2, {valueAsNumber: 65535});
  assert.equal(old[2], 46341);
  await Vue.nextTick();
  api.toggleTest();
  for (let i = 0; i < 16; i++) {
    const angle = (i + 0.4) * Math.PI / 8;
    const scale = response.curve.output_q15[8] / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
    props.snapshot.output_stick_q15 = [Math.round(scale * Math.cos(angle)), Math.round(scale * Math.sin(angle)), 0, 0];
    await Vue.nextTick();
  }
  assert.equal(api.captureResult.value.pass, true);
  assert.ok(api.captureResult.value.errorPercent < 0.01);
  scope.stop();
});

test('preset sliders are independent, and custom editing hides the slider without overwriting points', async () => {
  const left = createUserShapePreset('circle');
  const right = createUserShapePreset('square');
  const props = Vue.reactive({
    profile: {stick_shape: [{scale_q15:left}, {scale_q15:right}]},
  });
  const context = vm.createContext({
    ...imports, onBeforeUnmount() {}, defineProps: () => props,
    defineEmits: () => (_, {stickIndex, sector, scaleQ15}) => {
      props.profile.stick_shape[stickIndex].scale_q15[sector] = scaleQ15;
    },
  });
  const scope = Vue.effectScope();
  const api = scope.run(() => vm.runInContext(source +
    '\n({selectedStick, activePreset, selectPreset, overflowPercent, setOverflow, updateSector})', context));

  api.setOverflow(50);
  assert.equal(api.activePreset.value, 'circle');
  assert.equal(api.overflowPercent.value, 50);
  assert.equal(left[2], 39555);
  assert.deepEqual(right, createUserShapePreset('square'));
  api.selectedStick.value = 1;
  api.selectPreset(1, 'octagon');
  api.setOverflow(0);
  api.setOverflow(28);
  assert.equal(api.activePreset.value, 'octagon');
  assert.deepEqual(right, createUserShapePreset('octagon'));
  api.selectedStick.value = 0;
  const adjusted = left.slice();
  api.selectPreset(0, 'custom');
  api.setOverflow(90);
  assert.equal(api.activePreset.value, 'custom');
  assert.deepEqual(left, adjusted);
  api.selectPreset(0, 'squircle');
  api.updateSector(0, 2, 35000);
  assert.equal(api.activePreset.value, 'custom');
  assert.equal(left[2], 35000);
  props.profile = {stick_shape: [{scale_q15:adjusted}]};
  await Vue.nextTick();
  assert.equal(api.activePreset.value, 'circle');
  assert.equal(api.overflowPercent.value, 50);
  scope.stop();
});
