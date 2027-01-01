<template>
  <section class="trigger-cue" :data-action="cue" :aria-label="name">
    <strong>{{ name }}</strong>
    <div class="cue-stroke">
      <span v-if="cue === 'hold'">Hold</span>
      <span v-else-if="cue === 'rest'">Released</span>
      <svg v-else-if="cue !== 'idle'" :key="cue" viewBox="0 0 80 106" aria-hidden="true">
        <g v-if="travel != null" :transform="`translate(40 ${28 + travel * 50})`">
          <path :d="arrow" />
        </g>
        <g v-else class="moving-cue" :style="{ animationPlayState: paused ? 'paused' : 'running' }">
          <path :d="arrow" />
        </g>
      </svg>
    </div>
    <div class="trigger-track"><i :style="{ transform: `scaleX(${pressure})` }"></i></div>
    <output data-i18n-ignore aria-live="off">ADC {{ String(adc ?? '—').padStart(4) }}</output>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { ADC_MAX } from "../protocol.js";

const props = defineProps({ name: String, cue: String, adc: Number, inverted: Boolean, paused: Boolean, travel: Number });
const arrow = computed(() => props.cue === "press" ? "M0 -22V20M-17 3L0 20L17 3" : "M-17 -3L0 -20L17 -3M-17 17L0 0L17 17");
// The bar follows physical travel, while the numeric readout always stays in ADC coordinates.
const pressure = computed(() => Number.isFinite(props.adc) ? (props.inverted ? ADC_MAX - props.adc : props.adc) / ADC_MAX : 0);
</script>

<style scoped>
.trigger-cue { --cue: var(--secondary); width: min(100%, 184px); margin: -12px auto 0; text-align: center; }
.trigger-cue[data-action="press"] { --cue: var(--press-color); }
.trigger-cue[data-action="release"] { --cue: var(--release-color); }
.trigger-cue strong { font: 650 clamp(21px, 2.45vw, 25px) var(--font-mono); }
.cue-stroke { height: clamp(90px, 11.2vw, 114px); display: grid; place-items: center; margin: 8px 0 5px; color: var(--cue); font-size: 18px; font-weight: 550; }
.cue-stroke svg { display: block; height: 100%; width: auto; fill: none; stroke: currentColor; stroke-width: 5; stroke-linejoin: round; stroke-linecap: round; }
[data-action="release"] svg { stroke-width: 4; }
[data-action="press"] .moving-cue { animation: squeeze .88s ease-in-out both; }
[data-action="release"] .moving-cue { animation: lift .68s cubic-bezier(.12,.85,.28,1) both; }
@keyframes squeeze { from { transform: translate(40px,28px); } to { transform: translate(40px,78px); } }
@keyframes lift { from { transform: translate(40px,78px); } to { transform: translate(40px,28px); } }
.trigger-track { position: relative; height: 9px; background: var(--border-strong); }
.trigger-track::after { content: ""; position: absolute; inset: 0; background: linear-gradient(to right, transparent calc(100% - 1px), var(--surface-1) 0) left center/25% 100%; }
.trigger-track i { display: block; height: 100%; transform-origin: left center; background: var(--cue); }
output { display: block; margin-top: 11px; color: var(--secondary); white-space: pre; font: 14px var(--font-mono); }
@media (max-width: 700px) { .trigger-cue { margin-top: 0; } .cue-stroke { height: 78px; } }
@media (prefers-reduced-motion: reduce) {
  .cue-stroke svg .moving-cue { animation: none; transform: translate(40px,52px); }
}
</style>
