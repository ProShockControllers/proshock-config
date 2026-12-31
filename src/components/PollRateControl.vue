<template>
  <div class="system-pollrate">
    <div class="help-label"><label for="profile-poll-rate">Poll rate</label><HelpTip id="R02" /></div>
    <div class="poll-rate-slider" :class="{ 'at-8k': modelValue === '8000' }">
      <SteppedRange
        id="profile-poll-rate" :count="rates.length" :index="index"
        :aria-valuetext="rates[index].label" @input="selectRate($event.target.valueAsNumber)"
      >
        <template #fill>
          <Transition name="starfield">
            <div v-if="modelValue === '8000'" class="poll-rate-stars"></div>
          </Transition>
        </template>
        <template #thumb>
          <InfinityIcon class="poll-rate-symbol" :size="16" :stroke-width="1.8" />
        </template>
      </SteppedRange>
      <div class="poll-rate-ticks">
        <button v-for="(rate, tick) in rates" :key="rate.hz" type="button"
          :aria-pressed="rate.hz === modelValue" @click="selectRate(tick)">{{ rate.label }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { Infinity as InfinityIcon } from "@lucide/vue";
import HelpTip from "./HelpTip.vue";
import SteppedRange from "./SteppedRange.vue";

const props = defineProps({ modelValue: { type: String, required: true } });
const emit = defineEmits(["update:modelValue"]);
const rates = [
  { hz: "512", label: "512 Hz" },
  { hz: "1000", label: "1 kHz" },
  { hz: "2000", label: "2 kHz" },
  { hz: "4000", label: "4 kHz" },
  { hz: "8000", label: "8 kHz" },
];
const index = computed(() => Math.max(0, rates.findIndex(rate => rate.hz === props.modelValue)));

/** @brief Map equally spaced stops to the profile's actual USB rates. */
function selectRate(tick) {
  const rate = rates[tick];
  if (rate && rate.hz !== props.modelValue) emit("update:modelValue", rate.hz);
}
</script>

<style scoped>
.help-label label { color: var(--text); font-size: inherit; font-weight: 700; }
.poll-rate-slider { width: min(100%, var(--timing-track-width)); padding-top: 3px; }
.poll-rate-ticks {
  display: grid;
  grid-template-columns: 1fr repeat(3, 2fr) 1fr;
  margin: 3px 10px 0;
  justify-items: center;
}
.poll-rate-ticks button {
  min-height: 28px;
  padding: 0 6px;
  border: 0;
  background: transparent;
  color: var(--secondary);
  font: 12px var(--font-mono);
  white-space: nowrap;
}
.poll-rate-ticks button:first-child { justify-self: start; margin-left: -10px; padding-left: 0; }
.poll-rate-ticks button:last-child { justify-self: end; margin-right: -10px; padding-right: 0; }
.poll-rate-ticks button[aria-pressed=true] { color: var(--accent); font-weight: 700; }
.poll-rate-ticks button:last-child[aria-pressed=true] { color: color-mix(in srgb, #9d61f5 55%, var(--text)); }

/* The special finish moves with the same handle, including on the way back. */
.at-8k {
  --step-thumb-size: 26px;
  --step-thumb-color: white;
  --step-thumb-shadow: 0 1px 4px #28154055;
}
.poll-rate-symbol { color: #52229c; opacity: 0; transform: scale(.55); }
.at-8k .poll-rate-symbol { opacity: 1; transform: scale(1); }
.poll-rate-stars {
  position: absolute;
  inset: 0 -10px 0 0;
  z-index: 1;
  overflow: hidden;
  border-radius: 12px;
  background:
    radial-gradient(ellipse 38% 170% at 44% 115%, #bc93ff55, transparent),
    linear-gradient(104deg, #422960, #653e91 40%, #523577 74%, #382450);
}
.poll-rate-stars::before, .poll-rate-stars::after {
  content: "";
  position: absolute;
  inset: 0 0 0 calc(-1 * var(--tile));
  background-size: var(--tile) 100%;
  background-image:
    radial-gradient(circle at 7% 58%, #eee2ffad 0.6px, transparent 1.3px),
    radial-gradient(circle at 16% 26%, #e5ccfd99 0.9px, transparent 1.7px),
    radial-gradient(circle at 29% 82%, #ebdeff80 0.6px, transparent 1.5px),
    radial-gradient(circle at 32% 67%, #e2c7ffab 0.7px, transparent 1.4px),
    radial-gradient(circle at 45% 18%, #ead7ff9c 0.9px, transparent 1.6px),
    radial-gradient(circle at 61% 54%, #f8efffc4 0.7px, transparent 1.5px),
    radial-gradient(circle at 73% 34%, #dcc5ff8c 0.6px, transparent 1.3px),
    radial-gradient(circle at 86% 75%, #e6d4ff80 1px, transparent 2px),
    radial-gradient(circle at 91% 46%, #ffffffad 0.5px, transparent 1.2px);
}
.poll-rate-stars::before { --tile: 157px; }
.poll-rate-stars::after { --tile: 211px; background-position: 61px 0; opacity: .55; scale: 1 -1; }
@media (prefers-reduced-motion: no-preference) {
  .starfield-enter-active, .starfield-leave-active { transition: opacity 220ms ease; }
  .starfield-enter-from, .starfield-leave-to { opacity: 0; }
  .poll-rate-symbol { transition: opacity .16s, transform .22s ease-out; }
  .poll-rate-stars::before { animation: drift 9s linear infinite; }
  .poll-rate-stars::after { animation: drift 18s linear infinite, shimmer 3s ease-in-out infinite alternate; }
}
@keyframes drift {
  0% { transform: translate(0, 0); }
  25% { transform: translate(calc(var(--tile) * .25), -2px); }
  75% { transform: translate(calc(var(--tile) * .75), 2px); }
  100% { transform: translate(var(--tile), 0); }
}
@keyframes shimmer { from { opacity: .35; } to { opacity: .85; } }
</style>
