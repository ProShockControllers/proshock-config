<template>
  <div class="calibration-artwork" :class="{ 'guide-left': active(0), 'guide-right': active(1) }" :style="capStyles" aria-hidden="true">
    <MappingControllerArtwork />
    <svg v-if="guides.length" class="cap-arrows" viewBox="0 0 600 400">
      <g v-for="(pose, index) in poses" :key="index"
        :transform="`translate(${index ? 388.3 : 213.38} 197.87) rotate(${pose.angle})`"
        :class="{ gap: pose.action === 'gap' }">
        <path v-if="pose.action === 'spin'" d="M-26 -56A62 62 0 0 1 62 0 M53 -9L62 0L70 -10" />
        <path v-else-if="pose.action === 'push' || pose.action === 'gap'" d="M47 0H69 M60 -9L69 0L60 9" />
        <path v-else-if="pose.action === 'return'" d="M69 0H40 M49 -9L40 0L49 9" />
      </g>
    </svg>
  </div>
</template>

<script setup>
import { computed } from "vue";
import MappingControllerArtwork from "./MappingControllerArtwork.vue";

const props = defineProps({ guides: Array, seconds: Number, reduced: Boolean });
const active = index => props.guides[index] && props.guides[index].action !== "idle";

/** @brief Move just the stick caps on the Portal's 600 × 400 controller drawing. */
function pose({ action, angle = 0 }) {
  const time = props.seconds;
  const u = Math.min(1, Math.max(0, (time - .16) / .75));
  const push = u * u * (3 - 2 * u);
  const spring = Math.exp(-10.8 * time) * (Math.cos(10 * time) + 1.08 * Math.sin(10 * time));
  let amount = 0;
  if (action === "spin") {
    angle = props.reduced ? -45 : time * 105 - 90;
    amount = 1;
  } else if (action === "gap") {
    if (!props.reduced) angle += 10 * Math.sin(time * 3.3);
    amount = props.reduced ? 1 : push;
  } else if (action === "push") amount = props.reduced ? 1 : push;
  else if (action === "return" || action === "center") amount = props.reduced ? 0 : spring;
  const radians = angle * Math.PI / 180;
  const offset = `translate(${Math.cos(radians) * amount * 19}px, ${Math.sin(radians) * amount * 19}px)`;
  return { action, angle, offset };
}
const poses = computed(() => props.guides.map(pose));
const capStyles = computed(() => poses.value.length ? {
  "--left-cap": poses.value[0].offset, "--right-cap": poses.value[1].offset,
} : {});
</script>

<style scoped>
.calibration-artwork { width: 100%; max-width: 430px; position: relative; isolation: isolate; }
.calibration-artwork :deep(.mapping-artwork-svg) { filter: drop-shadow(0 13px 19px rgba(0,0,0,.2)); }
.calibration-artwork :deep(.mapping-artwork::before) { opacity: .5; }
.calibration-artwork :deep(.mapping-artwork-svg svg path[style*="fill:#cccccc"]) { fill: #969da4 !important; stroke: #1a232c !important; }
.calibration-artwork :deep(.mapping-artwork-svg svg path[style*="fill:#000000"]) { fill: #1c2932 !important; stroke: none !important; }
/* These six paths are the two three-layer caps. L1/R1 remain fixed throughout. */
.guide-left :deep(#g3262 > path[id^="path4031"]) { transform: var(--left-cap); }
.guide-right :deep(#g3271 > path[id^="path4031"]) { transform: var(--right-cap); }
.guide-left :deep(.mapping-artwork-svg svg #g3262 > path[id^="path4031"]),
.guide-right :deep(.mapping-artwork-svg svg #g3271 > path[id^="path4031"]) {
  fill: color-mix(in srgb, var(--accent) 23%, var(--surface-1)) !important;
  stroke: var(--accent) !important; stroke-width: 2.8 !important;
}
.cap-arrows { position: absolute; z-index: 2; inset: 0; width: 100%; height: 100%; fill: none; stroke: var(--accent); stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
.cap-arrows .gap { stroke: var(--warning); }
</style>
