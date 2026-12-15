import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { parse } from "@vue/compiler-sfc";
import { computed, ref } from "vue";

/** @brief Match both HID endpoints and preserve Q15 resolution for circularity. */
test("axis meters reach both endpoints and the chart uses pre-HID output", () => {
  const file = new URL("./components/AxisTable.vue", import.meta.url);
  const { descriptor } = parse(readFileSync(file, "utf8"));
  const script = descriptor.scriptSetup.content.replace(/^import .*;$/gm, "");
  const snapshot = { hid: [255, 0, 128, 254, 255, 0], output_stick_q15: [32767, -32767, 0, 32588] };
  const context = vm.createContext({ computed, ref, defineProps: () => ({ snapshot }) });
  const api = vm.runInContext(script + "\n({meter, hidOutput, stickValues})", context);
  assert.equal(api.meter(0), 100);
  assert.equal(api.meter(1), 100);
  assert.equal(api.meter(2), 0);
  assert.equal(api.meter(3), 126 / 127 * 100);
  assert.equal(api.meter(4), 100);
  assert.equal(api.meter(5), 0);
  assert.equal(api.hidOutput(0), "1.000 · 255");
  assert.equal(api.hidOutput(1), "-1.000 · 0");
  assert.equal(api.stickValues.value[3], 32588 / 32767);
});
