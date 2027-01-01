import assert from "node:assert/strict";
import test from "node:test";
import {
  CENTER_RETURN_DIRECTIONS, createTriggerCycleCapture, recordTriggerCycleSample, validateCalibration,
} from "./calibration.js";
import { createDefaultAnalogCalibration } from "./protocol.js";
import { createCalibrationDemo } from "./calibration-demo.js";
import {
  boundIssue, centerGuide, describeRim, rimDirectionLabel, stickPosition, triggerFeedback, triggerMedians,
} from "./calibration-guide.js";

test("a gap points to the longest unfinished arc, even across sector zero", () => {
  const sectorCounts = Array(16).fill(8);
  const read = () => describeRim({ sectorCounts });
  assert.equal(read().full, true);
  assert.equal(read().target, null);
  sectorCounts[14] = 7;
  assert.equal(read().covered, 15);
  assert.equal(rimDirectionLabel(read().target), "Top right");
  for (const i of [15, 0, 1]) sectorCounts[i] = 0;
  assert.equal(read().target, 15);
  sectorCounts[14] = 8;
  assert.equal(read().target, 0);
  assert.equal(rimDirectionLabel(read().target), "Right");
  sectorCounts.fill(0, 2, 10);
  assert.equal(read().target, null);
  assert.equal(describeRim(null).covered, 0);
});

test("during capture the current direction and return phase override elapsed demo time", () => {
  assert.equal(centerGuide("standard", false, null, 0).action, "push");
  assert.equal(centerGuide("standard", false, null, 2).action, "return");
  const direction = CENTER_RETURN_DIRECTIONS[2];
  for (const [phase, action] of [["baseline", "still"], ["awaiting-deflection", "push"], ["awaiting-return", "return"]]) {
    assert.deepEqual(centerGuide("standard", true, { phase, direction }, 100), { action, direction });
  }
  assert.equal(centerGuide("quick", true, null, 3).action, "still");
});

test("live positions use raw input, the measured center and physical direction exactly once", () => {
  const calibration = createDefaultAnalogCalibration();
  const neutral = { axes: [{ center: 2000 }, { center: 2200 }] };
  const raw = { adc: [2000, 2200, 4095, 0, 0, 0] };
  assert.deepEqual(stickPosition(raw, calibration, [], 0, neutral), [0, 0]);
  assert.deepEqual(stickPosition(raw, calibration, [false, false, true, true], 1), [-1, 1]);
  assert.equal(stickPosition(null, calibration, [], 1), null);
  calibration.axis[0].raw_min = NaN;
  assert.equal(stickPosition(raw, calibration, [], 0), null);
});

test("L2 and inverted R2 follow the recorder's noise thresholds without consuming samples", () => {
  const frame = (sequence, l, r) => ({ sequence, adc: [2048, 2048, 2048, 2048, l, r] });
  const capture = createTriggerCycleCapture([frame(1, 80, 3900), frame(2, 82, 3896)], 32);
  const feed = (seq, l, r, sides) => {
    const raw = frame(seq, l, r);
    const recorded = recordTriggerCycleSample(capture, raw);
    const before = structuredClone(capture);
    assert.deepEqual(triggerFeedback(capture, raw).sides, sides);
    assert.deepEqual(capture, before);
    return recorded;
  };
  assert.equal(feed(3, 84, 3893, ["press", "press"]), false);
  assert.equal(feed(4, 85, 3893, ["hold", "press"]), false);
  assert.equal(feed(5, 81, 3892, ["press", "hold"]), false);
  assert.equal(feed(6, 3800, 150, ["release", "release"]), false);
  assert.equal(feed(7, 83, 150, ["rest", "release"]), false);
  assert.equal(feed(8, 83, 3894, ["press", "press"]), true);
  assert.deepEqual(triggerMedians(capture.pressWindows, 0), [3800]);
  assert.deepEqual(triggerMedians(capture.pressWindows, 1), [150]);
});

test("manual corrections match firmware payload validation including the exact 128-count boundary", () => {
  const calibration = createDefaultAnalogCalibration();
  const axis = calibration.axis[0], trigger = calibration.trigger[0];
  for (const value of [NaN, 1.2, -1, 0, 1920, 1921, 2047, 4096]) {
    axis.raw_min = value;
    const issue = boundIssue(axis, false, "raw_min");
    assert.equal(!issue, validateCalibration(calibration).pass);
    if (value === 2047) assert.match(issue.message, /1920/);
  }
  axis.raw_min = 100;
  axis.raw_max = 2090;
  assert.equal(boundIssue(axis, false, "raw_max").field, "raw_max");
  assert.match(boundIssue(axis, false, "raw_center").message, /228 and 1962/);
  axis.raw_max = 4095;
  for (const inverted of [true, false]) {
    calibration.direction_mask = inverted ? 16 : 0;
    trigger.raw_released = 2000;
    for (const value of [1999, 2000, 2001]) {
      trigger.raw_pressed = value;
      assert.equal(!boundIssue(trigger, inverted), validateCalibration(calibration).pass);
    }
  }
});

test("offline replay demonstrates a missing upper-right arc, independent triggers and five releases", () => {
  const demo = createCalibrationDemo();
  const ranges = time => demo.at("sticks-range", time).ranges.map(describeRim);
  assert.deepEqual(ranges(5.8).map(r => r.covered), [16, 13]);
  assert.equal(ranges(5.8)[1].target, 14);
  assert.ok(ranges(8.8).every(r => r.full));
  const triggers = time => demo.at("triggers-pressed", time);
  assert.deepEqual(triggers(.9).triggerStatus.sides, ["press", "press"]);
  assert.deepEqual(triggers(2.45).triggerStatus.sides, ["release", "release"]);
  assert.equal(triggers(2.45).triggerWindows.length, 0);
  assert.equal(triggers(3.1).triggerWindows.length, 1);
  assert.deepEqual(triggers(5.7).triggerStatus.sides, ["hold", "press"]);
  assert.equal(triggers(20.5).triggerWindows.length, 5);
  assert.equal(validateCalibration(demo.summary.calibration).pass, true);
});
