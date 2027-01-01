// Offline development views only. Never use a connected controller or a device draft here.
import {
  analyzeQuickCenter, analyzeStickRange, analyzeTriggers, buildScopedCalibrationDraft,
  estimateStickCoverage, CENTER_SAMPLE_COUNT, CENTER_RETURN_SAMPLE_COUNT, RAW_POLL_MS,
} from "./calibration.js";
import { createDefaultAnalogCalibration } from "./protocol.js";

/** @brief Build independent preview samples and run them through the normal calibration math. */
export function createCalibrationDemo() {
  const baseline = [64, 82];
  const frame = (sequence, angle, radius = 0) => {
    const x = Math.round(1900 * Math.cos(angle)), y = Math.round(1900 * Math.sin(angle));
    return { sequence, adc: [2048 + x, 2048 + y, 2048 + Math.round(x * radius), 2048 + Math.round(y * radius), ...baseline] };
  };
  const resting = Array.from({ length: CENTER_SAMPLE_COUNT }, (_, sequence) => ({ sequence, adc: [2048, 2048, 2048, 2048, ...baseline] }));
  const neutral = analyzeQuickCenter(resting.slice(0, CENTER_RETURN_SAMPLE_COUNT));
  const sweep = Array.from({ length: 256 }, (_, i) => {
    const angle = Math.PI * i / 128;
    return frame(i, angle, angle > 1.55 * Math.PI && angle < 1.95 * Math.PI ? .68 : 1);
  });
  const samples = sweep.concat(Array.from({ length: 80 }, (_, i) => frame(i + sweep.length, Math.PI * (1.5 + i / 160), 1)));
  const ranges = [0, 1].map(i => analyzeStickRange(samples, i, neutral));
  const triggerWindows = [0, 3, 2, -3, 5].map((offset, sequence) => [
    { sequence, adc: [2048, 2048, 2048, 2048, 3748 + offset, 3697 + offset] },
  ]);
  const triggers = analyzeTriggers(resting, triggerWindows);
  const calibration = buildScopedCalibrationDraft(createDefaultAnalogCalibration(), "automatic", neutral, ...ranges, triggers);
  const summary = { calibration, neutral, ranges, triggerWindows, triggerStatus: { baseline, results: triggers }, errors: [] };
  let lastCount = 0, ring;
  return {
    summary,
    /** @brief Move only the offline indicators, without dispatching any wizard events. */
    at(step, seconds) {
      if (step === "sticks-range") {
        const t = seconds % 10;
        const count = t < 7 ? Math.min(sweep.length, Math.floor(t * 1000 / RAW_POLL_MS) + 1)
          : Math.min(samples.length, sweep.length + Math.floor((t - 7) * 1000 / RAW_POLL_MS) + 1);
        if (count !== lastCount) {
          const frames = samples.slice(0, count);
          const raw = count === sweep.length || count === samples.length ? resting[0] : frames.at(-1);
          ring = { ...summary, raw, ranges: [0, 1].map(i => ({ sectorCounts: estimateStickCoverage(frames, i, neutral) })) };
          lastCount = count;
        }
        return ring;
      }
      if (step !== "triggers-pressed") return { ...summary, raw: resting[0], triggerWindows: [], triggerStatus: null };
      const period = 3.8, delay = 1.85;
      const time = seconds % (period * 5 + delay);
      const index = time < period ? 0 : time < 2 * period + delay ? 1 : Math.floor((time - delay) / period);
      const pos = time - index * period - (index >= 2 ? delay : 0);
      const u = pos - (index === 1 ? delay : 0);
      const pressing = u < 1.8;
      const hold = index === 1 && pos >= 1.35 && pressing;
      const clamp = v => Math.max(0, Math.min(1, v));
      const travel = [pos, u].map(s => {
        const k = clamp((s - .4) / .95);
        return k * k * (3 - 2 * k) * (1 - clamp((u - 2.24) / .84)) ** 3;
      });
      const raw = { adc: triggerWindows[index][0].adc.map((v, i) => i < 4 ? v : Math.round(baseline[i - 4] + (v - baseline[i - 4]) * travel[i - 4])) };
      return { ...summary, raw, triggerActive: true, travel,
        triggerWindows: triggerWindows.slice(0, index + Number(u >= 3.08)),
        triggerStatus: { baseline, pressed: !pressing, sides: pressing ? [hold ? "hold" : "press", "press"] : ["release", "release"] },
      };
    },
  };
}
