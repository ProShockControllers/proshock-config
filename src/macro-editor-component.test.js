import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { computed, effectScope, nextTick, reactive, ref, watch } from "vue";
import * as schema from "./resolver-schema.js";
import * as editor from "./macro-editor.js";
import * as capture from "./macro-capture.js";
import * as combo from "./combo-capture.js";

// Exercise the real setup script with Vue reactivity; browser QA covers its template/layout.
const source = fs.readFileSync(new URL("./components/ResolverEditor.vue", import.meta.url), "utf8")
  .split("<script setup>")[1].split("</script>")[0].replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, "");

/** @brief Run actual component handlers with deterministic time and no USB side effects. */
function harness(connected = true) {
  const props = reactive({ connected, resolver: schema.createDefaultResolver(), raw: { buttons: 0, dpad_hat: 8 } });
  let now = 0;
  const timers = new Map();
  let timerId = 0;
  let teardown;
  const context = vm.createContext({
    ...schema, ...editor, ...capture, ...combo,
    computed, ref, watch, nextTick, onBeforeUnmount: (fn) => { teardown = fn; },
    defineProps: () => props,
    defineEmits: () => (name, value) => { if (name === "update") props.resolver = value; },
    document: { activeElement: null },
    performance: { now: () => now },
    window: {
      setInterval: (fn) => { timers.set(++timerId, fn); return timerId; },
      clearInterval: (id) => timers.delete(id),
    },
  });
  const scope = effectScope();
  const api = scope.run(() => vm.runInContext(source + `\n({ openMacroRecorder, closeMacroRecorder, startMacroRecording, stopMacroRecording,
    saveMacroRecording, updateRecordedStepDuration, recorderMode, recorderLoop, recorderHoldLast,
    recordedSteps, recorderError, recordingNotice, isRecording, recorderStartMode, visibleSteps,
    requestMacroClose, keepEditingMacro, restorePreviousTake, discardPending, macroRecorderSlot,
    recorderStatusLabel, recorderDirty, previousTake, recorderStepLimit })`, context));
  return { api, props, timers, teardown: () => { teardown(); scope.stop(); }, time: (value) => { now = value; }, tick: () => [...timers.values()].forEach((fn) => fn()) };
}

test("component preserves playback flags when only timing changes and discards cancelled edits", async () => {
  const h = harness(false);
  h.props.resolver.macros.push({ mode: 2, loop: true, hold_last: true, steps: [{ output_mask: 2, duration_4ms: 25 }] });
  await h.api.openMacroRecorder(0);
  h.api.updateRecordedStepDuration(0, { target: { value: "6" } });
  h.api.saveMacroRecording();
  assert.deepEqual(JSON.parse(JSON.stringify(h.props.resolver.macros[0])), {
    mode: 2, loop: true, hold_last: true, steps: [{ output_mask: 2, duration_4ms: 2 }],
  });
  await h.api.openMacroRecorder(0);
  h.api.updateRecordedStepDuration(0, { target: { value: "" } });
  h.api.saveMacroRecording();
  assert.match(h.api.recorderError.value, /Step 1/);
  h.api.closeMacroRecorder();
  assert.equal(h.props.resolver.macros[0].steps[0].duration_4ms, 2);
  h.teardown();
});

test("component stops on disconnect and releases timers on stop, restart, close and unmount", async () => {
  const h = harness();
  await h.api.openMacroRecorder(0);
  h.api.startMacroRecording();
  h.api.startMacroRecording();
  assert.equal(h.timers.size, 1);
  h.time(100);
  h.props.connected = false;
  await nextTick();
  assert.equal(h.api.isRecording.value, false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.api.recordedSteps.value[0].duration_4ms, 25);
  assert.match(h.api.recordingNotice.value, /disconnected/);
  h.api.startMacroRecording();
  assert.equal(h.timers.size, 0);
  h.props.connected = true;
  await nextTick();
  h.api.recorderStartMode.value = "first-input";
  h.api.startMacroRecording();
  h.api.stopMacroRecording();
  assert.equal(h.api.recordedSteps.value.length, 1);
  assert.equal(h.api.recordedSteps.value[0].duration_4ms, 25);
  assert.equal(h.timers.size, 0);
  h.api.startMacroRecording();
  h.api.closeMacroRecorder();
  assert.equal(h.timers.size, 0);
  await h.api.openMacroRecorder(0);
  h.api.startMacroRecording();
  h.teardown();
  assert.equal(h.timers.size, 0);
});

test("component timer ends a long hold at the shared capacity", async () => {
  const h = harness();
  await h.api.openMacroRecorder(0);
  h.api.startMacroRecording();
  h.time(20000);
  h.tick();
  assert.equal(h.api.recordedSteps.value.length, 10);
  assert.equal(h.api.isRecording.value, false);
  assert.equal(h.timers.size, 0);
  assert.match(h.api.recordingNotice.value, /truncated/);
  assert.equal(h.api.recorderStatusLabel.value, capture.MACRO_CAPTURE_FULL);
  h.teardown();
});

test("empty retakes preserve a five-step draft and a successful retake can be undone", async () => {
  const h = harness();
  const { api } = h;
  await api.openMacroRecorder(0);
  api.recorderStartMode.value = "first-input";
  api.startMacroRecording();
  for (const [index, mask] of [1, 0, 2, 0, 4].entries()) {
    h.time(index * 80);
    h.props.raw.buttons = mask;
    await nextTick();
  }
  h.time(400);
  api.stopMacroRecording();
  h.props.raw.buttons = 0;
  await nextTick();
  api.updateRecordedStepDuration(0, { target: { value: "68" } });
  const original = JSON.stringify(api.recordedSteps.value);
  assert.equal(api.recordedSteps.value.length, 5);
  for (const mode of ["first-input", "record"]) {
    api.recorderStartMode.value = mode;
    api.startMacroRecording();
    if (mode === "first-input") assert.match(api.recorderStatusLabel.value, /waiting/);
    api.stopMacroRecording();
    assert.equal(JSON.stringify(api.recordedSteps.value), original);
    assert.equal(api.previousTake.value, null);
  }
  h.props.raw.buttons = 8;
  api.startMacroRecording();
  h.time(500);
  api.stopMacroRecording();
  assert.equal(api.recordedSteps.value.length, 1);
  assert.equal(api.recordedSteps.value[0].output_mask, 8);
  assert.match(api.recorderStatusLabel.value, /stopped/);
  api.recorderLoop.value = true;
  api.restorePreviousTake();
  assert.equal(JSON.stringify(api.recordedSteps.value), original);
  assert.equal(api.recorderLoop.value, true);
  assert.equal(api.previousTake.value, null);
  assert.equal(api.recorderDirty.value, true);
  assert.equal(h.props.resolver.macros.length, 0);
  api.saveMacroRecording();
  assert.equal(h.props.resolver.macros[0].steps[0].duration_4ms, 17);
  assert.equal(h.props.resolver.macros[0].steps.length, 5);
  h.teardown();
});

test("a dirty exit stops capture and offers an inline decision without committing or silently discarding", async () => {
  const h = harness();
  const { api } = h;
  await api.openMacroRecorder(0);
  api.requestMacroClose();
  assert.equal(api.macroRecorderSlot.value, null);
  await api.openMacroRecorder(0);
  h.props.raw.buttons = 1;
  api.startMacroRecording();
  h.time(100);
  api.requestMacroClose();
  assert.equal(h.timers.size, 0);
  assert.equal(api.discardPending.value, true);
  assert.equal(api.macroRecorderSlot.value, 0);
  api.requestMacroClose();
  assert.equal(api.discardPending.value, false);
  assert.equal(api.recordedSteps.value[0].duration_4ms, 25);
  api.requestMacroClose();
  api.keepEditingMacro();
  assert.equal(api.discardPending.value, false);
  api.requestMacroClose();
  api.closeMacroRecorder();
  assert.equal(api.macroRecorderSlot.value, null);
  assert.equal(h.props.resolver.macros.length, 0);
  h.teardown();
});

test("undo, unchanged playback options and reverted edits do not trigger discard prompts", async () => {
  const h = harness();
  const { api } = h;
  h.props.resolver.macros.push({ mode: 1, loop: false, hold_last: true, steps: [{ output_mask: 2, duration_4ms: 25 }] });
  await api.openMacroRecorder(0);
  h.props.raw.buttons = 8;
  api.startMacroRecording();
  h.time(40);
  api.stopMacroRecording();
  assert.equal(api.recorderDirty.value, true);
  api.restorePreviousTake();
  assert.equal(api.recorderDirty.value, false);
  api.updateRecordedStepDuration(0, { target: { value: "" } });
  assert.equal(api.recorderDirty.value, true);
  api.updateRecordedStepDuration(0, { target: { value: "100" } });
  api.recorderLoop.value = true;
  assert.equal(api.recorderDirty.value, true);
  api.recorderLoop.value = false;
  api.requestMacroClose();
  assert.equal(api.macroRecorderSlot.value, null);
  h.teardown();
});

test("live step count and truncation reflect the room left by other macro slots", async () => {
  const h = harness();
  const { api } = h;
  h.props.resolver.macros.push({ mode: 0, steps: Array(8).fill({ output_mask: 2, duration_4ms: 25 }) });
  await api.openMacroRecorder(1);
  assert.equal(api.recorderStepLimit.value, 2);
  api.startMacroRecording();
  h.time(40);
  h.props.raw.buttons = 1;
  await nextTick();
  assert.equal(api.visibleSteps.value.length, 1);
  assert.equal(api.recordedSteps.value.length, 0);
  h.time(80);
  h.props.raw.buttons = 0;
  await nextTick();
  assert.equal(api.visibleSteps.value.length, 2);
  assert.equal(api.isRecording.value, false);
  assert.equal(api.recorderStatusLabel.value, capture.MACRO_CAPTURE_FULL);
  assert.equal(h.timers.size, 0);
  h.teardown();
});
