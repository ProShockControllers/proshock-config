import { COMMAND } from "../protocol.js";

/** @brief Query optional backend support without rejecting older DS4 firmware. */
export async function readUsbBackend(client) {
  const reply = await client.sendCommand(COMMAND.USB_BACKEND);
  if (reply.status === 2) return null;
  if (reply.status !== 0 || reply.payload.length !== 2
      || reply.payload[0] > 1 || reply.payload[1] !== reply.payload[0]) {
    throw new Error("Invalid USB mode response.");
  }
  return reply.payload[0];
}

/** @brief Require acknowledgment before closing a handle for USB re-enumeration. */
export async function selectUsbBackend(client, mode, remember = false) {
  if (mode !== 0 && mode !== 1) throw new Error("Invalid USB mode.");
  const reply = await client.sendCommand(COMMAND.USB_BACKEND, new Uint8Array(remember ? [mode, 1] : [mode]));
  if (reply.status !== 0 || reply.payload.length !== 2
      || reply.payload[0] > 1 || reply.payload[1] !== mode) {
    throw new Error("USB mode switch was not acknowledged.");
  }
}
