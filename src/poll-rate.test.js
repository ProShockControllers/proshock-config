import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { parse } from "@vue/compiler-sfc";
import { computed, reactive } from "vue";

test("poll rate stops round-trip profile Hz values without changing the draft on load", () => {
  const file = new URL("./components/PollRateControl.vue", import.meta.url);
  const { descriptor } = parse(readFileSync(file, "utf8"));
  const script = descriptor.scriptSetup.content.replace(/^import .*;$/gm, "");
  const props = reactive({ modelValue: "8000" });
  const events = [];
  const slider = vm.runInNewContext(script + "\n({ index, selectRate })", {
    computed,
    defineProps: () => props,
    defineEmits: () => (event, value) => events.push([event, value]),
  });

  assert.equal(slider.index.value, 4);
  for (const tick of [4, -1, 1.5, 5]) slider.selectRate(tick);
  assert.deepEqual(events, []);

  for (const [tick, hz] of ["512", "1000", "2000", "4000", "8000"].entries()) {
    slider.selectRate(tick);
    assert.deepEqual(events.shift(), ["update:modelValue", hz]);
    props.modelValue = hz;
    assert.equal(slider.index.value, tick);
  }
  assert.deepEqual(events, []);
});
