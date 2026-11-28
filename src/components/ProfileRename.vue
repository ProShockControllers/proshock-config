<template>
  <button type="button" class="rename-pencil" aria-label="Rename Profile" title="Rename Profile" @click="open"><Pencil :size="15" /></button>
  <dialog ref="dialog" class="rename-dialog" :aria-labelledby="id + '-title'">
    <form @submit.prevent="confirm">
      <label :id="id + '-title'" :for="id">Profile name</label>
      <input :id="id" ref="input" v-model="draft" type="text" autocomplete="off" />
      <small :aria-invalid="!validProfileName(draft)">{{ bytes }} / 63 bytes</small>
      <div><button type="button" @click="dialog.close()">Cancel</button>
        <button type="submit" :disabled="!validProfileName(draft)">OK</button></div>
    </form>
  </dialog>
</template>
<script setup>
import { ref, computed, nextTick, useId } from "vue";
import { Pencil } from "@lucide/vue";
import { validProfileName } from "../protocol.js";
const props = defineProps({ name: String });
const emit = defineEmits(["rename"]);
const id = useId();
const draft = ref("");
const dialog = ref(null);
const input = ref(null);
const bytes = computed(() => new TextEncoder().encode(draft.value).length);
/** @brief Start a local edit and select the existing name. */
async function open() {
  draft.value = props.name;
  dialog.value.showModal();
  await nextTick();
  input.value.select();
}
/** @brief Stage the new name through the existing Profile draft. */
function confirm() {
  if (!validProfileName(draft.value)) return;
  emit("rename", draft.value);
  dialog.value.close();
}
</script>
<style>
.rename-pencil { padding: 4px; background: transparent; border: 0; opacity: 0; }
.profile-card-wrap:hover .rename-pencil, .profile-card-wrap:focus-within .rename-pencil,
.profile-quick-switch:hover .rename-pencil, .rename-pencil:focus-visible,
.profile-quick-switch:focus-within .rename-pencil { opacity: 1; }
@media (hover:none) { .rename-pencil { opacity: 1; } }
.rename-dialog { margin: auto; color: var(--text); background: var(--surface-1); border: 1px solid var(--border); border-radius: 8px; padding: 18px; }
.rename-dialog::backdrop { background: #0008; }
.rename-dialog form { display:grid; gap:10px; }
.rename-dialog form div { display:flex; justify-content:flex-end; gap:8px; }
</style>
