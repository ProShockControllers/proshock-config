<template>
  <section class="response-detail" :aria-label="sourceLabel">
    <StickRoundnessPreview v-if="kind === 'sticks'" :stick-values="stickValues" :test-session="testSession" compact />

    <div v-else class="trigger-pressures">
      <div v-for="trigger in triggerPoints" :key="trigger.label" class="trigger-pressure"
        role="meter" :aria-label="trigger.label" aria-valuemin="0" aria-valuemax="100"
        :aria-valuenow="trigger.percent" :aria-valuetext="`${trigger.percent}%`">
        <strong>{{ trigger.label }}</strong>
        <span class="pressure-track"><i :style="{ transform: `scaleX(${trigger.value})` }"></i></span>
        <b>{{ trigger.percent }}%</b>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from "vue";
import StickRoundnessPreview from "./StickRoundnessPreview.vue";

const props = defineProps({
  kind: { type: String, required: true },
  testSession: { type: Object, default: null },
  stickValues: { type: Array, required: true },
  triggerValues: { type: Array, required: true },
  sourceLabel: { type: String, required: true },
});

// Keep the full sample resolution for the bar and round only the readout.
const triggerPoints = computed(() => ["L2", "R2"].map((label, index) => {
  const sample = props.triggerValues[index];
  const value = Number.isFinite(sample) ? Math.max(0, Math.min(1, sample)) : 0;
  return { label, value, percent: Math.round(value * 100) };
}));
</script>

<style scoped>
.trigger-pressures { display: grid; align-content: center; gap: 16px; min-width: 0; }
.trigger-pressure {
  display: grid;
  grid-template-columns: 2ch minmax(0, 1fr) 4ch;
  align-items: center;
  gap: 14px;
  font: 16px var(--font-mono);
  font-variant-numeric: tabular-nums;
}
.trigger-pressure b { color: var(--accent); text-align: right; }
.pressure-track { position: relative; height: 7px; background: var(--border-strong); }
/* The fill and readout must reflect the same sample even with reduced motion. */
.pressure-track i { display: block; height: 100%; background: var(--accent); transform-origin: left; transition-property: none; }
.pressure-track::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(to right, transparent calc(100% - 1px), var(--bg-canvas) 0) 0 0 / 25% 100%;
}
@media (max-width: 959px) {
  .trigger-pressures { grid-area: 1 / -3 / 3 / -2; gap: 12px; }
  .trigger-pressure { gap: 10px; font-size: 15px; }
}
@media (max-width: 420px) {
  .trigger-pressure { gap: 6px; font-size: 14px; }
}
</style>
