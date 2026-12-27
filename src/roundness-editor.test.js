import test from "node:test";
import assert from "node:assert/strict";
import {
  USER_SHAPE_Q15_DEFAULT,
  USER_SHAPE_Q15_MAX,
  USER_SHAPE_PRESET,
  clampUserShapeQ15,
  createLatestFrameUpdate,
  createUserShapePreset,
  detectUserShapePreset,
  detectShapeMode,
  shapeAtOverflow,
  shapeOverflowPercent,
  boundedSectorQ15,
  effectiveShape,
  shapeRadiusAt,
  userShapeTracePoints,
} from "./roundness-editor.js";

test("drag updates publish only the latest sample in each animation frame", () => {
  const callbacks = new Map();
  const published = [];
  let nextFrameId = 1;
  const updates = createLatestFrameUpdate(
    (callback) => {
      const frameId = nextFrameId;
      nextFrameId += 1;
      callbacks.set(frameId, callback);
      return frameId;
    },
    (frameId) => callbacks.delete(frameId),
    (value) => published.push(value),
  );

  updates.push({ radius: 0.75 });
  updates.push({ radius: 1.0 });
  updates.push({ radius: 1.25 });
  assert.equal(callbacks.size, 1);
  callbacks.get(1)();
  assert.deepEqual(published, [{ radius: 1.25 }]);

  updates.push({ radius: 0.8 });
  updates.flush();
  assert.equal(callbacks.has(2), false);
  assert.deepEqual(published, [{ radius: 1.25 }, { radius: 0.8 }]);

  updates.push({ radius: 0.9 });
  updates.cancel();
  assert.equal(callbacks.has(3), false);
  assert.equal(published.length, 2);
});

test("stick shape exposes raw unsigned Q1.15 words", () => {
  assert.equal(clampUserShapeQ15(0), 0);
  assert.equal(clampUserShapeQ15(32768), USER_SHAPE_Q15_DEFAULT);
  assert.equal(clampUserShapeQ15(65535), USER_SHAPE_Q15_MAX);
  assert.equal(clampUserShapeQ15(-1), 0);
  assert.equal(clampUserShapeQ15(70000), USER_SHAPE_Q15_MAX);
  assert.equal(clampUserShapeQ15("invalid"), USER_SHAPE_Q15_DEFAULT);
});

test("presets preserve full axis travel and expand only toward legal corners", () => {
  for (const id of ["circle", "squircle", "square", "octagon"]) {
    const values = createUserShapePreset(id);
    assert.equal(detectUserShapePreset(values), id);
    for (let sector = 0; sector < 16; sector++) {
      assert.equal(values[sector], values[sector % 4]);
      if (!(sector % 4)) assert.equal(values[sector], 32768);
    }
    for (let i = -720; i < 720; i++) {
      const angle = i * Math.PI / 720;
      const radius = shapeRadiusAt(values, angle);
      const major = radius * Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
      assert.ok(radius >= 1 - 1e-10 && major <= 1 + 1e-10);
      if (id === "square") assert.ok(Math.abs(major - 1) < 1 / 32768);
    }
  }
  assert.equal(createUserShapePreset("square")[2], 46341);
  assert.equal(createUserShapePreset("squircle")[2], 38968);
  assert.equal(createUserShapePreset("octagon")[1], 35468);
  assert.match(userShapeTracePoints(createUserShapePreset("square")), /100.00,100.00/);
});

test("legacy tables are displayed in the new range without mutating the draft", () => {
  for (const [preset, quadrant] of Object.entries({
    square: [23170, 25080, 32768, 25080],
    squircle: [27554, 29609, 32768, 29609],
    octagon: [32768, 30274, 32768, 30274],
  })) {
    const old = Object.freeze(Array.from({ length: 16 }, (_, i) => quadrant[i % 4]));
    assert.deepEqual(effectiveShape(old), createUserShapePreset(preset));
  }
  assert.equal(boundedSectorQ15(0, 2), 32768);
  assert.equal(boundedSectorQ15(65535, 0), 32768);
  assert.equal(boundedSectorQ15(65535, 1), 35468);
  assert.equal(boundedSectorQ15(65535, 2), 46341);
  assert.equal(boundedSectorQ15(37500, 2), 37500);
});

test("corner overflow scales each ray between the circle, preset and square without drift", () => {
  const circle = createUserShapePreset("circle");
  const square = createUserShapePreset("square");
  assert.deepEqual(shapeAtOverflow("circle", 50).slice(0, 4), [32768, 34118, 39555, 34118]);
  for (const id of ["circle", "square", "squircle", "octagon"]) {
    const original = createUserShapePreset(id);
    assert.deepEqual(shapeAtOverflow(id, shapeOverflowPercent(original)), original);
    assert.deepEqual(shapeAtOverflow(id, -1), circle);
    assert.deepEqual(shapeAtOverflow(id, 101), square);
    let previous = circle;
    for (let percent = 0; percent <= 100; percent++) {
      const values = shapeAtOverflow(id, percent);
      assert.equal(shapeOverflowPercent(values), percent);
      values.forEach((value, sector) => {
        assert.ok(Number.isInteger(value) && previous[sector] <= value && value <= square[sector]);
        assert.equal(value, values[sector % 4]);
      });
      const restored = detectShapeMode(values);
      assert.notEqual(restored, USER_SHAPE_PRESET.CUSTOM);
      assert.deepEqual(shapeAtOverflow(restored, percent), values);
      previous = values;
    }
  }
});

test("even a one-unit manual change to a preset or slider shape is custom on reload", () => {
  for (const percent of [0, 1, 50, 99]) {
    const values = shapeAtOverflow("circle", percent);
    values[2]++;
    assert.equal(detectShapeMode(values), USER_SHAPE_PRESET.CUSTOM);
  }
});
