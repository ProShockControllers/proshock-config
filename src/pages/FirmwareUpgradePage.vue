<template>
  <div class="page firmware-page">
    <section v-if="!iapConnected" class="firmware-entry-stage" aria-labelledby="iap-entry-title">
      <div class="firmware-entry-icon" aria-hidden="true"><Usb /></div>
      <span class="eyebrow">WebHID IAP</span>
      <strong v-if="firmwareUpdate" class="firmware-update-notice" role="status">New firmware v{{ firmwareUpdate.version }} is available</strong>
      <template v-if="permissionRequired">
        <h2 id="iap-entry-title">Reconnect to IAP</h2>
        <p>The controller is in IAP. Give this browser permission to use the newly enumerated “ProShock 4 IAP” interface.</p>
      </template>
      <template v-else-if="configConnected">
        <h2 id="iap-entry-title">Ready to enter IAP</h2>
        <p>The controller will restart from its WebHID interface and reconnect through the isolated IAP interface.</p>
      </template>
      <template v-else>
        <h2 id="iap-entry-title">Select an IAP device</h2>
        <p>Hold PS + Options while connecting power. When the red LED flashes, click Connect IAP. Alternatively, click Connect in the top-right corner, then Restart to IAP.</p>
      </template>

      <p v-if="configurationDirty" class="firmware-warning">Apply and Save or discard configuration changes before entering IAP.</p>
      <p v-if="operationMessage" class="firmware-success">{{ operationMessage }}</p>
      <p v-if="operationError" class="firmware-error" role="alert">{{ operationError }}</p>
      <button
        type="button"
        class="primary firmware-entry-action"
        :disabled="working || configurationDirty"
        @click="permissionRequired ? authorizeIap() : connectIap()"
      >
        <LoaderCircle v-if="working" class="firmware-button-icon spinning" />
        <Usb v-else class="firmware-button-icon" />
        {{ working ? "Connecting…" : configConnected && !permissionRequired ? "Restart to IAP" : "Connect IAP" }}
      </button>
      <small>Firmware selection and maintenance actions appear after IAP is connected.</small>
    </section>

    <template v-else>
      <section class="firmware-session-panel">
        <header class="firmware-session-heading">
          <div class="firmware-session-title">
            <span class="firmware-session-icon" aria-hidden="true"><Usb /></span>
            <div><span class="eyebrow">Current session</span><h2>ProShock 4 IAP</h2></div>
          </div>
          <div class="firmware-session-actions">
            <span class="firmware-state-pill success"><i></i>IAP connected</span>
            <button v-if="deviceInfo?.appValid" type="button" :disabled="working" @click="bootExistingApplication">Boot installed firmware</button>
          </div>
        </header>
        <dl v-if="deviceInfo" class="firmware-device-summary">
          <div><dt>Installed firmware</dt><dd>{{ deviceInfo.appValid ? formatVersion(deviceInfo.firmwareVersion) : "Invalid / interrupted" }}</dd></div>
          <div><dt>IAP version</dt><dd>v{{ deviceInfo.iapVersion }}</dd></div>
          <div><dt>Application capacity</dt><dd>{{ formatBytes(deviceInfo.appCapacity) }}</dd></div>
          <div><dt>Recovery state</dt><dd>{{ deviceInfo.appValid ? "Application valid" : "Staying in IAP" }}</dd></div>
        </dl>
      </section>

      <section v-if="!installationStarted" ref="updatePanel" class="firmware-update-panel firmware-install-stage">
        <header>
          <div><span class="eyebrow">Signed package</span><h2>Install firmware</h2></div>
          <span :class="['firmware-state-pill', packageData ? 'success' : 'idle']"><i></i>{{ packageData ? "Verified" : "No file selected" }}</span>
        </header>
        <div class="firmware-update-grid">
          <div class="firmware-package-picker">
            <p v-if="downloading" role="status">Downloading and verifying firmware…</p>
            <p v-else-if="!downloads.length">No online package available. Choose a local .ps4fw file.</p>
            <p v-else-if="!iapHardware">Select your board revision below or choose a local file.</p>
            <p v-else>Firmware is verified locally. Installation starts only when you click Install.</p>
            <button v-for="release in downloads" :key="release.hardware" type="button"
              class="firmware-download" :disabled="working || downloading" @click="loadPackage(release)">
              <Download class="firmware-button-icon" />Download v{{ release.version }} · Hardware {{ release.hardware }}
            </button>
            <label class="firmware-file-picker">
              <input hidden type="file" accept=".ps4fw,application/octet-stream" :disabled="working" @change="selectFirmware">
              <UploadCloud aria-hidden="true" />
              <span>{{ fileName || "Choose a local .ps4fw file" }}</span>
              <small>{{ packageData ? "Choose a different local file" : "Nothing is uploaded to a server" }}</small>
            </label>
            <p v-if="fileError" class="firmware-error" role="alert">{{ fileError }}</p>
          </div>
          <div class="firmware-package-details">
            <div v-if="!packageData" class="firmware-package-empty">
              <ShieldCheck aria-hidden="true" />
              <strong>Waiting for a verified package</strong>
              <span>Ed25519, SHA-512, CRC32, target, and payload range are checked locally.</span>
            </div>
            <dl v-else class="firmware-manifest-grid">
              <div><dt>Version</dt><dd>{{ packageVersion }}</dd></div>
              <div><dt>Target board</dt><dd>CH32V305RBT6</dd></div>
              <div><dt>Payload</dt><dd>{{ formatBytes(packageData.manifest.payloadLength) }}</dd></div>
              <div><dt>Minimum IAP</dt><dd>v{{ packageData.manifest.minimumIapVersion }}</dd></div>
              <div><dt>Key ID</dt><dd>0x{{ packageData.manifest.keyId.toString(16).padStart(8, "0") }}</dd></div>
              <div><dt>Local checks</dt><dd>Ed25519 · SHA-512 · CRC32</dd></div>
            </dl>
          </div>
        </div>
        <footer>
          <span>Bootloader and configuration partitions are protected by IAP.</span>
          <button type="button" class="primary" :disabled="working || !packageData" @click="installFirmware">
            <UploadCloud class="firmware-button-icon" />Install verified firmware
          </button>
        </footer>
      </section>

      <section
        v-else
        class="firmware-progress-panel firmware-install-stage"
        :style="installPanelHeight ? { minHeight: `${installPanelHeight}px` } : undefined"
        aria-live="polite"
      >
        <header><div><span class="eyebrow">Installation status</span><h2>{{ operationTitle }}</h2></div><strong>{{ progressPercent }}%</strong></header>
        <div class="firmware-progress-track"><i :style="{ width: `${progressPercent}%` }"></i></div>
        <div class="firmware-progress-body">
          <div class="firmware-upgrade-caution" role="note">
            <TriangleAlert aria-hidden="true" />
            <div>
              <strong>Do not disconnect USB during the upgrade</strong>
              <p>If USB or power is interrupted, hold <b>PS + Options</b> while reconnecting power to enter IAP and flash the firmware again.</p>
            </div>
          </div>
          <ol class="firmware-phase-list">
            <li v-for="item in phases" :key="item.id" :class="phaseClass(item.id)"><i></i><span>{{ item.label }}</span></li>
          </ol>
          <p v-if="operationMessage" class="firmware-success">{{ operationMessage }}</p>
          <p v-if="operationError" class="firmware-error" role="alert">{{ operationError }}</p>
          <button v-if="operationError && !working" type="button" class="firmware-progress-back" @click="returnToFirmwareSelection">
            Back to firmware selection
          </button>
        </div>
      </section>

      <section class="firmware-reset-panel">
        <div class="firmware-reset-icon" aria-hidden="true"><RotateCcw /></div>
        <div>
          <span class="eyebrow">Configuration recovery</span>
          <h2>Factory Reset</h2>
          <p>Deletes all Profiles, calibration, and settings. Firmware and the IAP bootloader are kept.</p>
          <p v-if="factoryResetMessage" class="firmware-reset-result">{{ factoryResetMessage }}</p>
        </div>
        <div class="firmware-reset-actions">
          <template v-if="factoryResetAwaitingChoice">
            <button type="button" :disabled="working" @click="stayInIapAfterFactoryReset">Stay in IAP</button>
            <button v-if="deviceInfo?.appValid" type="button" class="primary" :disabled="working" @click="restartAfterFactoryReset">Restart controller</button>
          </template>
          <button v-else type="button" class="danger-button" :disabled="working" @click="factoryReset">Erase settings and restore defaults</button>
        </div>
      </section>
      <p v-if="operationError && !installationStarted" class="firmware-error" role="alert">{{ operationError }}</p>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import {
  Download,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  UploadCloud,
  Usb,
} from "@lucide/vue";
import { formatVersion, parseVersion } from "../firmware-format.js";
import { downloadFirmware, prepareFirmware } from "../services/firmware-releases.js";
import { IapHidClient } from "../iap-client.js";
import {
  FirmwareUpdater,
  validateIapCompatibility,
} from "../services/firmware-updater.js";

const props = defineProps({
  hardware: String,
  firmwareBuildVersion: Number,
  firmwareUpdate: Object,
  releases: { type: Object, default: () => ({}) },
  configClient: { type: Object, required: true },
  configConnected: { type: Boolean, default: false },
  configurationDirty: { type: Boolean, default: false },
});
const emit = defineEmits(["iap-session", "gate-state"]);

const iapClient = new IapHidClient();
const packageData = ref(null);
const fileName = ref("");
const fileError = ref("");
const deviceInfo = ref(null);
const downloading = ref(false);
const iapHardware = ref(null);
let packageRequest = null;
// Standalone IAP reports the MCU target but cannot distinguish board revisions.
const downloads = computed(() => Object.values(props.releases)
  .map(entries => entries[0])
  .filter(release => release?.url && (!iapHardware.value || release.hardware === iapHardware.value)));
const iapConnected = ref(false);
const iapActive = ref(false);
const permissionRequired = ref(false);
const working = ref(false);
const currentPhase = ref("idle");
const progress = ref({ completed: 0, total: 1 });
const operationMessage = ref("");
const operationError = ref("");
const installationStarted = ref(false);
const updatePanel = ref(null);
const installPanelHeight = ref(0);
const factoryResetAwaitingChoice = ref(false);
const factoryResetMessage = ref("");

const updater = new FirmwareUpdater(iapClient, (nextProgress) => {
  currentPhase.value = nextProgress.phase;
  progress.value = nextProgress;
});

const phases = [
  { id: "manifest", label: "Verify manifest on device" },
  { id: "erase", label: "Erase application pages" },
  { id: "transfer", label: "Send and retransmit chunks" },
  { id: "verify", label: "Verify SHA-512 and CRC32" },
  { id: "reboot", label: "Commit metadata and restart" },
];
const phaseOrder = phases.map((item) => item.id);
const packageVersion = computed(() => packageData.value
  ? formatVersion(packageData.value.manifest.versionCode)
  : "—");
const progressPercent = computed(() => {
  const phaseIndex = phaseOrder.indexOf(currentPhase.value);
  if (phaseIndex < 0) return operationMessage.value ? 100 : 0;
  const withinPhase = progress.value.total
    ? Math.min(1, progress.value.completed / progress.value.total)
    : 0;
  return Math.round(((phaseIndex + withinPhase) / phaseOrder.length) * 100);
});
const operationTitle = computed(() => {
  if (operationError.value) return "Action needs attention";
  if (operationMessage.value) return "Completed";
  if (currentPhase.value === "factory") return "Restoring factory defaults";
  return "Firmware update in progress";
});

function formatBytes(bytes) {
  return bytes >= 1024 ? `${(bytes / 1024).toFixed(bytes % 1024 ? 1 : 0)} KiB` : `${bytes} B`;
}

function phaseClass(id) {
  const active = phaseOrder.indexOf(currentPhase.value);
  const index = phaseOrder.indexOf(id);
  return {
    active: index === active,
    complete: active > index || (operationMessage.value && index <= active),
  };
}

function setIapActive(active) {
  iapActive.value = active;
  emit("iap-session", active);
}

function resetOperation() {
  operationMessage.value = "";
  operationError.value = "";
  progress.value = { completed: 0, total: 1 };
}

function showInstallationProgress() {
  installPanelHeight.value = Math.ceil(
    updatePanel.value?.getBoundingClientRect().height || 0,
  );
  installationStarted.value = true;
}

function returnToFirmwareSelection() {
  installationStarted.value = false;
  currentPhase.value = "idle";
  resetOperation();
}

/** @brief Supersede any pending download when selecting another file or leaving IAP. */
function clearPackage() {
  packageRequest?.abort();
  packageRequest = null;
  downloading.value = false;
  packageData.value = null;
  fileName.value = "";
  fileError.value = "";
}

/** @brief Stage a verified package in memory. Only the Install action writes flash. */
async function loadPackage(release, file = null) {
  if (!iapConnected.value || working.value) return;
  clearPackage();
  const request = new AbortController();
  packageRequest = request;
  downloading.value = !!release;
  const info = deviceInfo.value;
  try {
    const verified = release
      ? await downloadFirmware(release, info, request.signal)
      : await prepareFirmware(new Uint8Array(await file.arrayBuffer()), info);
    if (request.signal.aborted) return;
    packageData.value = verified;
    fileName.value = release ? release.url.split("/").pop() : file.name;
  } catch (error) {
    if (!request.signal.aborted) fileError.value = error.message;
  } finally {
    if (!request.signal.aborted) downloading.value = false;
  }
}

/** @brief Keep the local picker available even when the website is slow or offline. */
function selectFirmware(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (file) return loadPackage(null, file);
}

// Wait for both IAP and the catalog. Never replace a user selection or auto-download a downgrade.
watch([iapConnected, downloads, working], ([ready, releases, busy]) => {
  const latest = releases[0];
  if (!ready || busy || !iapHardware.value || !latest || packageRequest || installationStarted.value) return;
  const info = deviceInfo.value;
  const version = parseVersion(latest.version);
  // Keep the running build authoritative, even when a test image shares a release version.
  const newer = props.firmwareBuildVersion == null
    ? version > info.firmwareVersion
    : latest.build > props.firmwareBuildVersion && version >= info.firmwareVersion;
  if (!info.appValid || newer) void loadPackage(latest);
});

async function refreshIapInfo() {
  deviceInfo.value = await updater.getInfo();
  iapConnected.value = true;
  return deviceInfo.value;
}

async function connectIap() {
  if (working.value || props.configurationDirty) return null;
  resetOperation();
  working.value = true;
  currentPhase.value = "idle";
  try {
    const fromConfiguration = props.configConnected;
    iapHardware.value = fromConfiguration ? props.hardware : null;
    let device;
    if (fromConfiguration) {
      setIapActive(true);
      device = await updater.enterFromConfig(props.configClient);
      if (!device) {
        permissionRequired.value = true;
        return null;
      }
    } else {
      device = await iapClient.connect({ request: true });
      if (!device) return null;
      setIapActive(true);
    }
    permissionRequired.value = false;
    return await refreshIapInfo();
  } catch (error) {
    operationError.value = error.message;
    return null;
  } finally {
    working.value = false;
  }
}

async function authorizeIap() {
  resetOperation();
  working.value = true;
  try {
    const device = await iapClient.connect({ request: true });
    if (!device) return;
    setIapActive(true);
    permissionRequired.value = false;
    await refreshIapInfo();
  } catch (error) {
    operationError.value = error.message;
  } finally {
    working.value = false;
  }
}

async function ensureIap() {
  if (iapClient.connected && deviceInfo.value) return deviceInfo.value;
  return connectIap();
}

async function finishIapSession() {
  clearPackage();
  iapHardware.value = null;
  try {
    await iapClient.close();
  } catch {
    // A successful reset removes the IAP interface before close completes.
  }
  iapConnected.value = false;
  permissionRequired.value = false;
  setIapActive(false);
}

async function installFirmware() {
  if (working.value || !packageData.value || props.configurationDirty) return;
  const version = packageVersion.value;
  resetOperation();
  working.value = true;
  try {
    let info = deviceInfo.value;
    if (!iapClient.connected) {
      working.value = false;
      info = await ensureIap();
      working.value = true;
    }
    if (!info) return;
    const compatibility = validateIapCompatibility(info, packageData.value.manifest);
    if (compatibility.downgrade && !window.confirm(
      `Downgrade ${formatVersion(info.firmwareVersion)} to ${packageVersion.value}?\n\nThe package is signed, but older firmware may remove features or compatibility.`,
    )) return;

    showInstallationProgress();
    currentPhase.value = "manifest";
    progress.value = { completed: 0, total: 1 };
    await updater.install(packageData.value);
    currentPhase.value = "reboot";
    progress.value = { completed: 0, total: 1 };
    await updater.bootApplication();
    progress.value = { completed: 1, total: 1 };
    operationMessage.value = `Firmware ${version} was verified, committed, and started.`;
    await finishIapSession();
  } catch (error) {
    operationError.value = error.message;
  } finally {
    working.value = false;
  }
}

async function bootExistingApplication() {
  resetOperation();
  working.value = true;
  try {
    currentPhase.value = "reboot";
    await updater.bootApplication();
    progress.value = { completed: 1, total: 1 };
    operationMessage.value = "The verified installed firmware was started.";
    await finishIapSession();
  } catch (error) {
    operationError.value = error.message;
  } finally {
    working.value = false;
  }
}

async function factoryReset() {
  if (props.configurationDirty || working.value) return;
  if (!window.confirm("Factory Reset deletes every Profile, calibration, and device setting. Firmware is kept. Continue?")) return;
  if (!window.confirm("Confirm again: erase Config A and Config B and restore defaults on next boot?")) return;
  resetOperation();
  factoryResetAwaitingChoice.value = false;
  factoryResetMessage.value = "";
  working.value = true;
  try {
    if (!iapClient.connected) {
      working.value = false;
      const info = await ensureIap();
      working.value = true;
      if (!info) return;
    }
    currentPhase.value = "factory";
    await updater.factoryReset();
    factoryResetMessage.value = "Config A and Config B were erased and verified. Restart now to load defaults, or stay in IAP.";
    factoryResetAwaitingChoice.value = true;
  } catch (error) {
    operationError.value = error.message;
  } finally {
    working.value = false;
  }
}

function stayInIapAfterFactoryReset() {
  factoryResetAwaitingChoice.value = false;
  factoryResetMessage.value = "Factory reset is complete. The controller will remain in IAP until installed firmware is started.";
}

/** @brief Restart after clearing settings, discarding errors from an earlier attempt. */
async function restartAfterFactoryReset() {
  if (working.value || !deviceInfo.value?.appValid) return;
  resetOperation();
  working.value = true;
  try {
    currentPhase.value = "reboot";
    await updater.bootApplication();
    operationMessage.value = "Factory defaults were restored and the installed firmware was started.";
    factoryResetAwaitingChoice.value = false;
    await finishIapSession();
  } catch (error) {
    operationError.value = error.message;
  } finally {
    working.value = false;
  }
}

function handleIapDisconnect(event) {
  if (event.device !== iapClient.device) return;
  clearPackage();
  iapHardware.value = null;
  iapConnected.value = false;
  deviceInfo.value = null;
}
onMounted(() => navigator.hid?.addEventListener("disconnect", handleIapDisconnect));
onUnmounted(() => {
  clearPackage();
  navigator.hid?.removeEventListener("disconnect", handleIapDisconnect);
  void iapClient.close();
});
/** Expose connection status without equating an IAP transition with readiness. */
watch([iapConnected, working, operationError], () => emit("gate-state", {
  ready: iapConnected.value, busy: working.value, error: operationError.value,
}), { immediate: true });
defineExpose({ connect: () => permissionRequired.value ? authorizeIap() : connectIap() });
</script>
