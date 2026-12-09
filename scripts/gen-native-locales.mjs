// Pre-extracts the small subset of locale strings needed by Electron's main process (~35 KB)
// so app.asar does not need to ship or synchronously parse full UI locale packs (~1.2 MB).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const localesDir = join(root, "src", "locales");
const outFile = join(root, "electron", "native-locales.json");

const SHARED_KEYS = new Set([
  "place.local",
  "rail.thisComputer",
  "rail.thisMac",
  "rail.thisPc",
  "rail.remove",
  "computer.windows.start",
  "mcp.turnOn",
  "computer.badge.local",
  "room.aBot",
]);
const kept = (key) => key.startsWith("native.") || key.startsWith("teamMove.") || SHARED_KEYS.has(key);

const result = {};
for (const code of ["en", "zh"]) {
  const all = JSON.parse(readFileSync(join(localesDir, `${code}.json`), "utf8"));
  result[code] = Object.fromEntries(
    Object.entries(all).filter(([key, value]) => kept(key) && typeof value === "string"),
  );
}

writeFileSync(outFile, `${JSON.stringify(result)}\n`);
