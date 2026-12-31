import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { parse } from "@vue/compiler-sfc";
import { computed, reactive } from "vue";

const appSource = readFileSync(new URL("./App.vue", import.meta.url), "utf8");

test("live preview stays on the bounded 20 Hz Feature path", () => {
  const pollStart = appSource.indexOf("async function pollLiveState()");
  const rawRead = appSource.indexOf("const raw = await getRaw();", pollStart);
  const analogRead = appSource.indexOf("await pollAnalogSnapshot();", rawRead);

  assert.match(appSource, /const PREVIEW_POLL_MS = 50;/);
  assert.ok(pollStart >= 0, "Feature preview poller must be present");
  assert.ok(rawRead > pollStart, "raw Feature snapshot must be read first");
  assert.ok(analogRead > rawRead, "processed Feature snapshot must follow raw input");
  assert.match(
    appSource,
    /window\.setInterval\(pollLiveState, PREVIEW_POLL_MS\)/,
  );
  assert.doesNotMatch(appSource, /navigator\.getGamepads/);
  assert.doesNotMatch(appSource, /addEventListener\("inputreport"/);
});

test("trigger bars follow each sample while only the displayed percentages round", () => {
  const file = new URL("./components/InputResponseDetails.vue", import.meta.url);
  const { descriptor } = parse(readFileSync(file, "utf8"));
  const script = descriptor.scriptSetup.content.replace(/^import .*;$/gm, "");
  const props = reactive({ triggerValues: [0.004, 0.786] });
  const points = vm.runInNewContext(script + "\ntriggerPoints", { computed, defineProps: () => props });
  const readings = () => Array.from(points.value, ({ label, value, percent }) => [label, value, percent]);

  assert.deepEqual(readings(), [["L2", 0.004, 0], ["R2", 0.786, 79]]);
  props.triggerValues = [1.1, -0.1];
  assert.deepEqual(readings(), [["L2", 1, 100], ["R2", 0, 0]]);
  props.triggerValues = [NaN];
  assert.deepEqual(readings(), [["L2", 0, 0], ["R2", 0, 0]]);
});
