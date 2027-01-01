<template>
  <div class="page calibration-page">
    <CalibrationWizard
      :step="displayedStep" :scope="scope" :preview="previewActive"
      :busy="busy" :offline="offline" :error="previewActive ? '' : error"
      :calibration-mode="previewActive ? previewCalibrationMode : calibrationMode"
      :measurements="measurements" :calibration-valid="calibrationValid"
      @mode="handleMode" @primary="handlePrimary" @back="handleBack" @cancel="handleCancel"
    >
      <template v-if="developmentPreview" #preview>
        <select class="calibration-preview-step" aria-label="Preview calibration step" :value="previewStep" @change="choosePreviewStep($event.target.value)">
          <option value="">Preview step</option>
          <option v-for="item in previewSteps" :key="item.id" :value="item.id">{{ item.label }}</option>
        </select>
      </template>
      <template #retest>
        <section class="calibration-retest">
          <StickRoundnessPreview v-if="retestValues" :key="snapshot.runtime_generation" :stick-values="retestValues" compact />
          <StickRoundnessPreview v-else :stick-values="[]" :live-available="false" position-only />
        </section>
      </template>
    </CalibrationWizard>
  </div>
</template>

<script setup>
import { computed, ref } from "vue";
import { calibrationSteps } from "../calibration.js";
import CalibrationWizard from "../CalibrationWizard.vue";
import StickRoundnessPreview from "../components/StickRoundnessPreview.vue";
import { Q15_ONE } from "../protocol.js";

const props = defineProps({
  scope: { type: String, default: "automatic" },
  step: String, busy: Boolean, offline: Boolean, error: String,
  calibrationMode: String, developmentPreview: Boolean,
  calibrationValid: Boolean, measurements: Object, snapshot: Object,
});
const emit = defineEmits(["primary", "back", "cancel", "mode"]);
const previewStep = ref("");
const previewCalibrationMode = ref("quick");
const previewSteps = computed(() => [
  { id: "trigger-start", label: "Trigger calibration" },
  { id: "neutral", label: "Stick center calibration" },
  { id: "sticks-range", label: "Both stick ranges and roundness" },
  { id: "triggers-released", label: "Trigger released points" },
  { id: "triggers-pressed", label: "Trigger press/release cycles" },
  { id: "validate-calibration", label: "Review and apply calibration" },
  { id: "save", label: "Save calibration" },
  { id: "complete", label: "Calibration complete" },
].filter(item => calibrationSteps(props.scope).includes(item.id)));
const previewActive = computed(() => props.developmentPreview && previewStep.value !== "");
const displayedStep = computed(() => previewActive.value ? previewStep.value : props.step);
// Reuse the application's processed snapshots only after Apply has been verified.
const retestValues = computed(() => {
  if (previewActive.value || props.offline || props.scope === "triggers"
      || !["save", "complete"].includes(props.step) || !props.snapshot?.adc_running) return null;
  const output = props.snapshot.output_stick_q15;
  return output?.length === 4 ? output.map(value => value / Q15_ONE) : null;
});
/** @brief Select a debug-only view without changing the live calibration transaction. */
function choosePreviewStep(value) {
  if (!props.developmentPreview || (value !== "" && !previewSteps.value.some(item => item.id === value))) return;
  previewStep.value = value;
}
/** @brief Keep mode changes local while previewing a calibration stage. */
function handleMode(value) {
  if (previewActive.value) previewCalibrationMode.value = value;
  else emit("mode", value);
}
/** @brief Forward real workflow actions only when showing the live stage. */
function handlePrimary() {
  if (!previewActive.value) emit("primary");
}
/** @brief Navigate the debug view or forward the real Back action. */
function handleBack() {
  if (!previewActive.value) { emit("back"); return; }
  const index = previewSteps.value.findIndex(item => item.id === previewStep.value);
  if (index > 0) previewStep.value = previewSteps.value[index - 1].id;
}
/** @brief Exit the debug view while retaining the live calibration state. */
function handleCancel() {
  if (previewActive.value) previewStep.value = "";
  else emit("cancel");
}
</script>

<style scoped>
.calibration-retest { max-width: 680px; margin: 0 auto; padding: 22px; }
.calibration-retest :deep(.roundness-preview) { margin-top: 0; }
.calibration-retest :deep(.roundness-stick) { border: 0; background: none; }
.calibration-retest :deep(.roundness-stick > header) { order: 1; justify-content: center; }
.calibration-retest :deep(.roundness-stick > dl) { order: 2; }
.calibration-retest :deep(.roundness-stick svg) { width: min(100%, 212px); }
.calibration-retest :deep(.roundness-stick > header strong) { font-size: 15px; }
.calibration-retest :deep(.roundness-stick :is(dt, dd, span)),
.calibration-retest :deep(.roundness-toolbar :is(small, button)) { font-size: 13px; }
.calibration-preview-step { max-width: min(220px, 42vw); min-height: 32px; font-size: 13px; text-overflow: ellipsis; }
</style>
