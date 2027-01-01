<template>
  <section class="oled-media">
    <div class="oled-preview-column">
      <div class="oled-panel"><slot name="yellow"></slot><canvas ref="canvas" width="128" height="48" aria-label="Monochrome OLED media preview"></canvas></div>
      <p v-if="converting" role="status">Converting media…</p>
      <p v-else-if="asset" class="oled-hint">{{ asset.frames }} {{ asset.frames === 1 ? 'frame' : 'frames' }} · {{ (asset.bytes.length / 1024).toFixed(2) }} KiB</p>
      <div v-if="filename" class="oled-file-status">
        <span class="oled-filename" data-i18n-ignore>{{ filename }}</span>
        <span v-if="draft?.pending && !draft.uploading" role="status">Pending upload</span>
        <button v-if="draft" type="button" class="text-button" aria-label="Remove local file" title="Remove local file" :disabled="disabled" @click="removeFile">×</button>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <button type="button" :disabled="disabled || converting || !asset" @click="submit">Upload to controller</button>
      <template v-if="upload && (requested || draft?.uploading)">
        <progress :value="upload.completed" :max="upload.total || 1" aria-label="OLED upload progress"></progress>
        <p role="status">{{ phaseLabels[upload.phase] || upload.phase }}</p>
        <p v-if="upload.message" role="alert">{{ upload.message }}</p>
        <button v-if="!['complete', 'error'].includes(upload.phase)" type="button" @click="$emit('cancel')">Cancel upload</button>
      </template>
      <p class="oled-hint">Saving settings does not upload media. Uploading pauses controller reports during flash writes.</p>
    </div>
    <div class="oled-settings-column">
      <label v-if="!walle" class="oled-file"><span>{{ kind === 1 ? 'Video · up to 3 seconds / 15 fps' : 'Custom image' }}</span><input ref="fileInput" type="file" :accept="kind === 1 ? 'video/*' : 'image/*'" :disabled="disabled" @change="selectFile"></label>
      <p class="oled-hint">Only the blue 128 × 48 area is used. The yellow area is controlled separately.</p>
      <template v-if="source">
        <fieldset class="oled-controls" :disabled="disabled">
          <legend>{{ kind === 1 ? 'Video crop' : 'Image crop' }}</legend>
          <label class="oled-toggle"><input v-model="cropping" type="checkbox">{{ kind === 1 ? 'Crop video' : 'Crop image' }}</label>
          <template v-if="cropping">
            <label><span>Crop aspect ratio</span><select v-model="aspect"><option v-if="walle" value="wordmark">Wallé Customs</option><option value="blue">Blue area · 8:3</option><option value="original">{{ kind === 1 ? 'Original video' : 'Original image' }}</option><option value="square">Square · 1:1</option><option value="wide">Wide · 16:9</option></select></label>
            <div class="oled-crop-stage"><canvas ref="cropCanvas" :aria-label="kind === 1 ? 'Video crop preview' : 'Image crop preview'" :aria-disabled="disabled" @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="endDrag" @lostpointercapture="drag = null"></canvas></div>
            <p class="oled-hint">Drag the crop frame to reposition, or use the position controls.</p>
            <label><span>Crop zoom</span><input v-model.number="zoom" type="range" min="1" max="4" step="0.05"><output>{{ zoom.toFixed(2) }}×</output></label>
            <label><span>Horizontal position</span><input v-model.number="positionX" type="range" min="0" max="1" step="0.01" :disabled="disabled || crop.width >= source.width"><output>{{ Math.round(positionX * 100) }}%</output></label>
            <label><span>Vertical position</span><input v-model.number="positionY" type="range" min="0" max="1" step="0.01" :disabled="disabled || crop.height >= source.height"><output>{{ Math.round(positionY * 100) }}%</output></label>
            <button type="button" @click="resetCrop">Reset crop</button>
          </template>
        </fieldset>
        <fieldset class="oled-controls" :disabled="disabled">
          <legend>Monochrome adjustments</legend>
          <label class="oled-toggle"><input v-model="invert" type="checkbox">Invert colors</label>
          <label class="oled-toggle"><input v-model="dither" type="checkbox">Grayscale dithering</label>
          <label><span>Sharpening</span><input v-model.number="sharpness" type="range" min="0" max="2" step="0.05"><output>{{ Math.round(sharpness * 100) }}%</output></label>
          <label><span>Threshold / tolerance</span><input v-model.number="threshold" type="range" min="0" max="255" step="1"><output>{{ threshold }}</output></label>
          <p class="oled-hint">Lower threshold lights more pixels; higher threshold keeps only brighter details. Sharpening emphasizes edges.</p>
          <button type="button" @click="resetAdjustments">Reset adjustments</button>
        </fieldset>
      </template>
    </div>
  </section>
</template>

<script setup>
import { ref, shallowRef, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { loadOledMedia, oledImageCrop, OLED_FPS, OLED_FRAME_BYTES } from '../oled-media.js';
const props = defineProps({ kind: { type: Number, required: true }, disabled: Boolean, walle: Boolean, upload: Object, draft: Object });
const emit = defineEmits(['upload', 'cancel', 'draft']);
const phaseLabels = { checking: 'Checking stored media…', erasing: 'Preparing media storage…', uploading: 'Uploading media…', verifying: 'Verifying media…', complete: 'Media stored and verified.', error: 'Upload stopped.' };
import walleOriginal from '../assets/walle-customs-original.png';
const invert = ref(false), dither = ref(false);
const canvas = ref(null), cropCanvas = ref(null), fileInput = ref(null);
const source = shallowRef(null), asset = shallowRef(null);
const converting = ref(false), error = ref(''), filename = ref(''), requested = ref(false);
const cropping = ref(true), aspect = ref('blue'), zoom = ref(1), positionX = ref(0.5), positionY = ref(0.5);
const threshold = ref(128), sharpness = ref(0);
const controls = { cropping, aspect, zoom, positionX, positionY, threshold, sharpness, invert, dither };
const crop = computed(() => {
  if (!source.value || !cropping.value) return null;
  const ratios = { wordmark: 1354 / 576, blue: 8 / 3, original: source.value.width / source.value.height, square: 1, wide: 16 / 9 };
  return oledImageCrop(source.value.width, source.value.height, { aspect: ratios[aspect.value], zoom: zoom.value, x: positionX.value, y: positionY.value });
});
let generation = 0, timer, adjustmentTimer, abortController, drag = null;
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

/** @brief Paint source pixels and the selected rectangle without changing the source bitmap. */
function drawCrop() {
  const c = cropCanvas.value, image = source.value, r = crop.value;
  if (!c || !image?.bitmap || !r) return;
  const scale = Math.min(640 / image.width, 320 / image.height, 1);
  c.width = Math.max(1, Math.round(image.width * scale)); c.height = Math.max(1, Math.round(image.height * scale));
  const ctx = c.getContext('2d'), sx = c.width / image.width, sy = c.height / image.height;
  ctx.drawImage(image.bitmap, 0, 0, c.width, c.height);
  ctx.fillStyle = '#0009';
  const x = r.x * sx, y = r.y * sy, w = r.width * sx, h = r.height * sy;
  ctx.fillRect(0, 0, c.width, y); ctx.fillRect(0, y + h, c.width, c.height - y - h);
  ctx.fillRect(0, y, x, h); ctx.fillRect(x + w, y, c.width - x - w, h);
  ctx.strokeStyle = '#48c7ff'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));
}

/** @brief Restore the centered blue-area crop without altering tonal adjustments. */
function resetCrop() { aspect.value = 'blue'; zoom.value = 1; positionX.value = positionY.value = 0.5; }
/** @brief Restore neutral processing; crop position stays intact. */
function resetAdjustments() { threshold.value = 128; sharpness.value = 0; invert.value = false; dither.value = false; }

/** @brief Cancel obsolete decode work and release retained pixels on type/file changes. */
function reset() {
  generation++; abortController?.abort(); abortController = null;
  clearInterval(timer); clearTimeout(adjustmentTimer); source.value?.close(); source.value = null;
  asset.value = null; frame = 0; drag = null;
  converting.value = false; error.value = ''; filename.value = ''; requested.value = false;
  cropping.value = props.kind === 2; resetCrop(); resetAdjustments(); drawFrame();
}

/** @brief Keep only the original file and scalar controls, never the decoder, canvas or timers. */
function stageDraft(file) {
  const settings = Object.fromEntries(Object.entries(controls).map(([name, control]) => [name, control.value]));
  emit('draft', { kind: props.kind, file, settings, pending: true });
}

/** @brief Release this local selection without changing the controller's stored media. */
function removeFile() {
  if (props.disabled) return;
  if (fileInput.value) fileInput.value.value = '';
  reset();
  emit('draft', { kind: props.kind, file: null });
}

/** @brief Debounce edits and block upload until preview and packed bytes are regenerated together. */
function scheduleConversion() {
  if (!source.value) return;
  clearTimeout(adjustmentTimer); clearInterval(timer); converting.value = true; requested.value = false;
  const current = generation;
  nextTick(drawCrop);
  adjustmentTimer = setTimeout(() => {
    if (current !== generation || !source.value) return;
    try {
      asset.value = source.value.render({ threshold: threshold.value, sharpness: sharpness.value, invert: invert.value, dither: dither.value, crop: crop.value });
      frame = 0; drawFrame();
      if (asset.value.frames > 1) timer = setInterval(drawFrame, 1000 / OLED_FPS);
    } catch (failure) { asset.value = null; error.value = failure.message; drawFrame(); }
    finally { converting.value = false; }
  }, 80);
}

/** @brief Upload only the exact asset currently displayed by the packed-pixel preview. */
function submit() {
  if (!asset.value || props.disabled || converting.value) return;
  requested.value = true; emit('upload', asset.value, props.draft);
}

/** @brief Decode locally once, ignoring and closing results from an obsolete selection. */
async function selectFile(event) {
  await loadFile(event.target.files?.[0]);
}

/** @brief Decode the original file and restore its controls before rendering the first preview. */
async function loadFile(file, wordmark = false, restored = null) {
  if (!wordmark && (!file || (props.disabled && !restored))) return;
  const previous = props.draft;
  reset(); const current = generation;
  if (wordmark) {
    aspect.value = 'wordmark';
    positionY.value = 0.68;
    invert.value = true;
    threshold.value = 80;
    sharpness.value = 0.35;
  } else if (restored) {
    for (const [name, control] of Object.entries(controls)) control.value = restored.settings[name];
    // Keep the native picker in sync with the previously selected File on remount.
    if (fileInput.value && typeof DataTransfer !== 'undefined') {
      const selection = new DataTransfer();
      selection.items.add(file);
      fileInput.value.files = selection.files;
    }
  } else {
    // A connector switch can unmount this editor before the decoder resolves.
    stageDraft(file);
  }
  abortController = new AbortController(); converting.value = true;
  try {
    if (wordmark) {
      const response = await fetch(walleOriginal, { signal: abortController.signal });
      if (!response.ok) throw new Error('Could not load the Wallé Customs image.');
      file = new File([await response.blob()], 'Wallé Customs.png', { type: 'image/png' });
      if (generation !== current) return;
    }
    filename.value = file.name;
    const decoded = await loadOledMedia(file, props.kind, { signal: abortController.signal });
    if (current !== generation) { decoded.close(); return; }
    source.value = decoded; scheduleConversion();
  } catch (failure) {
    if (current !== generation) return;
    converting.value = false;
    if (!wordmark && previous && !restored) {
      // An unreadable replacement must not discard the previous crop.
      emit('draft', previous);
      void loadFile(previous.file, false, previous);
    } else if (!wordmark) removeFile();
    error.value = failure.message;
  }
}

/** @brief Capture a pointer to pan the crop, with sliders available for keyboard users. */
function startDrag(event) {
  if (props.disabled || !crop.value || event.button !== 0) return;
  const rect = event.currentTarget.getBoundingClientRect();
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, px: positionX.value, py: positionY.value, rect };
  event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault();
}
/** @brief Clamp pointer movement to valid image coordinates while retaining the selected aspect. */
function moveDrag(event) {
  if (!drag || props.disabled || event.pointerId !== drag.id || !crop.value) return;
  const image = source.value, r = crop.value;
  const dx = (event.clientX - drag.x) * image.width / drag.rect.width;
  const dy = (event.clientY - drag.y) * image.height / drag.rect.height;
  if (image.width > r.width) positionX.value = Math.min(1, Math.max(0, drag.px + dx / (image.width - r.width)));
  if (image.height > r.height) positionY.value = Math.min(1, Math.max(0, drag.py + dy / (image.height - r.height)));
}
/** @brief Release pointer capture when dragging completes or is cancelled. */
function endDrag(event) {
  if (drag?.id !== event.pointerId) return;
  if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  drag = null;
}
watch(Object.values(controls), () => {
  if (!source.value) return;
  error.value = '';
  if (props.draft) stageDraft(props.draft.file);
  scheduleConversion();
}, { flush: 'sync' });
watch(() => props.kind, reset);
onMounted(() => {
  drawFrame();
  if (props.walle) loadFile(null, true);
  else if (props.draft) loadFile(props.draft.file, false, props.draft);
});
onBeforeUnmount(reset);
</script>

<style scoped>
.oled-media { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; margin-top: 16px; min-width: 0; }
.oled-preview-column, .oled-settings-column { min-width: 0; display: grid; align-content: start; gap: 10px; }
@container accessory-content (min-width: 540px) {
  .oled-media { grid-template-columns: minmax(0, 4fr) minmax(0, 5fr); gap: 20px; }
  .oled-preview-column { grid-column: 1; grid-row: 1; position: sticky; top: 0; align-self: start; }
  .oled-settings-column { grid-column: 2; grid-row: 1; }
}
.oled-file { display: grid; gap: 8px; font-size: 11px; }
.oled-file input { width: 100%; font-size: 11px; }
.oled-panel { padding: 10px; border: 1px solid var(--border); border-radius: 8px; background: #03080b; }
.oled-panel canvas { display: block; width: 100%; height: auto; aspect-ratio: 8/3; image-rendering: pixelated; }
.oled-controls { display: grid; gap: 10px; min-width: 0; margin: 0; padding: 12px; border: 1px solid var(--border); border-radius: 8px; }
.oled-controls legend { font-size: 11px; color: var(--muted); padding: 0 5px; }
.oled-controls label { display: grid; grid-template-columns: minmax(80px, 1fr) minmax(65px, 1fr) auto; align-items: center; gap: 8px; font-size: 11px; }
.oled-controls input[type="range"], .oled-controls select { width: 100%; min-width: 0; }
.oled-controls select { grid-column: 2 / -1; }
.oled-controls output { min-width: 35px; text-align: right; font-variant-numeric: tabular-nums; }
.oled-controls .oled-toggle { display: flex; }
.oled-controls button { justify-self: start; }
.oled-crop-stage { display: flex; justify-content: center; background: #03080b; border-radius: 6px; padding: 8px; }
.oled-crop-stage canvas { display: block; max-width: 100%; height: auto; object-fit: contain; touch-action: none; cursor: move; }
.oled-hint { margin: 0; color: var(--muted); font-size: 10px; line-height: 1.6; }
.oled-file-status { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--secondary); }
.oled-file-status [role="status"] { flex: none; color: var(--warning); }
.oled-file-status button { flex: none; min-width: 24px; min-height: 24px; padding: 0; color: var(--muted); }
.oled-filename { overflow-wrap: anywhere; }
[role="alert"] { color: var(--danger, #ff9191); font-size: 11px; }
</style>
