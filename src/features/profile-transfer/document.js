import { cloneConfigData } from "../../clone-data.js";
import { validateResponse } from "../../calibration.js";
import { validateStickRc } from "../../rc-filter.js";
import { validateResolver, resolverForVersion, hasGyroToggle, GYRO_TOGGLE_MIN_BUILD } from "../../resolver-schema.js";
import { validProfileName, Q15_ONE, BUTTON_DEBOUNCE_MIN_SAMPLES, BUTTON_DEBOUNCE_MAX_SAMPLES, createDefaultStickRc } from "../../protocol.js";
import { PROFILE_FORMAT, importProfile, base64ToBytes, bytesToBase64, crc32 } from "../../services/import-export.js";

export const TRANSFER_FORMAT = "proshock4/profile-modules";
export const MAX_DOCUMENT_BYTES = 64 * 1024;
export const MAX_LINK_BYTES = 32 * 1024;
const SHARE_ROUTE = "#/import?base64=";
/** @brief Keep Pages links on the mirror and previews on the public Portal. */
function shareBase(origin = globalThis.location?.origin) {
  return origin === "https://proshockcontrollers.github.io"
    ? "https://proshockcontrollers.github.io/proshock-config/"
    : "https://dash.proshock.pro/";
}

export const MODULES = [
  { id: "sticks", label: "Sticks", detail: "Curves, deadzones and anti-deadzone" },
  { id: "triggers", label: "Triggers", detail: "L2 and R2 curves and deadzones" },
  { id: "rc", label: "RC", detail: "Smoothing and Boost" },
  { id: "mapping", label: "Button mapping", detail: "Base mappings, layers, combos and macros" },
  { id: "shape", label: "Stick shape", detail: "16-direction shape adjustments" },
  { id: "lighting", label: "Lighting", detail: "Profile color" },
  { id: "pollrate", label: "Poll rate", detail: "Profile report rate" },
  { id: "debounce", label: "Button debounce", detail: "Button debounce duration" },
  { id: "name", label: "Profile name", detail: "" },
];
export const DEFAULT_MODULES = MODULES.filter(({ id }) => id !== "shape" && id !== "name").map(({ id }) => id);
const RC_FIELDS = ["flags", "smoothing_alpha_q15", "boost_fast_alpha_q15", "boost_slow_alpha_q15", "boost_gain_q8_8"];
const ANTI_FIELDS = ["anti_deadzone_enabled", "anti_deadzone_gain_tenths"];

/** @brief Copy a fixed field set, excluding unrelated and reserved fields. */
function pick(value, fields) {
  return Object.fromEntries(fields.map((field) => [field, value[field]]));
}
/** @brief Check integers before firmware serializers can coerce or truncate them. */
function integer(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}
/** @brief Check fixed-size arrays used by both analog controls. */
function pair(value, check) {
  return Array.isArray(value) && value.length === 2 && value.every(check);
}
/** @brief Validate exact Q15 values in a response. */
function validResponse(value) {
  return value && integer(value.inner_deadzone_q15, 0, Q15_ONE)
    && integer(value.outer_deadzone_q15, 0, Q15_ONE)
    && Array.isArray(value.curve?.output_q15)
    && value.curve.output_q15.every((point) => integer(point, 0, Q15_ONE)) && validateResponse(value);
}
/** @brief Validate the anti-deadzone fields independently from RC filters. */
function validAnti(value) {
  return value && integer(value.anti_deadzone_enabled, 0, 1) && integer(value.anti_deadzone_gain_tenths, 0, 50);
}
/** @brief Reject malformed mapping arrays before calling the existing semantic validator. */
function validMapping(value) {
  if (!value || !Array.isArray(value.base_mapping) || value.base_mapping.length !== 28
      || !value.base_mapping.every((action) => integer(action, 0, 255))
      || !Array.isArray(value.layers) || value.layers.length !== 2
      || !Array.isArray(value.combos) || !Array.isArray(value.macros)) return false;
  if (!value.layers.every((layer) => Array.isArray(layer?.overrides) && layer.overrides.every((entry) =>
    integer(entry?.source_id, 0, 25) && integer(entry.action_id, 0, 255)))) return false;
  if (!value.combos.every((combo) => integer(combo?.input_mask, 0, 0x3ffffff)
    && integer(combo.leader_source_id, 0, 25) && integer(combo.action_id, 0, 255)
    && typeof combo.consume === "boolean" && typeof combo.exact === "boolean")) return false;
  if (!value.macros.every((macro) => Array.isArray(macro?.steps) && typeof macro.loop === "boolean"
    && typeof macro.hold_last === "boolean" && macro.steps.every((step) =>
      integer(step?.output_mask, 0, 0x3ffff) && integer(step.duration_4ms, 1, 255)))) return false;
  return validateResolver(value).length === 0;
}
/** @brief Whitelist mapping fields while keeping reference-dependent actions together. */
function mappingData(value) {
  return {
    ...pick(value, ["resolver_version", "flags", "analog_route", "layer_count"]),
    base_mapping: [...value.base_mapping],
    layers: value.layers.map((layer) => ({ flags: layer.flags ?? 1, reserved: 0,
      overrides: layer.overrides.map((entry) => pick(entry, ["source_id", "action_id"])) })),
    combos: value.combos.map((combo) => ({ ...pick(combo, ["input_mask", "action_id", "leader_source_id", "consume", "exact"]), enabled: true })),
    macros: value.macros.map((macro) => ({ ...pick(macro, ["mode", "loop", "hold_last"]), reserved: 0,
      steps: macro.steps.map((step) => pick(step, ["output_mask", "duration_4ms"])) })),
  };
}
/** @brief Preserve only defined response fields when accepting an external document. */
function responseData(response) {
  return { ...pick(response, ["inner_deadzone_q15", "outer_deadzone_q15"]),
    curve: { ...pick(response.curve, ["type", "flags"]), output_q15: [...response.curve.output_q15] } };
}
/** @brief Extract the transferable fields from a Profile draft. */
function profileModules(profile, includeAnti = true) {
  return {
    name: profile.name,
    sticks: { responses: profile.stick_response.map(responseData), ...(includeAnti ? { anti_deadzone: profile.stick_rc.map((rc) => pick(rc, ANTI_FIELDS)) } : {}) },
    triggers: { responses: profile.trigger_response.map(responseData) },
    rc: profile.stick_rc.map((rc) => pick(rc, RC_FIELDS)),
    mapping: mappingData(profile.resolver),
    shape: profile.stick_shape.map((shape) => [...shape.scale_q15]),
    lighting: [...profile.color_rgb],
    pollrate: profile.pollrate_hz,
    debounce: profile.button_debounce_samples,
  };
}
/** @brief Validate one known module without interpreting future module versions. */
function validateModule(id, data) {
  switch (id) {
    case "name": return validProfileName(data);
    case "sticks": return pair(data?.responses, validResponse)
      && (data.anti_deadzone === undefined || pair(data.anti_deadzone, validAnti));
    case "triggers": return pair(data?.responses, validResponse);
    case "rc": return pair(data, (rc) => rc && integer(rc.flags, 0, 3) && validateStickRc({ ...createDefaultStickRc(), ...pick(rc, RC_FIELDS) }));
    case "mapping": return validMapping(data);
    case "shape": return pair(data, (shape) => Array.isArray(shape) && shape.length === 16 && shape.every((value) => integer(value, 0, 65535)));
    case "lighting": return Array.isArray(data) && data.length === 3 && data.every((value) => integer(value, 0, 255));
    case "pollrate": return [512, 1000, 2000, 4000, 8000].includes(data);
    case "debounce": return integer(data, BUTTON_DEBOUNCE_MIN_SAMPLES, BUTTON_DEBOUNCE_MAX_SAMPLES);
    default: return false;
  }
}
/** @brief Checksum the ordered module entries, including their identities and versions. */
function checksum(modules) {
  return crc32(new TextEncoder().encode(JSON.stringify(modules))).toString(16).padStart(8, "0");
}
/** @brief Create a standalone module document from the chosen draft snapshot. */
export function createTransferDocument(profile, selected, source = {}) {
  const values = profileModules(profile, source.schema_version == null || source.schema_version >= 13);
  if (!selected.length || new Set(selected).size !== selected.length) throw new Error("Select at least one valid module.");
  const modules = selected.map((id) => {
    if (!validateModule(id, values[id])) throw new Error("Profile contains invalid module data.");
    return { id, version: 1, data: cloneConfigData(values[id]) };
  });
  const document = { format: TRANSFER_FORMAT, format_version: 1, exported_at: new Date().toISOString(),
    source: { profile_version: profile.profile_version, ...pick(source, ["schema_version", "firmware_build"]) },
    modules, crc32: checksum(modules) };
  if (new TextEncoder().encode(JSON.stringify(document, null, 2)).length > MAX_DOCUMENT_BYTES) throw new Error("Profile document exceeds 64 KiB.");
  return document;
}
/** @brief Migrate legacy files while retaining which fields actually existed. */
function parseLegacyDocument(envelope) {
  if (envelope.export_version !== 1) throw new Error("Update Portal to read this document format.");
  const original = base64ToBytes(envelope.payload?.profile_bytes ?? "");
  if (original.length < 2 || new DataView(original.buffer).getUint16(0, true) !== envelope.payload.profile_version) {
    throw new Error("Profile version does not match its data.");
  }
  const version = envelope.payload.profile_version;
  const profile = importProfile(envelope, 0);
  // Older exporters always reported the newest schema. Nonzero v7 anti fields
  // are evidence of the extension; ambiguous legacy zero bytes preserve the target.
  const includeAnti = version >= 8 || version === 7 && profile.stick_rc.some((rc) => rc.anti_deadzone_enabled || rc.anti_deadzone_gain_tenths);
  const values = profileModules(profile, includeAnti);
  const present = MODULES.filter(({ id }) => !(id === "name" && version < 8) && !(id === "rc" && version < 6) && !(id === "debounce" && version < 7));
  const modules = present.map(({ id }) => ({ id, version: 1, data: values[id] }));
  return { format: TRANSFER_FORMAT, format_version: 1, source: { profile_version: version }, modules, crc32: checksum(modules), legacy: true };
}
/** @brief Parse and validate files and decoded links through the same boundary. */
export function parseTransferDocument(text) {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > MAX_DOCUMENT_BYTES) throw new Error("Profile document exceeds 64 KiB.");
  let document;
  try { document = JSON.parse(text); } catch { throw new Error("Profile file is not valid JSON."); }
  if (document?.format === PROFILE_FORMAT) document = parseLegacyDocument(document);
  if (document?.format !== TRANSFER_FORMAT || document.format_version !== 1) throw new Error("Update Portal to read this document format.");
  if (!Array.isArray(document.modules) || !document.modules.length || document.modules.length > 64
      || new Set(document.modules.map((entry) => entry?.id)).size !== document.modules.length) throw new Error("Profile module list is invalid.");
  if (checksum(document.modules) !== document.crc32) throw new Error("File checksum does not match.");
  for (const entry of document.modules) {
    if (!entry || typeof entry.id !== "string" || !/^[a-z][a-z0-9_]{0,47}$/.test(entry.id)
        || !integer(entry.version, 1, 65535)) throw new Error("Profile module list is invalid.");
    if (MODULES.some(({ id }) => id === entry.id) && entry.version === 1 && !validateModule(entry.id, entry.data)) {
      throw new Error("Profile contains invalid module data.");
    }
  }
  return document;
}
/** @brief Encode a bounded URL-safe link for the production Portal. */
export function createShareLink(document, origin) {
  const text = JSON.stringify(document);
  parseTransferDocument(text);
  const encoded = bytesToBase64(new TextEncoder().encode(text)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const link = shareBase(origin) + SHARE_ROUTE + encoded;
  if (link.length > MAX_LINK_BYTES) throw new Error("Share link exceeds 32 KiB. Download the file instead.");
  return link;
}
/** @brief Recognize an import route and decode its bounded UTF-8 document. */
export function parseShareRoute(hash) {
  if (!hash.startsWith("#/import")) return null;
  if (!hash.startsWith("#/import?")) throw new Error("Share link is invalid.");
  if (shareBase().length + hash.length > MAX_LINK_BYTES) throw new Error("Share link exceeds 32 KiB. Download the file instead.");
  const parameters = new URLSearchParams(hash.slice("#/import?".length));
  const encoded = parameters.get("base64");
  if (parameters.getAll("base64").length !== 1 || !encoded || !/^[\w-]+$/.test(encoded) || encoded.length % 4 === 1) throw new Error("Share link is invalid.");
  try {
    const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
    const bytes = base64ToBytes(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    return parseTransferDocument(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof TypeError || error.name === "InvalidCharacterError") throw new Error("Share link is invalid.");
    throw error;
  }
}
/** @brief Return a reason when a target firmware cannot represent a module losslessly. */
function incompatibility(entry, capabilities) {
  if (!MODULES.some(({ id }) => id === entry.id) || entry.version !== 1) return "Update Portal to use this module version.";
  if (!Number.isInteger(capabilities?.schema_version)) return "Connect a controller to check compatibility.";
  if (capabilities.schema_version < 11) return "Update firmware to import Profile modules.";
  const { id, data } = entry;
  if (id === "name" && capabilities.schema_version < 14) return "Update firmware to rename Profiles.";
  if (["sticks", "triggers"].includes(id) && capabilities.schema_version < 13) {
    if (data.responses.some((response) => response.curve.output_q15.at(-1) !== Q15_ONE)) return "Update firmware to adjust the curve endpoint.";
    if (data.anti_deadzone?.some((anti) => anti.anti_deadzone_enabled || anti.anti_deadzone_gain_tenths)) return "Update firmware to use anti-deadzone.";
  }
  if (id === "mapping") {
    if (hasGyroToggle(data) && !(capabilities.firmware_build >= GYRO_TOGGLE_MIN_BUILD)) return "Update firmware to use Toggle gyro output.";
    try { resolverForVersion(data, capabilities.schema_version >= 12 ? 2 : 1); }
    catch { return "Update firmware to use these button mappings."; }
  }
  return "";
}
/** @brief Describe present and missing modules for selection in the import dialog. */
export function assessTransfer(document, capabilities) {
  const entries = document.modules;
  const definitions = [...MODULES, ...entries.filter((entry) => !MODULES.some(({ id }) => id === entry.id)).map((entry) => ({ id: entry.id, label: entry.id }))];
  return definitions.map((definition) => {
    const entry = entries.find(({ id }) => id === definition.id);
    const reason = entry ? incompatibility(entry, capabilities) : "Not included in this file.";
    const detail = entry?.id === "sticks" && entry.version === 1 && !entry.data.anti_deadzone
      ? "Curves and deadzones; keep target anti-deadzone." : definition.detail;
    return { ...definition, detail, present: !!entry, compatible: !!entry && !reason, reason };
  });
}
/** @brief Merge selected modules into a clone, preserving all destination-owned bytes. */
export function mergeTransfer(target, document, selected, capabilities) {
  const parsed = parseTransferDocument(JSON.stringify(document));
  const assessment = assessTransfer(parsed, capabilities);
  if (!selected.length || new Set(selected).size !== selected.length
      || selected.some((id) => !assessment.some((item) => item.id === id && item.compatible))) throw new Error("Select at least one compatible module.");
  const draft = cloneConfigData(target);
  for (const id of selected) {
    const data = cloneConfigData(parsed.modules.find((entry) => entry.id === id).data);
    switch (id) {
      case "name": draft.name = data; break;
      case "sticks":
        draft.stick_response = data.responses.map(responseData);
        if (data.anti_deadzone) draft.stick_rc = draft.stick_rc.map((rc, index) => ({ ...rc, ...pick(data.anti_deadzone[index], ANTI_FIELDS) }));
        break;
      case "triggers": draft.trigger_response = data.responses.map(responseData); break;
      case "rc": draft.stick_rc = draft.stick_rc.map((rc, index) => ({ ...rc, ...pick(data[index], RC_FIELDS) })); break;
      case "mapping": draft.resolver = { ...mappingData(resolverForVersion(data, capabilities.schema_version >= 12 ? 2 : 1)), reserved: cloneConfigData(target.resolver.reserved) }; break;
      case "shape": draft.stick_shape = draft.stick_shape.map((shape, index) => ({ ...shape, scale_q15: data[index] })); break;
      case "lighting": draft.color_rgb = data; break;
      case "pollrate": draft.pollrate_hz = data; break;
      case "debounce": draft.button_debounce_samples = data; break;
    }
  }
  const values = profileModules(draft);
  if (MODULES.some(({ id }) => !(id === "name" && draft.name === undefined) && !validateModule(id, values[id]))) throw new Error("Merged Profile contains invalid settings.");
  // Validate the entire resulting profile against the connected device before staging.
  for (const { id } of MODULES) {
    if (id === "name" && draft.name === undefined) continue;
    const reason = incompatibility({ id, version: 1, data: values[id] }, capabilities);
    if (reason) throw new Error(reason);
  }
  return draft;
}
