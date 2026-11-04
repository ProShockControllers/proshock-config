<template>
  <dialog ref="dialog" class="leave-guard-dialog usb-mode-dialog" aria-labelledby="usb-mode-title" @cancel.prevent="cancel">
    <header>
      <h2 id="usb-mode-title">{{ startup ? "Save startup mode?" : "Switch controller mode?" }}</h2>
      <p v-if="startup">{{ mode ? "Use Xbox at the next power-on?" : "Use PlayStation at the next power-on?" }}</p>
      <p v-else>{{ mode ? "After USB restarts in Xbox mode, select the controller again in Portal." : "After USB restarts in PlayStation mode, select the controller again in Portal." }}</p>
      <p v-if="!startup">{{ unsaved ? "Save or discard your current settings before switching." : "There are no pending settings." }}</p>
      <p v-if="!startup && !discardable">The saved settings are unavailable in this session. Save the current settings or cancel.</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </header>
    <footer>
      <button type="button" autofocus :disabled="busy" @click="cancel">{{ startup ? "Not now" : "Cancel" }}</button>
      <button v-if="!startup" type="button" :disabled="busy || !discardable" @click="$emit('discard')">Discard changes and restart</button>
      <button class="primary" type="button" :disabled="busy || !savable" @click="$emit('save')">{{ startup ? "Save startup mode" : "Save and restart" }}</button>
    </footer>
  </dialog>
</template>
<script setup>
import { onMounted, ref } from "vue";
const props = defineProps({ startup: Boolean, mode: Number, busy: Boolean, savable: Boolean, discardable: Boolean, unsaved: Boolean, error: String });
const emit = defineEmits(["cancel", "discard", "save"]);
const dialog = ref(null);
function cancel() { if (!props.busy) emit("cancel"); }
onMounted(() => dialog.value.showModal());
</script>
<style scoped>
.usb-mode-dialog { margin: auto; color: inherit; max-width: calc(100vw - 32px); }
.usb-mode-dialog::backdrop { background: rgb(0 0 0 / 65%); }
</style>
