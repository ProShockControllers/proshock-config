import assert from "node:assert/strict";
import test from "node:test";
import { currentSkin, currentSkinMode, initializeTheme, resolveSkin, setSkinMode, setTheme } from "./theme.js";

test("automatic Christmas follows local dates, including both endpoints every year", () => {
  for (const year of [2026, 2027, 2028]) {
    assert.equal(resolveSkin("auto", new Date(year, 9, 31)), "classic");
    assert.equal(resolveSkin("auto", new Date(year, 10, 30, 23, 59, 59, 999)), "classic");
    assert.equal(resolveSkin("auto", new Date(year, 11, 1)), "christmas");
    assert.equal(resolveSkin("auto", new Date(year, 11, 25)), "christmas");
    assert.equal(resolveSkin("auto", new Date(year + 1, 0, 1)), "christmas");
    assert.equal(resolveSkin("auto", new Date(year + 1, 0, 1, 23, 59, 59, 999)), "christmas");
    assert.equal(resolveSkin("auto", new Date(year + 1, 0, 2)), "classic");
  }
});

test("manual skins override the season and unknown preferences follow the calendar", () => {
  assert.equal(resolveSkin("classic", new Date(2026, 11, 1)), "classic");
  assert.equal(resolveSkin("christmas", new Date(2026, 4, 1)), "christmas");
  assert.equal(resolveSkin("removed", new Date(2026, 11, 1)), "christmas");
  assert.equal(resolveSkin(undefined, new Date(2026, 4, 1)), "classic");
});

test("the saved choice survives light and dark mode changes, auto resumes at midnight", (t) => {
  const key = "proshock4.webhid.skin";
  const saved = new Map([[key, "classic"]]);
  const dataset = {};
  let color;
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(2027, 0, 1, 23, 59, 59) });
  globalThis.document = {
    documentElement: { dataset },
    querySelector: () => ({ setAttribute: (_, value) => { color = value; } }),
  };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => dataset.skin === "christmas" ? "#e8f3ef" : "#f3f6fa" });
  globalThis.window = {
    setTimeout, clearTimeout, addEventListener() {},
    localStorage: {
      getItem: key => saved.get(key),
      setItem: (key, value) => saved.set(key, value),
      removeItem: key => saved.delete(key),
    },
  };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.getComputedStyle;
    delete globalThis.window;
  });

  initializeTheme();
  assert.equal(dataset.skin, "classic");
  assert.equal(currentSkin.value, "classic");
  setSkinMode("christmas");
  assert.equal(currentSkin.value, "christmas");
  setTheme("light");
  assert.equal(color, "#e8f3ef");
  assert.equal(saved.get(key), "christmas");
  assert.equal(dataset.skin, "christmas");

  setSkinMode("auto");
  assert.equal(saved.has(key), false);
  assert.equal(dataset.skin, "christmas");
  assert.equal(currentSkin.value, "christmas");
  t.mock.timers.tick(1000);
  assert.equal(currentSkinMode.value, "auto");
  assert.equal(currentSkin.value, "classic");
  assert.equal(dataset.skin, "classic");
  assert.equal(dataset.theme, "light");
  assert.equal(color, "#f3f6fa");

  window.localStorage = null;
  setSkinMode("christmas");
  assert.equal(dataset.skin, "christmas");
});
