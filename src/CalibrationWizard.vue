<template>
  <section class="calibration-panel" aria-label="Analog calibration">
    <CalibrationCapture
      v-if="capturing" :key="step + preview" :step="step" :mode="calibrationMode"
      :preview="preview" :measurements="measurements" :error="error" @mode="$emit('mode', $event)"
    />
    <CalibrationReport
      v-else :key="guideStage(step) + preview" :step="step" :scope="scope" :preview="preview"
      :measurements="measurements" :error="error"
    >
      <slot name="retest"></slot>
    </CalibrationReport>

    <SettingsApplyFooter :state="footerState" @primary-action="$emit('primary')">
      <template #status>
        <ol class="calibration-steps" :aria-label="`Calibration progress ${progress}%`">
          <li v-for="stage in stages" :key="stage" :aria-current="stage === guideStage(step) ? 'step' : undefined">
            {{ stageLabels[stage] }}
          </li>
        </ol>
        <strong v-if="preview" class="preview-label">Step preview</strong>
        <slot name="preview"></slot>
      </template>
      <template #secondary-actions>
        <button
          v-if="canGoBack" type="button" :disabled="busy && !preview"
          @click="$emit('back')"
        >Previous step</button>
        <button type="button" :disabled="busy && !preview" @click="$emit('cancel')">{{ preview ? "Exit preview" : canReturn ? "Back" : "Cancel" }}</button>
      </template>
      <template #primary-content>
        <span>{{ footerState.label }}</span>
        <span v-if="showControllerConfirmIcons" class="controller-confirm-buttons" aria-label="Cross or Circle button">
          <img :src="crossIcon" alt="Cross button"><img :src="circleIcon" alt="Circle button">
        </span>
      </template>
    </SettingsApplyFooter>
  </section>
</template>

<script setup>
import { computed } from "vue";
import SettingsApplyFooter from "./components/SettingsApplyFooter.vue";
import CalibrationCapture from "./components/CalibrationCapture.vue";
import CalibrationReport from "./components/CalibrationReport.vue";
import { calibrationSteps } from "./calibration.js";
import { guideStage, rangeActionReady } from "./calibration-guide.js";
import crossIcon from "./assets/PlayStation_button_X.svg";
import circleIcon from "./assets/PlayStation_button_C.svg";

const props = defineProps({
  step: { type: String, required: true },
  scope: { type: String, default: "automatic" },
  busy: Boolean, offline: Boolean, preview: Boolean, error: String,
  calibrationMode: String, calibrationValid: Boolean,
  measurements: { type: Object, required: true },
});
defineEmits(["back", "cancel", "mode", "primary"]);

const stageLabels = { neutral: "Recenter", "sticks-range": "Outer range", triggers: "Triggers", "validate-calibration": "Review", save: "Save" };
const steps = computed(() => calibrationSteps(props.scope).filter(step => step !== "backup"));
const stages = computed(() => [...new Set(steps.value.map(guideStage))]);
const progress = computed(() => Math.round((stages.value.indexOf(guideStage(props.step)) + 1) * 100 / stages.value.length));
const capturing = computed(() => !["validate-calibration", "save", "complete"].includes(props.step));
const canReturn = computed(() => !props.preview && !props.measurements.centerActive && ["neutral", "trigger-start", "complete"].includes(props.step));
const canGoBack = computed(() => !canReturn.value && steps.value.indexOf(props.step) > 0
  && (props.preview || !["save", "complete"].includes(props.step)));
const showControllerConfirmIcons = computed(() => !props.preview && !props.offline
  && props.step !== "complete" && props.step !== "neutral" && !props.measurements.triggerActive);

const primaryLabel = computed(() => {
  if (props.step === "neutral") return props.measurements.centerActive ? "Sampling…" : "Start calibration";
  if (props.step === "sticks-range") return props.measurements.rangeLimit === "retry" ? "Retake outer range" : "Finish sampling";
  if (props.step === "triggers-pressed") return props.measurements.triggerActive || props.preview ? "Sampling…" : "Retry detection";
  return {
    "trigger-start": "Capture released",
    "triggers-released": "Capture released",
    "validate-calibration": "Apply",
    save: "Save",
    complete: "Saved",
  }[props.step];
});
const primaryDisabled = computed(() => {
  if (props.step === "validate-calibration") return !props.calibrationValid;
  if (props.step === "neutral") return props.measurements.centerActive;
  if (props.step === "triggers-pressed") return props.measurements.triggerActive;
  if (props.step === "sticks-range") return !rangeActionReady(props.measurements);
  return props.step === "complete";
});
// Preview actions never enter the controller transaction.
const footerState = computed(() => ({
  label: props.preview ? primaryLabel.value : props.offline ? "Connect controller" : props.busy ? "Working…" : primaryLabel.value,
  action: "calibration",
  disabled: props.preview || props.busy || props.offline || primaryDisabled.value,
  spinning: props.busy,
}));
</script>

<style scoped>
.calibration-steps { display: flex; align-items: center; gap: 10px; margin: 0; padding: 0; list-style: none; color: var(--secondary); font-size: 13px; }
.calibration-steps li { display: flex; align-items: center; min-height: 30px; position: relative; white-space: nowrap; }
.calibration-steps li + li { margin-left: clamp(10px, 1.5vw, 22px); }
.calibration-steps li + li::before { position: absolute; right: calc(100% + 5px); width: clamp(10px, 1.5vw, 22px); height: 1px; background: var(--border-strong); content: ""; }
.calibration-steps [aria-current] { color: var(--accent); font-weight: 650; box-shadow: inset 0 -2px currentColor; }
.calibration-panel :deep(.settings-footer-status) { align-items: center; }
.calibration-panel :deep(.settings-footer-inner), .calibration-steps { flex-wrap: wrap; }
.calibration-panel :deep(.settings-footer-actions) { margin-left: auto; }
.calibration-panel .preview-label { color: var(--warning); font-size: 13px; }
@media (max-width: 1120px) {
  .calibration-panel .preview-label { display: none; }
  .calibration-panel :deep(.settings-footer-inner) { gap: 10px; }
}
@media (max-width: 700px) {
  .calibration-panel :deep(.settings-footer-status) { flex-direction: row; gap: 4px 10px; }
  .calibration-steps { width: 100%; gap: 6px; font-size: 12px; }
  .calibration-steps li + li { margin-left: 4px; }
  .calibration-steps li::before { display: none; }
}
</style>
