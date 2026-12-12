import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as Vue from "vue";
import * as renderer from "vue/server-renderer";
import { compileTemplate, parse } from "@vue/compiler-sfc";
import { parseVersion } from "./firmware-format.js";
import { FirmwareUpdater } from "./services/firmware-updater.js";

const source = fs.readFileSync(new URL("./pages/FirmwareUpgradePage.vue", import.meta.url), "utf8");
const { descriptor } = parse(source);
const compiled = compileTemplate({
  source: descriptor.template.content, filename: "FirmwareUpgradePage.vue", id: "reset-feedback", ssr: true, ssrCssVars: [],
});
assert.deepEqual(compiled.errors, []);
const renderSource = compiled.code
  .replace(/import \{([^}]+)\} from "([^"]+)"/g, (_, names, module) =>
    `const {${names.replace(/\s+as\s+/g, ": ")}} = ${module === "vue" ? "Vue" : "renderer"};`)
  .replace("export function ssrRender", "function ssrRender");
const ssrRender = vm.runInNewContext(renderSource + "\nssrRender", { Vue, renderer });
const setupSource = descriptor.scriptSetup.content.replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, "");

/** @brief Execute real maintenance handlers against simulated IAP replies, without USB. */
function harness(failCommand = -1, status = 0) {
  const calls = [];
  class FakeClient {
    connected = true;
    async sendCommand(command) {
      calls.push(command);
      return { status: command === failCommand ? status : 0, payload: command === 0x10 ? new Uint8Array([1, 2, 3, 4]) : new Uint8Array() };
    }
    async close() { this.connected = false; }
  }
  const props = Vue.reactive({ configConnected: false, configurationDirty: false, releases: {}, firmwareUpdate: null });
  const context = vm.createContext({
    AbortController, parseVersion, computed: Vue.computed, ref: Vue.ref, watch: Vue.watch, onMounted: () => {}, onUnmounted: () => {}, defineExpose: () => {},
    defineProps: () => props, defineEmits: () => () => {}, IapHidClient: FakeClient, FirmwareUpdater,
    window: { confirm: () => true }, formatVersion: () => "1.0.0",
  });
  const api = vm.runInContext(setupSource + `\n({ factoryReset, restartAfterFactoryReset, iapConnected, installationStarted,
    working, operationError, operationMessage, factoryResetMessage, factoryResetAwaitingChoice,
    permissionRequired, deviceInfo, packageData, fileName, fileError, installPanelHeight, downloading, downloads, iapHardware, loadPackage, selectFirmware,
    currentPhase, phases, phaseClass, progressPercent, operationTitle, formatBytes, packageVersion })`, context);
  api.iapConnected.value = true;
  api.deviceInfo.value = { appValid: true, firmwareVersion: 1, iapVersion: 1, appCapacity: 90112 };
  return { api, props, calls, context };
}

/** @brief Render the actual page template, including its IAP/installation branches. */
async function renderPage({ api, props }) {
  const icon = { render: () => null };
  const app = Vue.createSSRApp({
    setup: () => ({ ...api, ...props, formatVersion: () => "1.0.0" }), ssrRender,
    components: Object.fromEntries(["Download", "Power", "Usb", "LoaderCircle", "UploadCloud", "ShieldCheck", "TriangleAlert", "RotateCcw"].map((name) => [name, icon])),
  });
  return renderer.renderToString(app);
}

for (const [command, status, label] of [[0x10, 1, "FACTORY_RESET_PREPARE"], [0x11, 10, "FACTORY_RESET_CONFIRM"]]) {
  test(`${label} failure is rendered once while connected without starting an installation`, async () => {
    const h = harness(command, status);
    await h.api.factoryReset();
    const html = await renderPage(h);
    assert.match(html, new RegExp(`role="alert">${label} failed with IAP status 0x${status.toString(16)}\\.`));
    assert.equal((html.match(/role="alert"/g) || []).length, 1);
    assert.equal(h.api.working.value, false);
    assert.equal(h.api.factoryResetAwaitingChoice.value, false);
    assert.deepEqual(h.calls, command === 0x10 ? [0x10] : [0x10, 0x11]);
  });
}

test("installation and disconnected branches still display one error", async () => {
  const h = harness(0x11, 10);
  await h.api.factoryReset();
  for (const [connected, started] of [[true, true], [false, false]]) {
    h.api.iapConnected.value = connected;
    h.api.installationStarted.value = started;
    const html = await renderPage(h);
    assert.equal((html.match(/role="alert"/g) || []).length, 1);
    assert.match(html, /FACTORY_RESET_CONFIRM failed/);
  }
});

test("successful erase shows choices without booting, and restart clears a previous error", async () => {
  const h = harness();
  await h.api.factoryReset();
  assert.deepEqual(h.calls, [0x10, 0x11]);
  const html = await renderPage(h);
  assert.match(html, /Restart controller/);
  assert.doesNotMatch(html, /role="alert"/);
  h.api.operationError.value = "Previous restart failed";
  await h.api.restartAfterFactoryReset();
  assert.equal(h.api.operationError.value, "");
  assert.equal(h.api.iapConnected.value, false);
});

test("restart failure is visible next to the connected maintenance controls", async () => {
  const h = harness(0x0a, 14);
  h.api.factoryResetAwaitingChoice.value = true;
  await h.api.restartAfterFactoryReset();
  assert.match(await renderPage(h), /role="alert">BOOT_APP failed with IAP status 0xe\./);
  assert.equal(h.api.factoryResetAwaitingChoice.value, true);
});

const release = {hardware:"A", version:"0.8.0", build:2026111805, url:"/firmware/A/fw.ps4fw"};
test("new version appears above the IAP entry and standalone IAP requires explicit hardware choice", async () => {
  const h = harness();
  h.api.iapConnected.value = false;
  h.props.firmwareUpdate = release;
  h.props.releases = {A:[release]};
  const entry = await renderPage(h);
  assert.match(entry, /New firmware v0.8.0 is available/);
  h.api.iapConnected.value = true;
  await Vue.nextTick();
  const html = await renderPage(h);
  assert.match(html, /Download v0.8.0 · Hardware A/);
  assert.match(html, /Choose a local .ps4fw file/);
  assert.equal(h.api.downloading.value, false);
  assert.deepEqual(h.calls, []);
});

test("matching IAP auto-download never installs and a local file supersedes late results", async () => {
  const h = harness();
  let finish, signal;
  h.context.downloadFirmware = (item, info, requestSignal) => {
    signal = requestSignal;
    return new Promise(resolve => { finish = resolve; });
  };
  h.context.prepareFirmware = async () => ({manifest:{versionCode:123}});
  h.api.iapHardware.value = "A";
  h.props.releases = {A:[release]};
  await Vue.nextTick();
  assert.equal(h.api.downloading.value, true);
  const file = {name:"manual.ps4fw",arrayBuffer: async () => new ArrayBuffer(1)};
  await h.api.selectFirmware({target:{files:[file]}});
  assert.equal(signal.aborted, true);
  finish({manifest:{versionCode:999}});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.api.packageData.value.manifest.versionCode,123);
  assert.equal(h.api.fileName.value, file.name);
  assert.deepEqual(h.calls, []);
});

test("a newer or equal running build suppresses automatic downloads even with older IAP metadata", async () => {
  const h = harness();
  h.api.iapHardware.value = "A";
  let count = 0;
  h.context.downloadFirmware = async () => { count++; };
  for (const build of [release.build, release.build + 1]) {
    h.props.firmwareBuildVersion = build;
    h.props.releases = { A: [release] };
    await Vue.nextTick();
  }
  assert.equal(count, 0);
  h.props.firmwareBuildVersion = 2026110901;
  h.props.releases = { A: [release] };
  await Vue.nextTick();
  assert.equal(count, 1);
  assert.deepEqual(h.calls, []);
});

test("same/newer IAP, missing URL or another hardware list never trigger a download", async () => {
  const h = harness();
  h.api.iapHardware.value = "A";
  let count = 0;
  h.context.downloadFirmware = async () => {count++;};
  for (const version of ["0.8.0", "0.9.0"]) {
    h.api.deviceInfo.value.firmwareVersion = parseVersion(version);
    h.props.releases = {A:[release]};
    await Vue.nextTick();
  }
  h.api.deviceInfo.value.firmwareVersion = 1;
  h.props.releases = {A:[{...release,url:null}],B:[{...release,hardware:"B"}]};
  await Vue.nextTick();
  assert.equal(count,0);
  assert.deepEqual(h.calls, []);
});
