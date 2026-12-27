export const USER_SHAPE_Q15_DEFAULT = 32768;
export const USER_SHAPE_Q15_MIN = 0;
export const USER_SHAPE_Q15_MAX = 0xffff;

export const USER_SHAPE_PRESET = Object.freeze({
  CIRCLE: "circle",
  SQUIRCLE: "squircle",
  SQUARE: "square",
  OCTAGON: "octagon",
  CUSTOM: "custom",
});

/**
 * Coalesce high-frequency drag samples into the latest value per display frame.
 */
export function createLatestFrameUpdate(scheduleFrame, cancelFrame, publish) {
  let frameId = null;
  let pendingValue = null;

  function publishPending() {
    frameId = null;
    if (pendingValue === null) return;
    const value = pendingValue;
    pendingValue = null;
    publish(value);
  }

  return {
    push(value) {
      pendingValue = value;
      if (frameId === null) {
        frameId = scheduleFrame(publishPending);
      }
    },
    flush() {
      if (pendingValue === null) return;
      if (frameId !== null) {
        cancelFrame(frameId);
        frameId = null;
      }
      publishPending();
    },
    cancel() {
      if (frameId !== null) {
        cancelFrame(frameId);
        frameId = null;
      }
      pendingValue = null;
    },
  };
}

/**
 * Clamp one directly edited Profile shape value to an unsigned 16-bit word.
 */
export function clampUserShapeQ15(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return USER_SHAPE_Q15_DEFAULT;
  }
  return Math.max(
    USER_SHAPE_Q15_MIN,
    Math.min(USER_SHAPE_Q15_MAX, Math.round(numeric)),
  );
}

// Q1.15 at 0°, 22.5°, 45°, 67.5°. The square uses 1/max(|cos|,|sin|).
const quadrants = {
  circle: [32768, 32768, 32768, 32768],
  squircle: [32768, 35212, 38968, 35212],
  square: [32768, 35468, 46341, 35468],
  octagon: [32768, 35468, 32768, 35468],
};
const legacy = {
  squircle: [27554, 29609, 32768, 29609],
  square: [23170, 25080, 32768, 25080],
  octagon: [32768, 30274, 32768, 30274],
};

/** @brief Build a full-travel shape with fixed cardinal axes. */
export function createUserShapePreset(preset) {
  const quadrant = quadrants[preset] ?? quadrants.circle;
  return Array.from({ length: 16 }, (_, sector) => quadrant[sector % 4]);
}

/** @brief Express total radial travel beyond the circle as a percentage of the square's. */
export function shapeOverflowPercent(values) {
  const excess = values.reduce((sum, radius) => sum + radius - USER_SHAPE_Q15_DEFAULT, 0);
  const capacity = values.reduce((sum, _, i) => sum + sectorLimitQ15(i) - USER_SHAPE_Q15_DEFAULT, 0);
  return Math.round(100 * excess / capacity);
}

/** @brief Interpolate from the original preset so repeated slider moves never accumulate rounding. */
export function shapeAtOverflow(preset, percent) {
  const base = createUserShapePreset(preset);
  const start = shapeOverflowPercent(base);
  const target = Math.max(0, Math.min(100, Math.round(percent)));
  if (target === start) return base;

  // Use the same fraction of remaining travel on every ray, including the fixed axes.
  const expanding = target > start;
  const fraction = expanding ? (target - start) / (100 - start) : (start - target) / start;
  return base.map((radius, i) => {
    const limit = expanding ? sectorLimitQ15(i) : USER_SHAPE_Q15_DEFAULT;
    return Math.round(radius + (limit - radius) * fraction);
  });
}

/** @brief Recover a slider setting from saved sectors without adding fields to the Profile. */
export function detectShapeMode(values) {
  const preset = detectUserShapePreset(values, 0);
  if (preset !== USER_SHAPE_PRESET.CUSTOM) return preset;
  const percent = shapeOverflowPercent(values);
  // Circle and square use the same path between their two endpoints.
  for (const id of [USER_SHAPE_PRESET.CIRCLE, USER_SHAPE_PRESET.SQUIRCLE, USER_SHAPE_PRESET.OCTAGON]) {
    if (shapeAtOverflow(id, percent).every((value, i) => value === values[i])) return id;
  }
  return USER_SHAPE_PRESET.CUSTOM;
}

/** @brief Upper limit along a ray of the independent X/Y output square. */
export function sectorLimitQ15(sector) {
  return quadrants.square[sector % 4];
}

/** @brief Constrain direct edits without narrowing the wire format. */
export function boundedSectorQ15(value, sector) {
  return Math.max(USER_SHAPE_Q15_DEFAULT, Math.min(sectorLimitQ15(sector), clampUserShapeQ15(value)));
}

/** @brief Mirror firmware runtime derivation without modifying the stored draft. */
export function effectiveShape(values) {
  if (!Array.isArray(values) || values.length !== 16) return createUserShapePreset("circle");
  for (const [preset, quadrant] of Object.entries(legacy)) {
    if (values.every((value, sector) => value === quadrant[sector % 4])) {
      return createUserShapePreset(preset);
    }
  }
  return values.map(boundedSectorQ15);
}

/** Determine whether sector values exactly match a built-in preset. */
export function detectUserShapePreset(values, tolerance = 1) {
  for (const preset of [
    USER_SHAPE_PRESET.CIRCLE,
    USER_SHAPE_PRESET.SQUIRCLE,
    USER_SHAPE_PRESET.SQUARE,
    USER_SHAPE_PRESET.OCTAGON,
  ]) {
    const expected = createUserShapePreset(preset);
    if (
      Array.isArray(values)
      && expected.every((value, index) => (
        Math.abs(Number(values[index]) - value) <= tolerance
      ))
    ) {
      return preset;
    }
  }
  return USER_SHAPE_PRESET.CUSTOM;
}

/** @brief Match firmware cross-product weights and cap the exact ray at the square. */
export function shapeRadiusAt(values, angle) {
  const step = Math.PI / 8;
  const sector = Math.floor(angle / step);
  const i = ((sector % 16) + 16) % 16;
  const offset = angle - sector * step;
  const a = Math.sin(step - offset);
  const b = Math.sin(offset);
  const radius = (values[i] * a + values[(i + 1) % 16] * b) / ((a + b) * USER_SHAPE_Q15_DEFAULT);
  return Math.min(radius, 1 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))));
}

/** @brief Draw intermediate rays too, so a circle stays round and square edges stay flat. */
export function userShapeTracePoints(values, scale = 100) {
  return Array.from({ length: 128 }, (_, i) => {
    const angle = i * Math.PI / 64;
    const radius = shapeRadiusAt(values, angle) * scale;
    return `${(Math.cos(angle) * radius).toFixed(2)},${(Math.sin(angle) * radius).toFixed(2)}`;
  }).join(" ");
}
