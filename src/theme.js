import { readonly, ref } from "vue";

const STORAGE_KEY = "proshock4.webhid.theme";
const SKIN_KEY = "proshock4.webhid.skin";
const theme = ref("dark");
const skinMode = ref("auto");
const skin = ref("classic");
let midnightTimer;
export const currentTheme = readonly(theme);
export const currentSkinMode = readonly(skinMode);
export const currentSkin = readonly(skin);

// A seasonal skin supplies a local calendar rule. Other palettes are manual only.
export const skins = [
  { id: "classic", label: "Classic" },
  {
    id: "christmas", label: "Christmas edition",
    inSeason(date) {
      const monthDay = (date.getMonth() + 1) * 100 + date.getDate();
      return monthDay >= 1031 || monthDay <= 110;
    },
  },
];

/** @brief Prefer an explicit palette over seasonal defaults, even across New Year. */
export function resolveSkin(mode, date) {
  return skins.find(skin => skin.id === mode)?.id
    ?? skins.find(skin => skin.inSeason?.(date))?.id
    ?? "classic";
}

/** @brief Use the active CSS palette as the single source of browser chrome color. */
function updateThemeColor() {
  const canvas = getComputedStyle(document.documentElement).getPropertyValue("--bg-canvas").trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", canvas);
}

/** @brief Apply a local appearance preference without changing device settings. */
export function setTheme(value) {
  theme.value = value === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = theme.value;
  updateThemeColor();
  try { window.localStorage.setItem(STORAGE_KEY, theme.value); } catch { /* Storage may be disabled. */ }
}

/** @brief Recheck at the next local midnight, including days with a clock change. */
function refreshSkin() {
  const now = new Date();
  skin.value = resolveSkin(skinMode.value, now);
  document.documentElement.dataset.skin = skin.value;
  updateThemeColor();
  window.clearTimeout(midnightTimer);
  if (skinMode.value === "auto") {
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    midnightTimer = window.setTimeout(refreshSkin, midnight - now);
  }
}

/** @brief Store the user's choice, never the temporary result of the calendar rule. */
export function setSkinMode(mode) {
  skinMode.value = skins.some(skin => skin.id === mode) ? mode : "auto";
  try {
    if (skinMode.value === "auto") window.localStorage.removeItem(SKIN_KEY);
    else window.localStorage.setItem(SKIN_KEY, skinMode.value);
  } catch { /* The live selection still works without storage. */ }
  refreshSkin();
}

/** @brief Restore independent appearance preferences before mounting the interface. */
export function initializeTheme() {
  let saved, savedSkin;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
    savedSkin = window.localStorage.getItem(SKIN_KEY);
  } catch { /* Use the defaults. */ }
  setTheme(saved);
  setSkinMode(savedSkin);
  window.addEventListener("pageshow", refreshSkin);
}
