import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { parse } from '@vue/compiler-sfc';
import { guideStage, rangeActionReady } from './calibration-guide.js';
import { Q15_ONE } from './protocol.js';
import { computed, reactive, ref } from 'vue';
import { CENTER_RETURN_DIRECTIONS, WIZARD_STEPS, calibrationSteps } from './calibration.js';

/** @brief Exercise the actual preview handlers without a controller or DOM. */
function componentState(file, input) {
  const { descriptor } = parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
  const source = descriptor.scriptSetup.content.replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, '');
  const props = reactive(input);
  const events = [];
  const context = vm.createContext({ computed, reactive, ref, Q15_ONE, CENTER_RETURN_DIRECTIONS, WIZARD_STEPS, calibrationSteps, guideStage, rangeActionReady,
    defineProps: () => props, defineEmits: () => (...args) => events.push(args) });
  vm.runInContext(source, context);
  return { props, events, run: code => vm.runInContext(code, context) };
}

test('only debug views can select stages and preview actions never reach the live transaction', () => {
  const { props, events, run } = componentState('./pages/QuickCalibrationPage.vue', {
    step: 'neutral', developmentPreview: false, calibrationMode: 'quick',
  });
  run('choosePreviewStep("save")');
  assert.equal(run('displayedStep.value'), 'neutral');
  props.developmentPreview = true;
  for (const step of WIZARD_STEPS.filter(step => step !== 'backup')) {
    run(`choosePreviewStep(${JSON.stringify(step)}); handlePrimary()`);
    assert.equal(run('displayedStep.value'), step);
    assert.equal(props.step, 'neutral');
  }
  assert.deepEqual(events, []);
  run('handleBack(); handleMode("standard")');
  assert.equal(run('displayedStep.value'), 'save');
  assert.equal(props.calibrationMode, 'quick');
  run('choosePreviewStep("invalid")');
  assert.equal(run('displayedStep.value'), 'save');
  props.developmentPreview = false;
  assert.equal(run('previewActive.value'), false);
  assert.equal(run('displayedStep.value'), 'neutral');
  props.developmentPreview = true;
  run('handleCancel()');
  assert.equal(run('previewActive.value'), false);
  assert.deepEqual(events, []);
  run('handlePrimary()');
  assert.deepEqual(events, [['primary']]);
});

test('preview Apply and Save are disabled even with a connected controller and valid calibration', () => {
  const { props, run } = componentState('./CalibrationWizard.vue', {
    step: 'validate-calibration', preview: true, offline: false, busy: false,
    calibrationValid: true, calibrationMode: 'quick',
  });
  assert.equal(run('footerState.value.label'), 'Apply');
  assert.equal(run('footerState.value.disabled'), true);
  props.step = 'save';
  assert.equal(run('footerState.value.label'), 'Save');
  assert.equal(run('footerState.value.disabled'), true);
  props.preview = false;
  assert.equal(run('footerState.value.disabled'), false);
  props.step = 'complete';
  assert.equal(run('footerState.value.disabled'), true);
  assert.equal(run('progress.value'), 100);
});

test('footer groups related phases and enables finish or retry from actual coverage only', () => {
  const { props, run } = componentState('./CalibrationWizard.vue', {
    step: 'sticks-range', scope: 'automatic', measurements: {
      ranges: [{sectorCounts: Array(16).fill(8)}, {sectorCounts: Array(16).fill(7)}],
    },
  });
  assert.deepEqual(Array.from(run('stages.value')), ['neutral', 'sticks-range', 'triggers', 'validate-calibration', 'save']);
  assert.equal(run('footerState.value.disabled'), true);
  props.measurements.rangeLimit = 'retry';
  assert.equal(run('footerState.value.disabled'), false);
  assert.equal(run('footerState.value.label'), 'Retake outer range');
  props.measurements.rangeLimit = '';
  props.measurements.ranges[1].sectorCounts.fill(8);
  assert.equal(run('footerState.value.disabled'), false);
  assert.equal(run('footerState.value.label'), 'Finish sampling');
  props.scope = 'triggers';
  props.step = 'triggers-pressed';
  props.measurements.triggerActive = true;
  assert.deepEqual(Array.from(run('stages.value')), ['triggers', 'validate-calibration', 'save']);
  assert.equal(run('footerState.value.disabled'), true);
  props.measurements.triggerActive = false;
  assert.equal(run('footerState.value.label'), 'Retry detection');
});

test('immediate retest uses actual firmware output only after applying stick calibration', () => {
  const { props, run, events } = componentState('./pages/QuickCalibrationPage.vue', {
    step: 'validate-calibration', scope: 'sticks', developmentPreview: true,
    snapshot: { adc_running: true, output_stick_q15: [32767, 0, -32767, 0] },
  });
  assert.equal(run('retestValues.value'), null);
  props.step = 'save';
  assert.deepEqual(Array.from(run('retestValues.value')), [1, 0, -1, 0]);
  props.step = 'complete';
  props.snapshot.output_stick_q15[0] = 30000;
  assert.equal(run('retestValues.value[0]'), 30000 / Q15_ONE);
  props.scope = 'triggers';
  assert.equal(run('retestValues.value'), null);
  props.scope = 'automatic';
  run('choosePreviewStep("save")');
  assert.equal(run('retestValues.value'), null);
  run('handleCancel()');
  props.offline = true;
  assert.equal(run('retestValues.value'), null);
  assert.deepEqual(events, []);
});
