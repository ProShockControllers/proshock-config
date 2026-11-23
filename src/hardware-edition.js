/** @brief Enable Pro features only for an explicitly reported hardware B. */
export function isProHardware(info) {
  return info?.reported === true && info.revision === 'B';
}
