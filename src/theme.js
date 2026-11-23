import { readonly, ref } from "vue";

const STORAGE_KEY = "proshock4.webhid.theme";
const theme = ref("dark");
let proAppearance = false;
export const currentTheme = readonly(theme);

/** @brief Match browser chrome to the current hardware and appearance. */
function updateThemeColor() {
  const color = proAppearance
    ? (theme.value === "light" ? "#fafafa" : "#080808")
    : (theme.value === "light" ? "#f3f6fa" : "#080b10");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
}

/** @brief Derive the edition from the current device without persisting it. */
export function setProAppearance(enabled) {
  proAppearance = enabled === true;
  if (proAppearance) document.documentElement.dataset.edition = "pro";
  else delete document.documentElement.dataset.edition;
  updateThemeColor();
}

/** @brief Apply a local appearance preference without changing device settings. */
export function setTheme(value) {
  theme.value = value === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = theme.value;
  updateThemeColor();
  try { window.localStorage.setItem(STORAGE_KEY, theme.value); } catch { /* Storage may be disabled. */ }
}

/** @brief Restore appearance before mounting the interface; keep dark as the default. */
export function initializeTheme() {
  let saved;
  try { saved = window.localStorage.getItem(STORAGE_KEY); } catch { /* Use the default. */ }
  setTheme(saved);
}
