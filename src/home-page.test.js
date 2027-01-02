import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatPollRate } from "./poll-rate.js";
import { ADC_MAX } from "./protocol.js";
import { parse } from "@vue/compiler-sfc";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";

const { descriptor } = parse(readFileSync(new URL("./pages/HomePage.vue", import.meta.url), "utf8"));

/** @brief Render the Home template with cached device data even after disconnect. */
function renderHome(connected) {
  const app = createSSRApp({
    template: descriptor.template.content,
    setup: () => ({
      ADC_MAX, formatPollRate, connected, busy: false, profileSwitchBlocked: false, controllerIcon: "",
      profiles: [{ index: 0 }], selectedProfile: 0, configInfo: { pollrate_hz: 8000 },
      raw: null, snapshot: { adc_running: true }, calibration: {}, stateLabel: "Ready",
    }),
    components: {
      ProfileStrip: () => h("nav", { class: "profile-strip" }),
      InputViewer: () => null,
      AxisTable: () => null,
    },
  });
  return renderToString(app);
}

test("offline Home shows only the connection prompt even with cached settings", async () => {
  const html = await renderHome(false);
  assert.match(html, /Connect device/);
  assert.doesNotMatch(html, /profile-strip|home-stage|telemetry-band|8 kHz/);
});

test("connected Home retains Profile controls, input preview and the status footer", async () => {
  const html = await renderHome(true);
  assert.doesNotMatch(html, /Connect device/);
  assert.match(html, /profile-strip/);
  assert.match(html, /home-stage/);
  assert.match(html, /telemetry-band/);
  assert.match(html, /8 kHz/);
  assert.match(html, /Configured report rate/);
  assert.match(html, /Measured report rate/);
  assert.match(html, /Raw ADC range/);
  assert.match(html, /0–4095/);
  assert.doesNotMatch(html, /Stick precision/);
});
