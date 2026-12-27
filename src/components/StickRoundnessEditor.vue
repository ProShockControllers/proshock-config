<template>
  <section class="roundness-editor shape-workspace">
    <header class="shape-heading">
      <div><h1>Stick shape</h1><p>Adjust a preset or drag individual points for a custom shape. The four axes stay at 100%.</p></div>
      <StickSwitcher v-model="selectedStick" />
    </header>
    <StickPanelTransition :selected-stick="selectedStick">
      <article :key="selectedStick" class="shape-editor-panel">
        <div class="shape-chart-column">
            <svg
              class="roundness-drag-chart"
              viewBox="-140 -140 280 280"
              role="application"
              :aria-label="`${sticks[selectedStick].label} draggable roundness chart`"
              @pointerdown="startDrag($event, selectedStick)"
              @pointermove="continueDrag"
              @pointerup="endDrag"
              @pointercancel="endDrag"
            >
              <rect x="-100" y="-100" width="200" height="200" class="roundness-square-guide" />
              <circle cx="0" cy="0" r="100" class="roundness-standard-circle" />
              <line
                v-for="sector in sectorIndexes"
                :key="`spoke-${sector}`"
                x1="0"
                y1="0"
                :x2="polarPoint(sectorLimitQ15(sector) / USER_SHAPE_Q15_DEFAULT, sector).x"
                :y2="polarPoint(sectorLimitQ15(sector) / USER_SHAPE_Q15_DEFAULT, sector).y"
                class="roundness-sector-spoke"
              />
              <polygon :points="targetTrace" class="roundness-target-shape" />
              <polygon v-if="endpoint < 1" :points="outputTrace" class="roundness-tolerance-guide" />

              <polygon
                v-if="captureResult.complete"
                :points="measuredTrace(selectedStick)"
                class="roundness-measured-fill"
                :class="captureResult.pass ? 'good' : 'bad'"
              />
              <line
                v-for="segment in measuredSegments(selectedStick)"
                :key="segment.key"
                :x1="segment.from.x"
                :y1="segment.from.y"
                :x2="segment.to.x"
                :y2="segment.to.y"
                class="roundness-measured-segment"
                :class="segment.status"
              />
              <circle
                v-for="point in measuredPoints(selectedStick)"
                :key="`measured-${point.sector}`"
                :cx="point.x"
                :cy="point.y"
                r="3.5"
                class="roundness-measured-point"
                :class="point.status"
              />

              <circle
                v-for="sector in editableSectors"
                :key="`handle-${sector}`"
                :cx="handlePoint(selectedStick, sector).x"
                :cy="handlePoint(selectedStick, sector).y"
                r="6"
                tabindex="0"
                role="slider"
                :aria-label="`${sticks[selectedStick].label} shape sector ${sector}`"
                :aria-valuemin="USER_SHAPE_Q15_DEFAULT"
                :aria-valuemax="sectorLimitQ15(sector)"
                :aria-valuenow="sectorValue(selectedStick, sector)"
                class="roundness-drag-handle"
                @keydown.stop="adjustWithKeyboard($event, selectedStick, sector)"
              />
              <circle
                :cx="livePoint(selectedStick).x"
                :cy="livePoint(selectedStick).y"
                r="4.5"
                class="roundness-live-point"
              />
            </svg>
          <div v-if="activePreset !== USER_SHAPE_PRESET.CUSTOM" class="shape-overflow">
            <header>
              <label :for="`shape-overflow-${selectedStick}`">Corner overflow</label>
              <output :for="`shape-overflow-${selectedStick}`">{{ overflowPercent }}%</output>
            </header>
            <input
              :id="`shape-overflow-${selectedStick}`"
              type="range" min="0" max="100" step="1"
              :value="overflowPercent"
              :aria-valuetext="`${overflowPercent}%`"
              @input="setOverflow($event.target.valueAsNumber)"
            >
            <div class="shape-overflow-scale"><span>Circle shape</span><span>Square shape</span></div>
          </div>
          <div class="roundness-legend" aria-label="Roundness chart legend"><span class="target">Slot target</span><span class="standard">Standard circle</span><span class="good">Measured · within ±5%</span><span class="bad">Measured · outside ±5%</span></div>
        </div>
        <aside class="shape-controls">
          <section>
            <h2>Shape presets</h2>
            <div class="roundness-preset-row">
              <button
                v-for="preset in presets" :key="preset.id" type="button"
                :class="{ active: activePreset === preset.id }"
                :aria-pressed="activePreset === preset.id"
                @click="selectPreset(selectedStick, preset.id)"
              >{{ preset.label }}</button>
            </div>
          </section>
          <p v-if="endpoint < 1" class="roundness-test-note">The dashed outline shows the output limit set by the curve endpoint.</p>
          <section class="shape-test-section">
            <header><h2>Device test</h2><span class="roundness-result-badge" :class="resultClass()">{{ resultLabel() }}</span></header>
            <p>{{ canTest ? 'Rotate the selected stick around its outer edge.' : 'Connect and apply pending changes before testing.' }}</p>
            <div class="roundness-test-actions"><button type="button" :disabled="!canTest || !endpoint" :class="{ active: testActive }" @click="toggleTest">{{ testActive ? 'Stop actual test' : 'Start actual test' }}</button><button type="button" :disabled="!hasSamples" @click="clearStickCapture(selectedStick)">Clear trace</button></div>
            <dl class="roundness-test-summary"><div><dt>Coverage</dt><dd>{{ captureResult.coverage }}/16</dd></div><div><dt>Target error</dt><dd>{{ formatError(captureResult.errorPercent) }}</dd></div><div><dt>Live radius</dt><dd>{{ canTest ? liveRadius(selectedStick) : '—' }}</dd></div><div><dt>Adjusted sectors</dt><dd>{{ changedSectorCount(selectedStick) }}/16</dd></div></dl>
          </section>
        </aside>
          <details class="roundness-precision-values">
            <summary>Precise sector values</summary>
            <p>Post-flip coordinates: S0 right · S4 down · S8 left · S12 up. Q1.15 neutral is 32768.</p>
            <div class="roundness-raw-grid">
              <label v-for="sector in sectorIndexes" :key="sector">
                <span><b>S{{ sector }}</b><small>{{ sectorDirection(sector) }}</small></span>
                <input
                  type="number"
                  :min="USER_SHAPE_Q15_DEFAULT"
                  :max="sectorLimitQ15(sector)"
                  :disabled="sector % 4 === 0"
                  step="1"
                  :aria-label="`${sticks[selectedStick].label} sector ${sector} raw value`"
                  :value="sectorValue(selectedStick, sector)"
                  @change="commitNumber(selectedStick, sector, $event.target)"
                >
              </label>
            </div>
          </details>
      </article>
    </StickPanelTransition>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import StickSwitcher from "./StickSwitcher.vue";
import StickPanelTransition from "./StickPanelTransition.vue";
import { Q15_ONE, ROUNDNESS_SECTOR_COUNT } from "../protocol.js";
import {
  USER_SHAPE_Q15_DEFAULT,
  USER_SHAPE_PRESET,
  boundedSectorQ15,
  effectiveShape,
  sectorLimitQ15,
  shapeRadiusAt,
  createLatestFrameUpdate,
  createUserShapePreset,
  detectShapeMode,
  shapeAtOverflow,
  shapeOverflowPercent,
  userShapeTracePoints,
} from "../roundness-editor.js";
import { responseGeometry } from "../response-plot.js";
import {
  analyzeRoundnessAgainstTarget,
  createRoundnessCapture,
  recordRoundnessSample,
  roundnessTracePoints,
} from "../roundness.js";

const props = defineProps({
  profile: { type: Object, required: true },
  snapshot: { type: Object, default: null },
  canTest: { type: Boolean, default: false },
});
const emit = defineEmits(["update"]);
const sectorIndexes = Array.from({ length: ROUNDNESS_SECTOR_COUNT }, (_, index) => index);
const editableSectors = sectorIndexes.filter((sector) => sector % 4 !== 0);
const sticks = [{ label: "Left stick" }, { label: "Right stick" }];
const presets = [
  { id: USER_SHAPE_PRESET.CIRCLE, label: "Circle shape" },
  { id: USER_SHAPE_PRESET.SQUIRCLE, label: "Rounded square" },
  { id: USER_SHAPE_PRESET.SQUARE, label: "Square shape" },
  { id: USER_SHAPE_PRESET.OCTAGON, label: "Octagon shape" },
  { id: USER_SHAPE_PRESET.CUSTOM, label: "Custom shape" },
];
const testActive = ref(false);
const selectedStick = ref(0);
const captures = ref([createRoundnessCapture(), createRoundnessCapture()]);
const dragState = ref(null);
const dragUpdates = createLatestFrameUpdate(
  (callback) => window.requestAnimationFrame(callback),
  (frameId) => window.cancelAnimationFrame(frameId),
  ({ point, stickIndex }) => updateFromPoint(point, stickIndex),
);
const hasSamples = computed(() => captures.value[selectedStick.value].sampleCount > 0);
const liveValues = computed(() => {
  const values = props.snapshot?.output_stick_q15;
  if (!values || values.length < 4) return [0, 0, 0, 0];
  return values.map((value) => Math.max(-1, Math.min(1, value / Q15_ONE)));
});

// Derive a display copy only. Loading a legacy Profile must not dirty it.
const shapes = computed(() => sticks.map((_, index) =>
  effectiveShape(props.profile?.stick_shape?.[index]?.scale_q15)));
const endpoint = computed(() => {
  const index = selectedStick.value;
  const response = props.profile?.stick_response?.[index];
  return response ? responseGeometry(response, props.profile.stick_rc?.[index]).nodes.at(-1).output : 1;
});
const targetTrace = computed(() => userShapeTracePoints(sectorValues(selectedStick.value)));
const outputTrace = computed(() => userShapeTracePoints(sectorValues(selectedStick.value), endpoint.value * 100));

function sectorValues(stickIndex) {
  return shapes.value[stickIndex];
}

function sectorValue(stickIndex, sector) {
  return sectorValues(stickIndex)[sector];
}

// Different presets can produce identical sectors. Remember the chosen path while editing.
const selectedPresets = ref([]);
watch(() => props.profile, () => { selectedPresets.value = []; });
const activePreset = computed(() => selectedPresets.value[selectedStick.value]
  ?? detectShapeMode(sectorValues(selectedStick.value)));
const overflowPercent = computed(() => shapeOverflowPercent(sectorValues(selectedStick.value)));

/** @brief Custom keeps the current shape as the starting point for manual edits. */
function selectPreset(stickIndex, preset) {
  selectedPresets.value[stickIndex] = preset;
  if (preset !== USER_SHAPE_PRESET.CUSTOM) applyShape(stickIndex, createUserShapePreset(preset));
}

/** @brief Update only the selected stick and keep its preset active through the whole gesture. */
function setOverflow(percent) {
  const preset = activePreset.value;
  if (preset === USER_SHAPE_PRESET.CUSTOM || !Number.isFinite(percent)) return;
  selectedPresets.value[selectedStick.value] = preset;
  applyShape(selectedStick.value, shapeAtOverflow(preset, percent));
}

/** @brief A single point edit switches to custom only when the radius actually changes. */
function updateSector(stickIndex, sector, rawValue) {
  const next = sectorValues(stickIndex).slice();
  const scale = boundedSectorQ15(rawValue, sector);
  if (next[sector] === scale) return;
  selectedPresets.value[stickIndex] = USER_SHAPE_PRESET.CUSTOM;
  next[sector] = scale;
  applyShape(stickIndex, next);
}

/** @brief Expand legacy presets on first actual edit so untouched rays keep their shape. */
function applyShape(stickIndex, next) {
  clearStickCapture(stickIndex);
  const stored = props.profile.stick_shape[stickIndex].scale_q15;
  next.forEach((scaleQ15, i) => {
    if (scaleQ15 !== stored[i]) emit("update", { stickIndex, sector: i, scaleQ15 });
  });
}

/** @brief Clamp on commit so typing a five-digit value remains possible. */
function commitNumber(stickIndex, sector, input) {
  const value = Number.isFinite(input.valueAsNumber)
    ? boundedSectorQ15(input.valueAsNumber, sector) : sectorValue(stickIndex, sector);
  input.value = value;
  updateSector(stickIndex, sector, value);
}

function measuredTrace(stickIndex) {
  return roundnessTracePoints(captures.value[stickIndex]);
}

/** @brief Compare the actual peak angle of each bin against the shaped curve endpoint. */
const captureResult = computed(() => {
  const stickIndex = selectedStick.value;
  const capture = captures.value[stickIndex];
  const values = sectorValues(stickIndex);
  const targets = capture.angles.map((angle) => endpoint.value * shapeRadiusAt(values, angle));
  return analyzeRoundnessAgainstTarget(capture, targets);
});

function polarPoint(radius, sector) {
  return pointAtAngle(radius, sector * Math.PI * 2 / ROUNDNESS_SECTOR_COUNT);
}

/** @brief Position a measured sample at its true angle. */
function pointAtAngle(radius, angle) {
  return {
    x: Number((Math.cos(angle) * radius * 100).toFixed(2)),
    y: Number((Math.sin(angle) * radius * 100).toFixed(2)),
  };
}

function handlePoint(stickIndex, sector) {
  return polarPoint(sectorValue(stickIndex, sector) / USER_SHAPE_Q15_DEFAULT, sector);
}

function measuredPoints(stickIndex) {
  const capture = captures.value[stickIndex];
  const result = captureResult.value;
  return capture.radii.flatMap((radius, sector) => (
    radius > 0
      ? [{ sector, ...pointAtAngle(radius, capture.angles[sector]), status: result.sectorStatus[sector] }]
      : []
  ));
}

/** @brief Join actual outer samples without bridging an unmeasured sector. */
function measuredSegments(stickIndex) {
  const trace = captures.value[stickIndex].trace;
  const points = trace.filter(Boolean);
  const status = captureResult.value.sectorStatus;
  return points.flatMap((from, index) => {
    const to = points[(index + 1) % points.length];
    const gap = (to.sector - from.sector + ROUNDNESS_SECTOR_COUNT) % ROUNDNESS_SECTOR_COUNT;
    const distance = (to.bin - from.bin + trace.length) % trace.length;
    if (!distance || gap > 1 || distance > trace.length / 2) return [];
    return [{
      key: from.bin,
      from: { x: from.x * 100, y: from.y * 100 },
      to: { x: to.x * 100, y: to.y * 100 },
      status: status[from.sector] === "good" && status[to.sector] === "good" ? "good" : "bad",
    }];
  });
}

function livePoint(stickIndex) {
  return {
    x: liveValues.value[stickIndex * 2] * 100,
    y: liveValues.value[stickIndex * 2 + 1] * 100,
  };
}

function liveRadius(stickIndex) {
  const point = livePoint(stickIndex);
  return (Math.hypot(point.x, point.y) / 100).toFixed(3);
}

function pointerPosition(event) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: ((event.clientX - bounds.left) / bounds.width * 280) - 140,
    y: ((event.clientY - bounds.top) / bounds.height * 280) - 140,
  };
}

function updateFromPoint(point, stickIndex) {
  const turns = Math.atan2(point.y, point.x) / (Math.PI * 2);
  const sector = (
    Math.round(turns * ROUNDNESS_SECTOR_COUNT) + ROUNDNESS_SECTOR_COUNT
  ) % ROUNDNESS_SECTOR_COUNT;
  const radius = Math.hypot(point.x, point.y) / 100;
  updateSector(stickIndex, sector, radius * USER_SHAPE_Q15_DEFAULT);
}

function queuePointerUpdate(event, stickIndex) {
  dragUpdates.push({ point: pointerPosition(event), stickIndex });
}

function startDrag(event, stickIndex) {
  dragState.value = { pointerId: event.pointerId, stickIndex };
  event.currentTarget.setPointerCapture?.(event.pointerId);
  queuePointerUpdate(event, stickIndex);
}

function continueDrag(event) {
  if (!dragState.value || dragState.value.pointerId !== event.pointerId) return;
  queuePointerUpdate(event, dragState.value.stickIndex);
}

function endDrag(event) {
  if (dragState.value?.pointerId !== event.pointerId) return;
  if (event.type === "pointercancel") {
    dragUpdates.cancel();
  } else {
    queuePointerUpdate(event, dragState.value.stickIndex);
    dragUpdates.flush();
  }
  event.currentTarget.releasePointerCapture?.(event.pointerId);
  dragState.value = null;
}

function adjustWithKeyboard(event, stickIndex, sector) {
  const delta = {
    ArrowUp: 256,
    ArrowRight: 256,
    ArrowDown: -256,
    ArrowLeft: -256,
  }[event.key];
  if (delta == null) return;
  event.preventDefault();
  updateSector(stickIndex, sector, sectorValue(stickIndex, sector) + delta);
}

function resetCaptures() {
  captures.value = [createRoundnessCapture(), createRoundnessCapture()];
}

function clearStickCapture(stickIndex) {
  testActive.value = false;
  const next = [...captures.value];
  next[stickIndex] = createRoundnessCapture();
  captures.value = next;
}

function toggleTest() {
  if (!props.canTest || !endpoint.value) return;
  if (!testActive.value) clearStickCapture(selectedStick.value);
  testActive.value = !testActive.value;
}

function resultClass() {
  const result = captureResult.value;
  if (!result.complete) return "collecting";
  return result.pass ? "good" : "bad";
}

function resultLabel() {
  const result = captureResult.value;
  if (!result.complete) return testActive.value ? "Collecting" : "Not tested";
  return result.pass ? "Pass" : "Needs adjustment";
}

function formatError(value) {
  return value == null ? "—" : `${value.toFixed(1)}%`;
}

function changedSectorCount(stickIndex) {
  return sectorValues(stickIndex)
    .filter((value) => value !== USER_SHAPE_Q15_DEFAULT).length;
}

function sectorDirection(sector) {
  return {
    0: "Right",
    4: "Down",
    8: "Left",
    12: "Up",
  }[sector] || `${sector * 22.5}°`;
}

watch(
  () => props.snapshot?.output_stick_q15,
  (values) => {
    if (!props.canTest || !testActive.value || !values || values.length < 4) return;
    captures.value = captures.value.map((capture, stickIndex) => (
      stickIndex !== selectedStick.value ? capture : recordRoundnessSample(
        capture,
        values[stickIndex * 2] / Q15_ONE,
        values[stickIndex * 2 + 1] / Q15_ONE,
        endpoint.value * 0.5,
      )
    ));
  },
  { deep: true },
);

watch(selectedStick, () => { testActive.value = false; });
watch([
  () => props.canTest,
  () => props.snapshot?.runtime_generation,
  () => JSON.stringify(props.profile?.stick_shape),
  () => JSON.stringify(props.profile?.stick_response),
  () => JSON.stringify(props.profile?.stick_rc),
], () => {
  testActive.value = false;
  resetCaptures();
});
onBeforeUnmount(() => dragUpdates.cancel());
</script>
