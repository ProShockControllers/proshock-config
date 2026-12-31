<template>
  <svg
    class="roundness-drag-chart"
    viewBox="-140 -140 280 280"
    role="application"
    :aria-label="`${label} draggable roundness chart`"
    @pointerdown="startDrag"
    @pointermove="continueDrag"
    @pointerup="endDrag"
    @pointercancel="endDrag"
    @lostpointercapture="endDrag"
  >
    <circle cx="0" cy="0" r="100" class="roundness-standard-circle" />
    <line
      v-for="sector in sectorIndexes"
      :key="`spoke-${sector}`"
      x1="0"
      y1="0"
      :x2="handlePoint(sector).x"
      :y2="handlePoint(sector).y"
      class="roundness-sector-spoke"
    />
    <polygon :points="targetTrace" class="roundness-target-shape" />
    <polygon v-if="endpoint < 1" :points="outputTrace" class="roundness-tolerance-guide">
      <title>The dashed outline shows the output limit set by the curve endpoint.</title>
    </polygon>

    <polygon
      v-if="measurement.target.complete"
      :points="measuredTrace"
      class="roundness-measured-fill"
      :class="measurement.target.pass ? 'good' : 'bad'"
    />
    <line
      v-for="segment in measuredSegments"
      :key="segment.key"
      :x1="segment.from.x"
      :y1="segment.from.y"
      :x2="segment.to.x"
      :y2="segment.to.y"
      class="roundness-measured-segment"
      :class="segment.status"
    />
    <circle
      v-for="point in measuredPoints"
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
      :cx="handlePoint(sector).x"
      :cy="handlePoint(sector).y"
      r="6"
      tabindex="0"
      role="slider"
      :aria-label="`${label} shape sector ${sector}`"
      :aria-valuemin="USER_SHAPE_Q15_DEFAULT"
      :aria-valuemax="sectorLimitQ15(sector)"
      :aria-valuenow="values[sector]"
      class="roundness-drag-handle"
      @keydown.stop="adjustWithKeyboard($event, sector)"
    />
    <circle
      :cx="livePoint.x"
      :cy="livePoint.y"
      r="4.5"
      class="roundness-live-point"
    />
  </svg>
</template>

<script setup>
import { computed, onBeforeUnmount } from "vue";
import { Q15_ONE, ROUNDNESS_SECTOR_COUNT } from "../protocol.js";
import { USER_SHAPE_Q15_DEFAULT, sectorLimitQ15, createLatestFrameUpdate, userShapeTracePoints } from "../roundness-editor.js";
import { roundnessTracePoints } from "../roundness.js";

const props = defineProps({
  label: { type: String, required: true },
  index: { type: Number, required: true },
  values: { type: Array, required: true },
  endpoint: { type: Number, required: true },
  measurement: { type: Object, required: true },
  snapshot: { type: Object, default: null },
});
const emit = defineEmits(["edit"]);
const sectorIndexes = Array.from({ length: ROUNDNESS_SECTOR_COUNT }, (_, index) => index);
const editableSectors = sectorIndexes.filter((sector) => sector % 4 !== 0);
const targetTrace = computed(() => userShapeTracePoints(props.values));
const outputTrace = computed(() => userShapeTracePoints(props.values, props.endpoint * 100));
const measuredTrace = computed(() => roundnessTracePoints(props.measurement.edge));
const livePoint = computed(() => {
  const values = props.snapshot?.output_stick_q15;
  const axis = (i) => 100 * Math.max(-1, Math.min(1, (values?.[props.index * 2 + i] ?? 0) / Q15_ONE));
  return { x: axis(0), y: axis(1) };
});

let pointerId = null;
const dragUpdates = createLatestFrameUpdate(
  (callback) => window.requestAnimationFrame(callback),
  (frameId) => window.cancelAnimationFrame(frameId),
  updateFromPoint,
);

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

/** @brief Place a handle on the edited ray, inside its legal maximum. */
function handlePoint(sector) {
  return polarPoint(props.values[sector] / USER_SHAPE_Q15_DEFAULT, sector);
}

const measuredPoints = computed(() => {
  const capture = props.measurement.edge;
  const result = props.measurement.target;
  return capture.radii.flatMap((radius, sector) => (
    radius > 0
      ? [{ sector, ...pointAtAngle(radius, capture.angles[sector]), status: result.sectorStatus[sector] }]
      : []
  ));
});

/** @brief Join actual outer samples without bridging an unmeasured sector. */
const measuredSegments = computed(() => {
  const trace = props.measurement.edge.trace;
  const points = trace.filter(Boolean);
  const status = props.measurement.target.sectorStatus;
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
});

function pointerPosition(event) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: ((event.clientX - bounds.left) / bounds.width * 280) - 140,
    y: ((event.clientY - bounds.top) / bounds.height * 280) - 140,
  };
}

/** @brief Map a gesture to the nearest of the sixteen physical directions. */
function updateFromPoint(point) {
  const turns = Math.atan2(point.y, point.x) / (Math.PI * 2);
  const sector = (
    Math.round(turns * ROUNDNESS_SECTOR_COUNT) + ROUNDNESS_SECTOR_COUNT
  ) % ROUNDNESS_SECTOR_COUNT;
  const radius = Math.hypot(point.x, point.y) / 100;
  emit("edit", sector, radius * USER_SHAPE_Q15_DEFAULT);
}

/** @brief Each plot owns its pointer and frame queue. */
function startDrag(event) {
  if (pointerId !== null || event.button !== 0) return;
  pointerId = event.pointerId;
  event.currentTarget.setPointerCapture?.(pointerId);
  continueDrag(event);
}

function continueDrag(event) {
  if (pointerId === event.pointerId) dragUpdates.push(pointerPosition(event));
}

/** @brief Publish the final position on release and drop cancelled frames. */
function endDrag(event) {
  if (pointerId !== event.pointerId) return;
  if (event.type === "pointerup") {
    continueDrag(event);
    dragUpdates.flush();
  } else {
    dragUpdates.cancel();
  }
  pointerId = null;
}

/** @brief Nudge the focused point without changing neighboring rays. */
function adjustWithKeyboard(event, sector) {
  const delta = {
    ArrowUp: 256,
    ArrowRight: 256,
    ArrowDown: -256,
    ArrowLeft: -256,
  }[event.key];
  if (delta == null) return;
  event.preventDefault();
  emit("edit", sector, props.values[sector] + delta);
}

onBeforeUnmount(() => dragUpdates.cancel());
</script>
