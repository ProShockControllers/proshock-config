import { validateResponse } from "./calibration.js";
import { CURVE_POINT_COUNT, CURVE_TYPE_PIECEWISE_LINEAR, Q15_ONE } from "./protocol.js";

const FORMAT = "proshock-curve";
const VERSION = 1;

/** @brief Encode a single response using its exact stored Q15 values. */
export function encodeCurveClipboard(kind, response, antiConfig) {
  const data = {
    format: FORMAT,
    version: VERSION,
    kind,
    innerDeadzoneQ15: response.inner_deadzone_q15,
    outerDeadzoneQ15: response.outer_deadzone_q15,
    pointsQ15: response.curve.output_q15,
  };
  if (kind === "sticks") {
    data.antiDeadzoneEnabled = antiConfig?.anti_deadzone_enabled ?? 0;
    data.antiDeadzoneGainTenths = antiConfig?.anti_deadzone_gain_tenths ?? 0;
  }
  return JSON.stringify(data);
}

/** @brief Validate clipboard text and construct only the supported draft fields. */
export function parseCurveClipboard(text) {
  // A nine-point curve is small. Skip unrelated large clipboard contents before parsing.
  if (!text || text.length > 4096) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (data?.format !== FORMAT || data.version !== VERSION || !["sticks", "triggers"].includes(data.kind)) return null;

  const { innerDeadzoneQ15, outerDeadzoneQ15, pointsQ15 } = data;
  if (!Number.isInteger(innerDeadzoneQ15) || !Number.isInteger(outerDeadzoneQ15)
      || !Array.isArray(pointsQ15) || pointsQ15.length !== CURVE_POINT_COUNT || !pointsQ15.every(Number.isInteger)) return null;
  const response = {
    inner_deadzone_q15: innerDeadzoneQ15,
    outer_deadzone_q15: outerDeadzoneQ15,
    curve: { type: CURVE_TYPE_PIECEWISE_LINEAR, flags: 0, output_q15: pointsQ15 },
  };
  if (!validateResponse(response)) return null;

  let antiDeadzone = null;
  if (data.kind === "sticks") {
    const { antiDeadzoneEnabled, antiDeadzoneGainTenths } = data;
    if (![0, 1].includes(antiDeadzoneEnabled) || !Number.isInteger(antiDeadzoneGainTenths)
        || antiDeadzoneGainTenths < 0 || antiDeadzoneGainTenths > 50) return null;
    antiDeadzone = {
      anti_deadzone_enabled: antiDeadzoneEnabled,
      anti_deadzone_gain_tenths: antiDeadzoneGainTenths,
    };
  }
  return { kind: data.kind, response, antiDeadzone };
}

/** @brief Respect the destination control type and its firmware curve capabilities. */
export function canPasteCurve(curve, kind, extendedCurvesSupported) {
  return curve?.kind === kind && (extendedCurvesSupported || (
    curve.response.curve.output_q15.at(-1) === Q15_ONE && !curve.antiDeadzone?.anti_deadzone_enabled
  ));
}
