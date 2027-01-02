<template>
  <dialog ref="dialog" class="leave-guard-dialog usb-mode-dialog" aria-labelledby="usb-mode-title" @cancel.prevent="cancel">
    <header>
      <h2 id="usb-mode-title">{{ title }}</h2>
      <template v-if="!startup">
        <p>After USB restarts, select the controller again in Portal.</p>
        <p v-if="unsaved && !discardable">The saved settings are unavailable in this session. Save the current settings or cancel.</p>
        <p v-else-if="unsaved">Save or discard your current settings before switching.</p>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
    </header>
    <footer>
      <button type="button" autofocus :disabled="busy" @click="cancel">{{ startup ? "Not now" : "Cancel" }}</button>
      <button v-if="!startup && unsaved" type="button" :disabled="busy || !discardable" @click="$emit('discard')">Discard changes and restart</button>
      <button class="primary" type="button" :disabled="busy || !savable" @click="$emit('save')">{{ startup ? "Save startup mode" : unsaved ? "Save and restart" : "Switch and restart" }}</button>
    </footer>
  </dialog>
</template>
<script setup>
import { computed, onMounted, ref } from "vue";
const props = defineProps({ startup: Boolean, mode: Number, busy: Boolean, savable: Boolean, discardable: Boolean, unsaved: Boolean, error: String });
const emit = defineEmits(["cancel", "discard", "save"]);
const dialog = ref(null);
const title = computed(() => {
  if (props.startup) return props.mode ? "Use Xbox at the next power-on?" : "Use PlayStation at the next power-on?";
  return props.mode ? "Switch to Xbox mode?" : "Switch to PlayStation mode?";
});
function cancel() { if (!props.busy) emit("cancel"); }
onMounted(() => dialog.value.showModal());
</script>
<style scoped>
.usb-mode-dialog { margin: auto; color: inherit; max-width: calc(100vw - 32px); }
.usb-mode-dialog::backdrop { background: rgb(0 0 0 / 65%); }
</style>
