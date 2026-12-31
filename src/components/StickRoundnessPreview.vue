<template>
  <section class="roundness-preview" :class="{ 'roundness-preview--compact': compact }">
    <header v-if="!positionOnly" class="roundness-toolbar">
      <div v-if="!compact || active">
        <strong v-if="!compact">Stick roundness</strong>
        <small>{{ active ? "Rotate both sticks around the full outer gate" : "Start to capture 16 outer directions" }}</small>
      </div>
      <div>
        <button
          type="button" :class="{ active }" :disabled="!available"
          :title="!available ? 'Connect and apply pending changes before testing.' : undefined"
          @click="toggle"
        >
          {{ active ? "Stop test" : "Test roundness" }}
        </button>
        <button v-if="testSession && hasSamples && !active" type="button" @click="details.showModal()">Test details</button>
        <button type="button" :disabled="!hasSamples" @click="clear">Reset</button>
      </div>
    </header>

    <div class="roundness-stick-grid">
      <article v-for="(stick, index) in sticks" :key="stick.label" class="roundness-stick">
        <header>
          <strong>{{ stick.label }}</strong>
          <span v-if="showSummary && stick.result.complete" class="test-error" title="Roundness error">
            {{ formatError(stick.result.errorPercent) }}
          </span>
          <span v-else-if="showResults">{{ stick.result.coverage }}/16</span>
        </header>
        <svg viewBox="-116 -116 232 232" role="img" :aria-label="`${stick.label} position and roundness`">
          <circle cx="0" cy="0" r="100" class="roundness-target-circle" />
          <line x1="-100" y1="0" x2="100" y2="0" />
          <line x1="0" y1="-100" x2="0" y2="100" />
          <polygon
            v-if="!positionOnly && stick.result.coverage === 16"
            :points="stick.trace"
            class="roundness-trace"
          />
          <circle v-if="liveAvailable" :cx="stick.x * 100" :cy="stick.y * 100" r="6" class="roundness-position-dot" />
        </svg>
        <dl v-if="showResults && !testSession">
          <div>
            <dt>Roundness error</dt>
            <dd>{{ formatError(stick.result.errorPercent) }}</dd>
          </div>
          <div>
            <dt>Radius min / max</dt>
            <dd>{{ formatRange(stick.result) }}</dd>
          </div>
        </dl>
      </article>
    </div>

    <dialog v-if="showSummary" ref="details" class="stick-dialog" aria-label="Stick roundness" @click.self="details.close()">
      <div>
        <header>
          <h2>Stick roundness</h2>
          <button type="button" @click="details.close()">Done</button>
        </header>
        <table>
          <thead>
            <tr>
              <th scope="col">{{ sticks[0].result.target ? "Processed" : "Raw" }}</th>
              <th v-for="stick in sticks" :key="stick.label" scope="col">{{ stick.label }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in detailRows" :key="row.title">
              <th scope="row">{{ row.title }}</th>
              <td v-for="stick in sticks" :key="stick.label">{{ row.value(stick) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="sticks[0].result.target">Roundness compares against a circle. Shape error uses the applied shape and curve endpoint.</p>
        <p v-if="sticks.some(stick => !stick.result.complete)">Cover all 16 directions to measure roundness.</p>
      </div>
    </dialog>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { createRoundnessSession } from "../stick-tests.js";

const props = defineProps({
  stickValues: { type: Array, required: true },
  testSession: { type: Object, default: null },
  compact: { type: Boolean, default: false },
  positionOnly: { type: Boolean, default: false },
  liveAvailable: { type: Boolean, default: true },
});

// Calibration and diagnostics keep their own, component-local captures.
const session = props.testSession ?? createRoundnessSession();
const { available, active, results, hasSamples, toggle, clear } = session;
const details = ref(null);
const showSummary = computed(() => props.testSession && !active.value && hasSamples.value);
const showResults = computed(() => !props.positionOnly && (!props.compact || active.value || hasSamples.value));

const sticks = computed(() => [0, 1].map((index) => {
  const offset = index * 2;
  return {
    label: index ? "Right stick" : "Left stick",
    x: clamp(props.stickValues[offset]),
    y: clamp(props.stickValues[offset + 1]),
    result: results.value[index],
    trace: results.value[index].trace,
  };
}));

/**
 * Clamp a live coordinate to the visual range while preserving finite input.
 */
function clamp(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(-1.1, Math.min(1.1, numeric)) : 0;
}

/** @brief Show shape statistics only for the processed input source. */
const detailRows = computed(() => {
  const processed = !!results.value[0].target;
  const rows = [
    { title: "Roundness error", value: ({ result }) => formatError(result.errorPercent) },
    { title: "Coverage", value: ({ result }) => `${result.coverage}/16` },
    { title: "Live radius", value: ({ x, y }) => Math.hypot(x, y).toFixed(3) },
    { title: "Radius min / max", value: ({ result }) => formatRange(result) },
  ];
  if (processed) {
    rows.push(
      { title: "Shape error", value: ({ result }) => result.target.complete ? formatError(result.target.errorPercent) : "—" },
      { title: "Shape coverage", value: ({ result }) => `${result.target.coverage}/16` },
      { title: "Adjusted sectors", value: ({ result }) => `${result.adjusted}/16` },
    );
  }
  return rows;
});

function formatError(value) {
  return value == null ? "—" : `${value.toFixed(1)}%`;
}

function formatRange(result) {
  if (result.minRadius == null || result.maxRadius == null) {
    return "—";
  }
  return `${result.minRadius.toFixed(3)} / ${result.maxRadius.toFixed(3)}`;
}

watch(() => props.stickValues, session.record, { deep: true });
onBeforeUnmount(session.stop);
</script>
