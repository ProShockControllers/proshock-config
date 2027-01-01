import {
  CENTER_RETURN_DIRECTIONS, SECTOR_MIN_SAMPLES, median, normalizeAxis,
} from "./calibration.js";
import { ADC_MAX, ROUNDNESS_SECTOR_COUNT } from "./protocol.js";

export const SECTOR_DEGREES = 360 / ROUNDNESS_SECTOR_COUNT;
export const STICK_NAMES = ["Left stick", "Right stick"];

/** @brief Project the recorder's own noise thresholds and polarity into per-side prompts. */
export function triggerFeedback(capture, raw) {
  const pressed = capture.state === "pressed";
  const sides = capture.releasedBaseline.map((base, index) => {
    const delta = capture.signs[index] * ((raw?.adc[4 + index] ?? base) - base);
    if (pressed) return delta <= capture.releaseThreshold[index] ? "rest" : "release";
    return delta >= capture.pressThreshold[index] ? "hold" : "press";
  });
  return { pressed, sides, baseline: capture.releasedBaseline };
}

/** @brief Read already selected peak windows without re-scoring or editing them. */
export function triggerMedians(windows, index) {
  return windows.map(samples => median(samples.map(s => s.adc[4 + index])));
}

/** @brief Find the middle of a contiguous gap, including one straddling 0 degrees. */
function gapTarget(counts, covered) {
  const size = counts.length;
  // Keep demonstrating a full sweep until only a quarter of the ring is left.
  if (covered < size * .75 || covered === size) return null;
  const start = counts.findIndex(n => n >= SECTOR_MIN_SAMPLES);
  let run = 0, longest = 0, target = null;
  for (let offset = 1; offset < size; offset += 1) {
    const sector = (start + offset) % size;
    run = counts[sector] < SECTOR_MIN_SAMPLES ? run + 1 : 0;
    if (run > longest) {
      longest = run;
      target = (sector - Math.floor(run / 2) + size) % size;
    }
  }
  return target;
}

/** @brief Describe coverage from the existing sampler. A full ring still needs range validation. */
export function describeRim(range) {
  const counts = range?.sectorCounts ?? Array(ROUNDNESS_SECTOR_COUNT).fill(0);
  const covered = counts.filter(n => n >= SECTOR_MIN_SAMPLES).length;
  const target = gapTarget(counts, covered);
  return { counts, covered, full: covered === counts.length, target };
}

/** @brief Keep the footer and controller shortcuts in sync. Final acceptance still runs analyzeStickRange. */
export function rangeActionReady({ ranges, rangeLimit }) {
  return !!rangeLimit || ranges.every(range => describeRim(range).full);
}

/** @brief Translate a physical sector into the clockwise Y-down direction shown on screen. */
export function rimDirectionLabel(index) {
  return ["Right", "Bottom right", "Bottom", "Bottom left", "Left", "Top left", "Top", "Top right"][
    Math.round(index / 2) % 8
  ];
}

/** @brief Read the live dot from raw ADC only. The animation never feeds this path. */
export function stickPosition(raw, calibration, axisInvert, index, neutral) {
  const point = [index * 2, index * 2 + 1].map(i => {
    const axis = calibration?.axis[i];
    const center = neutral?.axes[i]?.center ?? axis?.raw_center;
    if (!Number.isFinite(raw?.adc?.[i]) || !(axis?.raw_min < center && center < axis?.raw_max)) return null;
    return normalizeAxis(raw.adc[i], { ...axis, raw_center: center }, i, axisInvert);
  });
  return point.every(Number.isFinite) ? point : null;
}

/** @brief Group the two trigger phases and the two save states into single footer steps. */
export function guideStage(step) {
  if (step.startsWith("trigger")) return "triggers";
  return step === "complete" ? "save" : step;
}

/** @brief Use the actual capture direction when running. Only the idle demonstration cycles. */
export function centerGuide(mode, active, status, seconds) {
  if (mode !== "standard") return { action: active ? "still" : "center" };
  const index = Math.floor(seconds / 3.3) % CENTER_RETURN_DIRECTIONS.length;
  const direction = active ? status?.direction : CENTER_RETURN_DIRECTIONS[index];
  const action = active
    ? ({ "awaiting-deflection": "push", "awaiting-return": "return" }[status?.phase] ?? "still")
    : seconds % 3.3 < 1.65 ? "push" : "return";
  return { action, direction };
}

/** @brief Give the failing field a concrete correction. Only validateCalibration authorizes Apply. */
export function boundIssue(record, inverted, edited) {
  const axis = "raw_center" in record;
  const fields = axis ? ["raw_min", "raw_center", "raw_max"] : ["raw_released", "raw_pressed"];
  const invalid = fields.find(key => !Number.isInteger(record[key]) || record[key] < 0 || record[key] > ADC_MAX);
  if (invalid) return { field: invalid, message: "Enter a whole number from 0 to 4095" };
  if (!axis) {
    const difference = record.raw_pressed - record.raw_released;
    if (inverted ? difference < 0 : difference > 0) return null;
    return {
      field: edited === "raw_released" ? edited : "raw_pressed",
      message: inverted ? "Full press must be lower than release" : "Full press must be higher than release",
    };
  }
  // This is the manual payload spacing, not the automatic range capture span.
  const spacing = 128;
  const { raw_min: min, raw_center: center, raw_max: max } = record;
  if (center - min >= spacing && max - center >= spacing) return null;
  if (edited === "raw_center" && max - min >= spacing * 2) {
    return { field: edited, message: `Set the center between ${min + spacing} and ${max - spacing}` };
  }
  if (center < spacing || center > ADC_MAX - spacing) {
    return { field: "raw_center", message: `Set the center between ${spacing} and ${ADC_MAX - spacing}` };
  }
  if (center - min < spacing) return { field: "raw_min", message: `Set the lower bound to ${center - spacing} or less` };
  return { field: "raw_max", message: `Set the upper bound to ${center + spacing} or more` };
}
