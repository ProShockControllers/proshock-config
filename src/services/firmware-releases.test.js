import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { availableUpdate, fetchReleases, parseReleases, prepareFirmware, readUpdateHardware } from "./firmware-releases.js";

const catalog = JSON.parse(readFileSync(new URL("../../public/firmware/releases.json", import.meta.url)));
const entry = { version: "0.8.0", build: 2026111805, url: "/firmware/A/proshock4-0.8.0.ps4fw" };

test("shipped catalog maps official builds and verifies every published file", async () => {
  const releases = parseReleases(catalog);
  const update = availableUpdate(releases, "A", 2026121501);
  assert.equal(update.version, "0.8.4");
  assert.equal(update.build, 2027010101);
  assert.equal(update.url, "/firmware/A/proshock4-0.8.4.ps4fw");
  assert.equal(availableUpdate(releases, "A", update.build), null);
  assert.equal(availableUpdate(releases, "A", 2026121201), update);
  assert.equal(availableUpdate(releases, "A", 2026111805), update);
  assert.equal(releases.A.find(item => item.build === 2026121501).version, "0.8.3");
  assert.equal(releases.A.find(item => item.build === 2026121201).version, "0.8.1");
  assert.ok(update.changes.length > 0);
  assert.equal(releases.A.find(item => item.build === 2026111805).version, "0.8.0");
  for (const release of Object.values(releases).flat()) {
    if (release.url == null) continue;
    const path = new URL("../../public" + release.url, import.meta.url);
    const bytes = new Uint8Array(readFileSync(path));
    const { TARGET_BOARD_ID, APP_CAPACITY } = await import("../firmware-format.js");
    const { FIRMWARE_SIGNING_KEY_ID } = await import("../firmware-public-key.js");
    await prepareFirmware(bytes, {targetBoardId: TARGET_BOARD_ID, keyId: FIRMWARE_SIGNING_KEY_ID,
      appCapacity: APP_CAPACITY, iapVersion: 1}, release);
  }
});

test("only the latest official build for the same hardware can trigger an update", () => {
  const lists = parseReleases({ A: [entry, { version: "0.7.0", build: 2026110901, url: null }], B: [] });
  assert.equal(availableUpdate(lists, "A", 2026110901).version, "0.8.0");
  assert.equal(availableUpdate(lists, "A", 2026100301).url, entry.url);
  for (const build of [entry.build, entry.build + 1, 0, null, undefined, "2026110901"]) {
    assert.equal(availableUpdate(lists, "A", build), null);
  }
  for (const revision of ["B", "C", null]) assert.equal(availableUpdate(lists, revision, 2026110901), null);
});

test("catalog rejects test suffixes, ambiguous order and cross-board or external paths", () => {
  for (const url of ["https://example.com/fw.ps4fw", "//example.com/fw.ps4fw", "/firmware/B/fw.ps4fw",
    "/firmware/A/../B/fw.ps4fw", "/firmware/A/file.exe"]) {
    assert.throws(() => parseReleases({ A: [{ ...entry, url }] }));
  }
  assert.throws(() => parseReleases({ A: [entry, entry] }));
  assert.throws(() => parseReleases({ A: [entry, { ...entry, build: entry.build + 1 }] }));
  assert.throws(() => parseReleases({ A: [{ ...entry, version: "0.8.0-test" }] }));
});

test("only explicit unsupported hardware queries default to A", async () => {
  const query = (status, bytes) => readUpdateHardware({ sendCommand: async (id, payload) => {
    assert.equal(id, 0x22);
    assert.equal(payload.length, 0);
    return { status, payload: Uint8Array.from(bytes) };
  }});
  assert.equal(await query(2, []), "A");
  assert.equal(await query(0, [1, 1, 1, 0]), "A");
  assert.equal(await query(0, [1, 2, 1, 255]), "B");
  await assert.rejects(query(0, [1, 0, 2, 32]));
  await assert.rejects(query(0, [1, 1, 1, 255]));
  await assert.rejects(query(1, []));
});

test("release lookup uses the Portal site without device data and handles offline responses", async t => {
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/firmware/releases.json");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    return Response.json(catalog);
  });
  assert.deepEqual(await fetchReleases(), parseReleases(catalog));
  mock.mock.mockImplementation(async () => new Response(null, {status: 404}));
  await assert.rejects(fetchReleases(), /404/);
});
