<template>
  <section class="oled-media">
    <label class="oled-file"><span>{{ kind === 1 ? 'Video · up to 3 seconds / 15 fps' : 'Custom image' }}</span><input type="file" :accept="kind === 1 ? 'video/*' : 'image/*'" :disabled="disabled || converting" @change="selectFile"></label>
    <p class="oled-hint">Only the blue 128 × 48 area is used. The yellow area is controlled separately.</p>
    <div class="oled-panel"><div class="oled-yellow" aria-hidden="true"></div><canvas ref="canvas" width="128" height="48" aria-label="Monochrome OLED media preview"></canvas></div>
    <p v-if="converting" role="status">Converting media…</p>
    <p v-else-if="asset" class="oled-hint">{{ asset.frames }} {{ asset.frames === 1 ? 'frame' : 'frames' }} · {{ (asset.bytes.length / 1024).toFixed(2) }} KiB</p>
    <p v-if="asset" class="oled-hint oled-filename" data-i18n-ignore>{{ filename }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <button type="button" :disabled="disabled || converting || !asset" @click="submit">Upload to controller</button>
    <template v-if="upload && requested">
      <progress :value="upload.completed" :max="upload.total || 1" aria-label="OLED upload progress"></progress>
      <p role="status">{{ phaseLabels[upload.phase] || upload.phase }}</p>
      <p v-if="upload.message" role="alert">{{ upload.message }}</p>
      <button v-if="!['complete', 'error'].includes(upload.phase)" type="button" @click="$emit('cancel')">Cancel upload</button>
    </template>
    <p class="oled-hint">Uploading stores this media on the controller. Reporting pauses during flash writes.</p>
  </section>
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { convertOledMedia, OLED_FPS, OLED_FRAME_BYTES } from '../oled-media.js';
const props = defineProps({ kind: { type: Number, required: true }, disabled: Boolean, upload: Object });
const emit = defineEmits(['upload', 'cancel']);
const phaseLabels = { checking: 'Checking stored media…', erasing: 'Preparing media storage…', uploading: 'Uploading media…', verifying: 'Verifying media…', complete: 'Media stored and verified.', error: 'Upload stopped.' };
const canvas = ref(null);
const asset = ref(null);
const converting = ref(false);
const error = ref('');
const filename = ref('');
const requested = ref(false);
let generation = 0;
let timer;
let frame = 0;

/** @brief Show the packed device bytes with one canvas pixel per panel pixel. */
function drawFrame() {
  const context = canvas.value?.getContext('2d');
  if (!context) return;
  const pixels = context.createImageData(128, 48);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 128; x++) {
    const on = asset.value && (asset.value.bytes[frame * OLED_FRAME_BYTES + (y >> 3) * 128 + x] & (1 << (y & 7)));
    const index = (y * 128 + x) * 4;
    pixels.data.set(on ? [72, 199, 255, 255] : [0, 5, 9, 255], index);
  }
  context.putImageData(pixels, 0, 0);
  if (asset.value) frame = (frame + 1) % asset.value.frames;
}

/** @brief Discard stale conversions when the selected media type or component changes. */
function reset() {
  generation++; clearInterval(timer); asset.value = null; frame = 0;
  converting.value = false; error.value = ''; filename.value = ''; requested.value = false; drawFrame();
}

/** @brief Show progress only for the file submitted from this preview. */
function submit() {
  if (!asset.value || props.disabled || converting.value) return;
  requested.value = true; emit('upload', asset.value);
}

/** @brief Decode entirely in-browser and ignore results from an obsolete selection. */
async function selectFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  reset();
  const current = generation;
  converting.value = true;
  try {
    const converted = await convertOledMedia(file, props.kind);
    if (current !== generation) return;
    asset.value = converted; filename.value = file.name; drawFrame();
    if (converted.frames > 1) timer = setInterval(drawFrame, 1000 / OLED_FPS);
  } catch (failure) { if (current === generation) error.value = failure.message; }
  finally { if (current === generation) converting.value = false; event.target.value = ''; }
}
watch(() => props.kind, reset);
onMounted(drawFrame);
onBeforeUnmount(reset);
</script>

<style scoped>
.oled-media { display: grid; gap: 10px; margin-top: 16px; }
.oled-file { display: grid; gap: 8px; font-size: 11px; }
.oled-file input { width: 100%; font-size: 11px; }
.oled-panel { padding: 10px; border: 1px solid var(--border); border-radius: 8px; background: #03080b; }
.oled-yellow { width: 100%; aspect-ratio: 8; background: #181300; border-bottom: 1px solid #493b00; }
canvas { display: block; width: 100%; height: auto; aspect-ratio: 8/3; image-rendering: pixelated; }
.oled-hint { margin: 0; color: var(--muted); font-size: 10px; line-height: 1.6; }
.oled-filename { overflow-wrap: anywhere; }
[role="alert"] { color: var(--danger, #ff9191); font-size: 11px; }
</style>
