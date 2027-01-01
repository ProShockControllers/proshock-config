<template>
  <Teleport to="body">
    <dialog
      v-if="macroRecorderSlot !== null" ref="macroDialog" class="macro-recorder-modal"
      aria-labelledby="macro-title" @cancel.prevent="requestMacroClose"
      @keydown.esc.stop.prevent="!$event.repeat && requestMacroClose()"
    >
      <header :inert="!!decision">
        <h2 id="macro-title">Macro {{ macroRecorderSlot + 1 }}</h2>
        <button v-if="recorderExisting" type="button" class="quiet clear" :disabled="busy" @click="confirmDecision('clear')">Clear slot</button>
        <span class="usage" :class="{ full: usedSteps >= MACRO_STEP_LIMIT }" :title="capacityHint">
          {{ usedSteps >= MACRO_STEP_LIMIT ? "All 10 steps used" : usedSteps + " / " + MACRO_STEP_LIMIT + " steps" }}
        </span>
        <button type="button" class="quiet close" autofocus aria-label="Close macro recorder" @click="requestMacroClose"><X :size="17" /></button>
      </header>

      <div class="editor" :inert="!!decision">
        <section class="sequence" aria-label="Macro sequence">
          <div class="transport">
            <button type="button" class="play" :disabled="isRecording || !sequenceReady"
              :title="previewLabel" :aria-label="previewLabel" @click="togglePreview">
              <Square v-if="isPlaying" :size="13" fill="currentColor" />
              <Play v-else :size="15" fill="currentColor" />
            </button>
            <div class="timeline" role="group" aria-label="Step durations">
              <button v-for="(step, index) in visibleSteps" :key="index" type="button"
                :class="{ pause: !step.output_mask, pending: step.pending }" :style="{ flexGrow: durationMs(step) }"
                :aria-label="stepLabel(index, step)" :title="stepLabel(index, step)"
                :aria-pressed="activeIndex === index" :disabled="editingLocked" @click="selectStep(index)">
                <i v-if="isPlaying && activeIndex === index" :style="{ left: previewProgress + '%' }"></i>
              </button>
            </div>
            <output aria-live="off">{{ totalTime }}</output>
          </div>
          <div class="columns">
            <span>Step</span><span>Buttons</span>
            <span>Duration <span class="unit">ms</span>
              <button type="button" class="help" :aria-label="durationHelp" :data-hint="durationHelp" @click="$event.currentTarget.focus()">?</button>
            </span>
          </div>
          <div ref="tracks" class="tracks">
            <div v-if="!visibleSteps.length" class="empty">{{ emptyHint }}</div>
            <div v-for="(step, index) in visibleSteps" :key="index"
              class="macro-recording-step" :class="{ selected: activeIndex === index }">
              <button type="button" class="step" :aria-pressed="activeIndex === index" :disabled="editingLocked"
                :aria-label="stepLabel(index, step)" @click="selectStep(index)" @keydown="onStepKey($event, index)">
                <span class="number">{{ String(index + 1).padStart(2, "0") }}</span>
                <span v-if="step.pending" class="pending">Choose buttons</span>
                <MacroStepOutput v-else :mask="step.output_mask" :limit="6" />
              </button>
              <input type="number" min="4" max="1020" step="4" :disabled="busy || (invalidDuration && !durationError(step))"
                :aria-label="'Step ' + (index + 1) + ' duration in milliseconds'"
                :aria-invalid="!!durationError(step)" :value="step.duration_input ?? step.duration_4ms * 4"
                @focus="selectStep(index)" @input="updateRecordedStepDuration(index, $event)"
                @blur="finishDuration(index)" @keydown.enter.prevent="focusStep(index)">
            </div>
          </div>
          <div class="tools" role="group" aria-label="Step actions">
            <button ref="addButton" type="button" class="quiet" aria-label="Add button step" :disabled="!canInsert" @click="insertStep('button')">
              <Plus />Button
            </button>
            <button type="button" class="quiet" aria-label="Add pause" :disabled="!canInsert" @click="insertStep('pause')">
              <Plus />Pause
            </button>
            <button type="button" class="quiet move up" aria-label="Move step up" title="Move step up"
              :disabled="editingLocked || selectedIndex <= 0" @click="moveStep(-1)"><ArrowUp /></button>
            <button type="button" class="quiet move" aria-label="Move step down" title="Move step down"
              :disabled="editingLocked || selectedIndex < 0 || selectedIndex >= recordedSteps.length - 1" @click="moveStep(1)"><ArrowDown /></button>
            <button type="button" class="quiet" aria-label="Duplicate step" :disabled="!canInsert || !activeStep || activeStep.pending" @click="insertStep('copy')">
              <Copy />Copy
            </button>
            <button type="button" class="quiet delete" aria-label="Delete step" :disabled="editingLocked || !activeStep" @click="removeStep">
              <Trash2 />Delete
            </button>
          </div>
        </section>

        <section class="inspector" aria-label="Step output">
          <div class="output">
            <strong>{{ isRecording ? "Current input" : activeStep ? "Step " + (activeIndex + 1) : "Choose buttons" }}</strong>
            <MacroStepOutput v-if="isRecording ? outputMask : activeStep && !activeStep.pending" :mask="outputMask" :limit="3" />
            <button v-if="!showInput && activeStep" type="button" class="quiet" :disabled="invalidDuration || (!outputMask && !activeStep.pending)" @click="setOutput(0)">Set to pause</button>
          </div>
          <div class="visual">
            <div class="controller-map" role="group" aria-label="Select buttons for this step">
              <MappingControllerArtwork class="mapping-controller-art" aria-hidden="true" />
              <button v-for="{ source, short, x, y } in hotspots" :key="source" type="button"
                class="controller-hotspot mapping-key-hint" :style="{ left: x + '%', top: y + '%' }"
                :class="{ active: !showInput && hasOutput(source), pressed: showInput && hasOutput(source) }"
                :disabled="editingLocked || (!activeStep && !canInsert)" :aria-pressed="hasOutput(source)"
                :aria-label="SOURCE_NAMES[source]" :data-key-hint="translate(SOURCE_NAMES[source])"
                @click="toggleOutput(source)">
                <span>{{ short }}</span>
              </button>
            </div>
          </div>
          <div class="settings">
            <div class="option" role="group" aria-label="Trigger mode">
              <span>Trigger mode</span>
              <div>
                <button v-for="mode in MACRO_MODES" :key="mode.id" type="button"
                  :aria-pressed="recorderMode === mode.id" :disabled="editingLocked" :aria-disabled="mode.id === 0 && endMode === 'hold'"
                  @click="setRecorderMode(mode.id)">{{ mode.label }}</button>
              </div>
            </div>
            <div class="option" role="group" aria-label="On finish">
              <span>On finish</span>
              <div>
                <button v-for="item in endModes" :key="item.id" type="button"
                  :aria-pressed="endMode === item.id" :disabled="editingLocked" :aria-disabled="item.id === 'hold' && recorderMode === 0"
                  @click="setEndMode(item.id)">{{ item.label }}</button>
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer v-if="decision" class="decision">
        <strong role="alert">{{ decision === "clear" ? "Clear this slot and its assignments? Later macros will move up." : "Discard changes to this macro?" }}</strong>
        <button type="button" class="danger" @click="acceptDecision">{{ decision === "clear" ? "Clear slot" : "Discard changes" }}</button>
        <button ref="keepEditingButton" type="button" class="primary" @click="keepEditingMacro">Keep editing</button>
      </footer>
      <footer v-else>
        <div class="record-controls">
          <button v-if="isRecording" type="button" class="stop-recording-button" @click="stopMacroRecording"><i></i>Stop</button>
          <button v-else type="button" class="record-button" :disabled="!connected || editingLocked || recorderStepLimit <= 0"
            @click="startMacroRecording"><i></i>{{ recordedSteps.length ? "Re-record" : "Record" }}</button>
          <label class="start">
            <select v-model="recorderStartMode" :disabled="!connected || busy" aria-label="Next recording starts">
              <option value="first-input">First press</option>
              <option value="record">Immediately</option>
            </select>
            <ChevronDown :size="15" />
          </label>
          <button type="button" class="help" :aria-label="recordHelp" :data-hint="recordHelp" @click="$event.currentTarget.focus()">?</button>
        </div>
        <div class="feedback">
          <span :role="errorMessage ? 'alert' : 'status'" :class="{ warning: showWarning }"
            :title="!busy && !errorMessage && !editNotice && recordingNotice || undefined">{{ statusText }}</span>
          <button v-if="previousTake && !busy" type="button" class="text-button" :disabled="invalidDuration" aria-label="Restore previous take"
            @click="restorePreviousTake">Undo retake</button>
        </div>
        <button ref="cancelMacroButton" type="button" @click="requestMacroClose">Cancel</button>
        <button type="button" class="primary" :disabled="busy || !recorderDirty || !sequenceReady" @click="saveMacroRecording">Update draft</button>
      </footer>
    </dialog>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { ArrowDown, ArrowUp, ChevronDown, Copy, Play, Plus, Square, Trash2, X } from "@lucide/vue";
import { translate } from "../i18n.js";
import { advanceMacroCapture, createMacroCapture, MACRO_CAPTURE_FULL } from "../macro-capture.js";
import { cloneMacroDraft, insertMacroStep, moveMacroStep, parseStepDuration, resolveMacroSteps } from "../macro-editor.js";
import { digitalMaskFromRawInput } from "../protocol.js";
import { MACRO_LIMIT, MACRO_MODES, MACRO_STEP_LIMIT, SOURCE_NAMES, validateResolver } from "../resolver-schema.js";
import MappingControllerArtwork from "./MappingControllerArtwork.vue";
import MacroStepOutput from "./MacroStepOutput.vue";

const props = defineProps({ resolver: { type: Object, required: true }, raw: Object, connected: Boolean, hotspots: Array });
const emit = defineEmits(["save", "clear"]);
defineExpose({ openMacroRecorder });

const macroDialog = ref(null);
const macroRecorderSlot = ref(null);
const tracks = ref(null);
const addButton = ref(null);
const keepEditingButton = ref(null);
const cancelMacroButton = ref(null);
const decision = ref("");
let recorderSource = null;
let recorderReturnFocus = null;
const recordedSteps = ref([]);
const selectedIndex = ref(-1);
const recorderMode = ref(0);
const recorderLoop = ref(false);
const recorderHoldLast = ref(false);
const recorderError = ref("");
const editNotice = ref("");
const endModes = [
  { id: "release", label: "Release" },
  { id: "loop", label: "Loop" },
  { id: "hold", label: "Hold last" },
];
// Older macros can have both flags. Show the firmware's effective behavior without rewriting them.
const endMode = computed(() => recorderLoop.value ? "loop" : recorderHoldLast.value ? "hold" : "release");

const recorderStartMode = ref("first-input");
const isRecording = ref(false);
const recordingWaitingForInput = ref(false);
const recordingNotice = ref("");
const captureSteps = ref([]);
const previousTake = ref(null);
let recordingTimer = null;
let macroCapture = null;
const previewIndex = ref(-1);
const previewProgress = ref(0);
let previewFrame = null;
const isPlaying = computed(() => previewIndex.value >= 0);
const showInput = computed(() => isRecording.value || isPlaying.value);
const busy = computed(() => showInput.value || !!decision.value);

const recorderExisting = computed(() => props.resolver.macros[macroRecorderSlot.value]);
const recorderStepLimit = computed(() => MACRO_STEP_LIMIT - props.resolver.macros.reduce(
  (count, macro, index) => count + (index === macroRecorderSlot.value ? 0 : macro.steps.length), 0,
));
const visibleSteps = computed(() => isRecording.value ? captureSteps.value : recordedSteps.value);
const usedSteps = computed(() => MACRO_STEP_LIMIT - recorderStepLimit.value + visibleSteps.value.length);
const capacityHint = computed(() => `All macros in this Profile share 10 steps. Remaining: ${MACRO_STEP_LIMIT - usedSteps.value}`);
const activeIndex = computed(() => isRecording.value ? visibleSteps.value.length - 1
  : isPlaying.value ? previewIndex.value : selectedIndex.value);
const activeStep = computed(() => visibleSteps.value[activeIndex.value]);
const liveOutputMask = computed(() => macroRecorderSlot.value === null ? 0 : digitalMaskFromRawInput(props.raw));
const outputMask = computed(() => isRecording.value ? liveOutputMask.value : activeStep.value?.output_mask || 0);
const hasOutput = source => Boolean(outputMask.value & (1 << source));
const resolvedSteps = computed(() => resolveMacroSteps(recordedSteps.value));
const invalidDuration = computed(() => Boolean(resolvedSteps.value.error));
const editingLocked = computed(() => busy.value || invalidDuration.value);
const canInsert = computed(() => !editingLocked.value && recordedSteps.value.length < recorderStepLimit.value);
const sequenceReady = computed(() => recordedSteps.value.length > 0 && !invalidDuration.value
  && recordedSteps.value.length <= recorderStepLimit.value && !recordedSteps.value.some(step => step.pending)
  && !(recorderMode.value === 0 && recorderHoldLast.value));
const recorderDirty = computed(() => {
  if (macroRecorderSlot.value === null) return false;
  return recorderMode.value !== recorderSource.mode || recorderLoop.value !== recorderSource.loop
    || recorderHoldLast.value !== recorderSource.hold_last || recordedSteps.value.length !== recorderSource.steps.length
    || recordedSteps.value.some((step, index) => {
      const original = recorderSource.steps[index];
      return step.pending || step.output_mask !== original.output_mask
        || Number(step.duration_input ?? step.duration_4ms * 4) !== original.duration_4ms * 4;
    });
});
const totalTime = computed(() => {
  const ms = isRecording.value ? captureSteps.value.reduce((sum, step) => sum + step.duration_4ms * 4, 0)
    : resolvedSteps.value.totalMs;
  return ms == null ? "—" : (ms / 1000).toFixed(3) + " s";
});

const durationHelp = computed(() => translate("Step durations use 4 ms increments (4–1020 ms). Other values are rounded to the nearest increment."));
const recordHelp = computed(() => translate("Recording uses live snapshots about every 50 ms and may miss short presses. The 4 ms step size is storage precision."));
const emptyHint = computed(() => {
  if (isRecording.value) return "Press a controller button to start recording";
  return props.connected ? "Click a button on the controller or start recording" : "Click a button on the controller to add the first step";
});
const errorMessage = computed(() => recorderError.value || resolvedSteps.value.error);
const previewLabel = computed(() => isPlaying.value ? "Stop preview" : "Preview once");
const showWarning = computed(() => recordingWaitingForInput.value || (!busy.value && recordingNotice.value === MACRO_CAPTURE_FULL));
const statusText = computed(() => {
  if (errorMessage.value) return errorMessage.value;
  if (isPlaying.value) return "Previewing";
  if (isRecording.value) return recordingWaitingForInput.value ? "Waiting for first press" : "Recording…";
  if (editNotice.value) return editNotice.value;
  if (recordingNotice.value === MACRO_CAPTURE_FULL) return "Recording truncated.";
  if (recordingNotice.value) return recordingNotice.value;
  return props.connected ? "" : "Offline · Manual editing";
});

/** @brief Start with an isolated copy. Only Update draft can send these changes to the Profile. */
async function openMacroRecorder(index) {
  if (macroRecorderSlot.value !== null || index < 0 || index > props.resolver.macros.length || index >= MACRO_LIMIT) return;
  recorderSource = cloneMacroDraft(props.resolver.macros[index]);
  recorderReturnFocus = document.activeElement;
  recorderLoop.value = recorderSource.loop;
  recorderHoldLast.value = recorderSource.hold_last;
  recorderMode.value = recorderSource.mode;
  recordedSteps.value = recorderSource.steps.map(step => ({ ...step }));
  selectedIndex.value = recordedSteps.value.length ? 0 : -1;
  macroRecorderSlot.value = index;
  resetFeedback();
  recordingNotice.value = "";
  await nextTick();
  macroDialog.value?.showModal();
}

/** @brief Clear obsolete validation feedback without losing a capture warning or undo. */
function resetFeedback() {
  recorderError.value = "";
  editNotice.value = "";
}

/** @brief Keep keyboard, timeline and step selection together on shorter desktop windows. */
function selectStep(index) {
  if (editingLocked.value || !recordedSteps.value[index]) return;
  selectedIndex.value = index;
  nextTick(() => tracks.value?.children[index]?.scrollIntoView({ block: "nearest" }));
}

/** @brief Keep focus on a logical row after a move, deletion or Enter in a duration field. */
function focusStep(index) {
  if (editingLocked.value) return;
  nextTick(() => {
    const target = tracks.value?.children[index]?.querySelector(".step") || addButton.value;
    target?.focus({ preventScroll: true });
  });
}

/** @brief Arrows select rows, Alt + arrows move them. Leave number inputs to the browser. */
function onStepKey(event, index) {
  if (editingLocked.value || event.ctrlKey || event.metaKey) return;
  if (!["ArrowUp", "ArrowDown", "Delete", "Backspace"].includes(event.key)) return;
  event.preventDefault();
  selectedIndex.value = index;
  if (event.key === "Delete" || event.key === "Backspace") {
    removeStep();
  } else {
    const offset = event.key === "ArrowUp" ? -1 : 1;
    if (event.altKey) moveStep(offset);
    else selectStep(index + offset);
  }
  focusStep(selectedIndex.value);
}

/** @brief Provide a full description even when the row shows only the first few icons. */
function stepLabel(index, step) {
  const chord = SOURCE_NAMES.slice(0, 18).filter((_, id) => step.output_mask & (1 << id)).join(" + ");
  const label = step.pending ? translate("Choose buttons") : chord || translate("Pause");
  return translate(`Step ${index + 1}`) + " · " + label + " · " + durationMs(step) + " ms";
}

const durationError = step => parseStepDuration(step.duration_input ?? step.duration_4ms * 4).error;
const durationMs = step => parseStepDuration(step.duration_input ?? step.duration_4ms * 4).milliseconds ?? step.duration_4ms * 4;

/** @brief Leave partial numeric input alone until the user blurs or confirms it. */
function updateRecordedStepDuration(index, event) {
  if (busy.value) return;
  recordedSteps.value[index].duration_input = event.target.value;
  resetFeedback();
}

/** @brief Reflect the exact representable value in the field and timeline on commit. */
function finishDuration(index) {
  const step = recordedSteps.value[index];
  if (step?.duration_input == null || busy.value) return;
  const parsed = parseStepDuration(step.duration_input);
  if (parsed.error) return;
  if (Number(step.duration_input) !== parsed.milliseconds) editNotice.value = `Rounded to ${parsed.milliseconds} ms`;
  step.duration_4ms = parsed.ticks;
  delete step.duration_input;
}

/** @brief Insert after the selection. A new button row is incomplete until a real output is chosen. */
function insertStep(kind) {
  if (!canInsert.value) return;
  const index = selectedIndex.value + 1;
  const source = kind === "copy" ? activeStep.value : { output_mask: 0, duration_4ms: 25, pending: kind === "button" };
  if (!source || !insertMacroStep(recordedSteps.value, index, recorderStepLimit.value, source)) return;
  resetFeedback();
  selectStep(index);
}

/** @brief Set a chord or pause while retaining the step's duration. */
function setOutput(mask) {
  if (editingLocked.value) return;
  if (!activeStep.value) insertStep("button");
  if (!activeStep.value) return;
  activeStep.value.output_mask = mask;
  delete activeStep.value.pending;
  resetFeedback();
}

/** @brief A diagonal is legal, but opposite D-pad directions are mutually exclusive. */
function toggleOutput(id) {
  let mask = outputMask.value ^ (1 << id);
  if (id >= 14 && !hasOutput(id)) mask &= ~(1 << (14 + (id - 14 + 2) % 4));
  setOutput(mask);
}

/** @brief Preserve selection when moving the active step. */
function moveStep(offset) {
  if (editingLocked.value || !activeStep.value) return;
  const index = selectedIndex.value;
  selectStep(moveMacroStep(recordedSteps.value, index, index + offset, index));
  resetFeedback();
}

/** @brief Select the next row, or the preceding row when removing the last one. */
function removeStep() {
  if (editingLocked.value || !activeStep.value) return;
  recordedSteps.value.splice(selectedIndex.value, 1);
  selectedIndex.value = Math.min(selectedIndex.value, recordedSteps.value.length - 1);
  resetFeedback();
}

/** @brief Do not weaken a held last step just to make Once available. */
function setRecorderMode(mode) {
  if (editingLocked.value || recorderMode.value === mode) return;
  resetFeedback();
  if (mode === 0 && endMode.value === "hold") {
    editNotice.value = "Release or loop before selecting Once.";
    return;
  }
  recorderMode.value = mode;
  // Once cannot encode a latent hold flag on an older loop + hold descriptor.
  if (mode === 0) recorderHoldLast.value = false;
}

/** @brief Change the two firmware flags together only for an explicit end-mode edit. */
function setEndMode(mode) {
  if (editingLocked.value) return;
  resetFeedback();
  if (mode === "hold" && recorderMode.value === 0) {
    editNotice.value = "Hold last requires While held or Toggle.";
    return;
  }
  if (mode === endMode.value) return;
  recorderLoop.value = mode === "loop";
  recorderHoldLast.value = mode === "hold";
}

/** @brief Preview exactly one pass locally using elapsed time, independent of the trigger settings. */
function togglePreview() {
  if (isPlaying.value) return stopPreview();
  if (busy.value || !sequenceReady.value) return;
  resetFeedback();
  const startedAt = performance.now();
  const durations = resolvedSteps.value.steps.map(step => step.duration_4ms * 4);
  function renderFrame() {
    let elapsed = performance.now() - startedAt;
    let index = 0;
    while (index < durations.length && elapsed >= durations[index]) elapsed -= durations[index++];
    if (index === durations.length) return stopPreview();
    previewIndex.value = index;
    previewProgress.value = elapsed / durations[index] * 100;
    previewFrame = window.requestAnimationFrame(renderFrame);
  }
  renderFrame();
}

/** @brief End the local preview, revealing the original selection without changing the draft. */
function stopPreview() {
  if (previewFrame !== null) window.cancelAnimationFrame(previewFrame);
  previewFrame = null;
  previewIndex.value = -1;
}

/** @brief Release the capture timer on stop, close, disconnect or component teardown. */
function clearRecordingTimer() {
  if (recordingTimer !== null) window.clearInterval(recordingTimer);
  recordingTimer = null;
}

/** @brief Show the in-progress hold using the same tick rounding and long-step splits as Stop. */
function updateMacroCapture(mask = liveOutputMask.value, stop = false) {
  if (!macroCapture?.active) return;
  const now = performance.now();
  advanceMacroCapture(macroCapture, mask, now, { stop });
  isRecording.value = macroCapture.active;
  recordingWaitingForInput.value = macroCapture.waiting;
  if (macroCapture.waiting) return;

  // Project a stop onto a copy. No timer tick may finalize or extend the real segment twice.
  const view = { ...macroCapture, steps: macroCapture.steps.map(step => ({ ...step })) };
  if (view.active && now > view.segmentAt) advanceMacroCapture(view, view.mask, now, { stop: true });
  const added = view.steps.length > captureSteps.value.length;
  captureSteps.value = view.steps;
  if (added) nextTick(() => tracks.value?.lastElementChild?.scrollIntoView({ block: "nearest" }));
  if (isRecording.value) return;
  clearRecordingTimer();

  // Keep prior edits if a retake never produced a press, including immediate-start recordings.
  if (recordedSteps.value.length) {
    if (!view.steps.some(step => step.output_mask)) {
      recordingNotice.value ||= "No input. Previous steps kept.";
      return;
    }
    previousTake.value = { steps: recordedSteps.value, index: selectedIndex.value, notice: recordingNotice.value };
  }
  recordedSteps.value = view.steps;
  selectedIndex.value = view.steps.length - 1;
  recordingNotice.value = macroCapture.notice;
}

/** @brief Start a fresh bounded capture without replacing the editable sequence. */
function startMacroRecording() {
  if (macroRecorderSlot.value === null || !props.connected || editingLocked.value || recorderStepLimit.value <= 0) return;
  resetFeedback();
  captureSteps.value = [];
  macroCapture = createMacroCapture({
    limit: recorderStepLimit.value,
    startMode: recorderStartMode.value,
    mask: liveOutputMask.value,
    now: performance.now(),
  });
  isRecording.value = macroCapture.active;
  recordingWaitingForInput.value = macroCapture.waiting;
  recordingTimer = window.setInterval(() => updateMacroCapture(), 20);
}

/** @brief Finalize the last known input before releasing the timer, even after a disconnect. */
function stopMacroRecording() {
  if (isRecording.value) updateMacroCapture(macroCapture.mask, true);
  clearRecordingTimer();
}

/** @brief Restore the previous sequence and selection, leaving playback option edits intact. */
function restorePreviousTake() {
  if (editingLocked.value || !previousTake.value) return;
  recordedSteps.value = previousTake.value.steps;
  recordingNotice.value = previousTake.value.notice;
  selectStep(previousTake.value.index);
  previousTake.value = null;
  resetFeedback();
}

/** @brief Keep destructive actions in the same dialog, with the safe choice focused. */
function confirmDecision(action) {
  decision.value = action;
  nextTick(() => keepEditingButton.value?.focus());
}

/** @brief Handle Escape on keydown because repeated native dialog cancel events can be non-cancelable. */
function requestMacroClose() {
  if (decision.value) return keepEditingMacro();
  if (isPlaying.value) return stopPreview();
  stopMacroRecording();
  if (recorderDirty.value) confirmDecision("discard");
  else closeMacroRecorder();
}

/** @brief Return to editing without restarting a recording. */
function keepEditingMacro() {
  decision.value = "";
  nextTick(() => cancelMacroButton.value?.focus());
}

/** @brief Remove the existing slot only after explicit confirmation. */
function acceptDecision() {
  if (decision.value === "clear" && recorderExisting.value) emit("clear", macroRecorderSlot.value);
  closeMacroRecorder();
}

/** @brief Discard local editor state and restore focus to the slot that launched it. */
function closeMacroRecorder() {
  stopPreview();
  clearRecordingTimer();
  isRecording.value = false;
  recordingWaitingForInput.value = false;
  macroCapture = null;
  macroDialog.value?.close();
  const returnFocus = recorderReturnFocus;
  nextTick(() => { if (returnFocus?.isConnected) returnFocus.focus(); });
  macroRecorderSlot.value = null;
  decision.value = "";
  previousTake.value = null;
  captureSteps.value = [];
  recordedSteps.value = [];
}

/** @brief Validate the candidate in context before emitting only the edited slot. */
function saveMacroRecording() {
  if (busy.value || macroRecorderSlot.value === null || !recordedSteps.value.length) return;
  if (resolvedSteps.value.error) {
    recorderError.value = resolvedSteps.value.error;
    return;
  }
  if (!sequenceReady.value || !recorderDirty.value) return;
  const macro = cloneMacroDraft({
    ...recorderSource,
    mode: recorderMode.value,
    loop: recorderLoop.value,
    hold_last: recorderHoldLast.value,
    steps: resolvedSteps.value.steps,
  });
  const macros = [...props.resolver.macros];
  macros[macroRecorderSlot.value] = macro;
  recorderError.value = validateResolver({ ...props.resolver, macros })[0] || "";
  if (recorderError.value) return;
  emit("save", macroRecorderSlot.value, macro);
  closeMacroRecorder();
}

watch(liveOutputMask, mask => {
  if (isRecording.value && props.connected) updateMacroCapture(mask);
});
watch(() => props.connected, connected => {
  if (!connected && isRecording.value) {
    stopMacroRecording();
    recordingNotice.value = "Controller disconnected. Steps kept.";
  }
});
onBeforeUnmount(() => {
  stopPreview();
  clearRecordingTimer();
});
</script>

<style scoped>
.macro-recorder-modal {
  --panel: var(--panel-background, #0c1219);
  --deck: var(--inset-background, #0a1016);
  --selected: var(--selected-background, #102a37);
  --pad: 18px;
  position: fixed;
  inset: 0;
  margin: auto;
  padding: 0;
  width: min(760px, calc(100vw - 48px));
  height: min(637px, calc(100dvh - 32px));
  max-width: none;
  max-height: none;
  overflow: hidden;
  color: var(--text);
  background: var(--panel);
  border: 1px solid rgba(var(--accent-rgb), .28);
  box-shadow: 0 30px 90px #0008;
  font: 14px/1.4 var(--font-ui);
  font-variant-numeric: tabular-nums;
}
.macro-recorder-modal::backdrop { background: rgba(2,5,8,.76); backdrop-filter: blur(7px); }
.macro-recorder-modal[open] { display: grid; grid-template-rows: 58px minmax(0, 1fr) auto; }
header, footer, .transport, .tools, .output, .option, .option > div, .record-controls, .feedback {
  display: flex; align-items: center; min-width: 0;
}
header { padding: 0 13px 0 20px; gap: 14px; border-bottom: 1px solid var(--border); }
h2 { color: var(--accent); font-size: 17px; font-weight: 650; }
.usage { margin-left: auto; font: 13px var(--font-mono); color: var(--secondary); }
.full, .warning { color: var(--warning); }
.quiet { min-height: 34px; background: transparent; border: 0; padding: 0 6px; font-size: 13px; color: var(--secondary); }
.close { width: 34px; padding: 0; }
.clear:hover:enabled, .delete:hover:enabled, .danger, [role="alert"]:not(strong) { color: var(--danger); }

.editor { display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.sequence { display: grid; grid-template-rows: 54px 33px minmax(0, 1fr) 49px; min-width: 0; }
.transport { padding: 0 var(--pad); gap: 14px; }
.play { width: 32px; min-height: 31px; padding: 0; color: var(--accent); }
.transport output { font: 600 13px var(--font-mono); min-width: 7ch; text-align: right; white-space: nowrap; }
.timeline { flex: 1; display: flex; align-items: center; min-width: 0; height: 28px; }
.timeline:empty::before { content: ""; width: 100%; height: 8px; background: var(--border); }
.timeline button { position: relative; flex-basis: 4px; min-height: 28px; padding: 0 1px; border: none; background: transparent; }
.timeline button::before { content: ""; width: 100%; height: 12px; background: color-mix(in srgb, var(--secondary) 43%, var(--panel)); }
.timeline .pause::before { background: repeating-linear-gradient(-58deg, var(--border-strong) 0 2px, transparent 2px 5px); }
.timeline button[aria-pressed="true"]::before { height: 16px; background: var(--accent); }
.timeline .pause[aria-pressed="true"]::before { background: repeating-linear-gradient(-58deg, var(--accent) 0 2px, transparent 2px 5px); }
.timeline button.pending::before { background: var(--warning); height: 4px; }
.timeline button:hover:enabled::before { background-color: var(--secondary); }
.timeline i { position: absolute; inset-block: 2px; width: 2px; transform: translateX(-1px); background: var(--text); }

.columns, .macro-recording-step {
  display: grid; grid-template-columns: 60px minmax(0, 1fr) 94px; align-items: center; padding: 0 var(--pad); min-width: 0;
}
.columns { color: var(--secondary); font-size: 12px; background: var(--deck); border-block: 1px solid var(--border); }
.columns > span:last-child { display: flex; justify-content: flex-end; align-items: center; gap: 5px; }
.unit { font-family: var(--font-mono); }
.tracks { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.empty { display: grid; place-items: center; padding: 20px; height: 100%; text-align: center; color: var(--secondary); }
.macro-recording-step { height: 38px; border-bottom: 1px solid var(--border); }
.macro-recording-step:last-child { border-color: transparent; }
.macro-recording-step:hover { background: rgba(var(--accent-rgb), .05); }
.macro-recording-step.selected { background: var(--selected); box-shadow: inset 2px 0 var(--accent); }
.step, .step:hover:enabled {
  display: grid; grid-column: 1 / 3; grid-template-columns: 60px minmax(0, 1fr); align-self: stretch; min-height: 0;
  gap: 0; justify-items: start; text-align: left; padding: 0; border: none; background: transparent;
}
.number { color: var(--secondary); font: 13px var(--font-mono); }
.selected .number, .step .pending { color: var(--accent); font-weight: 600; }
.macro-recording-step input {
  width: 76px; min-height: 30px; justify-self: end; padding: 0 7px; text-align: right; appearance: textfield;
  background: transparent; border-color: transparent; font: 500 14px var(--font-mono);
}
.macro-recording-step input::-webkit-inner-spin-button, .macro-recording-step input::-webkit-outer-spin-button { appearance: none; margin: 0; }
.macro-recording-step input:is(:hover, :focus), .selected input { background: var(--surface-2); border-color: var(--border-strong); }
.selected input { color: var(--accent); }
.macro-recording-step input[aria-invalid="true"] { border-color: var(--danger); color: var(--danger); }
.step:disabled, .macro-recording-step input:disabled, .timeline button:disabled, .controller-hotspot:disabled {
  opacity: 1; -webkit-text-fill-color: currentColor;
}
.tools { border-top: 1px solid var(--border); gap: 2px; padding: 0 11px; }
.tools button { gap: 5px; padding: 0 7px; }
.tools svg { width: 16px; height: 16px; stroke-width: 1.75; flex-shrink: 0; }
.tools .move { width: 32px; }
.tools .up { margin-left: auto; }

.inspector { min-width: 0; display: flex; flex-direction: column; background: var(--deck); border-left: 1px solid var(--border); padding: 0 var(--pad) 14px; }
.output { flex: none; height: 54px; gap: 10px; }
.output strong { font-weight: 620; }
.output button { margin-left: auto; padding: 0 5px; }
.visual { flex: 1; min-height: 0; display: grid; place-items: center; padding-bottom: 12px; container-type: size; }
.controller-map { width: min(100%, 150cqh); isolation: isolate; user-select: none; }
.controller-map :deep(.mapping-artwork) { grid-template-columns: minmax(0, 1fr); }
.settings { display: grid; gap: 10px; margin-top: auto; border-top: 1px solid var(--border); padding-top: 13px; }
.option { gap: 8px; font-size: 13px; color: var(--secondary); }
.option > span { width: 58px; }
.option:lang(en) > span { width: 87px; }
.option > div { flex: 1; border: 1px solid var(--border); background: var(--panel); }
.option button { flex: 1 1 0; min-height: 33px; background: transparent; color: inherit; border: 0; border-radius: 0; padding: 0 3px; white-space: nowrap; }
.option button + button { border-left: 1px solid var(--border); }
.option button[aria-pressed="true"] { background: var(--selected); color: var(--accent); font-weight: 620; box-shadow: inset 0 -2px var(--accent); }
.option button[aria-disabled="true"] { opacity: .55; cursor: not-allowed; }

footer { gap: 10px; min-height: 61px; padding: 9px 16px; border-top: 1px solid var(--border); }
footer > button, .record-controls > button:not(.help) { padding: 0 14px; min-height: 35px; flex: none; font-size: 14px; }
footer button.primary { padding: 0 17px; font-weight: 650; }
footer button.primary:disabled { opacity: 1; background: var(--selected); color: var(--secondary); border-color: transparent; }
.decision strong { margin-right: auto; font-weight: 550; }
.record-controls { flex: none; gap: 9px; }
.record-controls i { width: 8px; height: 8px; border-radius: 50%; background: var(--danger); }
.stop-recording-button i { width: 10px; height: 10px; border-radius: 1px; }
.start { position: relative; }
.start select { appearance: none; min-height: 34px; background: transparent; border: 0; padding: 0 26px 0 7px; color: var(--secondary); }
.start select:hover:enabled { background: var(--surface-hover); }
.start option { background: var(--surface-2); color: var(--text); }
.start svg { position: absolute; top: 50%; right: 6px; transform: translateY(-50%); pointer-events: none; }
.feedback { flex: 1; gap: 4px 10px; color: var(--secondary); font-size: 13px; }
.feedback button { flex: none; white-space: nowrap; }
.help {
  position: relative; width: 16px; min-height: 16px; padding: 0; line-height: 1; background: transparent;
  border: 1px solid var(--border-strong); border-radius: 50%; color: var(--secondary); font-size: 11px;
}
.help:is(:hover, :focus)::after {
  position: absolute; z-index: 5; content: attr(data-hint); bottom: calc(100% + 8px); right: -16px; width: 238px;
  padding: 9px 12px; background: var(--surface-1); border: 1px solid var(--border-strong); border-radius: 5px;
  box-shadow: 0 4px 16px #0003; color: var(--text); font: 12px/1.5 var(--font-ui); text-align: left; pointer-events: none;
}
.record-controls .help::after { right: auto; left: -120px; }
</style>
