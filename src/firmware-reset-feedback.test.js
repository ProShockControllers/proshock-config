import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as Vue from "vue";
import * as renderer from "vue/server-renderer";
import { compileTemplate, parse } from "@vue/compiler-sfc";
import { APP_CAPACITY, MANIFEST_SIZE, formatVersion, parseVersion } from "./firmware-format.js";
import { FirmwareUpdater } from "./services/firmware-updater.js";
import { translate } from "./i18n.js";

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
    APP_CAPACITY, MANIFEST_SIZE, AbortController, parseVersion, computed: Vue.computed, ref: Vue.ref, watch: Vue.watch, onMounted: () => {}, onUnmounted: () => {}, defineExpose: () => {},
    defineProps: () => props, defineEmits: () => () => {}, IapHidClient: FakeClient, FirmwareUpdater,
    window: { confirm: () => true }, formatVersion, translate,
  });
  const api = vm.runInContext(setupSource + `\n({ factoryReset, restartAfterFactoryReset, iapConnected, installationStarted,
    working, operationError, operationMessage, factoryResetMessage, factoryResetAwaitingChoice,
    permissionRequired, deviceInfo, packageData, fileName, fileError, installPanelHeight, downloading, onlineRelease,
    upToDate, onlineLoaded, dragging, dropFirmware, localSelected, localPicker, iapHardware, loadPackage, selectFirmware,
    currentPhase, phases, phaseClass, progressPercent, operationTitle, formatBytes, packageVersion })`, context);
  api.iapConnected.value = true;
  api.deviceInfo.value = { appValid: true, firmwareVersion: 1, iapVersion: 1, appCapacity: 90112 };
  return { api, props, calls, context };
}

/** @brief Render the actual page template, including its IAP/installation branches. */
async function renderPage({ api, props }) {
  const icon = { render: () => null };
  const app = Vue.createSSRApp({
    setup: () => ({ ...api, ...props, formatVersion, parseVersion }), ssrRender,
    components: Object.fromEntries(["ArrowRight", "FileCheck2", "Gamepad2", "Download", "Usb", "LoaderCircle", "UploadCloud", "ShieldCheck", "TriangleAlert", "RotateCcw"].map((name) => [name, icon])),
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

test("both native reset prompts are localized before any IAP command is sent", async () => {
  const h = harness();
  const prompts = [];
  h.context.translate = message => translate(message, "ja-JP");
  h.context.window.confirm = message => prompts.push(message) === 1;
  await h.api.factoryReset();
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /すべてのプロファイル、補正値、本体設定が消去されます/);
  assert.match(prompts[1], /両方の設定領域（Config A と Config B）を消去/);
  assert.match(prompts[1], /この操作は取り消せません/);
  assert.deepEqual(h.calls, []);
});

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
test("new version appears above the IAP entry and standalone IAP offers a single manual download", async () => {
  const h = harness();
  h.api.iapConnected.value = false;
  h.props.firmwareUpdate = { ...release, changes: ["Profile names"] };
  h.props.releases = {A:[release]};
  const entry = await renderPage(h);
  assert.match(entry, /New firmware v0.8.0 is available/);
  assert.match(entry, /<li>Profile names<\/li>/);
  h.api.iapConnected.value = true;
  await Vue.nextTick();
  const html = await renderPage(h);
  assert.match(html, /Download latest v0.8.0/);
  assert.match(html, /v0.8.0/);
  assert.doesNotMatch(html, /Hardware A|Target board|CH32|board revision|firmware-install"/);
  assert.match(html, /Choose local file/);
  assert.equal(h.api.downloading.value, false);
  assert.deepEqual(h.calls, []);
});

test("current firmware omits a redundant version comparison and identifies older releases", async () => {
  const h = harness();
  h.props.releases = { A: [release] };
  h.api.deviceInfo.value.firmwareVersion = parseVersion(release.version);
  const html = await renderPage(h);
  assert.doesNotMatch(html, /firmware-target/);
  assert.match(html, /Download latest v0.8.0/);
  assert.match(html, /You have the latest firmware/);
  h.api.deviceInfo.value.firmwareVersion = parseVersion("0.9.0");
  assert.match(await renderPage(h), /The installed firmware is newer/);
});

test("standalone IAP never picks a board from multiple catalogs, even with only one URL", async () => {
  const h = harness();
  h.props.releases = { A: [release], B: [{ ...release, hardware: "B", url: null }] };
  await Vue.nextTick();
  const html = await renderPage(h);
  assert.doesNotMatch(html, /firmware-download|Hardware [AB]/);
  assert.match(html, /Choose local file/);
  assert.deepEqual(h.calls, []);
});

test("a verified download replaces Download with Install and keeps local selection available", async () => {
  const h = harness();
  h.props.releases = { A: [release] };
  h.context.downloadFirmware = async () => ({ manifest: {
    versionCode: parseVersion(release.version), payloadLength: 81920, minimumIapVersion: 1, keyId: 7,
  } });
  await h.api.loadPackage(release);
  const html = await renderPage(h);
  assert.match(html, /Install v0.8.0/);
  assert.match(html, /Signature verified/);
  assert.match(html, /Online firmware loaded/);
  assert.match(html, /fw\.ps4fw/);
  assert.match(html, /Click or drop a .ps4fw file to replace/);
  assert.doesNotMatch(html, /firmware-download|Hardware A|Target board|CH32/);
  assert.match(html, /<details class="firmware-details"><summary>Technical details/);
  assert.match(html, /<details class="firmware-details firmware-reset-panel"><summary>Factory Reset/);
  assert.deepEqual(h.calls, []);
});

for (const source of ["picker", "drop"]) {
  test(`local ${source} supersedes late online results and never installs`, async () => {
    const h = harness();
    let finish, signal;
    h.context.downloadFirmware = (item, info, requestSignal) => {
      signal = requestSignal;
      return new Promise(resolve => { finish = resolve; });
    };
    h.context.prepareFirmware = async () => ({manifest:{versionCode:123, payloadLength: 81920, minimumIapVersion: 1, keyId: 7}});
    h.api.iapHardware.value = "A";
    h.props.releases = {A:[release]};
    await Vue.nextTick();
    const pending = h.api.loadPackage(h.api.onlineRelease.value);
    assert.equal(h.api.downloading.value, true);
    const file = { name: "manual.ps4fw", size: 1, arrayBuffer: async () => new ArrayBuffer(1) };
    if (source === "picker") {
      await h.api.selectFirmware({ target: { files: [file] } });
    } else {
      h.api.dragging.value = true;
      assert.match(await renderPage(h), /Drop to verify/);
      await h.api.dropFirmware({ dataTransfer: { files: [file] } });
      assert.equal(h.api.dragging.value, false);
    }
    assert.equal(signal.aborted, true);
    finish({manifest:{versionCode:999}});
    await pending;
    assert.equal(h.api.packageData.value.manifest.versionCode,123);
    assert.equal(h.api.fileName.value, file.name);
    const html = await renderPage(h);
    assert.match(html, /manual.ps4fw/);
    const [online, local] = html.split('class="firmware-file-area"');
    assert.match(online, /Latest release/);
    assert.match(online, /Download latest v0.8.0/);
    assert.doesNotMatch(online, /0.0.123|firmware-install"/);
    assert.match(local, /Install local v0.0.123/);
    assert.deepEqual(h.calls, []);
  });
}

test("invalid drops cannot be installed or read as firmware", async () => {
  const h = harness();
  let reads = 0;
  const file = { name: "sample.ps4fw", size: 100, arrayBuffer: () => { reads++; } };
  for (const files of [[], [file, file], [{ ...file, name: "bad.bin" }], [{ ...file, size: APP_CAPACITY + MANIFEST_SIZE + 1 }]]) {
    await h.api.dropFirmware({ dataTransfer: { files } });
    assert.match(h.api.fileError.value, /Choose one|too large/);
    assert.equal(h.api.packageData.value, null);
    assert.doesNotMatch(await renderPage(h), /firmware-install"/);
  }
  assert.equal(reads, 0);
  assert.deepEqual(h.calls, []);
});

test("IAP waits for a click and only offers the newest release for the connected board", async () => {
  const h = harness();
  const older = { ...release, version: "0.7.0", build: 2026110901, url: "/firmware/A/older.ps4fw" };
  const other = { ...release, hardware: "B", version: "0.9.0", url: "/firmware/B/other.ps4fw" };
  const requests = [];
  h.context.downloadFirmware = async item => { requests.push(item.url); };
  h.api.iapHardware.value = "A";
  h.props.releases = { A: [release, older], B: [other] };
  await Vue.nextTick();
  const html = await renderPage(h);
  assert.match(html, /Download latest v0.8.0/);
  assert.doesNotMatch(html, /v0.7.0|v0.9.0/);
  assert.deepEqual(requests, []);
  await h.api.loadPackage(h.api.onlineRelease.value);
  assert.deepEqual(requests, [release.url]);
  assert.deepEqual(h.calls, []);
});

test("missing latest download never falls back to an older release or another board", async () => {
  const h = harness();
  h.api.iapHardware.value = "A";
  h.props.releases = {
    A: [{ ...release, url: null }, { ...release, version: "0.7.0", build: 2026110901 }],
    B: [{ ...release, hardware: "B", url: "/firmware/B/fw.ps4fw" }],
  };
  const html = await renderPage(h);
  assert.doesNotMatch(html, /firmware-download/);
  assert.match(html, /Choose local file/);
  assert.deepEqual(h.calls, []);
});
