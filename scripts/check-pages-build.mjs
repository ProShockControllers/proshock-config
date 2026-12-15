import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseReleases } from "../src/services/firmware-releases.js";

const base = "/proshock-config/";
const html = readFileSync("dist/index.html", "utf8");

// Reject a redirect-only artifact and root-relative Vercel builds.
const assets = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(match => match[1]);
assert(assets.some(path => path.endsWith(".js")), "Missing Portal script");
assert(assets.some(path => path.endsWith(".css")), "Missing Portal styles");
for (const path of assets) {
  assert(path.startsWith(base), `Asset outside the Pages project: ${path}`);
  assert(readFileSync("dist/" + path.slice(base.length)).length, `Empty asset: ${path}`);
}

// Publish the exact catalog and signed packages exercised by npm test.
const catalog = readFileSync("dist/firmware/releases.json");
assert.deepEqual(catalog, readFileSync("public/firmware/releases.json"));
for (const { url } of Object.values(parseReleases(JSON.parse(catalog))).flat()) {
  if (url) assert.deepEqual(readFileSync("dist" + url), readFileSync("public" + url), url);
}
