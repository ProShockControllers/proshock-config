<template>
  <header class="calibration-heading">
    <h1>{{ title }}</h1>
    <button v-if="review" type="button" class="calibration-details-toggle"
      :aria-expanded="details" aria-controls="review-details" @click="details = !details">
      Sample details <ChevronDown :size="16" aria-hidden="true" />
    </button>
  </header>
  <p v-if="error" role="alert" class="calibration-error">{{ error }}</p>
  <div v-if="review || scope === 'triggers'" class="calibration-report">
    <table v-if="scope !== 'triggers'">
      <thead><tr><th>Stick</th><th>Center X / Y</th><th>Outer range</th><th>Return stability</th></tr></thead>
      <tbody v-for="stick in sticks" :key="stick.name">
        <tr>
          <th scope="row">{{ stick.name }}</th>
          <td>{{ stick.centers }}</td><td>{{ stick.ring.covered }} / {{ ROUNDNESS_SECTOR_COUNT }}</td>
          <td :class="stick.issues.length ? 'calibration-warning' : 'calibration-ok'">{{ stick.issues.length ? "Check readings" : "Stable" }}</td>
        </tr>
        <tr v-for="issue in stick.issues" :key="issue"><td colspan="4" class="calibration-warning">{{ issue }}</td></tr>
      </tbody>
    </table>
    <table v-if="scope !== 'sticks'">
      <thead><tr><th>Trigger</th><th>Released</th><th>Fully pressed</th><th>Direction</th></tr></thead>
      <tbody v-for="(trigger, i) in data.calibration.trigger" :key="trigger.name">
        <tr>
          <th scope="row">{{ trigger.name }}</th>
          <td>{{ trigger.raw_released }}</td><td>{{ trigger.raw_pressed }}</td>
          <td :class="triggerErrors[i].length ? 'calibration-warning' : 'calibration-ok'">{{ data.calibration.direction_mask & (1 << (4 + i)) ? "Inverted" : "Normal" }}</td>
        </tr>
        <tr v-for="issue in triggerErrors[i]" :key="issue"><td colspan="4" class="calibration-warning">{{ issue }}</td></tr>
      </tbody>
    </table>
    <p v-for="issue in generalIssues" :key="issue" class="calibration-warning">{{ issue }}</p>
  </div>
  <slot v-else></slot>
  <div v-if="review && details" id="review-details" class="calibration-details">
    <table v-if="scope !== 'triggers'">
      <thead><tr><th>Axis</th><th>Lower bound</th><th>Center</th><th>Upper bound</th><th>Noise span</th>
        <template v-if="standard"><th>Return centers</th><th>Spread</th></template>
      </tr></thead>
      <tbody>
        <tr v-for="(axis, i) in data.neutral.axes" :key="axis.name">
          <th scope="row">{{ axis.name }}</th><td>{{ data.calibration.axis[i].raw_min }}</td>
          <td>{{ axis.center }}</td><td>{{ data.calibration.axis[i].raw_max }}</td>
          <td :class="{ 'calibration-warning': axis.noiseSpan > CENTER_NOISE_MAX_COUNTS }">{{ axis.noiseSpan.toFixed(1) }}</td>
          <template v-if="standard"><td>{{ axis.returnCenters.join(" / ") }}</td><td>{{ axis.returnCenterSpan.toFixed(1) }}</td></template>
        </tr>
      </tbody>
    </table>
    <table v-if="scope !== 'sticks'">
      <thead><tr><th>Trigger</th><th>Measured release</th><th>Measured press</th><th>Peak spread (ADC)</th><th>Endpoint margin</th></tr></thead>
      <tbody>
        <tr v-for="(name, i) in TRIGGERS" :key="name">
          <th scope="row">{{ name }}</th>
          <td>{{ data.triggerStatus?.baseline[i] ?? "—" }}</td>
          <td>{{ data.triggerStatus?.results?.[i]?.measuredPressed ?? "—" }}</td>
          <td>{{ data.triggerStatus?.results?.[i]?.dispersion ?? "—" }}</td>
          <td>{{ TRIGGER_ENDPOINT_MARGIN_RATIO * 100 }}%</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import { computed, ref } from "vue";
import { ChevronDown } from "@lucide/vue";
import { ROUNDNESS_SECTOR_COUNT, TRIGGERS } from "../protocol.js";
import { CENTER_NOISE_MAX_COUNTS, CENTER_RETURN_DIRECTIONS, CENTER_RETURN_SPREAD_WARNING_COUNTS, TRIGGER_ENDPOINT_MARGIN_RATIO } from "../calibration.js";
import { translate } from "../i18n.js";
import { describeRim, STICK_NAMES } from "../calibration-guide.js";
import { createCalibrationDemo } from "../calibration-demo.js";

const props = defineProps({ measurements: Object, preview: Boolean, step: String, scope: String, error: String });
const details = ref(false);
const demo = import.meta.env.MODE === "development" && props.preview ? createCalibrationDemo() : null;
const data = computed(() => demo?.summary ?? props.measurements);
const review = props.step === "validate-calibration";
const standard = computed(() => data.value.neutral?.mode === "standard");
const title = computed(() => {
  if (!review) return props.step === "complete" ? "Calibration saved" : "Calibration applied, not yet saved";
  if (props.scope === "triggers") return "Update triggers only across all slots";
  if (props.scope === "sticks") return "Update sticks only across all slots";
  return "Update sticks and triggers across all slots";
});

/** @brief Keep physical warnings present, even with routine sample details collapsed. */
const sticks = computed(() => STICK_NAMES.map((name, i) => {
  const axes = data.value.neutral.axes.slice(i * 2, i * 2 + 2);
  const range = data.value.ranges[i];
  const issues = data.value.errors.filter(error => axes.some(a => error.startsWith(a.name + ":")));
  for (const axis of axes) {
    if (axis.noiseSpan > CENTER_NOISE_MAX_COUNTS) issues.push(`${axis.name} noise spans ${axis.noiseSpan.toFixed(1)} counts`);
    if (axis.returnCenterSpan > CENTER_RETURN_SPREAD_WARNING_COUNTS) issues.push(`${axis.name} returns vary by ${axis.returnCenterSpan.toFixed(1)} counts`);
  }
  for (const w of range.warnings) issues.push(`${w.axis} center noise is ${(w.ratio * 100).toFixed(2)}% of the shorter span`);
  return { name, centers: axes.map(axis => axis.center).join(" / "), ring: describeRim(range), issues };
}));
const triggerErrors = computed(() => TRIGGERS.map(name => data.value.errors.filter(error => error.startsWith(name + ":"))));
const generalIssues = computed(() => {
  const items = data.value.errors.filter(error =>
    !(props.scope !== "triggers" && sticks.value.some(s => s.issues.includes(error)))
    && !(props.scope !== "sticks" && triggerErrors.value.some(list => list.includes(error))));
  if (props.scope !== "triggers") {
    for (const warning of data.value.neutral.warnings) {
      const stage = CENTER_RETURN_DIRECTIONS.find(direction => direction.id === warning.stage)?.label ?? "Baseline";
      items.push(`${translate(stage)} used the quietest window (noise span ${warning.noiseSpan.toFixed(1)})`);
    }
  }
  return items;
});
</script>

<style scoped>
.calibration-report { display: grid; gap: 18px; padding: 24px clamp(16px, 4vw, 64px) 30px; }
.calibration-report table { table-layout: fixed; }
.calibration-report thead th:nth-child(2) { width: 33%; }
.calibration-report td[colspan] { text-align: left; font-family: var(--font-ui); }
.calibration-report td:last-child { font-family: var(--font-ui); }
.calibration-report p { margin: 0; }
.calibration-ok { color: var(--success); }
</style>
