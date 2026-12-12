<template>
  <div ref="picker" class="more-wrap skin-picker" @keydown.esc.stop="close()">
    <button ref="trigger" type="button" class="icon-button skin-trigger" title="Change skin"
      aria-label="Change skin" :aria-expanded="open" @click="toggle">
      <Palette class="icon" aria-hidden="true" />
    </button>
    <div v-if="open" class="more-menu header-more-menu skin-menu" role="group" aria-label="Change skin">
      <button v-for="item in options" :key="item.id" type="button" :aria-pressed="currentSkinMode === item.id"
        @click="select(item.id)">
        <CalendarDays v-if="item.id === 'auto'" class="icon" aria-hidden="true" />
        <i v-else class="skin-swatch" :data-swatch="item.id" aria-hidden="true"></i>
        <span>{{ item.label }}</span>
        <Check v-if="currentSkinMode === item.id" class="menu-icon" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref } from "vue";
import { CalendarDays, Check, Palette } from "@lucide/vue";
import { currentSkinMode, setSkinMode, skins } from "../theme.js";

const emit = defineEmits(["open"]);
const options = [{ id: "auto", label: "Seasonal auto" }, ...skins];
const picker = ref(null);
const trigger = ref(null);
const open = ref(false);

/** @brief Keep focus in the new destination when leaving the picker. */
function dismissOutside(event) {
  if (open.value && !picker.value.contains(event.target)) close(false);
}

/** @brief Keep the skin selector mutually exclusive with the other header menus. */
function toggle() {
  if (open.value) return close();
  emit("open");
  open.value = true;
  document.addEventListener("pointerdown", dismissOutside);
  document.addEventListener("focusin", dismissOutside);
}

/** @brief Return focus to the trigger after Escape or a selection. */
function close(restoreFocus = true) {
  open.value = false;
  document.removeEventListener("pointerdown", dismissOutside);
  document.removeEventListener("focusin", dismissOutside);
  if (restoreFocus) trigger.value?.focus();
}

/** @brief Change the browser palette without updating the controller. */
function select(mode) {
  setSkinMode(mode);
  close();
}

onBeforeUnmount(() => close(false));
</script>
