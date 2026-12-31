import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { parse } from "@vue/compiler-sfc";
import { computed, reactive, ref } from "vue";
import * as protocol from "./protocol.js";
import * as filters from "./rc-filter.js";

const { descriptor } = parse(fs.readFileSync(new URL("./components/RCFilterEditor.vue", import.meta.url), "utf8"));
const source = descriptor.scriptSetup.content.replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, "");

/** @brief Run the actual editor setup with two independent draft blocks and no canvas. */
function editor(draft, stickIndex) {
  const props = { stickIndex, get rc() { return draft[stickIndex]; } };
  return vm.runInNewContext(source + "\n({setFlag, setGain, setCutoff, resetFilter, isDefault, responseDatasets})", {
    ...protocol, ...filters, computed, ref,
    defineProps: () => props,
    defineEmits: () => (event, value) => {
      assert.equal(event, "update");
      assert.ok(filters.validateStickRc(value));
      draft[stickIndex] = value;
    },
    Chart: { register() {} }, LineController: {}, LineElement: {}, PointElement: {},
    LinearScale: {}, LogarithmicScale: {}, Tooltip: {}, Legend: {},
    currentTheme: ref("dark"), currentLocale: ref("en"), translate: key => key,
    onMounted() {}, onUnmounted() {}, watch() {},
  });
}

test("each RC editor plots its own response and reset preserves the curve's anti-deadzone", () => {
  const initial = { ...protocol.createDefaultStickRc(), anti_deadzone_enabled: 1, anti_deadzone_gain_tenths: 34 };
  const draft = reactive([protocol.createDefaultStickRc(), { ...initial }]);
  const left = editor(draft, 0);
  const right = editor(draft, 1);
  assert.equal(right.isDefault.value, true);
  right.setFlag(protocol.STICK_RC_FLAG_BOOST, true);
  right.setGain({ valueAsNumber: 1.25 });
  assert.equal(draft[1].boost_gain_q8_8, 320);
  assert.equal(right.isDefault.value, false);
  assert.equal(left.isDefault.value, true);
  assert.notDeepEqual(left.responseDatasets()[2].data, right.responseDatasets()[2].data);
  right.resetFilter();
  assert.deepEqual({ ...draft[1] }, initial);
  assert.deepEqual({ ...draft[0] }, protocol.createDefaultStickRc());
  assert.deepEqual(left.responseDatasets()[2].data, right.responseDatasets()[2].data);
});

test("out-of-order RC edits remain ordered after conversion to firmware coefficients", () => {
  const draft = reactive([protocol.createDefaultStickRc()]);
  const left = editor(draft, 0);
  left.setCutoff("boost_fast_alpha_q15", 26);
  assert.equal(draft[0].boost_fast_alpha_q15, filters.cutoffHzToAlphaQ15(81));
  left.setCutoff("boost_slow_alpha_q15", 105);
  assert.equal(draft[0].boost_slow_alpha_q15, filters.cutoffHzToAlphaQ15(80));
  left.setCutoff("boost_fast_alpha_q15", 4000);
  left.setCutoff("boost_slow_alpha_q15", 4000);
  assert.ok(draft[0].boost_slow_alpha_q15 < draft[0].boost_fast_alpha_q15);
});
