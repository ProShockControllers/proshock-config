import test from 'node:test';
import assert from 'node:assert/strict';
import { isProHardware } from './hardware-edition.js';
import { setProAppearance, setTheme } from './theme.js';

test('only explicitly reported B is Pro; missing, unknown and future revisions stay ordinary', () => {
  for (const info of [null, undefined, {}, {revision:'B'}, {revision:'B',reported:false},
    {revision:'A',reported:true}, {revision:'Unknown',reported:true}, {revision:'C',reported:true}]) {
    assert.equal(isProHardware(info), false);
  }
  assert.equal(isProHardware({revision:'B',reported:true}), true);
});

test('Pro follows light/dark preference and clears on device identity loss without persisting edition', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const saved = new Map();
  let chromeColor;
  globalThis.document = { documentElement: {dataset:{}}, querySelector: () => ({setAttribute: (_, value) => {chromeColor=value;}}) };
  globalThis.window = {localStorage:{setItem: (key, value) => saved.set(key,value)}};
  try {
    setTheme('dark'); setProAppearance(true);
    assert.equal(document.documentElement.dataset.edition, 'pro');
    assert.equal(chromeColor, '#080808');
    setTheme('light');
    assert.equal(chromeColor, '#fafafa');
    setProAppearance(false);
    assert.equal(document.documentElement.dataset.edition, undefined);
    assert.equal(document.documentElement.dataset.theme, 'light');
    assert.equal(chromeColor, '#f3f6fa');
    assert.deepEqual([...saved], [['proshock4.webhid.theme','light']]);
  } finally {
    setProAppearance(false); setTheme('dark');
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
  }
});
