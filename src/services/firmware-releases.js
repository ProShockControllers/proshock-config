import { APP_CAPACITY, MANIFEST_SIZE, formatVersion, parseVersion, verifyFirmwarePackage } from "../firmware-format.js";
import { FIRMWARE_SIGNING_KEY_ID, FIRMWARE_SIGNING_PUBLIC_KEY } from "../firmware-public-key.js";
import { COMMAND } from "../protocol.js";
import { validateIapCompatibility } from "./firmware-updater.js";

const base = import.meta.env?.BASE_URL ?? "/";
const validBuild = n => Number.isInteger(n) && n >= 2000010100 && n <= 2099123199;

/** @brief Legacy firmware predates board detection. Transport failures never imply A. */
export async function readUpdateHardware(client) {
  const { status, payload } = await client.sendCommand(COMMAND.GET_HARDWARE_INFO, new Uint8Array());
  if (status === 2 && payload.length === 0) return "A";
  if (status === 0 && payload.length === 4 && payload[0] === 1 && payload[2] === 1) {
    if (payload[1] === 1 && payload[3] === 0) return "A";
    if (payload[1] === 2 && payload[3] === 255) return "B";
  }
  throw new Error("Unknown controller hardware revision.");
}

/** @brief Parse newest-first official releases and restrict downloads to this Portal. */
export function parseReleases(catalog) {
  if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) throw new Error("Invalid release catalog.");
  const releases = {};
  for (const [hardware, entries] of Object.entries(catalog)) {
    if (!/^[A-Z]$/.test(hardware) || !Array.isArray(entries)) throw new Error("Invalid hardware list.");
    let lastBuild = Infinity;
    releases[hardware] = entries.map(({ build, version, url, changes }) => {
      if (!validBuild(build) || build >= lastBuild || formatVersion(parseVersion(version)) !== version) {
        throw new Error("Invalid release version or build order.");
      }
      if (url != null && (typeof url !== "string" || !/^\/firmware\/[A-Z]\/[\w.-]+\.ps4fw$/.test(url)
          || !url.startsWith(`/firmware/${hardware}/`))) throw new Error("Invalid firmware download path.");
      lastBuild = build;
      const release = { hardware, version, build, url: url ?? null };
      if (Array.isArray(changes) && changes.every(line => typeof line === "string")) release.changes = changes;
      return release;
    });
  }
  return releases;
}

/** @brief Keep the comparison local. No device identifiers are sent to the website. */
export function availableUpdate(releases, hardware, build) {
  const latest = releases[hardware]?.[0];
  return validBuild(build) && latest?.build > build ? latest : null;
}

/** @brief Fetch a same-origin site asset without following redirects or stale caches. */
async function siteAsset(path, signal) {
  const response = await fetch(base + path.slice(1), { cache: "no-store", mode: "same-origin", redirect: "error", signal });
  if (!response.ok) throw new Error(`Firmware request failed (HTTP ${response.status}).`);
  return response;
}

/** @brief Load version metadata independently of the WebHID command queue. */
export async function fetchReleases(signal) {
  const response = await siteAsset("/firmware/releases.json", signal);
  return parseReleases(await response.json());
}

/** @brief Both package sources must pass the same checks before Install becomes available. */
export async function prepareFirmware(bytes, info, release = null) {
  const verified = await verifyFirmwarePackage(bytes, FIRMWARE_SIGNING_PUBLIC_KEY);
  if (verified.manifest.keyId !== FIRMWARE_SIGNING_KEY_ID) {
    throw new Error("Firmware key ID does not match the Portal release key.");
  }
  validateIapCompatibility(info, verified.manifest);
  if (release && formatVersion(verified.manifest.versionCode) !== release.version) {
    throw new Error("Downloaded firmware does not match the listed version.");
  }
  return verified;
}

/** @brief Download a catalog entry into browser memory without issuing any device command. */
export async function downloadFirmware(release, info, signal) {
  const response = await siteAsset(release.url, signal);
  if (Number(response.headers.get("content-length")) > MANIFEST_SIZE + APP_CAPACITY) {
    throw new Error("Firmware package is too large.");
  }
  return prepareFirmware(new Uint8Array(await response.arrayBuffer()), info, release);
}
