<template>
  <div class="stick-pair">
    <article v-for="(stick, index) in sticks" :key="stick.label" class="stick-panel stick-shape">
      <header class="stick-panel-heading">
        <h2>{{ stick.heading }}</h2>
        <div class="shape-tools">
          <select :aria-label="stick.heading" :value="stick.preset" @change="selectPreset(index, $event.target.value)">
            <option v-for="option in presets" :key="option.id" :value="option.id">{{ option.label }}</option>
            <option v-if="stick.modified" value="restore">Restore preset</option>
          </select>
          <button type="button" aria-haspopup="dialog" :aria-label="stick.sectorLabel" @click="openTable(index)">
            Sector values
          </button>
        </div>
      </header>
      <StickShapePlot
        :label="stick.label" :index="index" :values="stick.shape" :endpoint="stick.endpoint"
        :measurement="measurements[index]" :snapshot="snapshot"
        @edit="(sector, value) => updateSector(index, sector, value)"
      />
      <label v-if="stick.preset !== USER_SHAPE_PRESET.CUSTOM" class="shape-overflow">
        <span>Corner overflow</span>
        <input
          type="range" min="0" max="100" step="1" :value="stick.overflow"
          :aria-label="stick.overflowLabel" :aria-valuetext="`${stick.overflow}%`"
          :style="{ '--fill': `${stick.overflow}%` }"
          @input="setOverflow(index, $event.target.valueAsNumber)"
        >
        <output>{{ stick.overflow }}%</output>
      </label>
    </article>
  </div>

  <!-- Live HID frames must not replace partially typed numbers before the change event. -->
  <dialog v-memo="[sticks]" ref="table" class="stick-dialog sector-dialog" aria-label="Sector values" @click.self="table.close()">
    <div>
      <header>
        <h2>Sector values</h2>
        <button type="button" @click="table.close()">Done</button>
      </header>
      <table>
        <thead>
          <tr><th scope="col">Direction</th><th v-for="stick in sticks" :key="stick.label" scope="col">{{ stick.label }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="sector in sectors" :key="sector">
            <th scope="row">{{ sectorDirection(sector) }}</th>
            <td v-for="(stick, index) in sticks" :key="stick.label">
              <input
                type="number" step="1" inputmode="numeric"
                :min="USER_SHAPE_Q15_DEFAULT" :max="sectorLimitQ15(sector)" :disabled="sector % 4 === 0"
                :data-stick="index" :aria-label="`${stick.label} sector ${sector} raw value`"
                :value="stick.shape[sector]"
                @change="commitNumber(index, sector, $event.target)"
                @keydown.enter.prevent="$event.target.blur()"
              >
            </td>
          </tr>
        </tbody>
      </table>
      <p>Four cardinal directions are fixed at 32768.</p>
    </div>
  </dialog>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { ROUNDNESS_SECTOR_COUNT } from "../protocol.js";
import {
  USER_SHAPE_Q15_DEFAULT,
  USER_SHAPE_PRESET,
  boundedSectorQ15,
  sectorLimitQ15,
  createUserShapePreset,
  detectShapeMode,
  shapeAtOverflow,
  shapeOverflowPercent,
} from "../roundness-editor.js";
import StickShapePlot from "./StickShapePlot.vue";

const props = defineProps({
  profile: { type: Object, required: true },
  targets: { type: Array, required: true },
  measurements: { type: Array, required: true },
  snapshot: { type: Object, default: null },
});
const emit = defineEmits(["update"]);
const table = ref(null);
const sectors = Array.from({ length: ROUNDNESS_SECTOR_COUNT }, (_, index) => index);
const presets = [
  { id: USER_SHAPE_PRESET.CIRCLE, label: "Circle shape" },
  { id: USER_SHAPE_PRESET.SQUIRCLE, label: "Rounded square" },
  { id: USER_SHAPE_PRESET.SQUARE, label: "Square shape" },
  { id: USER_SHAPE_PRESET.OCTAGON, label: "Octagon shape" },
  { id: USER_SHAPE_PRESET.CUSTOM, label: "Custom shape" },
];

// Identical rays can belong to different preset paths during a slider gesture.
const selectedPresets = ref([]);
watch(() => props.profile, () => { selectedPresets.value = []; });
const sticks = computed(() => props.targets.map(({ shape, endpoint }, index) => {
  const preset = selectedPresets.value[index] ?? detectShapeMode(shape);
  const defaults = createUserShapePreset(preset);
  return {
    label: index ? "Right stick" : "Left stick",
    heading: index ? "Right stick shape" : "Left stick shape",
    sectorLabel: index ? "Right stick sector values" : "Left stick sector values",
    overflowLabel: index ? "Right stick corner overflow" : "Left stick corner overflow",
    shape, endpoint, preset,
    overflow: shapeOverflowPercent(shape),
    modified: preset !== USER_SHAPE_PRESET.CUSTOM && shape.some((v, i) => v !== defaults[i]),
  };
}));

/** @brief Focus the requested column without hiding the other stick. */
function openTable(index) {
  table.value.showModal();
  const input = table.value.querySelector(`input[data-stick="${index}"]:enabled`);
  input?.focus({ preventScroll: true });
  input?.select();
  table.value.scrollTop = 0;
}

/** @brief Keep the existing shape when switching to custom mode. */
function selectPreset(index, name) {
  const preset = name === "restore" ? sticks.value[index].preset : name;
  selectedPresets.value[index] = preset;
  if (preset !== USER_SHAPE_PRESET.CUSTOM) applyShape(index, createUserShapePreset(preset));
}

/** @brief Adjust a single stick along its selected preset path. */
function setOverflow(index, percent) {
  const { preset } = sticks.value[index];
  if (preset === USER_SHAPE_PRESET.CUSTOM || !Number.isFinite(percent)) return;
  selectedPresets.value[index] = preset;
  applyShape(index, shapeAtOverflow(preset, percent));
}

/** @brief A point edit only changes the selected stick to custom mode. */
function updateSector(index, sector, rawValue) {
  const next = sticks.value[index].shape.slice();
  const scale = boundedSectorQ15(rawValue, sector);
  if (next[sector] === scale) return;
  selectedPresets.value[index] = USER_SHAPE_PRESET.CUSTOM;
  next[sector] = scale;
  applyShape(index, next);
}

/** @brief Expand legacy presets only on edit, keeping unchanged raw profiles intact. */
function applyShape(stickIndex, next) {
  const stored = props.profile.stick_shape[stickIndex].scale_q15;
  next.forEach((scaleQ15, sector) => {
    if (scaleQ15 !== stored[sector]) emit("update", { stickIndex, sector, scaleQ15 });
  });
}

/** @brief Bound the complete number on commit, so five-digit input remains possible. */
function commitNumber(index, sector, input) {
  const value = Number.isFinite(input.valueAsNumber)
    ? boundedSectorQ15(input.valueAsNumber, sector) : sticks.value[index].shape[sector];
  input.value = value;
  updateSector(index, sector, value);
}

/** @brief Report directions in post-flip, clockwise output coordinates. */
function sectorDirection(sector) {
  return { 0: "Right", 4: "Down", 8: "Left", 12: "Up" }[sector] || `${sector * 22.5}°`;
}
</script>
