<template>
  <div class="step-rail" :style="{ '--position': index / (count - 1), '--limit': limit / (count - 1) }">
    <div class="step-fill" aria-hidden="true">
      <slot name="fill" />
      <span class="step-thumb"><slot name="thumb" /></span>
    </div>
    <div class="step-dots" aria-hidden="true">
      <i v-for="(_, tick) in count" :key="tick" :class="{ future: tick > limit, passed: tick <= index }"></i>
    </div>
    <input v-bind="$attrs" type="range" min="0" :max="limit" step="1" :value="index">
  </div>
</template>

<script setup>
import { computed } from "vue";

defineOptions({ inheritAttrs: false });
const props = defineProps({
  count: { type: Number, required: true },
  index: { type: Number, required: true },
  maxIndex: Number,
});
// Future ADC depths still have ticks, but the native range ends at the last usable one.
const limit = computed(() => props.maxIndex ?? props.count - 1);
</script>

<style scoped>
/* Move the fill and its handle together. The native input commits each step immediately. */
.step-rail { position: relative; height: 24px; border-radius: 12px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--border-strong); }
.step-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(10px + (100% - 20px) * var(--position));
  background: color-mix(in srgb, var(--accent) 75%, var(--surface-2));
  border-radius: 12px 0 0 12px;
  pointer-events: none;
}
.step-thumb {
  position: absolute;
  z-index: 2;
  top: 50%;
  right: -10px;
  transform: translateY(-50%);
  display: grid;
  place-items: center;
  width: var(--step-thumb-size, 20px);
  height: var(--step-thumb-size, 20px);
  border-radius: 50%;
  background-color: var(--step-thumb-color, var(--accent));
  box-shadow: var(--step-thumb-shadow, 0 0 0 2px var(--surface-1));
}
.step-dots { position: absolute; inset: 0 8px; display: flex; justify-content: space-between; align-items: center; pointer-events: none; }
.step-dots i { width: 4px; height: 4px; border-radius: 50%; background: var(--muted); }
.step-dots i.passed { background: var(--surface-1); opacity: .5; }
.step-dots i.future { opacity: .3; }
/* The thumb center travels between 10px insets, including on the limited ADC range. */
.step-rail input {
  position: absolute;
  top: -4px;
  left: 0;
  width: calc(20px + (100% - 20px) * var(--limit));
  height: 32px;
  min-height: 0;
  margin: 0;
  padding: 0;
  border: 0;
  appearance: none;
  opacity: 0;
  cursor: pointer;
}
.step-rail input::-webkit-slider-thumb { -webkit-appearance: none; width: 20px; height: 20px; }
.step-rail input::-moz-range-thumb { width: 20px; height: 20px; border: 0; }
.step-rail input:disabled { cursor: default; }
.step-rail:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 3px; }
@media (prefers-reduced-motion: no-preference) {
  .step-fill { transition: width 280ms cubic-bezier(.22,.8,.3,1); }
  .step-thumb { transition: width .2s, height .2s, background-color .2s, box-shadow .2s; }
  .step-dots i { transition: background-color .18s, opacity .18s; }
}
</style>
