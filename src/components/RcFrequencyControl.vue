<template>
  <div class="rc-control-row">
    <span class="rc-coefficient" tabindex="0">
      <span class="help-label"><strong>{{ label }}</strong><HelpTip v-if="helpId" :id="helpId" /></span>
      <small>α {{ normalizedAlpha }}</small>
    </span>
    <input
      type="range"
      :aria-label="label"
      :min="boundedMinimum"
      :max="boundedMaximum"
      step="1"
      :disabled="disabled"
      :value="roundedHz"
      :aria-valuetext="`${roundedHz} Hz`"
      :style="{ '--fill': `${fill}%` }"
      @input="$emit('update', Number($event.target.value))"
    >
    <input
      class="rc-number-input"
      type="number"
      :aria-label="`${label} exact value`"
      :min="boundedMinimum"
      :max="boundedMaximum"
      step="1"
      :disabled="disabled"
      :value="roundedHz"
      @change="commit($event.target)"
    >
    <span>Hz</span>
  </div>
</template>

<script setup>
import { computed } from "vue";
import HelpTip from "./HelpTip.vue";
import {
  RC_MAX_CUTOFF_HZ,
  RC_MIN_CUTOFF_HZ,
  alphaQ15ToCutoffHz,
} from "../rc-filter.js";

const props = defineProps({
  label: { type: String, required: true },
  helpId: { type: String, default: "" },
  disabled: { type: Boolean, default: false },
  alphaQ15: { type: Number, required: true },
  minimumHz: { type: Number, default: RC_MIN_CUTOFF_HZ },
  maximumHz: { type: Number, default: RC_MAX_CUTOFF_HZ },
});
const emit = defineEmits(["update"]);

const boundedMinimum = computed(() => Math.max(RC_MIN_CUTOFF_HZ, Math.round(props.minimumHz)));
const boundedMaximum = computed(() => Math.min(RC_MAX_CUTOFF_HZ, Math.round(props.maximumHz)));
const roundedHz = computed(() => Math.max(
  boundedMinimum.value,
  Math.min(boundedMaximum.value, Math.round(alphaQ15ToCutoffHz(props.alphaQ15))),
));
const normalizedAlpha = computed(() => (props.alphaQ15 / 32768).toFixed(5));
const fill = computed(() => 100 * (roundedHz.value - boundedMinimum.value)
  / Math.max(1, boundedMaximum.value - boundedMinimum.value));

/** @brief Revert empty input and commit only a valid, whole frequency. */
function commit(input) {
  const hz = Number.isFinite(input.valueAsNumber)
    ? Math.min(boundedMaximum.value, Math.max(boundedMinimum.value, Math.round(input.valueAsNumber)))
    : roundedHz.value;
  input.value = hz;
  if (hz !== roundedHz.value) emit("update", hz);
}
</script>
