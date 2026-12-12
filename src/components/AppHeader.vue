<template>
  <header ref="headerRoot" class="app-header" data-testid="app-header">
    <div v-if="connected || currentPage !== 'home'" class="profile-quick-switch">
      <button
        ref="profileTrigger"
        type="button"
        class="profile-quick-trigger"
        :disabled="!connected || busy || profileSwitchBlocked"
        :title="profileSwitchBlocked ? 'Save before switching Profiles' : 'Switch active Profile'"
        aria-haspopup="menu"
        :aria-expanded="profileOpen"
        aria-label="Switch active Profile"
        @click="toggleProfileMenu"
      >
        <i :style="{ background: selectedColor }"></i>
        <span class="profile-slot-full"><span v-if="profiles[selected]?.name" data-i18n-ignore>{{ profiles[selected].name }} · </span>Slot {{ selected + 1 }}</span>
        <span class="profile-slot-short">S{{ selected + 1 }}</span>
        <ChevronDown class="header-chevron" />
      </button>
      <ProfileRename v-if="renameEnabled" :key="selected" :name="profiles[selected]?.name || ''" @rename="$emit('rename', $event)" />
      <div v-if="profileOpen" class="profile-quick-menu" role="menu">
        <button
          v-for="profile in profiles"
          :key="profile.index"
          type="button"
          role="menuitem"
          :class="{ selected: profile.index === selected }"
          @click="selectProfile(profile.index)"
        >
          <i :style="{ background: profile.hex }"></i>
          <span>
            <strong><span v-if="profile.name" data-i18n-ignore>{{ profile.name }} · </span>Slot {{ profile.index + 1 }}</strong>
            <small>{{ profile.index === active ? "Active Profile" : "Profile" }}</small>
          </span>
          <span class="profile-quick-badges">
            <b v-if="profile.index === active">Active</b>
            <b v-if="profile.index === boot" class="boot">Boot</b>
            <b v-if="profile.index === selected && profileDraftChanged" class="draft">Draft</b>
          </span>
        </button>
      </div>
    </div>

    <nav class="app-navigation" aria-label="Primary navigation">
      <button
        v-for="item in navigation"
        :key="item.id"
        type="button"
        :class="{ active: currentPage === item.id }"
        :aria-current="currentPage === item.id ? 'page' : undefined"
        :aria-label="navigationLabel(item)"
        :title="navigationLabel(item)"
        :disabled="iapActive && item.id !== 'firmware'"
        @click="navigate(item.id)"
      >
        <component :is="item.icon" class="app-navigation-icon" />
        <span class="app-navigation-label">{{ item.label }}</span>
        <i v-if="item.id === 'firmware' && firmwareUpdate" class="update-dot" aria-hidden="true"></i>
      </button>
    </nav>

    <div class="app-header-actions">
      <SkinPicker @open="closeMenus" />
      <ThemeToggle />
      <div class="more-wrap language-menu-wrap">
        <button ref="languageTrigger" type="button" class="icon-button header-language-button" title="Language" aria-label="Language" aria-haspopup="menu" :aria-expanded="languageOpen" @click="toggleLanguageMenu">
          <Globe class="icon" />
        </button>
        <div v-if="languageOpen" class="more-menu header-more-menu language-menu" role="menu" aria-label="Language">
          <button type="button" role="menuitemradio" :aria-checked="currentLocaleMode === 'auto'" :class="{ selected: currentLocaleMode === 'auto' }" @click="selectLanguage('auto')">
            <span>{{ currentLocale === 'zh-CN' ? '跟随浏览器' : 'Browser language' }}</span><Check v-if="currentLocaleMode === 'auto'" class="menu-icon" />
          </button>
          <button v-for="item in locales" :key="item.code" type="button" role="menuitemradio" :aria-checked="currentLocaleMode === item.code" :class="{ selected: currentLocaleMode === item.code }" @click="selectLanguage(item.code)">
            <span>{{ item.nativeName }}</span><Check v-if="currentLocaleMode === item.code" class="menu-icon" />
          </button>
        </div>
      </div>
      <button
        v-if="!connected"
        type="button"
        class="header-state-action"
        :class="`state-${state.mode}`"
        :disabled="state.disabled"
        :aria-label="state.label"
        :aria-busy="state.spinning"
        aria-live="polite"
        :title="state.label"
        @click="emitPrimaryAction"
      >
        <i class="header-state-dot"></i>
        <span>{{ state.label }}</span>
      </button>
      <button
        v-if="connected"
        type="button"
        class="header-disconnect-action"
        :disabled="busy || disconnecting"
        :aria-busy="disconnecting"
        :title="disconnecting ? 'Disconnecting…' : 'Disconnect WebHID'"
        :aria-label="disconnecting ? 'Disconnecting…' : 'Disconnect WebHID'"
        @click="emitDisconnect"
      >
        <LogOut class="header-disconnect-icon" />
        <span class="header-disconnect-label">{{ disconnecting ? "Disconnecting…" : "Disconnect" }}</span>
      </button>
      <div class="more-wrap">
        <button
          ref="moreTrigger"
          class="icon-button header-more-button"
          type="button"
          title="More actions"
          aria-label="More actions"
          aria-haspopup="menu"
          :aria-expanded="moreOpen"
          @click="toggleMoreMenu"
        ><MoreHorizontal class="icon" /></button>
        <div v-if="moreOpen" class="more-menu header-more-menu" role="menu">
          <button type="button" role="menuitem" :disabled="!connected || busy || iapActive" @click="emitMore('refresh')">
            <RefreshCw class="menu-icon" />Refresh device
          </button>
          <button type="button" role="menuitem" :disabled="busy || iapActive" @click="emitMore('import-profile')">Import Profile</button>
          <button type="button" role="menuitem" @click="emitMore('export-profile')">Export Profile</button>
          <button type="button" role="menuitem" :disabled="!connected" @click="emitMore('export-backup')">Export Full Backup</button>
          <button type="button" role="menuitem" :disabled="iapActive"
            :aria-current="currentPage === 'diagnostics' ? 'page' : undefined" @click="navigate('diagnostics')">
            <Activity class="menu-icon" />Diagnostic
          </button>
          <button type="button" role="menuitem" :disabled="iapActive" @click="emitMore('factory-reset')">Factory Reset</button>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup>
import SkinPicker from "./SkinPicker.vue";
import ThemeToggle from "./ThemeToggle.vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Activity,
  Blocks,
  Check,
  Globe,
  ChevronDown,
  Gauge,
  Home,
  Info,
  LogOut,
  MoreHorizontal,
  RefreshCw,
  SlidersHorizontal,
  UploadCloud,
} from "@lucide/vue";
import ProfileRename from "./ProfileRename.vue";
import { availableLocales, currentLocale, currentLocaleMode, setLocale } from "../i18n.js";

const props = defineProps({
  renameEnabled: Boolean,
  profiles: { type: Array, required: true },
  active: { type: Number, default: 0 },
  boot: { type: Number, default: 0 },
  selected: { type: Number, default: 0 },
  profileDraftChanged: { type: Boolean, default: false },
  connected: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  profileSwitchBlocked: { type: Boolean, default: false },
  disconnecting: { type: Boolean, default: false },
  currentPage: { type: String, default: "home" },
  firmwareUpdate: Object,
  state: { type: Object, required: true },
  allowOffline: Boolean,
  iapActive: { type: Boolean, default: false },
});
const emit = defineEmits([
  "rename", "navigate",
  "profile-select",
  "primary-action",
  "disconnect",
  "refresh",
  "import-profile",
  "export-profile",
  "export-backup",
  "factory-reset",
]);

const headerRoot = ref(null);
const profileTrigger = ref(null);
const moreTrigger = ref(null);
const languageTrigger = ref(null);
const languageOpen = ref(false);
const profileOpen = ref(false);
const moreOpen = ref(false);
const locales = availableLocales();
const selectedColor = computed(() => (
  props.profiles.find((profile) => profile.index === props.selected)?.hex || "#3080ff"
));
const navigation = [
  { id: "home", label: "Home", icon: Home },
  { id: "configurator", label: "Config", icon: SlidersHorizontal },
  { id: "calibration", label: "Calibrate", icon: Gauge },
  { id: "firmware", label: "Update", icon: UploadCloud },
  { id: "accessories", label: "Accessory", icon: Blocks },
  { id: "about", label: "About", icon: Info },
];

// An unplugged controller must not leave its menu open on reconnect.
watch(() => props.connected, connected => {
  if (!connected) profileOpen.value = false;
});

/** @brief Announce the update on compact icon-only navigation too. */
function navigationLabel(item) {
  return item.id === "firmware" && props.firmwareUpdate
    ? `Update · New firmware v${props.firmwareUpdate.version} is available` : item.label;
}

/** @brief Toggle the language dropdown and close other header menus. */
function toggleLanguageMenu() {
  languageOpen.value = !languageOpen.value;
  profileOpen.value = false;
  moreOpen.value = false;
}

/** @brief Apply the chosen locale and return focus to its trigger. */
function selectLanguage(code) {
  setLocale(code);
  languageOpen.value = false;
  languageTrigger.value?.focus();
}

function toggleProfileMenu() {
  languageOpen.value = false;
  profileOpen.value = !profileOpen.value;
  moreOpen.value = false;
}

function toggleMoreMenu() {
  moreOpen.value = !moreOpen.value;
  languageOpen.value = false;
  profileOpen.value = false;
}

function selectProfile(index) {
  languageOpen.value = false;
  profileOpen.value = false;
  emit("profile-select", index);
}

function navigate(page) {
  languageOpen.value = false;
  profileOpen.value = false;
  moreOpen.value = false;
  emit("navigate", page);
}

/** @brief Dispatch the current settings or connection action once. */
function emitPrimaryAction() {
  if (props.state.disabled || !props.state.action) return;
  languageOpen.value = false;
  profileOpen.value = false;
  moreOpen.value = false;
  emit("primary-action", props.state.action);
}

function emitDisconnect() {
  languageOpen.value = false;
  profileOpen.value = false;
  moreOpen.value = false;
  emit("disconnect");
}

function emitMore(name) {
  moreOpen.value = false;
  emit(name);
}

function closeMenus(event = {}) {
  if (event.type === "keydown" && event.key !== "Escape") {
    return;
  }
  if (event.type === "pointerdown" && headerRoot.value?.contains(event.target)) {
    return;
  }
  const returnTarget = profileOpen.value
    ? profileTrigger.value
    : moreOpen.value ? moreTrigger.value : languageOpen.value ? languageTrigger.value : null;
  languageOpen.value = false;
  profileOpen.value = false;
  moreOpen.value = false;
  if (event.type === "keydown") {
    returnTarget?.focus();
  }
}

onMounted(() => {
  document.addEventListener("pointerdown", closeMenus);
  window.addEventListener("keydown", closeMenus);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", closeMenus);
  window.removeEventListener("keydown", closeMenus);
});
</script>
