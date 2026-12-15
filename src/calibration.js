import {
  ADC_MAX,
  AXES,
  CURVE_TYPE_PIECEWISE_LINEAR,
  Q15_ONE,
  ROUNDNESS_Q15_ONE,
  ROUNDNESS_SECTOR_COUNT,
} from "./protocol.js";
import { cloneConfigData } from "./clone-data.js";
import { calibrationAxisSign } from "./calibration-polarity.js";

export const CENTER_SAMPLE_COUNT = 64;
export const CENTER_RETURN_SAMPLE_COUNT = 16;
export const CENTER_NOISE_MAX_COUNTS = 32;
export const CENTER_NOISE_MAX_RATIO = 0.02;
export const CENTER_CAPTURE_TIMEOUT_SAMPLES = 100;
export const CENTER_DEFLECTION_MIN_COUNTS = 512;
export const CENTER_RETURN_MIN_COUNTS = 64;
export const CENTER_RETURN_MAX_COUNTS = 256;
export const CENTER_RETURN_PEAK_RATIO = 0.20;
export const QUICK_CENTER_DISCARD_SAMPLES = 5;
// Direction-dependent spring return is useful diagnostic data, not a reason
// to reject otherwise valid numeric axis bounds.
export const CENTER_RETURN_SPREAD_WARNING_COUNTS = 64;
export const RANGE_SAMPLE_LIMIT = 1024;
export const RIM_MIN_RADIUS = 0.85;
export const SECTOR_MIN_SAMPLES = 8;
export const STICK_MIN_SIDE_SPAN = 512;
// Persisted bounds follow firmware validation; automatic capture requires more travel.
const CONFIG_AXIS_MIN_SIDE_SPAN = 128;
export const RAW_POLL_MS = 20;
export const TRIGGER_ENDPOINT_MARGIN_RATIO = 0.02;
export const WIZARD_STEPS = [
  "backup",
  "neutral",
  "sticks-range",
  "triggers-released",
  "triggers-pressed",
  "validate-calibration",
  "save",
  "complete",
];

export const CENTER_RETURN_DIRECTIONS = Object.freeze([
  Object.freeze({ id: "top-left", label: "Top left", xSign: -1, ySign: -1 }),
  Object.freeze({ id: "bottom-right", label: "Bottom right", xSign: 1, ySign: 1 }),
  Object.freeze({ id: "top-right", label: "Top right", xSign: 1, ySign: -1 }),
  Object.freeze({ id: "bottom-left", label: "Bottom left", xSign: -1, ySign: 1 }),
]);

export const CURVE_PRESETS = {
  linear: [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1],
  centerPrecise: [0, 0.06, 0.15, 0.27, 0.42, 0.58, 0.74, 0.88, 1],
  centerAggressive: [0, 0.20, 0.36, 0.50, 0.62, 0.73, 0.83, 0.92, 1],
  earlyFull: [0, 0.167, 0.333, 0.5, 0.667, 0.833, 1, 1, 1],
};

export function clampRaw(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 0;
  }
  return Math.max(0, Math.min(ADC_MAX, Math.round(numeric)));
}

export function percentile(values, percentileValue) {
  if (!values.length) {
    throw new Error("Cannot calculate a percentile from an empty sample set.");
  }
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * percentileValue;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) {
    return sorted[lower];
  }
  const weight = position - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export function median(values) {
  return percentile(values, 0.5);
}

export function dedupeSnapshots(snapshots) {
  const seen = new Set();
  return snapshots.filter((snapshot) => {
    if (!snapshot || seen.has(snapshot.sequence)) {
      return false;
    }
    seen.add(snapshot.sequence);
    return true;
  });
}

function centerWindowStats(samples) {
  const selected = dedupeSnapshots(samples).slice(-CENTER_RETURN_SAMPLE_COUNT);
  const axes = AXES.map((name, axisIndex) => {
    const values = selected.map((sample) => sample.adc[axisIndex]);
    const p05 = percentile(values, 0.05);
    const p95 = percentile(values, 0.95);
    return {
      name,
      center: Math.round(median(values)),
      p05,
      p95,
      noiseSpan: p95 - p05,
    };
  });
  return {
    samples: selected,
    axes,
    score: Math.max(...axes.map((axis) => axis.noiseSpan)),
  };
}

function pushCenterWindowSample(capture, sample) {
  capture.recentSamples.push(sample);
  if (capture.recentSamples.length > CENTER_RETURN_SAMPLE_COUNT) {
    capture.recentSamples = capture.recentSamples.slice(-CENTER_RETURN_SAMPLE_COUNT);
  }
  capture.phaseSampleCount += 1;
  if (capture.recentSamples.length < CENTER_RETURN_SAMPLE_COUNT) {
    return null;
  }
  const stats = centerWindowStats(capture.recentSamples);
  if (!capture.bestWindow || stats.score < capture.bestWindow.score) {
    capture.bestWindow = stats;
  }
  return stats;
}

function resetCenterWindow(capture) {
  capture.recentSamples = [];
  capture.phaseSampleCount = 0;
  capture.bestWindow = null;
}

function centerWindowReady(capture, stats) {
  return stats && (
    stats.score <= CENTER_NOISE_MAX_COUNTS
    || capture.phaseSampleCount >= CENTER_CAPTURE_TIMEOUT_SAMPLES
  );
}

function selectedCenterWindow(capture, stats) {
  return stats?.score <= CENTER_NOISE_MAX_COUNTS
    ? stats
    : capture.bestWindow;
}

function trackFallbackCenterWindow(capture, sample) {
  capture.returnSampleCount += 1;
  capture.fallbackSamples.push(sample);
  if (capture.fallbackSamples.length > CENTER_RETURN_SAMPLE_COUNT) {
    capture.fallbackSamples = capture.fallbackSamples.slice(-CENTER_RETURN_SAMPLE_COUNT);
  }
  if (capture.fallbackSamples.length < CENTER_RETURN_SAMPLE_COUNT) {
    return;
  }
  const stats = centerWindowStats(capture.fallbackSamples);
  if (!capture.fallbackBestWindow || stats.score < capture.fallbackBestWindow.score) {
    capture.fallbackBestWindow = stats;
  }
}

function completeCenterReturn(capture, direction, selected, usedFallback) {
  capture.returnWindows.push(selected.samples);
  if (usedFallback || selected.score > CENTER_NOISE_MAX_COUNTS) {
    capture.warnings.push({
      type: "best-window",
      stage: direction.id,
      noiseSpan: selected.score,
    });
  }
  capture.directionIndex += 1;
  capture.phase = capture.directionIndex >= CENTER_RETURN_DIRECTIONS.length
    ? "complete"
    : "awaiting-deflection";
  capture.peakDeltas = Array(4).fill(0);
  capture.returnThresholds = Array(4).fill(CENTER_RETURN_MIN_COUNTS);
  capture.returnCaptureStarted = false;
  capture.returnSampleCount = 0;
  capture.fallbackSamples = [];
  capture.fallbackBestWindow = null;
  resetCenterWindow(capture);
  return capture.phase === "complete";
}

function fixedWindowEndpoint(values, highest) {
  const sorted = [...values].sort((left, right) => left - right);
  const windowSize = Math.min(SECTOR_MIN_SAMPLES, sorted.length);
  const selected = highest
    ? sorted.slice(sorted.length - windowSize)
    : sorted.slice(0, windowSize);
  return Math.round(median(selected));
}

function addTriggerEndpointMargins(measuredReleased, measuredPressed) {
  const sign = Math.sign(measuredPressed - measuredReleased);
  const measuredSpan = Math.abs(measuredPressed - measuredReleased);
  if (measuredSpan < 3) {
    return {
      rawReleased: measuredReleased,
      rawPressed: measuredPressed,
    };
  }

  // Pull both calibrated endpoints inward so release noise stays at zero and
  // the physical stop reaches full scale without requiring extra force.
  const margin = Math.min(
    Math.floor((measuredSpan - 1) / 2),
    Math.max(1, Math.round(measuredSpan * TRIGGER_ENDPOINT_MARGIN_RATIO)),
  );
  return {
    rawReleased: measuredReleased + sign * margin,
    rawPressed: measuredPressed - sign * margin,
  };
}

function selectTriggerPeakWindow(samples, releasedBaseline, signs) {
  const maxima = [0, 1].map((triggerIndex) => Math.max(
    ...samples.map((sample) => signs[triggerIndex] * (sample.adc[4 + triggerIndex] - releasedBaseline[triggerIndex])),
  ));
  const amplitudes = maxima.map((value) =>
    Math.max(1, value));
  const scored = samples.map((sample) => ({
    sample,
    score: Math.min(
      signs[0] * (sample.adc[4] - releasedBaseline[0]) / amplitudes[0],
      signs[1] * (sample.adc[5] - releasedBaseline[1]) / amplitudes[1],
    ),
  }));
  const peakSamples = scored.filter(({ score }) => score >= 0.75);
  return (peakSamples.length ? peakSamples : scored)
    .sort((left, right) => {
      return right.score - left.score;
    })
    .slice(0, 12)
    .map(({ sample }) => sample);
}

/** @brief Capture trigger travel in the configured direction while retaining raw counts. */
export function createTriggerCycleCapture(releasedSnapshots, directionMask = 0) {
  const released = dedupeSnapshots(releasedSnapshots);
  if (!released.length) {
    throw new Error("Trigger cycle capture requires a released baseline.");
  }
  const releasedBaseline = [0, 1].map((triggerIndex) => Math.round(median(
    released.map((sample) => sample.adc[4 + triggerIndex]),
  )));
  const releasedNoise = [0, 1].map((triggerIndex) => {
    const values = released.map((sample) => sample.adc[4 + triggerIndex]);
    return Math.max(...values) - Math.min(...values);
  });
  return {
    state: "released",
    cycleSamples: [],
    pressWindows: [],
    releasedBaseline,
    signs: [0, 1].map((index) => directionMask & (1 << (4 + index)) ? -1 : 1),
    pressThreshold: releasedNoise.map((noise) => Math.max(2, noise + 2)),
    releaseThreshold: releasedNoise,
  };
}

export function recordTriggerCycleSample(capture, raw) {
  const deltas = [0, 1].map((triggerIndex) =>
    capture.signs[triggerIndex] * (raw.adc[4 + triggerIndex] - capture.releasedBaseline[triggerIndex]));
  if (capture.state === "released") {
    if (deltas.every((value, index) => value >= capture.pressThreshold[index])) {
      capture.state = "pressed";
      capture.cycleSamples = [raw];
    }
    return false;
  }

  if (deltas.every((value, index) => value <= capture.releaseThreshold[index])) {
    capture.pressWindows.push(
      selectTriggerPeakWindow(capture.cycleSamples, capture.releasedBaseline, capture.signs),
    );
    capture.state = "released";
    capture.cycleSamples = [];
    return true;
  }

  capture.cycleSamples.push(raw);
  if (capture.cycleSamples.length > 256) {
    capture.cycleSamples = capture.cycleSamples.slice(-256);
  }
  return false;
}

export function analyzeNeutral(snapshots) {
  const unique = dedupeSnapshots(snapshots);
  if (unique.length < CENTER_SAMPLE_COUNT) {
    throw new Error(`Neutral requires ${CENTER_SAMPLE_COUNT} unique samples.`);
  }
  const selected = unique.slice(-CENTER_SAMPLE_COUNT);
  const axes = AXES.map((name, index) => {
    const values = selected.map((sample) => sample.adc[index]);
    const p05 = percentile(values, 0.05);
    const p95 = percentile(values, 0.95);
    const noiseSpan = p95 - p05;
    return {
      name,
      center: Math.round(median(values)),
      p05,
      p95,
      noiseSpan,
      pass: noiseSpan <= CENTER_NOISE_MAX_COUNTS,
    };
  });
  const failed = axes.filter((axis) => !axis.pass);
  if (failed.length) {
    throw new Error(
      `Neutral unstable: ${failed.map((axis) => `${axis.name} span ${axis.noiseSpan.toFixed(1)}`).join(", ")}.`,
    );
  }
  return { axes, sampleCount: selected.length };
}

/**
 * Combine four direction-dependent return windows into the final stick center.
 */
export function analyzeCenterReturns(returnWindows, captureWarnings = []) {
  if (returnWindows.length !== CENTER_RETURN_DIRECTIONS.length) {
    throw new Error(`Center capture requires ${CENTER_RETURN_DIRECTIONS.length} return windows.`);
  }
  const returns = returnWindows.map((windowSamples, directionIndex) => {
    const unique = dedupeSnapshots(windowSamples);
    if (unique.length < CENTER_RETURN_SAMPLE_COUNT) {
      throw new Error(
        `${CENTER_RETURN_DIRECTIONS[directionIndex].label} return requires ${CENTER_RETURN_SAMPLE_COUNT} unique samples.`,
      );
    }
    const selected = unique.slice(-CENTER_RETURN_SAMPLE_COUNT);
    return {
      direction: CENTER_RETURN_DIRECTIONS[directionIndex].id,
      axes: AXES.map((name, axisIndex) => {
        const values = selected.map((sample) => sample.adc[axisIndex]);
        return {
          name,
          center: Math.round(median(values)),
          noiseSpan: percentile(values, 0.95) - percentile(values, 0.05),
        };
      }),
      samples: selected,
    };
  });
  const axes = AXES.map((name, axisIndex) => {
    const values = returns.flatMap((entry) => (
      entry.samples.map((sample) => sample.adc[axisIndex])
    ));
    const returnCenters = returns.map((entry) => entry.axes[axisIndex].center);
    const p05 = percentile(values, 0.05);
    const p95 = percentile(values, 0.95);
    const combinedSpan = p95 - p05;
    const windowNoiseSpans = returns.map((entry) => (
      entry.axes[axisIndex].noiseSpan
    ));
    const noiseSpan = Math.max(...windowNoiseSpans);
    const returnCenterSpan = Math.max(...returnCenters) - Math.min(...returnCenters);
    const warnings = [];
    if (noiseSpan > CENTER_NOISE_MAX_COUNTS) {
      warnings.push(
        `one return window spans ${noiseSpan.toFixed(1)} counts (warning above ${CENTER_NOISE_MAX_COUNTS})`,
      );
    }
    if (returnCenterSpan > CENTER_RETURN_SPREAD_WARNING_COUNTS) {
      warnings.push(
        `direction-dependent centers span ${returnCenterSpan.toFixed(1)} counts (warning above ${CENTER_RETURN_SPREAD_WARNING_COUNTS})`,
      );
    }
    return {
      name,
      center: Math.round(median(returnCenters)),
      returnCenters,
      p05,
      p95,
      noiseSpan,
      combinedSpan,
      returnCenterSpan,
      windowNoiseSpans,
      warning: warnings.length > 0,
      warnings,
      pass: true,
    };
  });
  return {
    mode: "standard",
    axes,
    returns: returns.map(({ direction, axes: returnAxes }) => ({
      direction,
      centers: returnAxes.map((axis) => axis.center),
    })),
    sampleCount: returns.length * CENTER_RETURN_SAMPLE_COUNT,
    warnings: [...captureWarnings],
  };
}

/**
 * Analyze the single neutral window used by quick calibration.
 */
export function analyzeQuickCenter(samples, captureWarnings = []) {
  const unique = dedupeSnapshots(samples);
  if (unique.length < CENTER_RETURN_SAMPLE_COUNT) {
    throw new Error(`Quick center requires ${CENTER_RETURN_SAMPLE_COUNT} unique samples.`);
  }
  const stats = centerWindowStats(unique);
  const axes = stats.axes.map((axis) => {
    const warnings = axis.noiseSpan > CENTER_NOISE_MAX_COUNTS
      ? [`center window spans ${axis.noiseSpan.toFixed(1)} counts (warning above ${CENTER_NOISE_MAX_COUNTS})`]
      : [];
    return {
      ...axis,
      returnCenters: [axis.center],
      combinedSpan: axis.noiseSpan,
      returnCenterSpan: 0,
      windowNoiseSpans: [axis.noiseSpan],
      warning: warnings.length > 0,
      warnings,
      pass: true,
    };
  });
  return {
    mode: "quick",
    axes,
    returns: [],
    sampleCount: stats.samples.length,
    warnings: [...captureWarnings],
  };
}

/**
 * Create the quick neutral-window capture tracker.
 */
export function createQuickCenterCapture() {
  return {
    mode: "quick",
    phase: "settling",
    discardRemaining: QUICK_CENTER_DISCARD_SAMPLES,
    recentSamples: [],
    selectedWindow: null,
    phaseSampleCount: 0,
    bestWindow: null,
    lastSequence: null,
    warnings: [],
  };
}

/**
 * Capture one post-settle neutral window for quick calibration.
 */
export function recordQuickCenterSample(capture, sample) {
  if (!capture || !sample || capture.lastSequence === sample.sequence) {
    return false;
  }
  capture.lastSequence = sample.sequence;
  if (capture.discardRemaining > 0) {
    capture.discardRemaining -= 1;
    return false;
  }
  capture.phase = "capturing-quick";
  const stats = pushCenterWindowSample(capture, sample);
  if (!stats || capture.recentSamples.length < CENTER_RETURN_SAMPLE_COUNT) {
    return false;
  }
  capture.selectedWindow = stats.samples;
  capture.phase = "complete";
  return true;
}

/**
 * Create the automatic four-corner return-to-center capture tracker.
 */
export function createCenterReturnCapture(axisInvert) {
  return {
    mode: "standard",
    directionIndex: 0,
    phase: "baseline",
    recentSamples: [],
    returnWindows: [],
    baseline: null,
    peakDeltas: Array(4).fill(0),
    returnThresholds: Array(4).fill(CENTER_RETURN_MIN_COUNTS),
    phaseSampleCount: 0,
    bestWindow: null,
    returnCaptureStarted: false,
    returnSampleCount: 0,
    fallbackSamples: [],
    fallbackBestWindow: null,
    lastSequence: null,
    axisInvert,
    warnings: [],
  };
}

/**
 * Advance automatic baseline, deflection, release, and return-window capture.
 */
export function recordCenterReturnSample(capture, sample) {
  if (!capture || !sample || capture.lastSequence === sample.sequence) {
    return false;
  }
  capture.lastSequence = sample.sequence;

  if (capture.phase === "baseline") {
    const stats = pushCenterWindowSample(capture, sample);
    if (!centerWindowReady(capture, stats)) {
      return false;
    }
    const selected = selectedCenterWindow(capture, stats);
    capture.baseline = selected.axes.map((axis) => axis.center);
    if (selected.score > CENTER_NOISE_MAX_COUNTS) {
      capture.warnings.push({
        type: "best-window",
        stage: "baseline",
        noiseSpan: selected.score,
      });
    }
    capture.phase = "awaiting-deflection";
    resetCenterWindow(capture);
    return false;
  }

  const direction = CENTER_RETURN_DIRECTIONS[capture.directionIndex];
  if (!direction) {
    return true;
  }

  const logicalDeltas = capture.baseline.map((center, axisIndex) => (
    (sample.adc[axisIndex] - center)
    * calibrationAxisSign(axisIndex, capture.axisInvert)
  ));
  const expectedSigns = [
    direction.xSign,
    direction.ySign,
    direction.xSign,
    direction.ySign,
  ];

  if (capture.phase === "awaiting-deflection") {
    const fullyDeflected = logicalDeltas.every((delta, axisIndex) => (
      delta * expectedSigns[axisIndex] >= CENTER_DEFLECTION_MIN_COUNTS
    ));
    if (!fullyDeflected) {
      return false;
    }
    capture.peakDeltas = logicalDeltas.map((delta) => Math.abs(delta));
    capture.phase = "awaiting-return";
    return false;
  }

  if (capture.phase === "awaiting-return") {
    capture.peakDeltas = capture.peakDeltas.map((peak, axisIndex) => (
      Math.max(peak, Math.abs(logicalDeltas[axisIndex]))
    ));
    capture.returnThresholds = capture.peakDeltas.map((peak) => Math.min(
      CENTER_RETURN_MAX_COUNTS,
      Math.max(CENTER_RETURN_MIN_COUNTS, Math.round(peak * CENTER_RETURN_PEAK_RATIO)),
    ));
    if (capture.returnCaptureStarted) {
      trackFallbackCenterWindow(capture, sample);
      if (
        capture.returnSampleCount >= CENTER_CAPTURE_TIMEOUT_SAMPLES
        && capture.fallbackBestWindow
      ) {
        return completeCenterReturn(
          capture,
          direction,
          capture.fallbackBestWindow,
          true,
        );
      }
    }
    const returned = logicalDeltas.every((delta, axisIndex) => (
      Math.abs(delta) <= capture.returnThresholds[axisIndex]
    ));
    if (!returned) {
      return false;
    }
    if (!capture.returnCaptureStarted) {
      capture.returnCaptureStarted = true;
      capture.returnSampleCount = 0;
      capture.fallbackSamples = [];
      capture.fallbackBestWindow = null;
      trackFallbackCenterWindow(capture, sample);
    }
    capture.phase = "capturing-return";
    resetCenterWindow(capture);
  }

  if (capture.phase === "capturing-return") {
    if (capture.fallbackSamples.at(-1)?.sequence !== sample.sequence) {
      trackFallbackCenterWindow(capture, sample);
    }
    if (
      capture.returnSampleCount >= CENTER_CAPTURE_TIMEOUT_SAMPLES
      && capture.fallbackBestWindow
    ) {
      return completeCenterReturn(
        capture,
        direction,
        capture.fallbackBestWindow,
        true,
      );
    }
    const insideReturnZone = logicalDeltas.every((delta, axisIndex) => (
      Math.abs(delta) <= capture.returnThresholds[axisIndex]
    ));
    if (!insideReturnZone) {
      capture.phase = "awaiting-return";
      resetCenterWindow(capture);
      return false;
    }
    const stats = pushCenterWindowSample(capture, sample);
    if (!centerWindowReady(capture, stats)) {
      return false;
    }
    const selected = selectedCenterWindow(capture, stats);
    return completeCenterReturn(capture, direction, selected, false);
  }

  return false;
}

export function normalizeAxis(raw, calibration, axisIndex, axisInvert) {
  let normalized;
  if (raw < calibration.raw_center) {
    normalized = -(calibration.raw_center - raw)
      / (calibration.raw_center - calibration.raw_min);
  } else {
    normalized = (raw - calibration.raw_center)
      / (calibration.raw_max - calibration.raw_center);
  }
  normalized = Math.max(-1, Math.min(1, normalized));
  return normalized * calibrationAxisSign(axisIndex, axisInvert);
}

export function normalizedAxis(raw, calibration, axisInvert) {
  const axisIndex = AXES.indexOf(calibration?.name);
  return normalizeAxis(
    raw,
    calibration,
    axisIndex < 0 ? 0 : axisIndex,
    axisInvert,
  );
}

export function normalizedTrigger(raw, calibration) {
  const span = calibration.raw_pressed - calibration.raw_released;
  if (span === 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, (raw - calibration.raw_released) / span));
}

const SECTOR_ANGLE = 2 * Math.PI / ROUNDNESS_SECTOR_COUNT;
// Odd count puts a 2.5-degree bin directly on each of the 16 knot directions.
const RIM_BINS_PER_SECTOR = 9;
// Limit the local interpolation correction to 1.5% of unit radius. A partial
// pass should never turn into a large reduction in usable stick travel.
const MAX_RIM_CORRECTION = 0.015;

/** @brief Use identical angular bins in the coverage grid and final fit. */
function rimDirection(x, y) {
  const position = (Math.atan2(y, x) + Math.PI * 2) / SECTOR_ANGLE;
  const nearest = Math.round(position);
  return { sector: nearest % ROUNDNESS_SECTOR_COUNT, offset: position - nearest };
}

/** @brief Keep angular resolution during capture. Repeated passes through
 * the interior cannot outweigh a full-travel pass in the same direction.
 */
function rimPeaks(samples) {
  const bins = new Map();
  for (const sample of samples) {
    const bin = Math.floor((sample.offset + 0.5) * RIM_BINS_PER_SECTOR);
    if (!bins.has(bin) || sample.radius > bins.get(bin).radius) bins.set(bin, sample);
  }
  // With little angular diversity, use the original robust extreme estimator
  // rather than letting one ADC spike or an inward pass set the whole knot.
  if (bins.size < 3) {
    const outer = [...samples].sort((a, b) => b.radius - a.radius).slice(0, SECTOR_MIN_SAMPLES);
    return [{ radius: median(outer.map(p => p.radius)), offset: median(outer.map(p => p.offset)) }];
  }
  return [...bins.values()].sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset));
}

/** @brief Fit physical knots at their actual angles. Replay the measured
 * arcs with the firmware's sine weights so a curved rim between two knots
 * does not systematically leave a gap at full travel.
 */
function fitPhysicalRim(sectors, axis) {
  const peaks = sectors.map(rimPeaks);
  const radii = peaks.map((samples, sector) => {
    const angle = sector * SECTOR_ANGLE;
    const reachable = 1 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
    return Math.min(reachable, median(samples.slice(0, 3).map(p => p.radius)));
  });

  const corrections = radii.map(() => 0);
  for (let i = 0; i < radii.length; i++) {
    const j = (i + 1) % radii.length;
    const arc = [
      ...peaks[i].filter(p => p.offset >= 0),
      ...peaks[j].filter(p => p.offset < 0),
    ];
    if (arc.length < 3) continue;
    const gaps = arc.map(({ offset, radius }) => {
      const t = offset < 0 ? 1 + offset : offset;
      const a = Math.sin((1 - t) * SECTOR_ANGLE);
      const b = Math.sin(t * SECTOR_ANGLE);
      return (a * radii[i] + b * radii[j]) / (a + b) - radius;
    });
    // Ignore an isolated inward sample and bound compensation for a partial sweep.
    gaps.sort((a, b) => b - a);
    const gap = Math.min(MAX_RIM_CORRECTION, gaps[1]);
    corrections[i] = Math.max(corrections[i], gap);
    corrections[j] = Math.max(corrections[j], gap);
  }
  // One ADC count covers raw rounding between capture and a second sweep.
  // Scale it per direction so the shorter axis does not penalize the longer one.
  const spans = axis.map(a => Math.min(a.raw_center - a.raw_min, a.raw_max - a.raw_center));
  return radii.map((radius, i) => {
    const angle = i * SECTOR_ANGLE;
    const rounding = Math.hypot(Math.cos(angle) / spans[0], Math.sin(angle) / spans[1]);
    const fitted = radius - corrections[i] - rounding;
    return Math.round(Math.max(RIM_MIN_RADIUS, fitted) * ROUNDNESS_Q15_ONE);
  });
}

/** @brief Derive axis limits and a 16-knot rim in post-inversion coordinates. */
export function analyzeStickRange(
  snapshots,
  stickIndex,
  neutralResult,
  axisInvert,
) {
  const unique = dedupeSnapshots(snapshots);
  const warnings = [];
  if (unique.length > RANGE_SAMPLE_LIMIT) {
    throw new Error(`Range capture exceeded ${RANGE_SAMPLE_LIMIT} samples; retry the stick.`);
  }
  const xIndex = stickIndex * 2;
  const yIndex = xIndex + 1;
  const indexes = [xIndex, yIndex];
  const axis = indexes.map((axisIndex) => {
    const values = unique.map((sample) => sample.adc[axisIndex]);
    const rawMin = fixedWindowEndpoint(values, false);
    const rawMax = fixedWindowEndpoint(values, true);
    const rawCenter = neutralResult.axes[axisIndex].center;
    const shorterSpan = Math.min(rawCenter - rawMin, rawMax - rawCenter);
    if (shorterSpan < STICK_MIN_SIDE_SPAN) {
      throw new Error(
        `${AXES[axisIndex]} travel is below ${STICK_MIN_SIDE_SPAN} ADC counts on one side.`,
      );
    }
    const neutralNoise = neutralResult.axes[axisIndex].noiseSpan || 0;
    if (neutralNoise / shorterSpan > CENTER_NOISE_MAX_RATIO) {
      warnings.push({
        type: "neutral-noise-ratio",
        axis: AXES[axisIndex],
        noiseSpan: neutralNoise,
        shorterSpan,
        ratio: neutralNoise / shorterSpan,
      });
    }
    return {
      name: AXES[axisIndex],
      raw_min: rawMin,
      raw_center: rawCenter,
      raw_max: rawMax,
      reserved: 0,
    };
  });

  const sectors = Array.from({ length: ROUNDNESS_SECTOR_COUNT }, () => []);
  unique.forEach((sample) => {
    const x = normalizeAxis(sample.adc[xIndex], axis[0], xIndex, axisInvert);
    const y = normalizeAxis(sample.adc[yIndex], axis[1], yIndex, axisInvert);
    const radius = Math.hypot(x, y);
    if (radius < RIM_MIN_RADIUS) {
      return;
    }
    const { sector, offset } = rimDirection(x, y);
    sectors[sector].push({ radius, offset });
  });

  const missing = sectors
    .map((samples, index) => ({ index, count: samples.length }))
    .filter((sector) => sector.count < SECTOR_MIN_SAMPLES);
  if (missing.length) {
    throw new Error(
      `Missing rim coverage: ${missing.map((sector) => `${sector.index} (${sector.count}/8)`).join(", ")}.`,
    );
  }
  const radius_q15 = fitPhysicalRim(sectors, axis);
  return {
    stickIndex,
    axis,
    radius_q15,
    sectorCounts: sectors.map((samples) => samples.length),
    sampleCount: unique.length,
    warnings,
  };
}

export function estimateStickCoverage(
  snapshots,
  stickIndex,
  neutralResult,
  axisInvert,
) {
  const counts = Array(ROUNDNESS_SECTOR_COUNT).fill(0);
  const unique = dedupeSnapshots(snapshots);
  if (unique.length < 8 || !neutralResult) {
    return counts;
  }
  const xIndex = stickIndex * 2;
  const yIndex = xIndex + 1;
  const calibration = [xIndex, yIndex].map((axisIndex) => {
    const values = unique.map((sample) => sample.adc[axisIndex]);
    const rawCenter = neutralResult.axes[axisIndex].center;
    return {
      name: AXES[axisIndex],
      raw_min: Math.min(rawCenter - 1, fixedWindowEndpoint(values, false)),
      raw_center: rawCenter,
      raw_max: Math.max(rawCenter + 1, fixedWindowEndpoint(values, true)),
    };
  });
  unique.forEach((sample) => {
    const x = normalizeAxis(
      sample.adc[xIndex], calibration[0], xIndex, axisInvert,
    );
    const y = normalizeAxis(
      sample.adc[yIndex], calibration[1], yIndex, axisInvert,
    );
    if (Math.hypot(x, y) < RIM_MIN_RADIUS) {
      return;
    }
    counts[rimDirection(x, y).sector] += 1;
  });
  return counts;
}

export function analyzeTriggers(releasedSnapshots, pressWindows, directionMask = 0) {
  const released = dedupeSnapshots(releasedSnapshots);
  if (released.length < CENTER_SAMPLE_COUNT) {
    throw new Error(`Trigger release requires ${CENTER_SAMPLE_COUNT} unique samples.`);
  }
  if (pressWindows.length !== 5 || pressWindows.some((window) => !window.length)) {
    throw new Error("Trigger calibration requires five stable full-press windows.");
  }

  return [0, 1].map((triggerIndex) => {
    const adcIndex = 4 + triggerIndex;
    const measuredReleased = Math.round(median(
      released.slice(-CENTER_SAMPLE_COUNT).map((sample) => sample.adc[adcIndex]),
    ));
    const pressMedians = pressWindows.map((window) => median(
      window.map((sample) => sample.adc[adcIndex]),
    ));
    const measuredPressed = Math.round(median(pressMedians));
    const dispersion = Math.max(...pressMedians) - Math.min(...pressMedians);
    const sign = directionMask & (1 << (4 + triggerIndex)) ? -1 : 1;
    if (sign * (measuredPressed - measuredReleased) <= 0) {
      throw new Error(`${triggerIndex ? "R2" : "L2"} direction does not match Hardware directions.`);
    }
    if (dispersion > ADC_MAX * 0.03) {
      throw new Error(`${triggerIndex ? "R2" : "L2"} full-press dispersion exceeds 3%.`);
    }
    const { rawReleased, rawPressed } = addTriggerEndpointMargins(
      measuredReleased,
      measuredPressed,
    );
    return {
      name: triggerIndex ? "R2" : "L2",
      raw_released: rawReleased,
      raw_pressed: rawPressed,
      pressMedians,
      dispersion,
    };
  });
}

export function buildCalibrationDraft(base, neutral, leftRange, rightRange, triggers) {
  const draft = cloneConfigData(base);
  [...leftRange.axis, ...rightRange.axis].forEach((axis, index) => {
    draft.axis[index] = { ...axis };
  });
  draft.stick[0].radius_q15 = [...leftRange.radius_q15];
  draft.stick[1].radius_q15 = [...rightRange.radius_q15];
  draft.trigger = triggers.map((trigger) => ({
    name: trigger.name,
    raw_released: trigger.raw_released,
    raw_pressed: trigger.raw_pressed,
  }));
  neutral.axes.forEach((axis, index) => {
    draft.axis[index].raw_center = axis.center;
  });
  return draft;
}

export function validateCalibration(calibration) {
  const failures = [];
  if (![1, 2].includes(calibration.calibration_version) || calibration.flags !== 0) {
    failures.push("Unsupported calibration version or flags.");
  }
  if (calibration.calibration_version === 2 && (!Number.isInteger(calibration.direction_mask) || calibration.direction_mask < 0 || calibration.direction_mask > 63)) {
    failures.push("Analog direction mask must be 0..63.");
  }
  const channels = [...calibration.axis.flatMap((axis) => [axis.raw_min, axis.raw_center, axis.raw_max]), ...calibration.trigger.flatMap((trigger) => [trigger.raw_released, trigger.raw_pressed])];
  if (channels.some((value) => !Number.isInteger(value) || value < 0 || value > 4095)) {
    failures.push("ADC endpoints must be whole numbers from 0 to 4095.");
  }
  calibration.axis.forEach((axis) => {
    if (!(axis.raw_min < axis.raw_center && axis.raw_center < axis.raw_max)) {
      failures.push(`${axis.name}: bounds must be min < center < max`);
    } else if (
      axis.raw_center - axis.raw_min < CONFIG_AXIS_MIN_SIDE_SPAN
      || axis.raw_max - axis.raw_center < CONFIG_AXIS_MIN_SIDE_SPAN
    ) {
      failures.push(`${axis.name}: one-side span is below ${CONFIG_AXIS_MIN_SIDE_SPAN}`);
    }
  });
  calibration.stick.forEach((stick) => {
    stick.radius_q15.forEach((radius, sector) => {
      if (radius < 27853 || radius > 49151) {
        failures.push(`${stick.name}: sector ${sector} is outside Q1.15 0.85..1.50`);
      }
    });
  });
  calibration.trigger.forEach((trigger, index) => {
    const sign = calibration.calibration_version >= 2 && (calibration.direction_mask & (1 << (4 + index))) ? -1 : 1;
    if (sign * (trigger.raw_pressed - trigger.raw_released) < 1) {
      failures.push(`${trigger.name}: released/pressed direction or span is invalid`);
    }
  });
  return { pass: failures.length === 0, failures };
}

export function curvePresetToQ15(name) {
  const preset = CURVE_PRESETS[name];
  if (!preset) {
    throw new Error(`Unknown curve preset: ${name}`);
  }
  return {
    type: CURVE_TYPE_PIECEWISE_LINEAR,
    flags: 0,
    output_q15: preset.map((value) => Math.round(value * Q15_ONE)),
  };
}

export function validateResponse(response) {
  const points = response.curve.output_q15;
  const validCurve = response.curve.type === CURVE_TYPE_PIECEWISE_LINEAR
    && response.curve.flags === 0
    && points.length === 9
    && points[0] === 0
    && points.every((point, index) => (
      point >= 0
      && point <= Q15_ONE
      && (index === 0 || point >= points[index - 1])
    ));
  return validCurve
    && response.inner_deadzone_q15 >= 0
    && response.outer_deadzone_q15 >= 0
    && response.inner_deadzone_q15 + response.outer_deadzone_q15 < Q15_ONE;
}

/** @brief Return only the capture stages needed by the selected calibration scope. */
export function calibrationSteps(scope = "automatic") {
  if (scope === "sticks") return ["neutral", "sticks-range", "validate-calibration", "save", "complete"];
  if (scope === "triggers") return ["trigger-start", "triggers-pressed", "validate-calibration", "save", "complete"];
  return WIZARD_STEPS;
}

/** @brief Merge a partial calibration without changing the other physical controls. */
export function buildScopedCalibrationDraft(base, scope, neutral, left, right, triggers) {
  if (scope === "triggers") {
    const draft = cloneConfigData(base);
    draft.trigger = triggers.map(({ name, raw_released, raw_pressed }) => ({ name, raw_released, raw_pressed }));
    return draft;
  }
  const draft = buildCalibrationDraft(base, neutral, left, right, scope === "sticks" ? base.trigger : triggers);
  if (scope === "sticks") draft.trigger = cloneConfigData(base.trigger);
  return draft;
}

export function nextWizardStep(current, direction = 1, scope = "automatic") {
  const steps = calibrationSteps(scope);
  const index = steps.indexOf(current);
  if (index < 0) {
    throw new Error(`Unknown wizard step: ${current}`);
  }
  return steps[Math.max(0, Math.min(steps.length - 1, index + direction))];
}
