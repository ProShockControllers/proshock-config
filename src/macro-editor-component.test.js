import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { computed, effectScope, nextTick, reactive, ref, watch } from "vue";
import * as schema from "./resolver-schema.js";
import * as editor from "./macro-editor.js";
import * as capture from "./macro-capture.js";
import { digitalMaskFromRawInput } from "./protocol.js";

// Exercise the real setup script with Vue reactivity; browser QA covers its template/layout.
const source = fs.readFileSync(new URL("./components/MacroEditorDialog.vue", import.meta.url), "utf8")
  .split("<script setup>")[1].split("</script>")[0].replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, "");

/** @brief Run actual component handlers with deterministic time and no USB side effects. */
function harness(connected = true) {
  const props = reactive({ connected, resolver: schema.createDefaultResolver(), raw: { buttons: 0, dpad_hat: 8 } });
  let now = 0;
  const timers = new Map();
  const frames = new Map();
  let timerId = 0;
  let teardown;
  const context = vm.createContext({
    ...schema, ...editor, ...capture, digitalMaskFromRawInput, translate: text => text,
    computed, ref, watch, nextTick, onBeforeUnmount: (fn) => { teardown = fn; },
    defineProps: () => props,
    defineExpose: () => {},
    defineEmits: () => (name, index, value) => {
      if (name === "save") props.resolver.macros[index] = value;
      if (name === "clear") editor.removeMacroSlot(props.resolver, index);
    },
    document: { activeElement: null },
    performance: { now: () => now },
    window: {
      setInterval: (fn) => { timers.set(++timerId, fn); return timerId; },
      clearInterval: (id) => timers.delete(id),
      requestAnimationFrame: (fn) => { frames.set(++timerId, fn); return timerId; },
      cancelAnimationFrame: (id) => frames.delete(id),
    },
  });
  const scope = effectScope();
  const api = scope.run(() => vm.runInContext(source + `\n({ openMacroRecorder, closeMacroRecorder, startMacroRecording, stopMacroRecording,
    saveMacroRecording, updateRecordedStepDuration, recorderMode, recorderLoop, recorderHoldLast,
    recordedSteps, recorderError, recordingNotice, isRecording, recorderStartMode, visibleSteps,
    requestMacroClose, keepEditingMacro, restorePreviousTake, decision, macroRecorderSlot,
    statusText, recorderDirty, previousTake, recorderStepLimit, activeIndex, outputMask, usedSteps, sequenceReady,
    insertStep, selectStep, moveStep, removeStep, finishDuration, setOutput, toggleOutput, togglePreview, isPlaying,
    setRecorderMode, setEndMode, endMode, totalTime, confirmDecision, acceptDecision })`, context));
  return {
    api, props, timers, frames,
    teardown: () => { teardown(); scope.stop(); },
    time: (value) => { now = value; },
    tick: () => [...timers.values()].forEach((fn) => fn()),
    frame(value) {
      now = value;
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach(fn => fn(now));
    },
  };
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
  h.api.recorderStartMode.value = "record";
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
  h.props.raw.buttons = 1;
  h.api.startMacroRecording();
  h.time(20000);
  h.tick();
  assert.equal(h.api.recordedSteps.value.length, 10);
  assert.equal(h.api.isRecording.value, false);
  assert.equal(h.timers.size, 0);
  assert.match(h.api.recordingNotice.value, /truncated/);
  assert.equal(h.api.recordingNotice.value, capture.MACRO_CAPTURE_FULL);
  assert.match(h.api.statusText.value, /truncated/);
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
    if (mode === "first-input") assert.match(api.statusText.value, /waiting/i);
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
  assert.equal(api.isRecording.value, false);
  assert.ok(api.previousTake.value);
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
  assert.equal(api.decision.value, "discard");
  assert.equal(api.macroRecorderSlot.value, 0);
  api.requestMacroClose();
  assert.equal(api.decision.value, "");
  assert.equal(api.recordedSteps.value[0].duration_4ms, 25);
  api.requestMacroClose();
  api.keepEditingMacro();
  assert.equal(api.decision.value, "");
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
  api.recorderStartMode.value = "record";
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
  assert.equal(api.recordingNotice.value, capture.MACRO_CAPTURE_FULL);
  assert.match(api.statusText.value, /truncated/);
  assert.equal(h.timers.size, 0);
  h.teardown();
});

test("a pending row cannot become an unintended pause or leak UI fields into a Profile", async () => {
  const h = harness(false);
  const { api } = h;
  await api.openMacroRecorder(0);
  api.insertStep("button");
  assert.equal(api.sequenceReady.value, false);
  api.togglePreview();
  api.saveMacroRecording();
  assert.equal(h.frames.size, 0);
  assert.equal(h.props.resolver.macros.length, 0);
  for (const id of [0, 4, 14, 16, 15, 17]) api.toggleOutput(id);
  const expected = 1 | (1 << 4) | (1 << 16) | (1 << 17);
  assert.equal(api.outputMask.value, expected);
  api.updateRecordedStepDuration(0, { target: { value: "1021" } });
  api.finishDuration(0);
  assert.equal(api.sequenceReady.value, false);
  api.updateRecordedStepDuration(0, { target: { value: "110" } });
  api.finishDuration(0);
  assert.equal(api.recordedSteps.value[0].duration_4ms, 28);
  assert.match(api.statusText.value, /112 ms/);
  api.insertStep("button");
  api.setOutput(0);
  assert.equal(api.sequenceReady.value, true);
  api.saveMacroRecording();
  assert.deepEqual(JSON.parse(JSON.stringify(h.props.resolver.macros[0].steps)), [
    { output_mask: expected, duration_4ms: 28 }, { output_mask: 0, duration_4ms: 25 },
  ]);
  h.teardown();
});

test("the common toolbar follows selection and counts steps shared with other macros", async () => {
  const h = harness(false);
  const { api } = h;
  h.props.resolver.macros.push(editor.cloneMacroDraft({ steps: Array(7).fill({ output_mask: 1, duration_4ms: 5 }) }));
  await api.openMacroRecorder(1);
  api.toggleOutput(2);
  api.insertStep("pause");
  api.selectStep(0);
  api.insertStep("copy");
  api.toggleOutput(4);
  assert.equal(api.activeIndex.value, 1);
  assert.equal(api.usedSteps.value, 10);
  api.insertStep("button");
  assert.equal(api.recordedSteps.value.length, 3);
  api.moveStep(1);
  assert.equal(api.activeIndex.value, 2);
  assert.equal(api.outputMask.value, 20);
  api.removeStep();
  assert.equal(api.activeIndex.value, 1);
  assert.equal(api.outputMask.value, 0);
  api.removeStep();
  assert.equal(api.outputMask.value, 4);
  api.removeStep();
  assert.equal(api.activeIndex.value, -1);
  assert.equal(api.usedSteps.value, 7);
  assert.equal(api.recorderDirty.value, false);
  assert.equal(h.props.resolver.macros[0].steps.length, 7);
  h.teardown();
});

test("the two playback selectors preserve legacy loop priority and guard both paths to Once + hold", async () => {
  const h = harness(false);
  const { api } = h;
  h.props.resolver.macros.push({ mode: 2, loop: true, hold_last: true, steps: [{ output_mask: 1, duration_4ms: 10 }] });
  await api.openMacroRecorder(0);
  assert.equal(api.endMode.value, "loop");
  api.setEndMode("loop");
  assert.equal(api.recorderDirty.value, false);
  api.setEndMode("hold");
  assert.equal(api.recorderLoop.value, false);
  api.setRecorderMode(0);
  assert.equal(api.recorderMode.value, 2);
  api.setEndMode("release");
  api.setRecorderMode(0);
  api.setEndMode("hold");
  assert.equal(api.endMode.value, "release");
  api.setEndMode("loop");
  api.saveMacroRecording();
  assert.equal(h.props.resolver.macros[0].loop, true);
  assert.equal(h.props.resolver.macros[0].hold_last, false);
  assert.deepEqual(schema.validateResolver(h.props.resolver), []);
  h.teardown();
});

test("local preview follows elapsed ticks for one pass, restores selection, and leaves no animation behind", async () => {
  const h = harness();
  const { api } = h;
  await api.openMacroRecorder(0);
  api.toggleOutput(4);
  api.toggleOutput(0);
  api.insertStep("pause");
  api.insertStep("button");
  api.toggleOutput(5);
  api.setEndMode("loop");
  assert.equal(api.totalTime.value, "0.300 s");
  api.selectStep(1);
  api.togglePreview();
  api.startMacroRecording();
  api.toggleOutput(3);
  assert.equal(h.timers.size, 0);
  assert.equal(api.outputMask.value, 17);
  h.frame(100);
  assert.equal(api.outputMask.value, 0);
  h.frame(294);
  assert.equal(api.outputMask.value, 32);
  h.frame(301);
  assert.equal(api.activeIndex.value, 1);
  assert.equal(api.isPlaying.value, false);
  assert.equal(h.frames.size, 0);
  assert.equal(h.props.resolver.macros.length, 0);
  api.togglePreview();
  api.requestMacroClose();
  assert.equal(h.frames.size, 0);
  assert.equal(api.decision.value, "");
  api.requestMacroClose();
  assert.equal(api.decision.value, "discard");
  api.keepEditingMacro();
  api.togglePreview();
  h.teardown();
  assert.equal(h.frames.size, 0);
});

test("recording previews an open hold across tick boundaries without appending it twice", async () => {
  const h = harness();
  const { api } = h;
  await api.openMacroRecorder(0);
  api.startMacroRecording();
  h.time(1500);
  h.tick();
  assert.equal(api.visibleSteps.value.length, 0);
  h.props.raw.dpad_hat = 1;
  await nextTick();
  for (const t of [1550, 2240, 2552]) {
    h.time(t);
    h.tick();
  }
  assert.equal(api.outputMask.value, (1 << 14) | (1 << 15));
  assert.deepEqual(Array.from(api.visibleSteps.value, s => s.duration_4ms), [255, 8]);
  assert.equal(api.recordedSteps.value.length, 0);
  h.time(2560);
  h.props.raw.dpad_hat = 8;
  await nextTick();
  h.time(2620);
  api.stopMacroRecording();
  assert.deepEqual(Array.from(api.recordedSteps.value, s => s.duration_4ms), [255, 10, 15]);
  assert.equal(api.totalTime.value, "1.120 s");
  h.teardown();
});

test("clearing a slot requires its own decision and repairs mappings only after confirmation", async () => {
  const h = harness(false);
  const { api, props } = h;
  props.resolver.macros.push(editor.cloneMacroDraft({ steps: [{ output_mask: 4, duration_4ms: 25 }] }));
  props.resolver.base_mapping[0] = schema.ACTION.MACRO_FIRST;
  await api.openMacroRecorder(0);
  api.confirmDecision("clear");
  api.requestMacroClose();
  assert.equal(api.decision.value, "");
  assert.equal(props.resolver.macros.length, 1);
  api.confirmDecision("clear");
  api.acceptDecision();
  assert.equal(props.resolver.macros.length, 0);
  assert.equal(props.resolver.base_mapping[0], schema.ACTION.NONE);
  assert.equal(api.macroRecorderSlot.value, null);
  h.teardown();
});
