import test from "node:test";
import assert from "node:assert/strict";
import { createTransferDocument, parseTransferDocument, createShareLink, parseShareRoute, assessTransfer, mergeTransfer, MODULES, DEFAULT_MODULES, MAX_DOCUMENT_BYTES, MAX_LINK_BYTES } from "./features/profile-transfer/document.js";
import { PROFILE_VERSION, PROFILE_SIZE, LEGACY_PROFILE_SIZE, createLinearResponse, createDefaultStickRc, writeProfileDraftToPayload, parseProfile } from "./protocol.js";
import { createDefaultResolver } from "./resolver-schema.js";
import { exportProfile, crc32, bytesToBase64 } from "./services/import-export.js";

const capabilities = { schema_version: 13, firmware_build: 2026112201 };
/** @brief Produce a real serialized profile with valid defaults and distinct reserved data. */
function fixture() {
  const profile = { raw: new Uint8Array(PROFILE_SIZE), profile_version: PROFILE_VERSION, flags: 0,
    color_rgb: [48, 128, 255], pollrate_hz: 1000, button_debounce_samples: 4,
    stick_response: [createLinearResponse(), createLinearResponse()], trigger_response: [createLinearResponse(), createLinearResponse()],
    stick_rc: [createDefaultStickRc(), createDefaultStickRc()], resolver: createDefaultResolver() };
  writeProfileDraftToPayload(profile.raw, profile);
  return parseProfile(profile.raw);
}
/** @brief Re-sign a mutated document so tests reach semantic validation. */
function sign(document) {
  document.crc32 = crc32(new TextEncoder().encode(JSON.stringify(document.modules ?? document.payload))).toString(16).padStart(8, "0");
  return document;
}

test("module files and links round-trip the selected draft and source metadata", () => {
  const profile = fixture();
  profile.stick_response[0].inner_deadzone_q15 = 2531;
  const document = createTransferDocument(profile, DEFAULT_MODULES, capabilities);
  const parsed = parseTransferDocument(JSON.stringify(document, null, 2));
  assert.deepEqual(parsed.modules.map((entry) => entry.id), DEFAULT_MODULES);
  assert.equal(parsed.source.schema_version, 13);
  assert.deepEqual(parseShareRoute(new URL(createShareLink(document)).hash), parsed);
  assert.equal(parsed.modules.find((entry) => entry.id === "sticks").data.responses[0].inner_deadzone_q15, 2531);
  profile.stick_response[0].inner_deadzone_q15 = 0;
  assert.equal(parsed.modules[0].data.responses[0].inner_deadzone_q15, 2531);
  assert.equal(JSON.stringify(document).includes('"raw"'), false);
});

test("Pages shares stay on the project URL without redirecting or leaking preview hosts", () => {
  const document = createTransferDocument(fixture(), ["sticks"], capabilities);
  const primary = createShareLink(document, "https://dash.proshock.pro");
  const mirror = createShareLink(document, "https://proshockcontrollers.github.io");
  assert.ok(primary.startsWith("https://dash.proshock.pro/#/import?base64="));
  assert.equal(mirror, "https://proshockcontrollers.github.io/proshock-config/" + new URL(primary).hash);
  assert.deepEqual(parseShareRoute(new URL(mirror).hash), document);
  assert.equal(createShareLink(document, "http://localhost:5173"), primary);
  assert.equal(createShareLink(document, "https://proshockcontrollers.github.io.example.org"), primary);
});

test("profile shape transfers preserve the full unsigned Q1.15 range independently of physical calibration", () => {
  const source = fixture();
  source.stick_shape[0].scale_q15 = [0, 16384, 23170, 32768, 40960, 46341, 65535, 1, 0, 16384, 23170, 32768, 40960, 46341, 65535, 1];
  const document = createTransferDocument(source, ["shape"], capabilities);
  const parsed = parseShareRoute(new URL(createShareLink(document)).hash);
  const target = fixture();
  const merged = mergeTransfer(target, parsed, ["shape"], capabilities);
  assert.deepEqual(merged.stick_shape, source.stick_shape);
  assert.deepEqual(merged.stick_response, target.stick_response);
  assert.deepEqual(merged.raw, target.raw);
});

test("selective merge owns only selected fields, keeping anti-deadzone separate from RC", () => {
  const source = fixture();
  source.stick_rc[0].smoothing_alpha_q15 = 100;
  source.stick_rc[0].anti_deadzone_enabled = 1;
  source.stick_response[0].inner_deadzone_q15 = 3000;
  source.color_rgb = [1, 2, 3];
  const target = fixture();
  target.raw[350] = 0xa5;
  target.resolver.reserved[0] = 0xa5;
  const before = structuredClone(target);
  const document = createTransferDocument(source, DEFAULT_MODULES, capabilities);
  const merged = mergeTransfer(target, document, ["rc", "lighting"], capabilities);
  assert.equal(merged.stick_rc[0].smoothing_alpha_q15, 100);
  assert.equal(merged.stick_rc[0].anti_deadzone_enabled, 0);
  assert.deepEqual(merged.stick_response, target.stick_response);
  assert.deepEqual(merged.color_rgb, [1, 2, 3]);
  assert.deepEqual(merged.raw, target.raw);
  assert.deepEqual(target, before);
  const sticks = mergeTransfer(target, document, ["sticks"], capabilities);
  assert.equal(sticks.stick_rc[0].anti_deadzone_enabled, 1);
  assert.equal(sticks.stick_rc[0].smoothing_alpha_q15, target.stick_rc[0].smoothing_alpha_q15);
  const mapping = mergeTransfer(target, document, ["mapping"], capabilities);
  assert.deepEqual(mapping.resolver.reserved, target.resolver.reserved);
});

test("legacy v5 and v6 migrations preserve target fields absent from the original layout", () => {
  for (const version of [5, 6, 7]) {
    const profile = fixture();
    const bytes = profile.raw.slice(0, version === 5 ? LEGACY_PROFILE_SIZE : PROFILE_SIZE);
    new DataView(bytes.buffer).setUint16(0, version, true);
    if (version < 7) bytes[7] = 0;
    const envelope = sign({ ...exportProfile(profile), payload: { profile_version: version, profile_bytes: bytesToBase64(bytes) } });
    const document = parseTransferDocument(JSON.stringify(envelope));
    const ids = document.modules.map((entry) => entry.id);
    assert.equal(ids.includes("rc"), version >= 6);
    assert.equal(ids.includes("debounce"), version >= 7);
    assert.equal(document.modules[0].data.anti_deadzone !== undefined, version >= 7);
    const target = fixture();
    target.button_debounce_samples = 12;
    target.stick_rc[0].smoothing_alpha_q15 = 100;
    target.stick_rc[0].anti_deadzone_gain_tenths = 35;
    const merged = mergeTransfer(target, document, ids, capabilities);
    if (version < 7) {
      assert.equal(merged.button_debounce_samples, 12);
      assert.equal(merged.stick_rc[0].anti_deadzone_gain_tenths, 35);
    }
    if (version === 5) assert.equal(merged.stick_rc[0].smoothing_alpha_q15, 100);
  }
});

test("legacy zero anti-deadzone bytes are not inferred from exporter schema metadata", () => {
  const source = fixture();
  source.stick_rc.forEach((rc) => { rc.anti_deadzone_enabled = 0; rc.anti_deadzone_gain_tenths = 0; });
  const document = parseTransferDocument(JSON.stringify(exportProfile(source)));
  assert.equal(document.modules[0].data.anti_deadzone, undefined);
});

test("target firmware compatibility is evaluated per module and from actual features", () => {
  const source = fixture();
  source.resolver.base_mapping[18] = 0x80;
  source.stick_rc[0].anti_deadzone_enabled = 1;
  source.trigger_response[0].curve.output_q15[8] = 30000;
  const document = createTransferDocument(source, DEFAULT_MODULES, capabilities);
  for (const schema of [11, 12, 13]) {
    const rows = assessTransfer(document, { ...capabilities, schema_version: schema });
    assert.equal(rows.find((row) => row.id === "sticks").compatible, schema >= 13);
    assert.equal(rows.find((row) => row.id === "triggers").compatible, schema >= 13);
    assert.equal(rows.find((row) => row.id === "mapping").compatible, schema >= 12);
    assert.equal(rows.find((row) => row.id === "lighting").compatible, true);
  }
  source.resolver.base_mapping[18] = 0x46;
  const gyro = createTransferDocument(source, ["mapping"], capabilities);
  assert.equal(assessTransfer(gyro, { schema_version: 13, firmware_build: null }).find((row) => row.id === "mapping").compatible, false);
  const legacy = fixture();
  legacy.stick_rc.forEach((rc) => { rc.anti_deadzone_enabled = 0; rc.anti_deadzone_gain_tenths = 0; });
  const ordinary = createTransferDocument(legacy, DEFAULT_MODULES, { schema_version: 11 });
  const merged = mergeTransfer(legacy, ordinary, DEFAULT_MODULES, { schema_version: 11, firmware_build: 2026100301 });
  assert.equal(merged.resolver.resolver_version, 1);
});

test("unknown modules and module versions stay visible while compatible selections can import", () => {
  const document = createTransferDocument(fixture(), ["lighting", "sticks"], capabilities);
  document.modules[1].version = 2;
  document.modules.push({ id: "future", version: 1, data: { arbitrary: true } });
  const parsed = parseTransferDocument(JSON.stringify(sign(document)));
  const rows = assessTransfer(parsed, capabilities);
  assert.equal(rows.find((row) => row.id === "sticks").compatible, false);
  assert.equal(rows.find((row) => row.id === "future").compatible, false);
  assert.equal(rows.find((row) => row.id === "rc").present, false);
  assert.doesNotThrow(() => mergeTransfer(fixture(), parsed, ["lighting"], capabilities));
  assert.throws(() => mergeTransfer(fixture(), parsed, ["future"], capabilities), /compatible/);
});

test("corrupt, oversized, duplicate, future and malformed documents fail before merging", () => {
  const valid = createTransferDocument({...fixture(), name:"赛车"}, MODULES.map(({ id }) => id), capabilities);
  const mutations = [
    (doc) => { doc.format_version = 2; },
    (doc) => { doc.modules.push(doc.modules[0]); sign(doc); },
    (doc) => { doc.modules[0].id = "triggers"; },
    (doc) => { doc.modules[0].data.responses[0].curve.output_q15[1] = 1.5; sign(doc); },
    (doc) => { doc.modules.find(({ id }) => id === "mapping").data.base_mapping = []; sign(doc); },
    (doc) => { doc.modules.find(({ id }) => id === "shape").data[0][0] = 65536; sign(doc); },
    (doc) => { doc.modules.find(({ id }) => id === "pollrate").data = 3000; sign(doc); },
  ];
  for (const mutate of mutations) {
    const doc = structuredClone(valid); mutate(doc);
    assert.throws(() => parseTransferDocument(JSON.stringify(doc)));
  }
  assert.throws(() => parseTransferDocument(" ".repeat(MAX_DOCUMENT_BYTES + 1)), /64 KiB/);
  assert.throws(() => parseShareRoute("#/import?base64=" + "a".repeat(MAX_LINK_BYTES)), /32 KiB/);
  assert.throws(() => parseShareRoute("#/import?base64=%%%"), /invalid/);
  assert.throws(() => parseShareRoute("#/import?base64=YWJj&base64=YWJj"), /invalid/);
  assert.equal(parseShareRoute("#/home"), null);
});

const { readFileSync } = await import('node:fs');
const Vue = await import('vue');
/** @brief Run actual dialog selection handlers with reactive props and stubbed DOM lifecycle. */
function dialogHarness(initial) {
  const source = readFileSync(new URL('./features/profile-transfer/ProfileTransferDialog.vue', import.meta.url), 'utf8')
    .split('<script setup>')[1].split('</script>')[0].replace(/^import .*;\n/gm, '');
  const props = Vue.reactive(initial);
  const scope = Vue.effectScope();
  const bindings = { computed: Vue.computed, nextTick: Vue.nextTick, ref: Vue.ref, watch: Vue.watch, onMounted: () => {}, onUnmounted: () => {},
    defineProps: () => props, defineEmits: () => () => {}, MODULES, DEFAULT_MODULES,
    createTransferDocument, createShareLink, assessTransfer };
  const state = scope.run(() => new Function(...Object.keys(bindings), source + '\nreturn { selected, targetIndex, status, error, items, exportResult, profileRate };')(...Object.values(bindings)));
  return { props, state, stop: () => scope.stop() };
}

test('transfer summaries track the source rate, including an edited draft and a file with no rate', async () => {
  const h = dialogHarness({ session: { mode: 'export', profile: fixture(), source: capabilities }, connected: true, capabilities });
  assert.equal(h.state.profileRate.value, 1000);
  h.props.session.profile.pollrate_hz = 8000;
  assert.equal(h.state.profileRate.value, 8000);

  const source = { ...fixture(), pollrate_hz: 512 };
  h.props.session = { mode: 'import', document: createTransferDocument(source, ['pollrate'], capabilities) };
  await Vue.nextTick();
  assert.equal(h.state.profileRate.value, 512);
  h.props.session = { mode: 'import', document: createTransferDocument(source, ['lighting'], capabilities) };
  await Vue.nextTick();
  assert.equal(h.state.profileRate.value, undefined);
  assert.equal(h.state.items.value.find(row => row.id === 'pollrate').reason, 'Not included in this file.');
  h.stop();
});

test('a share URL replacing an export dialog resets selection, destination and prior status', async () => {
  const h = dialogHarness({ session: {mode:'export', profile:fixture(), targetIndex:2, source:capabilities}, connected:false, capabilities });
  assert.equal(h.state.selected.value.length, 7);
  const document = createTransferDocument(fixture(), ['lighting'], capabilities);
  h.state.status.value = 'Profile file downloaded.';
  h.props.session = {mode:'import', document, targetIndex:0};
  await Vue.nextTick();
  assert.equal(h.state.status.value, '');
  assert.deepEqual([...h.state.selected.value], []);
  assert.equal(h.state.targetIndex.value, 0);
  h.props.connected = true;
  await Vue.nextTick();
  assert.deepEqual([...h.state.selected.value], ['lighting']);
  h.stop();
});

test('reconnection removes incompatible selections and export selection yields a new immutable snapshot', async () => {
  const document = createTransferDocument(fixture(), DEFAULT_MODULES, capabilities);
  const h = dialogHarness({ session:{mode:'import', document}, connected:true, capabilities });
  assert.ok(h.state.selected.value.includes('sticks'));
  h.props.connected=false;
  h.props.capabilities={schema_version:11,firmware_build:2026100301};
  await Vue.nextTick();
  assert.ok(h.state.items.value.every(item => !item.compatible));
  h.props.connected=true;
  await Vue.nextTick();
  assert.equal(h.state.selected.value.includes('sticks'), false);
  assert.ok(h.state.selected.value.includes('lighting'));
  h.props.session={mode:'export',profile:fixture(),source:capabilities,targetIndex:0};
  await Vue.nextTick();
  const first=h.state.exportResult.value.document;
  h.state.selected.value=['lighting'];
  await Vue.nextTick();
  assert.equal(first.modules.length,7);
  assert.equal(h.state.exportResult.value.document.modules.length,1);
  h.stop();
});

test("v8 names round-trip on wire, default to selected, and import independently", async () => {
  const profile = { ...fixture(), profile_version: 8, raw: new Uint8Array(448), name: "赛".repeat(21) };
  writeProfileDraftToPayload(profile.raw, profile);
  assert.equal(profile.raw[384], 63);
  assert.equal(parseProfile(profile.raw).name, profile.name);
  assert.throws(() => writeProfileDraftToPayload(profile.raw, {...profile, name: profile.name + "A"}));
  const cleared = {...profile, name: ""};
  const caps = {...capabilities, schema_version: 14};
  const dialog = dialogHarness({session:{mode:"export", profile, source:caps}, capabilities:caps, connected:true});
  const document = dialog.state.exportResult.value.document;
  assert.ok(dialog.state.selected.value.includes("name"));
  assert.equal(mergeTransfer(cleared, document, ["name"], caps).name, profile.name);
  assert.equal(mergeTransfer(cleared, document, ["lighting"], caps).name, "");
  assert.equal(mergeTransfer(profile, createTransferDocument(cleared, ["name"], caps), ["name"], caps).name, "");
  assert.equal(assessTransfer(document, capabilities).find(row => row.id === "name").compatible, false);
  dialog.stop();
});
