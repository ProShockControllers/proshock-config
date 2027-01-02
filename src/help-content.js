import { translate } from "./i18n.js";
import { HELP_CONTENT } from "./locales/en.js";

export { HELP_CONTENT };

/** @brief Use the same catalog for the help text and the control it explains. */
export function helpContent(id, locale) {
  const entry = HELP_CONTENT[id];
  if (!entry) return null;
  return { title: translate(entry.title, locale), body: translate(entry.body, locale) };
}
