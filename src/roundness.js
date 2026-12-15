export const ROUNDNESS_TEST_SECTOR_COUNT = 16;
// Draw actual samples between the 16 test directions without synthesizing arcs.
const TRACE_BINS = ROUNDNESS_TEST_SECTOR_COUNT * 8;
export const ROUNDNESS_TEST_MIN_RADIUS = 0.5;
export const ROUNDNESS_TEST_TOLERANCE = 0.05;

/**
 * Create an empty fixed-size roundness capture.
 *
 * @returns {{radii: number[], angles: number[], trace: Array, sampleCounts: number[], sampleCount: number}}
 */
export function createRoundnessCapture() {
  return {
    radii: Array(ROUNDNESS_TEST_SECTOR_COUNT).fill(0),
    angles: Array(ROUNDNESS_TEST_SECTOR_COUNT).fill(0),
    trace: Array(TRACE_BINS).fill(null),
    sampleCounts: Array(ROUNDNESS_TEST_SECTOR_COUNT).fill(0),
    sampleCount: 0,
  };
}

/**
 * Record one normalized stick position into its nearest angular sector.
 *
 * @param {{radii: number[], angles: number[], trace: Array, sampleCounts: number[], sampleCount: number}} capture
 * @param {number} x
 * @param {number} y
 * @param {number} [minRadius] Minimum sample relative to the curve endpoint.
 * @returns {{radii: number[], angles: number[], trace: Array, sampleCounts: number[], sampleCount: number}}
 */
export function recordRoundnessSample(capture, x, y, minRadius = ROUNDNESS_TEST_MIN_RADIUS) {
  const numericX = Number(x);
  const numericY = Number(y);
  const radius = Math.hypot(numericX, numericY);
  if (
    !Number.isFinite(radius)
    || radius < minRadius || radius === 0
  ) {
    return capture;
  }

  const angle = Math.atan2(numericY, numericX);
  const turns = angle / (Math.PI * 2);
  const sector = (
    Math.round(turns * ROUNDNESS_TEST_SECTOR_COUNT)
    + ROUNDNESS_TEST_SECTOR_COUNT
  ) % ROUNDNESS_TEST_SECTOR_COUNT;
  const radii = [...capture.radii];
  const sampleCounts = [...capture.sampleCounts];
  const angles = [...capture.angles];
  const bin = (Math.round(turns * TRACE_BINS) + TRACE_BINS) % TRACE_BINS;
  const trace = capture.trace.slice();
  if (!trace[bin] || radius > trace[bin].radius) {
    trace[bin] = { x: numericX, y: numericY, radius, sector, bin };
  }
  if (radius > radii[sector]) {
    radii[sector] = radius;
    angles[sector] = angle;
  }
  sampleCounts[sector] += 1;
  return {
    radii,
    angles,
    trace,
    sampleCounts,
    sampleCount: capture.sampleCount + 1,
  };
}

/**
 * Calculate coverage and full-scale circularity error for one stick.
 *
 * Error is the mean absolute radial deviation from the ideal unit circle.
 *
 * @param {{radii: number[], angles: number[], trace: Array, sampleCounts: number[], sampleCount: number}} capture
 * @returns {{coverage: number, complete: boolean, errorPercent: number|null, minRadius: number|null, maxRadius: number|null}}
 */
export function analyzeRoundnessCapture(capture) {
  const coveredRadii = capture.radii.filter((radius) => radius > 0);
  const coverage = coveredRadii.length;
  const complete = coverage === ROUNDNESS_TEST_SECTOR_COUNT;
  if (!coverage) {
    return {
      coverage,
      complete,
      errorPercent: null,
      minRadius: null,
      maxRadius: null,
    };
  }
  const errorPercent = complete
    ? coveredRadii.reduce((total, radius) => total + Math.abs(radius - 1), 0)
      / coveredRadii.length
      * 100
    : null;
  return {
    coverage,
    complete,
    errorPercent,
    minRadius: Math.min(...coveredRadii),
    maxRadius: Math.max(...coveredRadii),
  };
}

/**
 * Compare a measured trace with the selected per-sector target shape.
 *
 * A covered sector is green when its radial error is within five percent of
 * the target and red when it falls outside that tolerance.
 */
export function analyzeRoundnessAgainstTarget(
  capture,
  targetRadii,
  tolerance = ROUNDNESS_TEST_TOLERANCE,
) {
  const sectorStatus = capture.radii.map((radius, sector) => {
    if (!(radius > 0)) return "missing";
    const target = Number(targetRadii?.[sector]);
    if (!(target > 0)) return "bad";
    return Math.abs(radius - target) / target <= tolerance ? "good" : "bad";
  });
  const covered = sectorStatus.filter((status) => status !== "missing");
  const errors = capture.radii.flatMap((radius, sector) => {
    const target = Number(targetRadii?.[sector]);
    return radius > 0 && target > 0 ? [Math.abs(radius - target) / target] : [];
  });
  return {
    coverage: covered.length,
    complete: covered.length === ROUNDNESS_TEST_SECTOR_COUNT,
    pass: covered.length === ROUNDNESS_TEST_SECTOR_COUNT
      && sectorStatus.every((status) => status === "good"),
    errorPercent: errors.length
      ? errors.reduce((total, error) => total + error, 0) / errors.length * 100
      : null,
    sectorStatus,
  };
}

/** @brief Project only observed peak coordinates, in angular order. */
export function roundnessTracePoints(capture, scale = 100) {
  return capture.trace.filter(Boolean).map(({ x, y }) => (
    `${(x * scale).toFixed(2)},${(y * scale).toFixed(2)}`
  )).join(" ");
}
