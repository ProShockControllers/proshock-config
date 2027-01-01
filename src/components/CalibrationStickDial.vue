<template>
  <figure class="calibration-dial" :class="{ complete: ring?.full, missing: showGaps }">
    <svg viewBox="-122 -122 244 244" role="img" :aria-label="name">
      <circle r="95" class="dial-area" />
      <path class="dial-grid" d="M-95 0H95 M0 -95V95" />
      <template v-if="ring">
        <g v-for="(samples, i) in ring.counts" :key="i" :transform="`rotate(${i * SECTOR_DEGREES})`">
          <path class="dial-grid" :transform="`rotate(${SECTOR_DEGREES / 2})`" d="M17 0H95" />
          <path v-if="showGaps && samples < SECTOR_MIN_SAMPLES" class="gap-fill" :d="wedge" />
          <path class="dial-sector" :class="{ hit: samples >= SECTOR_MIN_SAMPLES }" :d="segment" />
        </g>
      </template>
      <template v-else-if="!positionOnly">
        <path v-for="i in 8" :key="i" :transform="`rotate(${i * 45})`" class="dial-tick" d="M101 0H107" />
        <circle v-if="samples" class="sample-arc" r="95" transform="rotate(-90)" pathLength="16" :stroke-dasharray="`${samples} 16`" />
      </template>
      <polyline v-if="trail.length > 1" class="dial-trail" :points="trail.join(' ')" />
      <g v-if="angle != null" class="guide-vector" :transform="`rotate(${angle})`">
        <path :d="returning ? 'M76 0H25' : 'M17 0H69'" stroke-dasharray="4 5" />
        <path :d="returning ? 'M33 -6L25 0L33 6' : 'M61 -6L69 0L61 6'" />
        <circle v-if="!returning" cx="91" r="8" />
      </g>
      <g v-if="position" class="dial-position" :transform="`translate(${position[0] * 94} ${position[1] * 94})`">
        <circle r="15" fill="var(--accent)" opacity=".2" />
        <circle r="8" fill="var(--accent)" stroke="var(--bg-canvas)" stroke-width="1.8" />
        <circle r="2.4" fill="var(--bg-canvas)" />
      </g>
    </svg>
    <figcaption v-if="ring">
      <strong>{{ name }}</strong>
      <span>{{ ring.full ? "✓ " : "" }}{{ ring.covered }} / {{ ring.counts.length }}</span>
    </figcaption>
    <figcaption v-else-if="positionOnly" class="position-caption"><strong>{{ name }}</strong></figcaption>
  </figure>
</template>

<script setup>
import { ref, watch } from "vue";
import { SECTOR_MIN_SAMPLES } from "../calibration.js";
import { SECTOR_DEGREES } from "../calibration-guide.js";

const props = defineProps({
  name: String, position: Array, ring: Object, angle: Number, returning: Boolean,
  showGaps: Boolean, samples: Number, stopped: Boolean, positionOnly: Boolean,
});
const trail = ref([]);

/** @brief Construct a single sector around the positive X axis, with space between segments. */
function arc(radius, fraction) {
  const angle = SECTOR_DEGREES * Math.PI / 180 * fraction;
  const x = radius * Math.cos(angle), y = radius * Math.sin(angle);
  return `M${x} ${-y} A${radius} ${radius} 0 0 1 ${x} ${y}`;
}
const segment = arc(106, .45);
const wedge = arc(95, .5) + " L0 0 Z";

// Keep the short trail separate from the bounded sample buffer and the animated guide.
watch(() => props.position, (point, previous) => {
  if (!props.ring || props.stopped || props.ring.full || props.showGaps || !point) {
    if (trail.value.length) trail.value = [];
    return;
  }
  const xy = point.map(v => (v * 94).toFixed(1)).join(",");
  // A sudden recenter or a missing report should not draw a chord through the dial.
  const jump = !previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) > .4;
  trail.value = jump ? [xy] : [...trail.value.slice(-30), xy];
});
</script>

<style scoped>
.calibration-dial { --dial-color: var(--accent); margin: 0 auto; max-width: 290px; width: 100%; }
.calibration-dial.complete { --dial-color: var(--success); }
.calibration-dial.missing { --dial-color: var(--warning); }
svg { display: block; width: 100%; height: auto; overflow: visible; }
.dial-area { fill: color-mix(in srgb, var(--dial-color) 4%, transparent); stroke: var(--border-strong); stroke-width: 1.4; }
.dial-grid { stroke: var(--border); }
.dial-tick { stroke: var(--border-strong); stroke-width: 1.5; }
.dial-sector { stroke: var(--border-strong); fill: none; stroke-width: 7; }
.missing .dial-sector:not(.hit) { stroke: var(--warning); stroke-dasharray: 3.5 3.5; }
.dial-sector.hit { stroke: var(--accent); }
.complete .dial-sector.hit { stroke: var(--success); }
.gap-fill { fill: var(--warning); opacity: .12; }
.guide-vector { stroke: var(--dial-color); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; fill: none; }
.guide-vector circle { fill: var(--surface-1); }
.sample-arc, .dial-trail { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; }
figcaption { display: flex; justify-content: center; align-items: center; gap: 12px; min-height: 30px; color: var(--text); font-size: 15px; }
figcaption span { font: 600 15px var(--font-mono); color: var(--dial-color); }
.position-caption { justify-content: center; font-size: 14px; }
</style>
