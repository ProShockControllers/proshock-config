/** @file Load the Portal catalogs and resolve localized external resources. */
import zhCN from "./zh-CN.js";
import jaJP from "./ja-JP.js";

export const catalogs = [
  { code: "en", nativeName: "EN" },
  { code: "zh-CN", nativeName: "中文", messages: zhCN },
  { code: "ja-JP", nativeName: "日本語", messages: jaJP },
];

/** @brief The manual currently has Chinese and English editions only. */
export function productManualUrl(locale) {
  return locale === "zh-CN" ? "https://docs.proshock.pro/" : "https://docs.proshock.pro/en/";
}
