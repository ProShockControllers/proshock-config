/** @brief Show the configured USB rate in the same units as the System slider. */
export function formatPollRate(hz) {
  if (!Number.isInteger(hz) || hz <= 0) return "—";
  return hz % 1000 === 0 ? `${hz / 1000} kHz` : `${hz} Hz`;
}
