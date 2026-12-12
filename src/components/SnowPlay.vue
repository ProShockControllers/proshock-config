<template>
  <Teleport defer :to="gate ? '.gate-theme-toggle' : '.app-header-actions'">
    <div class="snow-tools" role="group" aria-label="Snow tools">
      <button type="button" class="icon-button snow-pause" :title="pauseLabel" :aria-label="pauseLabel"
        @click="toggleSnow">
        <Play v-if="paused" class="icon" aria-hidden="true" />
        <Pause v-else class="icon" aria-hidden="true" />
      </button>
      <button type="button" class="icon-button snow-shovel" :aria-pressed="armed"
        title="Snow shovel" aria-label="Snow shovel" @click="toggleShovel">
        <span class="snow-shovel-icon" aria-hidden="true" v-html="shovelSvg"></span>
      </button>
      <button type="button" class="icon-button snow-clear" title="Clear snow" aria-label="Clear snow" @click="clearSnow">
        <BrushCleaning class="icon" aria-hidden="true" />
      </button>
    </div>
  </Teleport>
  <Teleport defer :to="gate ? '.connection-gate' : 'body'">
    <canvas ref="canvas" aria-hidden="true" class="snow-canvas"></canvas>
    <div v-if="armed" class="snow-input" aria-hidden="true"
      @pointerenter="move" @pointerdown="start" @pointermove="move" @pointerup="release" @pointercancel="cancel"
      @pointerleave="leave" @contextmenu.prevent="exitShovel"></div>
    <svg v-if="armed && cursor" class="snow-cursor" aria-hidden="true" viewBox="0 0 440 480"
      :style="{ transform: cursor.transform }">
      <use :href="'#snow-shovel-' + cursor.frame" />
    </svg>
    <div v-if="armed" class="snow-hint" role="status">Drag to scoop and push, release to throw · Esc to exit</div>
    <div v-if="shelf" class="snow-shelf" role="toolbar" aria-label="Snowfall">
      <button type="button" @click="toggleSnow">
        <Snowflake class="icon" aria-hidden="true" />
        <span>{{ pauseLabel }}</span>
        <Play v-if="paused" class="menu-icon" aria-hidden="true" />
        <Pause v-else class="menu-icon" aria-hidden="true" />
      </button>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { BrushCleaning, Pause, Play, Snowflake } from "@lucide/vue";
import shovelSvg from "../assets/snow-shovel.svg?raw";
import { currentTheme } from "../theme.js";
import { SnowBank, SnowField } from "../snow.js";
import { drawSnow } from "../snow-render.js";

const props = defineProps({ gate: Boolean, shelf: Boolean, page: String });
const canvas = ref(null);
const cursor = shallowRef(null);
const armed = ref(false);
const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
const pauseKey = "proshock4.webhid.snowPaused";
const paused = ref(initialPause());
const pauseLabel = computed(() => paused.value ? "Resume snow" : "Pause snow");
const field = new SnowField();
let cache = new WeakMap();
let ctx, frame, resize, observer, lastTime, pointerId;
let dirty = true;
let seed = true;

/** @brief Keep both controls in sync across reloads and connection overlay changes in this tab. */
function initialPause() {
  try {
    if (sessionStorage.getItem(pauseKey) === "true") return true;
  } catch { /* Storage may be disabled. */ }
  return motion.matches;
}

/** @brief Pause ambient snow independently of the shovel and the existing drifts. */
function toggleSnow() {
  paused.value = !paused.value;
  try {
    if (paused.value) sessionStorage.setItem(pauseKey, "true");
    else sessionStorage.removeItem(pauseKey);
  } catch { /* Keep the controls usable without storage. */ }
}

// Only standalone panels and bottom bars catch snow, never navigation or row dividers.
const ledges = [
  [".about-footer", 8],
  [".roundness-stick, .response-trigger, .curve-editor, .rc-stick-card", 10],
  [".controller-stage, .assignment-panel, .manual-card, .community-card, .firmware-install-stage", 11],
  [".empty-state .primary, .firmware-entry-action, .snow-ledge", 9],
  [".configurator-apply-footer, .snow-shelf", 15],
];
// System settings use just the footer, even when the direction preview scrolls into view.
const excludedParents = [".system-settings", ...ledges.map(([selector]) => selector)].join(", ");

/** @brief Keep each element's own snow while it moves, including on nested scroll. */
function layout() {
  const el = canvas.value;
  const width = el.clientWidth, height = el.clientHeight;
  const ratio = Math.min(1.5, window.devicePixelRatio);
  if (el.width !== Math.round(width * ratio) || el.height !== Math.round(height * ratio)) {
    el.width = Math.round(width * ratio);
    el.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const banks = [];
  const header = props.gate ? null : document.querySelector(".app-header");
  const top = header?.getBoundingClientRect().bottom ?? 0;
  const footer = props.gate ? null : document.querySelector(".configurator-apply-footer");
  const bottom = footer?.getBoundingClientRect().top ?? height;

  function add(key, x, y, span, limit) {
    let bank = cache.get(key);
    if (!bank) {
      bank = new SnowBank(span, limit, seed);
      cache.set(key, bank);
      if (key !== el) resize.observe(key);
    }
    bank.place(x, y, span);
    banks.push(bank);
  }

  const groups = props.gate ? [[".connection-gate-panel, .snow-shelf", 14]] : ledges;
  for (const [selector, limit] of groups) {
    for (const target of document.querySelectorAll(selector)) {
      if (target.parentElement?.closest(excludedParents)) continue;
      const rect = target.getBoundingClientRect();
      const y = rect.top;
      if (!rect.height || rect.width < 20 || rect.right < 0 || rect.left > width) continue;
      if (y - limit <= top || (target !== footer && y >= bottom)) continue;
      const inset = target.classList.contains("snow-shelf") ? 10 : 0;
      add(target, rect.left + inset, y, rect.width - inset * 2, limit);
    }
  }
  if (!footer) add(el, 0, height - 1, width, 26);
  field.layout(width, height, banks);
  dirty = false;
}

/** @brief Coalesce layout events and stop requesting frames when no motion remains. */
function schedule() {
  if (!frame && !document.hidden) frame = requestAnimationFrame(paint);
}
function invalidate() {
  dirty = true;
  schedule();
}

/** @brief Cap ambient animation at 30 fps. Pointer play uses display cadence. */
function paint(now) {
  frame = 0;
  const elapsed = Math.max(0, now - lastTime);
  if (dirty) layout();
  else if (!paused.value && !armed.value && elapsed < 32) return schedule();
  lastTime = now;
  field.step(Math.min(elapsed, 50) / 1000, !paused.value);
  drawSnow(ctx, field, currentTheme.value === "light", paused.value);
  if (!paused.value || field.flakes.some(f => f.tossed)) schedule();
}

/** @brief Reset snow without changing the skin, controller, or automatic fall setting. */
function clearSnow() {
  seed = false;
  field.clear();
  if (cursor.value) cursor.value = { ...cursor.value, frame: field.shovelFrame };
  // Discard offscreen banks too, including panels revisited after scrolling.
  cache = new WeakMap();
  invalidate();
  drawSnow(ctx, field, currentTheme.value === "light", paused.value);
}

/** @brief Catch a single primary pointer and scoop the first shovelful on press. */
function start(event) {
  if (event.button !== 0 || pointerId != null) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  pointerId = event.pointerId;
  cursor.value = null;
  move(event);
}

/** @brief Estimate the flick from successive pointer coordinates in CSS pixels per second. */
function move(event) {
  if (pointerId != null && pointerId !== event.pointerId) return;
  const x = event.clientX, y = event.clientY;
  const prev = cursor.value;
  const dt = prev ? Math.max(8, event.timeStamp - prev.time) / 1000 : 0;
  const vx = dt ? (x - prev.x) / dt : 0;
  const vy = dt ? (y - prev.y) / dt : 0;
  if (pointerId != null) field.scoop(x, y, prev?.x, prev?.y);
  // The sloped lip extends 12 px below its center. Keep its lower corner on screen.
  const scale = Math.min(1, Math.max(.55, y / 105));
  const edgeY = Math.min(y, field.height - 12);
  const transform = `translate(${x - 23}px, ${edgeY - 105}px) scale(${scale})`;
  cursor.value = { x, y, time: event.timeStamp, vx, vy, transform, frame: field.shovelFrame };
  schedule();
}

/** @brief A short stop before release drops the directional part of the impulse. */
function release(event) {
  if (event.pointerId !== pointerId) return;
  const prev = cursor.value;
  const flick = event.timeStamp - prev.time < 120;
  field.toss(event.clientX, event.clientY, flick ? prev.vx : 0, flick ? prev.vy : 0);
  pointerId = null;
  move(event);
}

function leave() {
  if (pointerId == null) cursor.value = null;
}
function cancel() {
  pointerId = null;
  cursor.value = null;
  field.load = 0;
  schedule();
}
function exitShovel() {
  armed.value = false;
  cancel();
}
function toggleShovel() {
  if (armed.value) exitShovel();
  else armed.value = true;
}
function onKey(event) {
  if (armed.value && event.key === "Escape") {
    event.stopPropagation();
    exitShovel();
  }
}
function visibility() {
  if (document.hidden) {
    cancelAnimationFrame(frame);
    frame = 0;
    exitShovel();
  } else invalidate();
}
function motionChanged() {
  paused.value = initialPause();
}

watch([paused, currentTheme], schedule);
watch(() => props.page, exitShovel);

/** @brief Observe structure, not per-report text or SVG attribute mutations. */
onMounted(() => {
  ctx = canvas.value.getContext("2d");
  resize = new ResizeObserver(invalidate);
  resize.observe(document.body);
  observer = new MutationObserver(records => {
    if (records.some(record => record.addedNodes[0]?.nodeType === 1 || record.removedNodes[0]?.nodeType === 1)) invalidate();
  });
  observer.observe(document.querySelector("#app"), { childList: true, subtree: true });
  window.addEventListener("resize", invalidate);
  window.addEventListener("scroll", invalidate, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", exitShovel);
  document.addEventListener("visibilitychange", visibility);
  motion.addEventListener("change", motionChanged);
  layout();
  if (!paused.value) field.populate();
  lastTime = performance.now();
  schedule();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  observer.disconnect();
  resize.disconnect();
  window.removeEventListener("resize", invalidate);
  window.removeEventListener("scroll", invalidate, true);
  window.removeEventListener("keydown", onKey, true);
  window.removeEventListener("blur", exitShovel);
  document.removeEventListener("visibilitychange", visibility);
  motion.removeEventListener("change", motionChanged);
});
</script>
