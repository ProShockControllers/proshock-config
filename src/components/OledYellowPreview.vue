<template>
  <canvas ref="canvas" class="yellow-preview" width="128" height="16" aria-label="OLED yellow strip preview"></canvas>
</template>

<script setup>
import { ref, watchEffect } from 'vue';
import { yellowColumn } from '../oled-yellow.js';

const props = defineProps({ styleId: Number, mode: Number, content: Number, rate: Number, bits: Number, profile: Number });
const canvas = ref(null);
watchEffect(onCleanup => {
  const context = canvas.value?.getContext('2d');
  if (!context) return;
  const { mode, content, rate, bits, profile, styleId } = props;
  const text = String(rate).padStart(4, '0') + 'HZ P' + (profile + 1) + ' ' + bits + 'BIT';
  const start = performance.now();
  const pixels = context.createImageData(128, 16);
  function draw() {
    if (document.hidden) return;
    const tick = Math.floor((performance.now() - start) * 0.015);
    for (let x = 0; x < 128; x++) {
      const column = yellowColumn(x, mode, content, tick, text, profile, styleId);
      for (let y = 0; y < 16; y++) {
        const i = (128 * y + x) * 4;
        const lit = column & (1 << y);
        pixels.data[i] = lit ? 255 : 8;
        pixels.data[i + 1] = lit ? 201 : 7;
        pixels.data[i + 2] = lit ? 68 : 4;
        pixels.data[i + 3] = 255;
      }
    }
    context.putImageData(pixels, 0, 0);
  }
  draw();
  document.addEventListener('visibilitychange', draw);
  const timer = mode === 1 && content !== 3 ? setInterval(draw, 1000 / 15) : null;
  onCleanup(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', draw);
  });
});
</script>

<style scoped>
.yellow-preview { display: block; width: 100%; height: auto; image-rendering: pixelated; background: #080704; }
</style>
