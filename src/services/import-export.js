import { encodeMotion, parseMotion } from "../motion.js";
import {
  ANALOG_CALIBRATION_SIZE,
  BUTTON_DEBOUNCE_MAX_SAMPLES,
  BUTTON_DEBOUNCE_MIN_SAMPLES,
  NAMED_PROFILE_SIZE, NAMED_PROFILE_VERSION,
  LEGACY_PROFILE_SIZE,
  LEGACY_PROFILE_VERSION,
  PREVIOUS_PROFILE_VERSION,
  PROFILE_SIZE,
  PROFILE_VERSION,
  SCHEMA_VERSION,
  parseProfile,
  parseAnalogCalibration,
  migrateLegacyProfilePayload,
  writeProfileDraftToPayload,
  writeAnalogCalibrationToPayload,
} from "../protocol.js";
import { validateResponse, validateCalibration } from "../calibration.js";
import { validateStickRc } from "../rc-filter.js";
import { validateResolver } from "../resolver-schema.js";

export const PROFILE_FORMAT = "proshock4/profile";
export const BACKUP_FORMAT = "proshock4/device-backup";
export const EXPORT_VERSION = 1;

export function bytesToBase64(bytes) {
  let binary = "";
  bytes.forEach((value) => { binary += String.fromCharCode(value); });
  return btoa(binary);
}

export function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function serialize(format, payload) {
  const payloadJson = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(payloadJson);
  return {
    format,
    export_version: EXPORT_VERSION,
    tool_version: "0.2.0",
    schema_version: SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    payload,
    crc32: crc32(bytes).toString(16).padStart(8, "0"),
  };
}

function migrateProfileBytes(source, profileVersion) {
  if (source.byteLength < 2 || new DataView(source.buffer, source.byteOffset).getUint16(0, true) !== profileVersion)
    throw new Error("Profile version requires an explicit migration.");
  const isV5 = profileVersion === LEGACY_PROFILE_VERSION
    && source.byteLength === LEGACY_PROFILE_SIZE;
  const isV6 = profileVersion === PREVIOUS_PROFILE_VERSION
    && source.byteLength === PROFILE_SIZE;
  return (isV5 || isV6)
    ? migrateLegacyProfilePayload(source, profileVersion)
    : source;
}

function hasCurrentProfileLayout(source) {
  if (source.byteLength === NAMED_PROFILE_SIZE) return new DataView(source.buffer, source.byteOffset).getUint16(0, true) === NAMED_PROFILE_VERSION;
  if (source.byteLength !== PROFILE_SIZE) return false;
  return new DataView(source.buffer, source.byteOffset, source.byteLength)
    .getUint16(0, true) === PROFILE_VERSION;
}

export function exportProfile(profile) {
  const bytes = new Uint8Array(profile.raw);
  writeProfileDraftToPayload(bytes, profile);
  return serialize(PROFILE_FORMAT, {
    profile_version: profile.profile_version,
    profile_bytes: bytesToBase64(bytes),
  });
}

export function exportBackup(configInfo, profiles, calibration, motion = null) {
  const calibrationBytes = new Uint8Array(calibration.raw);
  writeAnalogCalibrationToPayload(calibrationBytes, calibration);
  return serialize(BACKUP_FORMAT, {
    ...(motion ? { motion_bytes: bytesToBase64(encodeMotion(motion)) } : {}),
    config: {
      pollrate_hz: configInfo.pollrate_hz,
      boot_profile: configInfo.boot_profile,
      feature_flags: configInfo.feature_flags,
    },
    profiles: profiles.map((profile) => exportProfile(profile).payload),
    calibration_version: calibration.calibration_version,
    calibration_bytes: bytesToBase64(calibrationBytes),
  });
}

export function validateEnvelope(envelope) {
  if (!envelope || typeof envelope !== "object") throw new Error("File is not a ProShock document.");
  if (![PROFILE_FORMAT, BACKUP_FORMAT].includes(envelope.format)) throw new Error("Unknown file format.");
  if (envelope.export_version > EXPORT_VERSION) throw new Error("This file was created by a newer tool version.");
  const actual = crc32(new TextEncoder().encode(JSON.stringify(envelope.payload))).toString(16).padStart(8, "0");
  if (actual !== envelope.crc32) throw new Error("File checksum does not match.");
  return envelope;
}

export function importProfile(envelope, targetIndex, baselineRaw = null) {
  validateEnvelope(envelope);
  if (envelope.format !== PROFILE_FORMAT) throw new Error("Choose a Profile file, not a full device backup.");
  let source = base64ToBytes(envelope.payload.profile_bytes);
  source = migrateProfileBytes(source, envelope.payload.profile_version);
  if (!hasCurrentProfileLayout(source)) {
    throw new Error("Profile version requires an explicit migration.");
  }
  const imported = parseProfile(source, targetIndex);
  if (![...imported.stick_response, ...imported.trigger_response].every(validateResponse)) {
    throw new Error("Profile contains an invalid response curve.");
  }
  if (validateResolver(imported.resolver).length) {
    throw new Error("Profile contains an invalid Resolver configuration.");
  }
  if (!imported.stick_rc.every(validateStickRc)) {
    throw new Error("Profile contains invalid RC filter settings.");
  }
  if (
    imported.button_debounce_samples < BUTTON_DEBOUNCE_MIN_SAMPLES
    || imported.button_debounce_samples > BUTTON_DEBOUNCE_MAX_SAMPLES
  ) {
    throw new Error("Profile contains an invalid button debounce duration.");
  }
  if (baselineRaw) {
    const preserved = new Uint8Array(baselineRaw);
    const known = parseProfile(source, targetIndex);
    known.resolver.reserved = preserved.slice(244, 252);
    if (preserved.length === NAMED_PROFILE_SIZE && known.name === undefined) known.name = parseProfile(preserved).name;
    known.raw = preserved;
    writeProfileDraftToPayload(preserved, known, {
      allowReserved: true, targetVersion: baselineRaw[104],
    });
    return parseProfile(preserved, targetIndex);
  }
  return imported;
}

function importBackupProfile(payload, index) {
  let source = base64ToBytes(payload.profile_bytes);
  source = migrateProfileBytes(source, payload.profile_version);
  if (!hasCurrentProfileLayout(source)) {
    throw new Error(`Backup Profile ${index + 1} requires an explicit migration.`);
  }
  const profile = parseProfile(source, index);
  if (![...profile.stick_response, ...profile.trigger_response].every(validateResponse)) {
    throw new Error(`Backup Profile ${index + 1} contains an invalid response curve.`);
  }
  if (validateResolver(profile.resolver).length) {
    throw new Error(`Backup Profile ${index + 1} contains an invalid Resolver configuration.`);
  }
  if (!profile.stick_rc.every(validateStickRc)) {
    throw new Error(`Backup Profile ${index + 1} contains invalid RC filter settings.`);
  }
  if (
    profile.button_debounce_samples < BUTTON_DEBOUNCE_MIN_SAMPLES
    || profile.button_debounce_samples > BUTTON_DEBOUNCE_MAX_SAMPLES
  ) {
    throw new Error(`Backup Profile ${index + 1} contains an invalid button debounce duration.`);
  }
  return profile;
}

export function validateBackup(envelope) {
  validateEnvelope(envelope);
  if (envelope.format !== BACKUP_FORMAT) throw new Error("Choose a full device backup.");
  if (!Array.isArray(envelope.payload.profiles) || envelope.payload.profiles.length !== 4) {
    throw new Error("Backup must contain four Profiles.");
  }
  const calibration = base64ToBytes(envelope.payload.calibration_bytes);
  if (calibration.byteLength !== ANALOG_CALIBRATION_SIZE) throw new Error("Calibration payload length is invalid.");
  const parsed = parseAnalogCalibration(calibration);
  if ((envelope.payload.calibration_version != null && envelope.payload.calibration_version !== parsed.calibration_version)
      || !validateCalibration(parsed).pass) {
    throw new Error("Backup calibration version, directions or endpoints are invalid.");
  }
  let motion = null;
  if (envelope.payload.motion_bytes != null) {
    const bytes = base64ToBytes(envelope.payload.motion_bytes);
    if (bytes.length !== 16) throw new Error("Unexpected motion config size.");
    const packet = new Uint8Array(40); packet.set(bytes);
    motion = parseMotion(packet).config;
  }
  return {
    motion,
    envelope,
    profiles: envelope.payload.profiles.map(importBackupProfile),
    calibration,
  };
}
