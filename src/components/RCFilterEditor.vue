<template>
  <article class="stick-panel rc-stick-card" :aria-label="heading">
    <header class="stick-panel-heading">
      <h2>{{ heading }}</h2>
      <button
        type="button" class="rc-reset-button" title="Restore RC defaults"
        :aria-label="stickIndex ? 'Reset right stick filter' : 'Reset left stick filter'"
        :disabled="isDefault" @click="resetFilter"
      >Reset</button>
    </header>
    <section class="rc-stage">
      <div class="rc-stage-heading">
        <div class="help-label"><strong>Smoothing</strong><HelpTip id="R12" /></div>
        <label class="rc-stage-switch">
          <input
            type="checkbox"
            role="switch"
            aria-label="Smoothing"
            :checked="hasFlag(rc, STICK_RC_FLAG_SMOOTHING)"
            @change="setFlag(STICK_RC_FLAG_SMOOTHING, $event.target.checked)"
          >
          <span class="rc-switch-track" aria-hidden="true"></span>
        </label>
      </div>
      <RcFrequencyControl
        label="Smoothing cutoff"
        :disabled="!hasFlag(rc, STICK_RC_FLAG_SMOOTHING)"
        :alpha-q15="rc.smoothing_alpha_q15"
        @update="setCutoff('smoothing_alpha_q15', $event)"
      />
    </section>

    <section class="rc-stage">
      <div class="rc-stage-heading">
        <div class="help-label"><strong>Boost</strong><HelpTip id="R13" /></div>
        <label class="rc-stage-switch">
          <input
            type="checkbox"
            role="switch"
            aria-label="Boost"
            :checked="hasFlag(rc, STICK_RC_FLAG_BOOST)"
            @change="setFlag(STICK_RC_FLAG_BOOST, $event.target.checked)"
          >
          <span class="rc-switch-track" aria-hidden="true"></span>
        </label>
      </div>
      <RcFrequencyControl
        label="Fast cutoff"
        help-id="R14"
        :disabled="!hasFlag(rc, STICK_RC_FLAG_BOOST)"
        :alpha-q15="rc.boost_fast_alpha_q15"
        :minimum-hz="slowHz(rc) + 1"
        @update="setCutoff('boost_fast_alpha_q15', $event)"
      />
      <RcFrequencyControl
        label="Slow cutoff"
        :disabled="!hasFlag(rc, STICK_RC_FLAG_BOOST)"
        :alpha-q15="rc.boost_slow_alpha_q15"
        :maximum-hz="fastHz(rc) - 1"
        @update="setCutoff('boost_slow_alpha_q15', $event)"
      />
      <div class="rc-control-row">
        <span class="rc-coefficient" tabindex="0">
          <span class="help-label"><strong>Boost gain</strong><HelpTip id="R15" /></span>
          <small>Q8.8 {{ rc.boost_gain_q8_8 }}</small>
        </span>
        <input
          type="range"
          aria-label="Boost gain"
          min="0"
          max="2"
          step="0.01"
          :disabled="!hasFlag(rc, STICK_RC_FLAG_BOOST)"
          :value="rc.boost_gain_q8_8 / 256"
          :style="{ '--fill': `${rc.boost_gain_q8_8 / 512 * 100}%` }"
          @input="setGain($event.target)"
        >
        <input
          class="rc-number-input"
          type="number"
          aria-label="Boost gain exact value"
          min="0"
          max="2"
          step="0.01"
          :disabled="!hasFlag(rc, STICK_RC_FLAG_BOOST)"
          :value="(rc.boost_gain_q8_8 / 256).toFixed(2)"
          @change="setGain($event.target)"
        >
        <span>×</span>
      </div>
    </section>

    <div class="rc-chart-shell">
      <canvas ref="chartCanvas" :aria-label="stickIndex ? 'Right stick frequency response' : 'Left stick frequency response'"></canvas>
    </div>
  </article>
</template>

<script setup>
import { currentTheme } from "../theme.js";
import {
  Chart,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  LogarithmicScale,
  PointElement,
  Tooltip,
} from "chart.js";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import {
  STICK_RC_FLAG_BOOST,
  STICK_RC_FLAG_SMOOTHING,
  createDefaultStickRc,
} from "../protocol.js";
import {
  RC_MAX_CUTOFF_HZ,
  RC_MIN_CUTOFF_HZ,
  alphaQ15ToCutoffHz,
  cutoffHzToAlphaQ15,
  stickRcFrequencySeries,
} from "../rc-filter.js";
import RcFrequencyControl from "./RcFrequencyControl.vue";
import HelpTip from "./HelpTip.vue";
import { currentLocale, translate } from "../i18n.js";

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  LogarithmicScale,
  Tooltip,
  Legend,
);

const props = defineProps({
  rc: { type: Object, required: true },
  stickIndex: { type: Number, required: true },
});
const emit = defineEmits(["update"]);
const heading = computed(() => props.stickIndex ? "Right stick RC filter" : "Left stick RC filter");
const chartCanvas = ref(null);
let chart = null;
const defaults = createDefaultStickRc();
const filterFields = ["flags", "smoothing_alpha_q15", "boost_fast_alpha_q15", "boost_slow_alpha_q15", "boost_gain_q8_8"];
const isDefault = computed(() => filterFields.every((key) => props.rc[key] === defaults[key]));

function hasFlag(rc, flag) {
  return (rc.flags & flag) !== 0;
}

function fastHz(rc) {
  return Math.round(alphaQ15ToCutoffHz(rc.boost_fast_alpha_q15));
}

function slowHz(rc) {
  return Math.round(alphaQ15ToCutoffHz(rc.boost_slow_alpha_q15));
}

/** @brief Reset only the filter. The anti-deadzone shares its wire block. */
function resetFilter() {
  if (isDefault.value) return;
  const next = { ...props.rc };
  for (const key of filterFields) next[key] = defaults[key];
  emit("update", next);
}

/** @brief Enable one stage without disturbing the adjacent stage. */
function setFlag(flag, enabled) {
  const flags = enabled ? props.rc.flags | flag : props.rc.flags & ~flag;
  emit("update", { ...props.rc, flags });
}

/** @brief Bound the two cutoff frequencies in both Hz and quantized firmware units. */
function setCutoff(field, cutoffHz) {
  const minimum = field === "boost_fast_alpha_q15" ? slowHz(props.rc) + 1 : RC_MIN_CUTOFF_HZ;
  const maximum = field === "boost_slow_alpha_q15" ? fastHz(props.rc) - 1 : RC_MAX_CUTOFF_HZ;
  const hz = Math.max(minimum, Math.min(maximum, Math.round(cutoffHz)));
  let value = cutoffHzToAlphaQ15(hz);
  if (field === "boost_fast_alpha_q15") value = Math.max(value, props.rc.boost_slow_alpha_q15 + 1);
  if (field === "boost_slow_alpha_q15") value = Math.min(value, props.rc.boost_fast_alpha_q15 - 1);
  emit("update", { ...props.rc, [field]: value });
}

/** @brief Commit the same bounded gain from the slider or exact input. */
function setGain(input) {
  const gain = Number.isFinite(input.valueAsNumber)
    ? Math.max(0, Math.min(512, Math.round(input.valueAsNumber * 256)))
    : props.rc.boost_gain_q8_8;
  input.value = (gain / 256).toFixed(2);
  if (gain !== props.rc.boost_gain_q8_8) emit("update", { ...props.rc, boost_gain_q8_8: gain });
}

/** @brief Build response curves for the selected stick and the 0 dB guide. */
function responseDatasets() {
  const colors = currentTheme.value === "light" ? ["#006b91", "#995600"] : ["#55d6ff", "#ffb020"];
  const stageStyle = {
    Smoothing: { borderDash: [3, 4], borderWidth: 1.4 },
    Boost: { borderDash: [8, 4], borderWidth: 1.4 },
    Final: { borderDash: [], borderWidth: 2.5 },
  };
  const datasets = stickRcFrequencySeries([props.rc]).map((series) => {
    const stickIndex = props.stickIndex;
    return {
      label: translate(series.stage),
      data: series.points,
      borderColor: colors[stickIndex],
      ...stageStyle[series.stage],
      pointRadius: 0,
      tension: 0,
    };
  });
  datasets.push({
    label: translate("0 dB reference"),
    data: [{ x: 1, y: 0 }, { x: 4000, y: 0 }],
    borderColor: currentTheme.value === "light" ? "#586d82" : "rgba(255,255,255,.72)",
    borderDash: [2, 3],
    borderWidth: 1.5,
    pointRadius: 0,
  });
  return datasets;
}

/** @brief Redraw only this side when its filter, theme or language changes. */
function updateChart() {
  if (!chart) return;
  chart.data.datasets = responseDatasets();
  chart.options.scales.x.title.text = translate("Frequency (Hz)");
  chart.options.scales.y.title.text = translate("Magnitude (dB)");
  const light = currentTheme.value === "light";
  chart.options.plugins.legend.labels.color = light ? "#455d75" : "#aebdca";
  for (const axis of Object.values(chart.options.scales)) {
    axis.title.color = axis.ticks.color = light ? "#586d82" : "#7f91a1";
    axis.grid.color = (context) => context.tick.value === 0
      ? (light ? "rgba(25,49,75,.5)" : "rgba(255,255,255,.5)")
      : (light ? "rgba(25,49,75,.13)" : "rgba(255,255,255,.055)");
  }
  chart.update("none");
}

onMounted(() => {
  chart = new Chart(chartCanvas.value, {
    type: "line",
    data: { datasets: responseDatasets() },
    options: {
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "nearest", intersect: false },
      plugins: {
        legend: { labels: { color: "#aebdca", boxWidth: 18, boxHeight: 2, filter: (item) => item.datasetIndex < 3 } },
        tooltip: {
          callbacks: {
            title: (items) => `${Math.round(items[0].parsed.x)} Hz`,
            label: (item) => `${item.dataset.label}: ${item.parsed.y.toFixed(2)} dB`,
          },
        },
      },
      scales: {
        x: {
          type: "logarithmic",
          min: 1,
          max: 4000,
          title: { display: true, text: translate("Frequency (Hz)"), color: "#7f91a1" },
          ticks: { color: "#7f91a1", maxTicksLimit: 5 },
          grid: { color: "rgba(255,255,255,.055)" },
        },
        y: {
          suggestedMin: -30,
          suggestedMax: 6,
          title: { display: true, text: translate("Magnitude (dB)"), color: "#7f91a1" },
          ticks: { color: "#7f91a1", callback: (value) => `${value} dB` },
          grid: { color: (context) => context.tick.value === 0 ? "rgba(255,255,255,.5)" : "rgba(255,255,255,.055)" },
        },
      },
    },
  });
  updateChart();
});

watch([...filterFields.map((key) => () => props.rc[key]), currentLocale, currentTheme], updateChart);
onUnmounted(() => chart?.destroy());
</script>
