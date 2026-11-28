// 1209:0001 is a shared pid.codes identity for private tests, not production.
// Include the previous test identity so existing diagnostic firmware can migrate.
export const CONFIG_FILTERS = [
  { vendorId: 0x054c, productId: 0x09cc },
  { vendorId: 0x1209, productId: 0x0001 },
  { vendorId: 0x045e, productId: 0x028e },
];

export const CONFIG_REPORT_ID = 0xf0;

export const IAP_FILTERS = [{
  vendorId: 0x054c,
  productId: 0x09cc,
  usagePage: 0xff01,
  usage: 0x01,
}];

export const COMMAND = {
  GET_CONFIG: 0x01,
  SET_CONFIG: 0x02,
  SAVE_CONFIG: 0x03,
  GET_STATUS: 0x04,
  GET_RAW_INPUT: 0x05,
  GET_CONFIG_INFO: 0x06,
  GET_PROFILE_CHUNK: 0x07,
  BEGIN_PROFILE_WRITE: 0x08,
  SET_PROFILE_CHUNK: 0x09,
  COMMIT_PROFILE_WRITE: 0x0a,
  SWITCH_PROFILE: 0x0b,
  SET_GLOBAL_CONFIG: 0x0c,
  GET_ANALOG_CALIBRATION_CHUNK: 0x0d,
  BEGIN_ANALOG_CALIBRATION_WRITE: 0x0e,
  SET_ANALOG_CALIBRATION_CHUNK: 0x0f,
  COMMIT_ANALOG_CALIBRATION_WRITE: 0x10,
  GET_ANALOG_SNAPSHOT: 0x11,
  GET_DIGITAL_INPUT: 0x12,
  SET_PROFILE_COLOR: 0x13,
  GET_BUILD_INFO: 0x14,
  GET_HARDWARE_INFO: 0x22,
  GET_EXTERNAL_ADC: 0x17,
  PROBE_EXTERNAL_ADC: 0x18,
  ENTER_IAP: 0x20,
  USB_BACKEND: 0x21,
};

export const ENTER_IAP_PAYLOAD = new Uint8Array([
  0x50, 0x53, 0x34, 0x49, 0x41, 0x50, 0x01, 0x00,
]);

export const STATUS_NAME = {
  0x00: "OK",
  0x01: "BUSY",
  0x02: "BAD_COMMAND",
  0x03: "BAD_LENGTH",
  0x04: "BAD_CONFIG",
  0x05: "SAVE_FAILED",
  0x06: "BAD_VERSION",
  0x07: "BAD_RANGE",
  0x08: "INCOMPLETE",
};

export const CONFIG_STATUS_NAME = {
  0: "OK",
  1: "FALLBACK_DEFAULT",
  2: "INVALID_SLOT",
  3: "FLASH_ERROR",
  4: "VERIFY_ERROR",
  5: "BAD_ARGUMENT",
};

export const AXES = ["LX", "LY", "RX", "RY"];
export const STICKS = ["Left stick", "Right stick"];
export const TRIGGERS = ["L2", "R2"];
export const CONFIG_PACKET_SIZE = 63;
export const CONFIG_HEADER_SIZE = 7;
export const IAP_PACKET_SIZE = 64;
export const PAYLOAD_SIZE = 56;
export const LEGACY_PROFILE_SIZE = 320;
export const PROFILE_SIZE = 384; // v7 wire layout
export const NAMED_PROFILE_SIZE = 448;
export const NAMED_PROFILE_VERSION = 8;

/** @brief Check UTF-8 byte capacity and reject controls and isolated surrogates. */
export function validProfileName(name) {
  return typeof name === "string" && !/[\p{Cc}\p{Cs}]/u.test(name)
    && new TextEncoder().encode(name).length <= 63;
}

/** @brief Decode a complete canonical 64-byte name field. */
export function decodeProfileName(field) {
  const length = field[0];
  if (field.length !== 64 || length > 63 || field.slice(length + 1).some(Boolean)) throw new Error("Invalid Profile name.");
  const name = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(field.subarray(1, 1 + length));
  if (!validProfileName(name)) throw new Error("Invalid Profile name.");
  return name;
}
export const PROFILE_CHUNK_DATA_SIZE = 48;
export const PROFILE_CHUNK_HEADER_SIZE = 8;
export const PROFILE_COUNT = 4;
export const ANALOG_CALIBRATION_SIZE = 116;
export const ANALOG_SNAPSHOT_SIZE = 52;
export const STATUS_SIZE = 16;
export const LEGACY_CONFIG_INFO_SIZE = 52;
export const CONFIG_INFO_SIZE = 56;
export const RAW_SIZE = 20;
export const DIGITAL_INPUT_SIZE = 8;
export const PROTOCOL_VERSION = 2;
export const SCHEMA_VERSION = 14;
export const FEATURE_RIBBON_HML = 0x00000001;
export const CAPABILITY_RIBBON_MODE = 0x01;
export const FEATURE_ADC_DEPTH_MASK = 0x06;
export const FEATURE_ADC_EXTERNAL = 0x08;
export const FEATURE_BOOT_XINPUT = 0x10;
export const CAPABILITY_BOOT_BACKEND = 0x04;
export const FEATURE_OLED = 0x40;
export const CAPABILITY_OLED = 0x10;
export const CAPABILITY_OLED_MODES = 0x20;
export const CAPABILITY_OLED_EYES = 0x40;
export const CAPABILITY_OLED_EYE_BEHAVIOR = 0x80;
export const FEATURE_OLED_AUTOMATIC = 0x1000;
/** @brief Toggle automatic eyes while retaining every other persisted setting. */
export function oledEyeBehaviorFlags(flags, automatic) {
  if (typeof automatic !== 'boolean') throw new Error('Invalid eye behavior.');
  return ((Number(flags) & ~FEATURE_OLED_AUTOMATIC) | (automatic ? FEATURE_OLED_AUTOMATIC : 0)) >>> 0;
}
export const OLED_CONTRAST_MIN_BUILD = 2026102403;
export const OLED_CONTRAST_DEFAULT = 255;
export const FEATURE_OLED_CONTRAST_MASK = 0x00ff0000;
export const FEATURE_OLED_CONTRAST_SET = 0x01000000;
/** @brief Decode legacy unset contrast as full brightness, including explicit zero. */
export function oledContrastFromFlags(flags) {
  return flags & FEATURE_OLED_CONTRAST_SET ? (flags >>> 16) & 255 : OLED_CONTRAST_DEFAULT;
}
/** @brief Preserve unknown bits and avoid dirtying an unchanged legacy configuration. */
export function oledContrastFlags(flags, contrast) {
  if (!Number.isInteger(contrast) || contrast < 0 || contrast > 255) throw new Error('Invalid OLED contrast.');
  if (contrast === oledContrastFromFlags(flags)) return flags >>> 0;
  return ((flags & ~FEATURE_OLED_CONTRAST_MASK) | FEATURE_OLED_CONTRAST_SET | (contrast << 16)) >>> 0;
}
export const FEATURE_OLED_CONTENT_MASK = 0x300;
export const FEATURE_OLED_YELLOW_MASK = 0xc00;
/** @brief Encode OLED settings while retaining every unrelated or future flag. */
export function oledSettingsFlags(flags, { enabled, content, yellow }) {
  if (!Number.isInteger(content) || content < 0 || content > 3
    || !Number.isInteger(yellow) || yellow < 0 || yellow > 2) throw new Error('Invalid OLED settings.');
  return ((Number(flags) & ~(FEATURE_OLED | FEATURE_OLED_CONTENT_MASK | FEATURE_OLED_YELLOW_MASK))
    | (enabled ? FEATURE_OLED : 0) | (content << 8) | (yellow << 10)) >>> 0;
}
export const CAPABILITY_ADC_DEPTH = 0x02;
export const ADC_DEPTH_CODES = Object.freeze([12, 8, 10, 14]);
export const ADC_DEPTH_OPTIONS = Object.freeze([8, 10, 12, 14, 16, 18]);

/** Encode an internal ADC depth while preserving all other device flags. */
export function adcDepthFlags(flags, bits) {
  const code = ADC_DEPTH_CODES.indexOf(bits);
  if (code < 0) throw new Error('Unsupported internal ADC depth.');
  return ((Number(flags) & ~FEATURE_ADC_DEPTH_MASK) | (code << 1)) >>> 0;
}
export const LEGACY_PROFILE_VERSION = 5;
export const PREVIOUS_PROFILE_VERSION = 6;
export const PROFILE_VERSION = 7;
export const ANALOG_CALIBRATION_VERSION = 2;
export const CURVE_POINT_COUNT = 9;
export const CURVE_TYPE_PIECEWISE_LINEAR = 1;
export const ROUNDNESS_SECTOR_COUNT = 16;
export const Q15_ONE = 32767;
export const ROUNDNESS_Q15_ONE = 32768;
export const ADC_MAX = 4095;
export const STICK_RC_FLAG_SMOOTHING = 0x01;
export const STICK_RC_FLAG_BOOST = 0x02;
export const STICK_RC_ALPHA_MAX_Q15 = 32767;
export const STICK_RC_GAIN_MAX_Q8_8 = 512;
export const BUTTON_DEBOUNCE_MIN_SAMPLES = 1;
export const BUTTON_DEBOUNCE_MAX_SAMPLES = 32;
export const BUTTON_DEBOUNCE_DEFAULT_SAMPLES = 8;
export const BUTTON_DEBOUNCE_SAMPLE_MS = 0.125;

const RESPONSE_SIZE = 24;
const STICK_RESPONSE_OFFSET = 8;
const TRIGGER_RESPONSE_OFFSET = 56;
const PROFILE_POLL_RATE_OFFSET = 252;
const STICK_SHAPE_OFFSET = 256;
const STICK_RC_OFFSET = 320;
const STICK_RC_SIZE = 32;

import {
  createDefaultResolver,
  resolverForVersion,
  hasGyroToggle,
  parseResolver,
  writeResolver,
} from "./resolver-schema.js";
import {
  LEGACY_CALIBRATION_AXIS_INVERT,
  calibrationAxisInvertFromMask,
} from "./calibration-polarity.js";

export function encodePacket(command, payload = new Uint8Array(), transactionId = 0) {
  if (payload.byteLength > PAYLOAD_SIZE) {
    throw new Error(`Payload too large: ${payload.byteLength}`);
  }
  if (!Number.isInteger(transactionId) || transactionId < 0 || transactionId > 0xffff) {
    throw new Error(`Invalid transaction ID: ${transactionId}`);
  }
  const packet = new Uint8Array(CONFIG_PACKET_SIZE);
  const view = new DataView(packet.buffer);
  packet[0] = PROTOCOL_VERSION;
  packet[1] = command;
  packet[4] = payload.byteLength;
  view.setUint16(5, transactionId, true);
  packet.set(payload, CONFIG_HEADER_SIZE);
  return packet;
}

export function decodePacket(bytes) {
  if (bytes.byteLength !== CONFIG_PACKET_SIZE) {
    throw new Error(`Unexpected packet size: ${bytes.byteLength}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const payloadLength = view.getUint8(4);
  if (payloadLength > PAYLOAD_SIZE) {
    throw new Error(`Unexpected payload length: ${payloadLength}`);
  }
  return {
    protocolVersion: bytes[0],
    command: bytes[1],
    status: bytes[2],
    flags: bytes[3],
    payloadLength,
    transactionId: view.getUint16(5, true),
    payload: bytes.slice(CONFIG_HEADER_SIZE, CONFIG_HEADER_SIZE + payloadLength),
  };
}

function parseResponse(view, offset) {
  return {
    inner_deadzone_q15: view.getUint16(offset, true),
    outer_deadzone_q15: view.getUint16(offset + 2, true),
    curve: {
      type: view.getUint8(offset + 4),
      flags: view.getUint8(offset + 5),
      output_q15: Array.from(
        { length: CURVE_POINT_COUNT },
        (_, index) => view.getUint16(offset + 6 + index * 2, true),
      ),
    },
  };
}

function writeResponse(view, offset, response) {
  view.setUint16(offset, response.inner_deadzone_q15, true);
  view.setUint16(offset + 2, response.outer_deadzone_q15, true);
  view.setUint8(offset + 4, response.curve.type);
  view.setUint8(offset + 5, response.curve.flags);
  response.curve.output_q15.forEach((value, index) => {
    view.setUint16(offset + 6 + index * 2, value, true);
  });
}

export function createLinearResponse() {
  return {
    inner_deadzone_q15: 0,
    outer_deadzone_q15: 0,
    curve: {
      type: CURVE_TYPE_PIECEWISE_LINEAR,
      flags: 0,
      output_q15: Array.from(
        { length: CURVE_POINT_COUNT },
        (_, index) => index === 8 ? Q15_ONE : index * 4096,
      ),
    },
  };
}

export function createDefaultStickRc() {
  return {
    flags: 0,
    smoothing_alpha_q15: 5825,
    boost_fast_alpha_q15: 10532,
    boost_slow_alpha_q15: 1995,
    boost_gain_q8_8: 64,
    anti_deadzone_enabled: 0,
    anti_deadzone_gain_tenths: 20,
  };
}

export function normalizeButtonDebounceSamples(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return BUTTON_DEBOUNCE_DEFAULT_SAMPLES;
  return Math.max(
    BUTTON_DEBOUNCE_MIN_SAMPLES,
    Math.min(BUTTON_DEBOUNCE_MAX_SAMPLES, Math.round(numeric)),
  );
}

function parseStickRc(view, offset) {
  return {
    flags: view.getUint8(offset),
    smoothing_alpha_q15: view.getUint16(offset + 2, true),
    boost_fast_alpha_q15: view.getUint16(offset + 4, true),
    boost_slow_alpha_q15: view.getUint16(offset + 6, true),
    boost_gain_q8_8: view.getUint16(offset + 8, true),
    anti_deadzone_enabled: view.getUint8(offset + 10),
    anti_deadzone_gain_tenths: view.getUint8(offset + 11),
  };
}

function writeStickRc(payload, view, offset, rc) {
  const value = rc || createDefaultStickRc();
  view.setUint8(offset, Number(value.flags) & 0x03);
  view.setUint8(offset + 1, 0);
  view.setUint16(offset + 2, Number(value.smoothing_alpha_q15), true);
  view.setUint16(offset + 4, Number(value.boost_fast_alpha_q15), true);
  view.setUint16(offset + 6, Number(value.boost_slow_alpha_q15), true);
  view.setUint16(offset + 8, Number(value.boost_gain_q8_8), true);
  view.setUint8(offset + 10, value.anti_deadzone_enabled || 0);
  view.setUint8(offset + 11, value.anti_deadzone_gain_tenths || 0);
  // Preserve unknown reserved bytes when editing an existing profile.
}

export function parseProfile(payload, index = 0) {
  if (![PROFILE_SIZE, NAMED_PROFILE_SIZE].includes(payload.byteLength)) {
    throw new Error(`Unexpected profile payload size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const named = payload.byteLength === NAMED_PROFILE_SIZE;
  if (view.getUint16(0, true) !== (named ? NAMED_PROFILE_VERSION : PROFILE_VERSION)) throw new Error("Unsupported Profile version.");
  return {
    index,
    ...(named ? {name: decodeProfileName(payload.subarray(PROFILE_SIZE))} : {}),
    profile_version: view.getUint16(0, true),
    flags: view.getUint16(2, true),
    color_rgb: [payload[4], payload[5], payload[6]],
    button_debounce_samples: payload[7],
    pollrate_hz: view.getUint32(PROFILE_POLL_RATE_OFFSET, true),
    stick_response: Array.from(
      { length: 2 },
      (_, responseIndex) => parseResponse(
        view,
        STICK_RESPONSE_OFFSET + responseIndex * RESPONSE_SIZE,
      ),
    ),
    trigger_response: Array.from(
      { length: 2 },
      (_, responseIndex) => parseResponse(
        view,
        TRIGGER_RESPONSE_OFFSET + responseIndex * RESPONSE_SIZE,
      ),
    ),
    resolver: parseResolver(payload),
    stick_shape: STICKS.map((name, stickIndex) => ({
      name,
      scale_q15: Array.from(
        { length: ROUNDNESS_SECTOR_COUNT },
        (_, sector) => view.getUint16(
          STICK_SHAPE_OFFSET + stickIndex * 32 + sector * 2,
          true,
        ),
      ),
    })),
    stick_rc: STICKS.map((name, stickIndex) => ({
      name,
      ...parseStickRc(view, STICK_RC_OFFSET + stickIndex * STICK_RC_SIZE),
    })),
    raw: new Uint8Array(payload),
  };
}

export function writeProfileDraftToPayload(payload, draft, resolverOptions = {}) {
  if (resolverOptions.gyroToggleSupported === false && draft.resolver && hasGyroToggle(draft.resolver)) {
    throw new Error("Update firmware to use Toggle gyro output.");
  }
  if (![PROFILE_SIZE, NAMED_PROFILE_SIZE].includes(payload.byteLength)) {
    throw new Error(`Unexpected profile payload size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const named = payload.byteLength === NAMED_PROFILE_SIZE;
  if (named) {
    if (!validProfileName(draft.name)) throw new Error("Invalid Profile name.");
    const encoded = new TextEncoder().encode(draft.name);
    payload.fill(0, PROFILE_SIZE);
    payload[PROFILE_SIZE] = encoded.length;
    payload.set(encoded, PROFILE_SIZE + 1);
  }
  view.setUint16(0, named ? NAMED_PROFILE_VERSION : PROFILE_VERSION, true);
  view.setUint16(2, draft.flags || 0, true);
  payload.set(draft.color_rgb.map((value) => Math.max(0, Math.min(255, value))), 4);
  payload[7] = normalizeButtonDebounceSamples(
    draft.button_debounce_samples,
  );
  draft.stick_response.forEach((response, index) => {
    writeResponse(view, STICK_RESPONSE_OFFSET + index * RESPONSE_SIZE, response);
  });
  draft.trigger_response.forEach((response, index) => {
    writeResponse(view, TRIGGER_RESPONSE_OFFSET + index * RESPONSE_SIZE, response);
  });
  writeResolver(
    payload,
    resolverOptions.targetVersion == null
      ? (draft.resolver || createDefaultResolver())
      : resolverForVersion(draft.resolver || createDefaultResolver(), resolverOptions.targetVersion, resolverOptions),
    undefined,
    resolverOptions,
  );
  view.setUint32(PROFILE_POLL_RATE_OFFSET, Number(draft.pollrate_hz), true);
  STICKS.forEach((name, stickIndex) => {
    const values = draft.stick_shape?.[stickIndex]?.scale_q15
      || Array(ROUNDNESS_SECTOR_COUNT).fill(ROUNDNESS_Q15_ONE);
    values.forEach((value, sector) => {
      const numeric = Number(value);
      view.setUint16(
        STICK_SHAPE_OFFSET + stickIndex * 32 + sector * 2,
        Number.isFinite(numeric) ? Math.max(0, Math.min(0xffff, Math.round(numeric))) : ROUNDNESS_Q15_ONE,
        true,
      );
    });
    writeStickRc(
      payload,
      view,
      STICK_RC_OFFSET + stickIndex * STICK_RC_SIZE,
      draft.stick_rc?.[stickIndex],
    );
  });
}

export function migrateLegacyProfilePayload(
  payload,
  profileVersion = LEGACY_PROFILE_VERSION,
) {
  const embeddedVersion = payload.byteLength >= 2
    ? new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
      .getUint16(0, true)
    : -1;
  const isV5 = profileVersion === LEGACY_PROFILE_VERSION
    && embeddedVersion === LEGACY_PROFILE_VERSION
    && payload.byteLength === LEGACY_PROFILE_SIZE;
  const isV6 = profileVersion === PREVIOUS_PROFILE_VERSION
    && embeddedVersion === PREVIOUS_PROFILE_VERSION
    && payload.byteLength === PROFILE_SIZE;
  if (!isV5 && !isV6) {
    throw new Error("Profile version requires an explicit migration.");
  }
  const migrated = new Uint8Array(PROFILE_SIZE);
  migrated.set(payload);
  const view = new DataView(migrated.buffer);
  view.setUint16(0, PROFILE_VERSION, true);
  migrated[7] = BUTTON_DEBOUNCE_DEFAULT_SAMPLES;
  if (isV5) {
    STICKS.forEach((name, stickIndex) => {
      writeStickRc(
        migrated,
        view,
        STICK_RC_OFFSET + stickIndex * STICK_RC_SIZE,
        createDefaultStickRc(),
      );
    });
  }
  return migrated;
}

export function createDefaultAnalogCalibration() {
  return {
    calibration_version: ANALOG_CALIBRATION_VERSION,
    direction_mask: 0,
    flags: 0,
    axis: AXES.map((name) => ({
      name,
      raw_min: 5,
      raw_center: 2048,
      raw_max: 4085,
      reserved: 0,
    })),
    stick: STICKS.map((name) => ({
      name,
      radius_q15: Array(ROUNDNESS_SECTOR_COUNT).fill(ROUNDNESS_Q15_ONE),
    })),
    trigger: TRIGGERS.map((name) => ({
      name,
      raw_released: 5,
      raw_pressed: 4085,
    })),
    raw: new Uint8Array(ANALOG_CALIBRATION_SIZE),
  };
}

export function parseAnalogCalibration(payload) {
  if (payload.byteLength !== ANALOG_CALIBRATION_SIZE) {
    throw new Error(`Unexpected analog calibration size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return {
    calibration_version: view.getUint16(0, true),
    direction_mask: view.getUint16(0, true) >= 2 ? payload[108] : 0,
    flags: view.getUint16(2, true),
    axis: AXES.map((name, index) => {
      const offset = 4 + index * 8;
      return {
        name,
        raw_min: view.getUint16(offset, true),
        raw_center: view.getUint16(offset + 2, true),
        raw_max: view.getUint16(offset + 4, true),
        reserved: view.getUint16(offset + 6, true),
      };
    }),
    stick: STICKS.map((name, index) => {
      const offset = 36 + index * 32;
      return {
        name,
        radius_q15: Array.from(
          { length: ROUNDNESS_SECTOR_COUNT },
          (_, sector) => view.getUint16(offset + sector * 2, true),
        ),
      };
    }),
    trigger: TRIGGERS.map((name, index) => {
      const offset = 100 + index * 4;
      return {
        name,
        raw_released: view.getUint16(offset, true),
        raw_pressed: view.getUint16(offset + 2, true),
      };
    }),
    raw: new Uint8Array(payload),
  };
}

export function writeAnalogCalibrationToPayload(payload, calibration) {
  if (payload.byteLength !== ANALOG_CALIBRATION_SIZE) {
    throw new Error(`Unexpected analog calibration size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  view.setUint16(0, calibration.calibration_version, true);
  if (calibration.calibration_version >= 2) payload[108] = calibration.direction_mask;
  view.setUint16(2, calibration.flags || 0, true);
  calibration.axis.forEach((axis, index) => {
    const offset = 4 + index * 8;
    view.setUint16(offset, axis.raw_min, true);
    view.setUint16(offset + 2, axis.raw_center, true);
    view.setUint16(offset + 4, axis.raw_max, true);
    view.setUint16(offset + 6, axis.reserved || 0, true);
  });
  calibration.stick.forEach((stick, index) => {
    const offset = 36 + index * 32;
    stick.radius_q15.forEach((radius, sector) => {
      view.setUint16(offset + sector * 2, radius, true);
    });
  });
  calibration.trigger.forEach((trigger, index) => {
    const offset = 100 + index * 4;
    view.setUint16(offset, trigger.raw_released, true);
    view.setUint16(offset + 2, trigger.raw_pressed, true);
  });
}

export function parseConfigInfo(payload) {
  if (
    payload.byteLength !== LEGACY_CONFIG_INFO_SIZE
    && payload.byteLength !== CONFIG_INFO_SIZE
  ) {
    throw new Error(`Unexpected config info size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const axisInvert = payload.byteLength >= CONFIG_INFO_SIZE
    ? calibrationAxisInvertFromMask(payload[52])
    : [...LEGACY_CALIBRATION_AXIS_INVERT];
  return {
    schema_version: view.getUint16(0, true),
    profile_size: view.getUint16(2, true),
    profile_count: payload[4],
    active_profile: payload[5],
    boot_profile: payload[6],
    dirty: payload[7],
    save_requested: payload[8],
    save_active: payload[9],
    load_status: payload[10],
    save_status: payload[11],
    validation_status: payload[12],
    fallback_used: payload[13],
    active_slot: payload[14],
    migration_warning: payload[15],
    sequence: view.getUint32(16, true),
    pollrate_hz: view.getUint32(20, true),
    feature_flags: view.getUint32(24, true),
    boot_backend: (view.getUint32(24, true) & FEATURE_BOOT_XINPUT) ? 1 : 0,
    boot_backend_supported: payload.byteLength >= CONFIG_INFO_SIZE && (payload[55] & CAPABILITY_BOOT_BACKEND) !== 0,
    ribbon_mode: (view.getUint32(24, true) & FEATURE_RIBBON_HML) ? 1 : 0,
    oled_supported: payload.byteLength >= CONFIG_INFO_SIZE && (payload[55] & CAPABILITY_OLED) !== 0,
    oled_enabled: (view.getUint32(24, true) & FEATURE_OLED) !== 0,
    oled_modes_supported: payload.byteLength >= CONFIG_INFO_SIZE && (payload[55] & (CAPABILITY_OLED | CAPABILITY_OLED_MODES)) === (CAPABILITY_OLED | CAPABILITY_OLED_MODES),
    oled_eyes_supported: payload.byteLength >= CONFIG_INFO_SIZE && (payload[55] & (CAPABILITY_OLED | CAPABILITY_OLED_MODES | CAPABILITY_OLED_EYES)) === (CAPABILITY_OLED | CAPABILITY_OLED_MODES | CAPABILITY_OLED_EYES),
    oled_eye_behavior_supported: payload.byteLength >= CONFIG_INFO_SIZE && (payload[55] & 0xf0) === 0xf0,
    oled_automatic: (view.getUint32(24, true) & FEATURE_OLED_AUTOMATIC) !== 0,
    oled_contrast: oledContrastFromFlags(view.getUint32(24, true)),
    oled_content: (view.getUint32(24, true) >>> 8) & 3,
    oled_yellow: (view.getUint32(24, true) >>> 10) & 3,
    ribbon_mode_supported: payload.byteLength >= CONFIG_INFO_SIZE && (payload[55] & CAPABILITY_RIBBON_MODE) !== 0,
    adc_bits: ADC_DEPTH_CODES[(view.getUint32(24, true) >>> 1) & 3],
    adc_source: (view.getUint32(24, true) & FEATURE_ADC_EXTERNAL) ? 'external' : 'internal',
    adc_external_supported: payload.byteLength >= CONFIG_INFO_SIZE && (payload[55] & 0x08) !== 0,
    adc_depth_supported: payload.byteLength >= CONFIG_INFO_SIZE && (payload[55] & CAPABILITY_ADC_DEPTH) !== 0,
    axis_invert_mask: payload.byteLength >= CONFIG_INFO_SIZE ? payload[52] & 0x0f : null,
    axis_invert: axisInvert,
    analog_direction_mask: payload.byteLength >= CONFIG_INFO_SIZE && payload[54] >= 2 ? payload[53] : null,
    analog_calibration_version: payload.byteLength >= CONFIG_INFO_SIZE && payload[54] >= 2 ? payload[54] : 1,
    profiles: Array.from({ length: PROFILE_COUNT }, (_, index) => {
      const offset = 28 + index * 6;
      return {
        index,
        flags: view.getUint16(offset, true),
        color_rgb: [payload[offset + 2], payload[offset + 3], payload[offset + 4]],
      };
    }),
  };
}

/** Decode the firmware-owned, monotonically increasing u32 build version. */
export function parseFirmwareBuildVersion(payload) {
  if (payload.byteLength !== 4) throw new Error(`Unexpected build info size: ${payload.byteLength}`);
  const version = new DataView(payload.buffer, payload.byteOffset, 4).getUint32(0, true);
  if (version === 0) throw new Error("Firmware build version must be nonzero.");
  return version;
}

/** Treat old firmware without GET_BUILD_INFO as below every new feature threshold. */
export function firmwareBuildAtLeast(version, minimum) {
  return Number.isInteger(version) && Number.isInteger(minimum) && version >= minimum;
}

export function parseStatus(payload) {
  if (payload.byteLength !== STATUS_SIZE) {
    throw new Error(`Unexpected status payload size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return {
    load_status: payload[0],
    save_status: payload[1],
    validation_status: payload[2],
    fallback_used: payload[3],
    dirty: payload[4],
    save_requested: payload[5],
    save_active: payload[6],
    active_slot: payload[7],
    active_profile: payload[8],
    boot_profile: payload[9],
    profile_count: payload[10],
    migration_warning: payload[11],
    sequence: view.getUint32(12, true),
  };
}

export function parseRawInput(payload) {
  if (payload.byteLength !== RAW_SIZE) {
    throw new Error(`Unexpected raw payload size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return {
    sequence: view.getUint32(0, true),
    adc: Array.from({ length: 6 }, (_, index) => view.getUint16(4 + index * 2, true)),
    buttons: view.getUint16(16, true),
    dpad_hat: payload[18],
    adc_running: payload[19],
  };
}

export function digitalMaskFromRawInput(raw) {
  let mask = (raw?.buttons || 0) & 0x3fff;
  const hat = raw?.dpad_hat ?? 8;
  if ([0, 1, 7].includes(hat)) mask |= 1 << 14;
  if ([1, 2, 3].includes(hat)) mask |= 1 << 15;
  if ([3, 4, 5].includes(hat)) mask |= 1 << 16;
  if ([5, 6, 7].includes(hat)) mask |= 1 << 17;
  return mask >>> 0;
}

export function parseDigitalInput(payload) {
  if (payload.byteLength !== DIGITAL_INPUT_SIZE) {
    throw new Error(`Unexpected digital input payload size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return {
    sequence: view.getUint32(0, true),
    digital_mask: view.getUint32(4, true) & 0x03ffffff,
  };
}

export function parseAnalogSnapshot(payload) {
  if (payload.byteLength !== ANALOG_SNAPSHOT_SIZE) {
    throw new Error(`Unexpected analog snapshot size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return {
    sequence: view.getUint32(0, true),
    raw_adc: Array.from({ length: 6 }, (_, index) => view.getUint16(4 + index * 2, true)),
    calibrated_stick_q15: Array.from({ length: 4 }, (_, index) => view.getInt16(16 + index * 2, true)),
    calibrated_trigger_q15: Array.from({ length: 2 }, (_, index) => view.getUint16(24 + index * 2, true)),
    output_stick_q15: Array.from({ length: 4 }, (_, index) => view.getInt16(28 + index * 2, true)),
    output_trigger_q15: Array.from({ length: 2 }, (_, index) => view.getUint16(36 + index * 2, true)),
    hid: Array.from(payload.slice(40, 46)),
    adc_running: payload[46],
    validation_flags: payload[47],
    runtime_generation: view.getUint32(48, true),
  };
}

export function makeProfileChunkRequest(profileIndex, offset, length) {
  const payload = new Uint8Array(PROFILE_CHUNK_HEADER_SIZE);
  const view = new DataView(payload.buffer);
  payload[0] = profileIndex;
  view.setUint16(2, offset, true);
  view.setUint16(4, length, true);
  return payload;
}

export function makeProfileChunkWrite(profileIndex, offset, bytes) {
  const payload = new Uint8Array(PROFILE_CHUNK_HEADER_SIZE + bytes.byteLength);
  const view = new DataView(payload.buffer);
  payload[0] = profileIndex;
  view.setUint16(2, offset, true);
  view.setUint16(4, bytes.byteLength, true);
  payload.set(bytes, PROFILE_CHUNK_HEADER_SIZE);
  return payload;
}

export function parseProfileChunk(payload) {
  if (payload.byteLength < PROFILE_CHUNK_HEADER_SIZE) {
    throw new Error(`Unexpected chunk size: ${payload.byteLength}`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const length = view.getUint16(4, true);
  if (payload.byteLength !== PROFILE_CHUNK_HEADER_SIZE + length) {
    throw new Error(`Unexpected chunk data size: ${payload.byteLength}`);
  }
  return {
    profileIndex: payload[0],
    offset: view.getUint16(2, true),
    length,
    data: payload.slice(PROFILE_CHUNK_HEADER_SIZE),
  };
}

export function makeVersionPayload(version) {
  const payload = new Uint8Array(2);
  new DataView(payload.buffer).setUint16(0, version, true);
  return payload;
}

export function makeBeginProfilePayload(profileIndex, version = PROFILE_VERSION) {
  const payload = new Uint8Array(3);
  payload[0] = profileIndex;
  new DataView(payload.buffer).setUint16(1, version, true);
  return payload;
}

export function makeSwitchProfilePayload(profileIndex, setBoot = false) {
  return new Uint8Array([profileIndex, setBoot ? 1 : 0]);
}

export function makeProfileColorPayload(profileIndex, rgb) {
  return new Uint8Array([profileIndex, ...rgb]);
}

export function makeGlobalConfigPayload(pollrateHz, bootProfile, featureFlags = 0) {
  const payload = new Uint8Array(12);
  const view = new DataView(payload.buffer);
  view.setUint32(0, Number(pollrateHz), true);
  payload[4] = bootProfile;
  view.setUint32(8, Number(featureFlags), true);
  return payload;
}

/** @brief Decode boot hardware evidence; only BAD_COMMAND implies legacy ordinary A. */
export function parseHardwareInfoResponse(packet) {
  if (packet.status === 0x02) return {revision: 'A', reported: false, detection_status: null, high_samples: null};
  if (packet.status !== 0) throw new Error(`GET_HARDWARE_INFO failed: status ${packet.status}`);
  const p = packet.payload;
  if (p.byteLength !== 4 || p[0] !== 1 || p[1] > 2 || p[2] > 2
      || (p[1] === 1 && (p[2] !== 1 || p[3] !== 0))
      || (p[1] === 2 && (p[2] !== 1 || p[3] !== 255))
      || (p[1] === 0 && (p[2] === 1 || (p[2] === 0 && p[3] !== 0)
        || (p[2] === 2 && (p[3] === 0 || p[3] === 255))))) {
    throw new Error('Malformed hardware info');
  }
  return {revision: ['Unknown', 'A', 'B'][p[1]], reported: true, detection_status: p[2], high_samples: p[3]};
}

export const EXTERNAL_ADC_PRESETS = Object.freeze([
  { bits:14, code:1, rate:32000 }, { bits:16, code:2, rate:21333 },
  { bits:18, code:0, rate:16000 }, { bits:20, code:3, rate:8000 },
]);
/** @brief Preserve internal precision and unrelated settings when selecting an external rate. */
export function externalAdcFlags(flags, bits) {
  const preset = EXTERNAL_ADC_PRESETS.find(p => p.bits === bits);
  if (!preset) throw new Error('Unsupported external ADC preset.');
  return ((Number(flags) & ~0x06000000) | (preset.code << 25)) >>> 0;
}
/** @brief Gate the new flag layout separately from the obsolete feat/adc capability bits. */
export function externalAdcSupported(info, build) {
  return !!info?.adc_external_supported && Number(build) >= 2026112201;
}
/** @brief Decode external preset while preserving the independent internal depth. */
export function externalAdcBits(flags) { return [18, 14, 16, 20][(Number(flags) >>> 25) & 3]; }
export function parseExternalAdc(payload) {
  if (payload.byteLength !== 56 || payload[0] !== 1) throw new Error('Invalid external ADC diagnostics.');
  const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return { version: payload[0], state: payload[1], error: payload[2], requested: !!payload[3],
    bits: payload[4], mode: payload[5], response: v.getUint16(6, true),
    samples: v.getUint32(8,true), crcErrors: v.getUint32(12,true), timeouts: v.getUint32(16,true),
    statusErrors: v.getUint32(20,true), overruns: v.getUint32(24,true), ageUs: v.getUint32(28,true),
    raw: [32,36,40,44].map(offset => v.getInt32(offset,true)), rate: v.getUint32(48,true),
    presetBits: payload[55] || 18, step: payload[52], valid: !!payload[53] };
}
