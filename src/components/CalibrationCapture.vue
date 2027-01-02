<template>
  <div class="calibration-capture" :data-action="prompt">
    <header class="calibration-heading">
      <h1 aria-live="polite" aria-atomic="true">{{ instruction }}</h1>
      <div v-if="centering && !data.centerActive" role="group" class="center-choice" aria-label="Center calibration mode">
        <button v-for="option in ['quick','standard']" :key="option" type="button"
          :aria-pressed="mode === option" @click="$emit('mode', option)">{{ option === "quick" ? "Quick" : "Standard" }}</button>
      </div>
      <div v-else class="capture-info">
        <span v-if="counter" class="capture-count">{{ counter }}</span>
        <button v-if="rim || step === 'triggers-pressed'" type="button" class="calibration-details-toggle"
          :aria-expanded="details" aria-controls="capture-samples" @click="details = !details">
          Sample details <ChevronDown :size="16" aria-hidden="true" />
        </button>
      </div>
    </header>
    <p v-if="error" role="alert" class="calibration-error">{{ error }}</p>
    <div class="capture-scene">
      <div v-for="(name, i) in STICK_NAMES" :key="name" class="capture-side">
        <CalibrationTriggerCue v-if="trigger" :name="TRIGGERS[i]" :cue="cues[i]"
          :adc="data.raw?.adc?.[i + 4]" :inverted="!!(data.calibration.direction_mask & (1 << (i + 4)))"
          :travel="data.travel?.[i] ?? releaseTravel" :paused="paused" />
        <CalibrationStickDial v-else :name="name" :position="positions[i]" :ring="rim ? rings[i] : null"
          :angle="targets[i]" :returning="centering && center.action === 'return'" :samples="centerSamples"
          :show-gaps="rim && (rings[i].target != null || !!data.rangeLimit) && !rings[i].full" :stopped="stopped" />
      </div>
      <div class="capture-controller">
        <CalibrationController :guides="guides" :seconds="motionTime" :reduced="reduced && paused" />
        <button v-if="canAnimate" type="button" class="demo-button" @click="toggleMotion">
          <component :is="replay ? RotateCcw : paused ? Play : Pause" :size="14" aria-hidden="true" />
          {{ replay ? "Replay demo" : paused ? "Play demo" : "Pause demo" }}
        </button>
      </div>
    </div>
    <div v-if="details" id="capture-samples" class="calibration-details">
      <template v-if="rim">
        <p>Each direction needs {{ SECTOR_MIN_SAMPLES }} samples</p>
        <div class="sector-data">
          <table v-for="offset in [0, ROUNDNESS_SECTOR_COUNT / 2]" :key="offset">
            <thead><tr><th>Direction</th><th>Left stick</th><th>Right stick</th></tr></thead>
            <tbody>
              <tr v-for="n in ROUNDNESS_SECTOR_COUNT / 2" :key="n">
                <th scope="row">{{ (offset + n - 1) * SECTOR_DEGREES }}°</th>
                <td v-for="(ring, i) in rings" :key="i" :class="{ 'calibration-warning': ring.counts[offset + n - 1] < SECTOR_MIN_SAMPLES }">
                  {{ ring.counts[offset + n - 1] }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <table v-else>
        <thead><tr><th>Trigger</th><th>Release baseline</th><th>Recorded peaks</th></tr></thead>
        <tbody>
          <tr v-for="(name, i) in TRIGGERS" :key="name">
            <th scope="row">{{ name }}</th><td>{{ data.triggerStatus?.baseline[i] ?? "—" }}</td>
            <td>{{ triggerMedians(data.triggerWindows, i).join(" / ") || "—" }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { ChevronDown, Pause, Play, RotateCcw } from "@lucide/vue";
import CalibrationController from "./CalibrationController.vue";
import CalibrationStickDial from "./CalibrationStickDial.vue";
import CalibrationTriggerCue from "./CalibrationTriggerCue.vue";
import { translate } from "../i18n.js";
import { CENTER_RETURN_DIRECTIONS, CENTER_RETURN_SAMPLE_COUNT, CENTER_SAMPLE_COUNT, SECTOR_MIN_SAMPLES } from "../calibration.js";
import { ROUNDNESS_SECTOR_COUNT, TRIGGERS } from "../protocol.js";
import { centerGuide, describeRim, rimDirectionLabel, SECTOR_DEGREES, STICK_NAMES, stickPosition, triggerMedians } from "../calibration-guide.js";
import { createCalibrationDemo } from "../calibration-demo.js";

const props = defineProps({ step: String, mode: String, measurements: Object, preview: Boolean, error: String });
defineEmits(["mode"]);
const centering = props.step === "neutral";
const rim = props.step === "sticks-range";
const trigger = props.step.startsWith("trigger");
const details = ref(false);
const seconds = ref(0);
const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
const reduced = ref(prefersReduced.matches);
const paused = ref(reduced.value);
const replay = ref(false);
const demo = import.meta.env.MODE === "development" && props.preview ? createCalibrationDemo() : null;
const data = computed(() => demo ? demo.at(props.step, seconds.value) : props.measurements);
const rings = computed(() => data.value.ranges.map(describeRim));
const fullyCovered = computed(() => rim && rings.value.every(ring => ring.full));
const stopped = computed(() => rim && (!!data.value.rangeLimit || (fullyCovered.value && !props.error)));
const positions = computed(() => STICK_NAMES.map((_, i) => stickPosition(
  data.value.raw, data.value.calibration, data.value.axisInvert, i, rim ? data.value.neutral : null,
)));
const center = computed(() => centerGuide(props.mode, data.value.centerActive, data.value.centerStatus,
  !data.value.centerActive && props.mode === "standard" ? seconds.value : 0));
const centerSamples = computed(() => centering && data.value.centerActive ? data.value.centerStatus.readySamples : 0);
const motionTime = computed(() => centering && !data.value.centerActive && props.mode === "standard" ? seconds.value % 1.65 : seconds.value);
const releaseTravel = computed(() => trigger && props.step !== "triggers-pressed"
  ? (1 - Math.min(1, Math.max(0, (seconds.value - .16) / .84))) ** 3 : undefined);

// Both triggers crossing the noise floor starts the recorder. Let the squeeze illustration
// finish before cueing release, without delaying or changing a single recorded sample.
const lift = ref(false);
watch(() => data.value.triggerStatus?.pressed, (pressed, _, onCleanup) => {
  lift.value = false;
  if (!pressed || demo) return;
  const timeout = window.setTimeout(() => { lift.value = true; }, 520);
  onCleanup(() => window.clearTimeout(timeout));
}, { immediate: true });
const cues = computed(() => {
  if (data.value.releaseCount != null) return ["rest", "rest"];
  if (props.step !== "triggers-pressed") return ["release", "release"];
  const status = data.value.triggerStatus;
  if (!status || !data.value.triggerActive) return ["idle", "idle"];
  if (!demo && status.pressed && !lift.value && !status.sides.includes("rest")) return ["press", "press"];
  return status.sides;
});
const prompt = computed(() => trigger ? cues.value.find(cue => cue === "press" || cue === "release") : null);
const counter = computed(() => {
  const current = data.value;
  if (centering && current.centerActive) return props.mode === "quick"
    ? `${centerSamples.value} / ${CENTER_RETURN_SAMPLE_COUNT}`
    : `${current.centerStatus.completed} / ${CENTER_RETURN_DIRECTIONS.length}`;
  if (current.releaseCount != null) return `${current.releaseCount} / ${CENTER_SAMPLE_COUNT}`;
  if (props.step === "triggers-pressed") return `${current.triggerWindows.length} / 5 cycles`;
  return "";
});

/** @brief Name the next movement from the current capture, never from a simulated deadline. */
const instruction = computed(() => {
  if (centering) {
    const { action, direction } = center.value;
    if (action === "center") return "Release both sticks";
    if (data.value.centerStatus?.phase === "baseline") return "Release both sticks and keep them still";
    if (action === "still") return "Keep both sticks still";
    if (action === "return") return "Let both sticks spring back to center";
    return `Push both sticks to the ${translate(direction.label).toLowerCase()} corner`;
  }
  if (rim) {
    if (data.value.rangeLimit === "retry") return "Sampling stopped at the limit. Retake the outer range. Your center measurement is kept.";
    if (fullyCovered.value) return props.error ? "Slowly rotate both sticks along the outer edge" : "All outer directions sampled";
    const pending = rings.value.findIndex(ring => !ring.full);
    if (rings.value.some(ring => ring.full)) {
      const side = translate(STICK_NAMES[pending]).toLowerCase();
      const { target } = rings.value[pending];
      return target == null ? `Rotate the ${side} around the edge` : `Sweep the ${side} along the ${translate(rimDirectionLabel(target)).toLowerCase()} edge`;
    }
    return rings.value.some(ring => ring.target != null) ? "Sweep through the gaps marked on each ring" : "Slowly rotate both sticks along the outer edge";
  }
  if (data.value.releaseCount != null) return "Keep both triggers released";
  if (props.step === "triggers-pressed" && !data.value.triggerActive) return "Retry trigger detection";
  if (cues.value[0] === "hold") return "Hold L2 and press R2 fully";
  if (cues.value[1] === "hold") return "Hold R2 and press L2 fully";
  if (cues.value[0] === "rest") return "Release R2 completely";
  if (cues.value[1] === "rest") return "Release L2 completely";
  return prompt.value === "release" ? "Release L2 and R2 completely" : "Press L2 and R2 fully together";
});
const guides = computed(() => {
  if (trigger) return [];
  if (rim) return rings.value.map(ring => {
    if (stopped.value || (ring.full && !fullyCovered.value)) return { action: "idle" };
    return ring.target == null ? { action: "spin" } : { action: "gap", angle: ring.target * SECTOR_DEGREES };
  });
  const { action, direction } = center.value;
  return STICK_NAMES.map((_, i) => ({
    action, angle: direction ? Math.atan2(direction.ySign, direction.xSign) * 180 / Math.PI : i ? -45 : -135,
  }));
});
const targets = computed(() => guides.value.map(guide => ["push", "return", "gap"].includes(guide.action) ? guide.angle : null));
const canAnimate = computed(() => trigger ? !!prompt.value : !stopped.value && (!centering || center.value.action !== "still"));
const once = computed(() => (centering && (props.mode === "quick" || data.value.centerActive))
  || (trigger && props.step !== "triggers-pressed"));

let raf = 0, last = 0;
/** @brief Resume only the illustration. Real sampling and the live ADC never pause. */
function toggleMotion() {
  if (replay.value) {
    seconds.value = 0;
    replay.value = false;
  }
  paused.value = !paused.value;
}
/** @brief Drive motion inside this view, independently of WebHID polling. */
function animate(now) {
  if (last) seconds.value += Math.min(.1, (now - last) / 1000);
  last = now;
  if (once.value && seconds.value >= 1.15) {
    paused.value = true;
    replay.value = true;
    return;
  }
  raf = requestAnimationFrame(animate);
}
function updateMotionPreference() {
  reduced.value = prefersReduced.matches;
  if (reduced.value) paused.value = true;
}
watch([() => props.mode, () => data.value.centerStatus?.phase, () => data.value.centerStatus?.completed], () => {
  seconds.value = 0;
  last = 0;
  if (replay.value && !reduced.value) paused.value = false;
  replay.value = false;
});
const ticking = computed(() => !paused.value && (!!demo || (canAnimate.value && (!trigger || once.value))));
watch(ticking, running => {
  cancelAnimationFrame(raf);
  last = 0;
  if (running) raf = requestAnimationFrame(animate);
}, { immediate: true });
onMounted(() => prefersReduced.addEventListener("change", updateMotionPreference));
onUnmounted(() => {
  cancelAnimationFrame(raf);
  prefersReduced.removeEventListener("change", updateMotionPreference);
});
</script>

<style scoped>
.calibration-capture { --press-color: #55d6ff; --release-color: #ffbc66; }
:root[data-theme="light"] .calibration-capture { --press-color: #006d96; --release-color: #9f5600; }
[data-action="press"] h1 { color: var(--press-color); }
[data-action="release"] h1 { color: var(--release-color); }
.center-choice, .capture-info { display: flex; align-items: center; gap: 12px; }
.center-choice { gap: 0; border: 1px solid var(--border-strong); }
.center-choice button, .demo-button { font-size: 14px; font-weight: 550; background: transparent; color: var(--secondary); border: 0; border-radius: 0; }
.center-choice button { min-height: 32px; padding: 0 18px; }
.center-choice button + button { border-left: 1px solid var(--border-strong); }
.center-choice button[aria-pressed="true"] { color: var(--accent); background: rgba(var(--accent-rgb),.08); box-shadow: inset 0 -2px currentColor; }
.capture-count { font: 600 15px var(--font-mono); }
.capture-scene { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.52fr) minmax(0, 1fr); align-items: center; gap: clamp(12px, 2vw, 30px); padding: 24px clamp(16px, 3.1vw, 50px); min-height: clamp(305px, 35.5vw, 450px); }
.capture-side { min-width: 0; }
.capture-controller { display: grid; justify-items: center; position: relative; grid-area: 1 / 2; padding-bottom: 32px; }
.demo-button { position: absolute; bottom: 0; min-height: 32px; font-size: 13px; }
.demo-button svg { color: var(--accent); fill: currentColor; }
.demo-button .lucide-rotate-ccw { fill: none; }
.sector-data { display: grid; grid-template-columns: 1fr 1fr; gap: 18px 4vw; }
@media (max-width: 700px) {
  .capture-scene { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 14px; }
  .capture-controller { grid-area: 1 / 1 / 2 / 3; max-width: 270px; justify-self: center; }
  .sector-data { grid-template-columns: 1fr; }
}
</style>
