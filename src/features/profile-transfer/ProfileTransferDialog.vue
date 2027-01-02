<template>
  <div v-show="!suspended" class="transfer-scrim" @mousedown.self="close">
    <section ref="panel" class="transfer-dialog" role="dialog" aria-modal="true" aria-labelledby="transfer-title" tabindex="-1" @keydown="handleKeydown">
      <header>
        <h2 id="transfer-title">{{ exporting ? 'Export Profile' : 'Import Profile' }}</h2>
        <button type="button" class="icon-button" aria-label="Close" title="Close" :disabled="busy" @click="close"><X class="icon" aria-hidden="true" /></button>
      </header>
      <p v-if="exporting">Choose the settings to include in the file and share link.</p>
      <template v-else-if="session.document">
        <p>Choose a destination and the settings to replace. Import creates a draft for Apply and Save.</p>
        <p v-if="session.document.legacy" class="transfer-note">Older Profile converted. Settings missing from the file will be kept.</p>
        <label v-if="connected" class="transfer-slot"><span>Destination Profile</span>
          <select v-model.number="targetIndex" :disabled="busy" aria-label="Destination Profile">
            <option v-for="index in 4" :key="index" :value="index - 1" data-i18n-ignore>{{ translate(`Slot ${index}`) }}{{ profiles?.[index-1]?.name ? " · " + profiles[index-1].name : "" }}</option>
          </select>
        </label>
        <p v-else class="transfer-note">Connect your controller to choose a destination and check compatibility.</p>
      </template>
      <div v-if="exporting || session.document" class="transfer-modules">
        <label v-for="item in items" :key="item.id" class="transfer-module" :class="{ unavailable: !exporting && !item.compatible }">
          <input v-model="selected" type="checkbox" :value="item.id" :disabled="busy || (!exporting && !item.compatible)">
          <span>
            <strong>{{ item.label }}</strong>
            <small v-if="item.id === 'name'" data-i18n-ignore>{{ exporting ? (session.profile.name || "—") : (session.document.modules.find(m => m.id === "name")?.data || "—") }}</small>
            <small v-if="item.reason">{{ item.reason }}</small>
            <small v-else-if="item.id === 'pollrate'">{{ formatPollRate(profileRate) }}</small>
            <small v-else>{{ item.detail }}</small>
          </span>
        </label>
      </div>
      <p v-if="exporting" class="transfer-note">Exporting the current Profile draft.</p>
      <p v-if="error || session.error || exportResult.error" class="inline-error" role="alert">{{ error || session.error || exportResult.error }}</p>
      <p v-if="status" class="transfer-note" role="status">{{ status }}</p>
      <footer>
        <button type="button" :disabled="busy" @click="close">Cancel</button>
        <template v-if="exporting">
          <button type="button" :disabled="!exportResult.document || busy" @click="copyLink">Copy share link</button>
          <button type="button" class="primary" :disabled="!exportResult.document || busy" @click="download">Download file</button>
        </template>
        <button v-else-if="session.document && !connected" type="button" class="primary" :disabled="busy" @click="$emit('connect')">{{ busy ? 'Connecting…' : 'Connect controller' }}</button>
        <button v-else-if="session.document" type="button" class="primary" :disabled="busy || !selected.length" @click="$emit('import', { targetIndex, selected: [...selected] })">Import as draft</button>
      </footer>
    </section>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { X } from "@lucide/vue";
import { formatPollRate } from "../../poll-rate.js";
import { translate } from "../../i18n.js";
import { MODULES, DEFAULT_MODULES, createTransferDocument, createShareLink, assessTransfer } from "./document.js";

const props = defineProps({ session: { type: Object, required: true }, capabilities: Object, connected: Boolean, busy: Boolean, suspended: Boolean, profiles: Array });
const emit = defineEmits(["close", "connect", "import"]);
const panel = ref(null);
const exporting = computed(() => props.session.mode === "export");
const profileRate = computed(() => exporting.value
  ? props.session.profile.pollrate_hz
  : props.session.document?.modules.find(module => module.id === "pollrate")?.data);
const targetIndex = ref(props.session.targetIndex ?? 0);
/** @brief Legacy Profiles omit the name module entirely. */
function defaultSelection(session) {
  return session.mode === "export" ? [...DEFAULT_MODULES, ...(session.profile.name === undefined ? [] : ["name"])] : [];
}
const selected = ref(defaultSelection(props.session));
const error = ref("");
const status = ref("");
const items = computed(() => exporting.value ? MODULES.filter(m => m.id !== "name" || props.session.profile.name !== undefined) : props.session.document ? assessTransfer(props.session.document, props.connected ? props.capabilities : null) : []);
let selectionInitialized = false;
let previousFocus;

// A new share URL can replace an open export dialog without unmounting it.
watch(() => props.session, (session) => {
  targetIndex.value = session.targetIndex ?? 0;
  selected.value = defaultSelection(session);
  selectionInitialized = false;
  error.value = "";
  status.value = "";
  void nextTick(() => panel.value?.focus());
}, { flush: "sync" });
watch(items, (rows) => {
  if (exporting.value || !props.connected) return;
  const compatible = rows.filter((row) => row.compatible).map((row) => row.id);
  selected.value = selectionInitialized ? selected.value.filter((id) => compatible.includes(id)) : compatible.filter((id) => id !== "shape");
  selectionInitialized = true;
}, { immediate: true });
watch(selected, () => { error.value = ""; status.value = ""; });
const exportResult = computed(() => {
  if (!exporting.value || !selected.value.length) return {};
  try { return { document: createTransferDocument(props.session.profile, selected.value, props.session.source) }; }
  catch (failure) { return { error: failure.message }; }
});

/** @brief Download the same immutable envelope used for the current share link. */
function download() {
  const blob = new Blob([JSON.stringify(exportResult.value.document, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `proshock-slot-${props.session.targetIndex + 1}.proshock-profile.json`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  status.value = "Profile file downloaded.";
}
/** @brief Copy a bounded share link and report clipboard or size failures. */
async function copyLink() {
  error.value = "";
  try {
    await navigator.clipboard.writeText(createShareLink(exportResult.value.document));
    status.value = "Share link copied.";
  } catch (failure) {
    error.value = failure.name === "NotAllowedError" || failure instanceof TypeError
      ? "Could not copy the share link. Check clipboard permission." : failure.message;
  }
}
/** @brief Dismiss only while no device transaction is in progress. */
function close() {
  if (!props.busy) emit("close");
}
/** @brief Keep keyboard focus in the active dialog and support Escape. */
function handleKeydown(event) {
  if (event.key === "Escape") { event.preventDefault(); close(); return; }
  if (event.key !== "Tab") return;
  const controls = [...panel.value.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')];
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) {
    event.preventDefault(); last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault(); first?.focus();
  }
}
watch(() => props.suspended, async (suspended) => { if (!suspended) { await nextTick(); panel.value?.focus(); } });
onMounted(() => { previousFocus = document.activeElement; panel.value?.focus(); });
onUnmounted(() => { if (previousFocus?.isConnected) previousFocus.focus(); });
</script>

<style scoped>
.transfer-scrim { position: fixed; inset: 0; z-index: 88; display: grid; place-items: center; padding: 20px; background: rgba(2,5,8,.78); backdrop-filter: blur(7px); }
.transfer-dialog { width: min(600px, 100%); max-height: calc(100dvh - 40px); overflow-y: auto; padding: 24px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface-1); box-shadow: 0 28px 90px rgba(0,0,0,.6); }
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
header h2 { font-size: 20px; }
p { font-size: 13px; }
.transfer-slot { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.transfer-modules { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.transfer-module { display: flex; align-items: start; gap: 10px; padding: 12px; border: 1px solid var(--border); border-radius: 6px; cursor: pointer; }
.transfer-module:has(input:checked) { border-color: color-mix(in srgb, var(--accent) 45%, var(--border)); background: color-mix(in srgb, var(--accent) 6%, var(--surface-1)); }
.transfer-module input { min-height: 0; margin: 3px 0; accent-color: var(--accent); }
.transfer-module span { display: grid; gap: 5px; min-width: 0; overflow-wrap: anywhere; }
.transfer-module strong { color: var(--text); font-size: 13px; }
.transfer-module small { font-size: 11px; line-height: 1.45; color: var(--secondary); }
.transfer-module.unavailable { cursor: default; opacity: .65; }
.transfer-note, .inline-error { margin: 14px 0 0; }
footer { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; margin-top: 22px; }
footer button { font-size: 13px; }
@media (max-width: 480px) { .transfer-scrim { padding: 12px; } .transfer-dialog { padding: 16px; max-height: calc(100dvh - 24px); } .transfer-modules { grid-template-columns: 1fr; } }
</style>
