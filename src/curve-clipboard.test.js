import assert from "node:assert/strict";
import test from "node:test";
import { canPasteCurve, encodeCurveClipboard, parseCurveClipboard } from "./curve-clipboard.js";
import { createDefaultStickRc, createLinearResponse, Q15_ONE } from "./protocol.js";

test("a stick curve round-trips exact response and anti-deadzone data", () => {
  const response = createLinearResponse();
  response.inner_deadzone_q15 = 2561;
  response.outer_deadzone_q15 = 1399;
  response.curve.output_q15[8] = 30237;
  const antiDeadzone = { anti_deadzone_enabled: 1, anti_deadzone_gain_tenths: 35 };
  const text = encodeCurveClipboard("sticks", response, { ...createDefaultStickRc(), ...antiDeadzone });
  assert.deepEqual(parseCurveClipboard(text), { kind: "sticks", response, antiDeadzone });
  assert.equal(Object.hasOwn(JSON.parse(text), "smoothing_alpha_q15"), false);
});

test("curve text rejects unsupported versions, malformed fields and invalid Q15 ranges", () => {
  const data = JSON.parse(encodeCurveClipboard("sticks", createLinearResponse(), createDefaultStickRc()));
  for (const invalid of [
    { version: 2 }, { format: "other" }, { kind: "unknown" },
    { pointsQ15: [] }, { pointsQ15: [0, null, ...data.pointsQ15.slice(2)] },
    { pointsQ15: [0, 1.5, ...data.pointsQ15.slice(2)] },
    { pointsQ15: [0, Q15_ONE, ...data.pointsQ15.slice(2)] },
    { innerDeadzoneQ15: "20" }, { innerDeadzoneQ15: -1 },
    { innerDeadzoneQ15: 20_000, outerDeadzoneQ15: 15_000 },
    { antiDeadzoneEnabled: true }, { antiDeadzoneGainTenths: 51 },
  ]) {
    assert.equal(parseCurveClipboard(JSON.stringify({ ...data, ...invalid })), null);
  }
  assert.equal(parseCurveClipboard("{"), null);
  assert.equal(parseCurveClipboard("null"), null);
});

test("destination matching respects the control type and older firmware", () => {
  const response = createLinearResponse();
  const stick = parseCurveClipboard(encodeCurveClipboard("sticks", response, createDefaultStickRc()));
  assert.equal(canPasteCurve(stick, "sticks", false), true);
  assert.equal(canPasteCurve(stick, "triggers", true), false);
  const anti = parseCurveClipboard(encodeCurveClipboard("sticks", response, { anti_deadzone_enabled: 1 }));
  assert.equal(canPasteCurve(anti, "sticks", false), false);

  response.curve.output_q15[8] = 30_000;
  const trigger = parseCurveClipboard(encodeCurveClipboard("triggers", response));
  assert.equal(trigger.antiDeadzone, null);
  assert.equal(canPasteCurve(trigger, "triggers", true), true);
  assert.equal(canPasteCurve(trigger, "triggers", false), false);
});
