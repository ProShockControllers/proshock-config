<template>
  <section ref="editor" class="manual-bounds-editor calibration-panel">
    <header class="calibration-heading">
      <div class="help-label"><h1>Hardware directions and bounds</h1><HelpTip id="R07" /></div>
      <span>All slots</span>
    </header>
    <p v-if="!supported" class="calibration-warning">Update firmware to support configurable analog directions.</p>
    <div class="manual-split">
      <div>
        <div v-for="group in groups" :key="group.kind" class="manual-grid">
          <div class="manual-row manual-labels" aria-hidden="true">
            <span>{{ group.heading }}</span><span v-for="label in group.labels" :key="label">{{ label }}</span><span>Invert</span>
          </div>
          <div v-for="(record, index) in calibration[group.kind]" :key="record.name" class="manual-row">
            <strong>{{ record.name }}</strong>
            <template v-for="(field, col) in group.fields" :key="col">
              <input v-if="field" type="number" inputmode="numeric" min="0" max="4095" step="1"
                :value="fieldValue(record, field)" :disabled="disabled"
                :aria-label="`${record.name} ${group.accessible[col]}`"
                :aria-invalid="issues[record.name]?.field === field || undefined"
                :aria-describedby="issues[record.name]?.field === field ? 'issue-' + record.name : undefined"
                @input="update($event.target, group.kind, index, record.name, field)">
              <span v-else></span>
            </template>
            <label class="rc-stage-switch">
              <input type="checkbox" role="switch" :aria-label="`${record.name} invert`" :checked="inverted(group.offset + index)"
                :disabled="!supported || disabled"
                @change="$emit('direction', { channel: group.offset + index, inverted: $event.target.checked })">
              <span class="rc-switch-track" aria-hidden="true"></span>
            </label>
            <p v-if="issues[record.name]" :id="'issue-' + record.name" class="bound-issue" aria-live="polite">{{ issues[record.name].message }}</p>
          </div>
        </div>
        <p v-for="failure in remainingErrors" :key="failure" class="bound-issue" role="alert">{{ failure }}</p>
      </div>
      <aside aria-label="Draft preview">
        <div class="manual-sticks">
          <CalibrationStickDial v-for="(name, i) in STICK_NAMES" :key="name" :name="name" :position="positions[i]" position-only />
        </div>
        <div v-for="(percent, i) in pressures" :key="i" class="manual-pressure">
          <strong>{{ TRIGGERS[i] }}</strong>
          <span class="response-trigger-meter" role="progressbar" :aria-label="`${TRIGGERS[i]} draft preview`"
            aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent ?? undefined">
            <i :style="{ width: `${percent ?? 0}%` }"></i>
          </span>
          <output aria-live="off">{{ percent == null ? "—" : percent + "%" }}</output>
        </div>
      </aside>
    </div>
  </section>
</template>

<script setup>
import { computed, reactive, ref } from "vue";
import { TRIGGERS } from "../protocol.js";
import { normalizedTrigger } from "../calibration.js";
import { boundIssue, stickPosition, STICK_NAMES } from "../calibration-guide.js";
import CalibrationStickDial from "./CalibrationStickDial.vue";
import HelpTip from "./HelpTip.vue";

const props = defineProps({
  calibration: Object, raw: Object, axisInvert: Array, disabled: Boolean,
  errors: { type: Array, default: () => [] },
});
const emit = defineEmits(["update", "direction"]);
const editor = ref(null);
const edited = reactive({});
const invalidText = reactive({});
const groups = [
  { kind: "axis", offset: 0, heading: "Axis", fields: ["raw_min", "raw_center", "raw_max"],
    labels: ["Lower bound", "Center", "Upper bound"], accessible: ["Lower bound", "Center", "Upper bound"] },
  { kind: "trigger", offset: 4, heading: "Trigger", fields: ["raw_released", null, "raw_pressed"],
    labels: ["Released", "", "Fully pressed"], accessible: ["Released endpoint", "", "Pressed endpoint"] },
];
const supported = computed(() => props.calibration.calibration_version === 2);

/** @brief Keep legacy direction flags visible but read-only. */
function inverted(channel) {
  return supported.value ? !!(props.calibration.direction_mask & (1 << channel)) : !!props.axisInvert?.[channel];
}
const issues = computed(() => {
  const result = {};
  if (props.errors.length) {
    for (const { kind, offset } of groups) {
      props.calibration[kind].forEach((record, index) => {
        const issue = boundIssue(record, inverted(index + offset), edited[record.name]);
        if (issue) result[record.name] = issue;
      });
    }
  }
  return result;
});
const remainingErrors = computed(() => props.errors.filter(error =>
  !Object.keys(issues.value).some(name => error.startsWith(name + ":"))
  && !(error.startsWith("ADC endpoints") && Object.keys(issues.value).length)));
const firstIssue = computed(() => {
  const name = Object.keys(issues.value)[0];
  return name ? `Check ${name} input` : "";
});
// Editing an invalid endpoint should only suspend that stick's preview.
const positions = computed(() => STICK_NAMES.map((_, i) => {
  if (props.calibration.axis.slice(i * 2, i * 2 + 2).some(axis => issues.value[axis.name])) return null;
  return stickPosition(props.raw, props.calibration, props.axisInvert, i);
}));
const pressures = computed(() => props.calibration.trigger.map((trigger, index) => {
  const raw = props.raw?.adc?.[index + 4];
  if (!Number.isFinite(raw) || issues.value[trigger.name]) return null;
  return Math.round(normalizedTrigger(raw, trigger) * 100);
}));

/** @brief Preserve the typed value while the shared draft rejects out-of-range ADC input. */
function fieldValue(record, field) {
  return Number.isFinite(record[field]) ? record[field] : invalidText[record.name + field] ?? "";
}
/** @brief Let the existing App handler validate and store all numeric edits. */
function update(input, kind, index, name, field) {
  edited[name] = field;
  invalidText[name + field] = input.value;
  emit("update", { kind, index, field, value: input.valueAsNumber });
}
/** @brief Let the fixed footer locate the first invalid field without submitting the draft. */
function focusIssue() {
  editor.value?.querySelector('[aria-invalid="true"]')?.focus();
}
defineExpose({ firstIssue, focusIssue });
</script>

<style scoped>
.calibration-heading > span { color: var(--secondary); font-size: 14px; }
.manual-split { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); align-items: center; gap: clamp(20px,5vw,76px); padding: clamp(22px,3vw,48px) clamp(18px,4vw,64px); }
.manual-grid { display: grid; gap: 12px; }
.manual-grid + .manual-grid { margin-top: 26px; }
.manual-row { display: grid; grid-template-columns: minmax(34px, .65fr) repeat(3, minmax(0, 1.5fr)) minmax(42px, .6fr); gap: 10px clamp(8px, 1.6vw, 23px); align-items: center; }
.manual-row strong { font: 600 15px var(--font-mono); }
.manual-labels { color: var(--secondary); font-size: 13px; }
.manual-labels span:not(:first-child) { text-align: center; }
.manual-row input[type="number"] { appearance: textfield; width: 100%; min-width: 0; padding: 0 5px; text-align: center; font: 14px var(--font-mono); }
.manual-row input::-webkit-inner-spin-button { appearance: none; }
.manual-row input[aria-invalid="true"] { border-color: var(--danger); color: var(--danger); scroll-margin-block: 130px; }
.rc-stage-switch { justify-self: center; padding: 0; }
.rc-stage-switch:has(input:disabled) { opacity: .5; cursor: default; }
.bound-issue { margin: 0; grid-column: 2 / -1; color: var(--danger); font-size: 13px; line-height: 1.5; }
.manual-bounds-editor > .calibration-warning { margin: 16px 20px 0; }
aside { min-width: 0; display: grid; gap: 20px; }
.manual-sticks { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
.manual-sticks .calibration-dial { max-width: 220px; }
.manual-pressure { display: grid; grid-template-columns: 24px 1fr 48px; align-items: center; gap: 12px; font: 14px var(--font-mono); }
.manual-pressure output { color: var(--accent); text-align: right; }
.manual-pressure i { background: var(--accent); }
@media (max-width: 800px) {
  .manual-split { grid-template-columns: 1fr; padding: 18px 12px; }
  .manual-row { gap: 8px 5px; }
  .manual-labels { font-size: 12px; }
  aside { max-width: 380px; width: 100%; justify-self: center; }
}
</style>
