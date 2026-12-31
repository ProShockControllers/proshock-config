import { computed, ref, shallowRef, watch } from "vue";
import {
  analyzeRoundnessAgainstTarget,
  analyzeRoundnessCapture,
  createRoundnessCapture,
  recordRoundnessSample,
  roundnessTracePoints,
} from "./roundness.js";
import { effectiveShape, shapeRadiusAt, USER_SHAPE_Q15_DEFAULT } from "./roundness-editor.js";
import { responseGeometry } from "./response-plot.js";

/** @brief Project the editable shape and curve into the same output space as the firmware. */
export function stickTarget(profile, index) {
  const shape = effectiveShape(profile?.stick_shape?.[index]?.scale_q15);
  const response = profile?.stick_response?.[index];
  const endpoint = response
    ? responseGeometry(response, profile.stick_rc?.[index]).nodes.at(-1).output
    : 1;
  return { shape, endpoint };
}

/** @brief Keep the circularity test and the configured output envelope distinct. */
function emptyCapture() {
  return { circle: createRoundnessCapture(), edge: createRoundnessCapture() };
}

/** @brief Keep both sticks' measurements for one input source in memory. */
export function createRoundnessSession(available = computed(() => true), targets = null) {
  const active = ref(false);
  const captures = shallowRef([emptyCapture(), emptyCapture()]);
  const hasSamples = computed(() => captures.value.some(({ circle, edge }) =>
    circle.sampleCount || edge.sampleCount));

  const results = computed(() => captures.value.map(({ circle, edge }, index) => {
    const result = { ...analyzeRoundnessCapture(circle), trace: roundnessTracePoints(circle) };
    if (!targets) return result;

    // The largest sample in a bin need not lie on its central ray.
    const { shape, endpoint } = targets.value[index];
    const radii = edge.angles.map((angle) => endpoint * shapeRadiusAt(shape, angle));
    return {
      ...result,
      edge,
      target: analyzeRoundnessAgainstTarget(edge, radii),
      adjusted: shape.filter((v) => v !== USER_SHAPE_Q15_DEFAULT).length,
    };
  }));

  /** @brief Record one preview frame, without polling or issuing any HID commands. */
  function record(values) {
    if (!active.value || !available.value || !values || values.length < 4) return;
    captures.value = captures.value.map(({ circle, edge }, index) => {
      const x = values[index * 2];
      const y = values[index * 2 + 1];
      const endpoint = targets?.value[index].endpoint;
      const next = recordRoundnessSample(circle, x, y);
      // Shortened curves can reach their actual target below half of unit travel.
      return {
        circle: next,
        edge: endpoint === 1 ? next : endpoint ? recordRoundnessSample(edge, x, y, endpoint / 2) : edge,
      };
    });
  }

  /** @brief Pause capture when a view or input source changes, retaining its samples. */
  function stop() {
    active.value = false;
  }

  /** @brief Clear samples without interrupting an ongoing test. */
  function clear() {
    captures.value = [emptyCapture(), emptyCapture()];
  }

  /** @brief Invalidate a recording when its underlying settings change. */
  function reset() {
    stop();
    clear();
  }

  /** @brief Start a fresh run or finish the current one without discarding its results. */
  function toggle() {
    if (active.value || !available.value) return stop();
    clear();
    active.value = true;
  }

  return { available, active, hasSamples, results, record, clear, reset, stop, toggle };
}

/** @brief Own the two source histories at the Configurator level, outside the preview's keyed view. */
export function useStickTests(props) {
  const targets = computed(() => [0, 1].map((i) => stickTarget(props.profile, i)));
  const processed = createRoundnessSession(computed(() => props.canTest), targets);
  const raw = createRoundnessSession(computed(() => props.connected && props.raw?.adc?.length >= 4));

  // Pausing for a save is not a change to the underlying response.
  watch(processed.available, (ready) => { if (!ready) processed.stop(); });
  watch(raw.available, (ready) => { if (!ready) raw.stop(); });
  watch([
    () => props.selectedProfile,
    () => props.connected,
    () => props.calibration?.direction_mask & 15,
    () => JSON.stringify([props.calibration?.axis, props.calibration?.stick, props.configInfo?.axis_invert]),
  ], () => {
    raw.reset();
    processed.reset();
  });
  // The preview frame changes at 20 Hz. Keep draft comparisons off that path.
  watch(() => props.snapshot?.runtime_generation, processed.reset);
  watch([
    () => JSON.stringify(props.profile?.stick_response),
    () => JSON.stringify(props.profile?.stick_shape),
    () => JSON.stringify(props.profile?.stick_rc),
  ], processed.reset);

  return { raw, processed, targets };
}
