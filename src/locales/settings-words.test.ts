import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { expect, it } from "vitest";

import en from "./en.json";

const SRC = resolve("src");
const SETTINGS_DIRS = [
  "src/components/settings",
  "src/components/devices",
  "src/components/keys",
  "src/components/usage",
  "src/components/bot-settings",
];
const ENTRY_FILES = [
  "src/components/settings/SettingsWindow.tsx",
  "src/components/SettingsModal.tsx",
  "src/components/BotSettingsDialog.tsx",
  "src/components/bot-panel/SettingsPage.tsx",
  "src/components/SettingsPrimitives.tsx",
  "src/components/NotificationSettingsRows.tsx",
  "src/components/AppSettingsRows.tsx",
  "src/components/OpenAtLoginRow.tsx",
  "src/components/SidebarProfileMenu.tsx",
  "src/components/PlaceLookCard.tsx",
  "src/components/DefaultBotControls.tsx",
  "src/components/PhoneDevicesSection.tsx",
];

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\(["']([^"']+)["']\)/g;
const LITERAL_RE = /["']([A-Za-z][A-Za-z0-9_.-]{2,})["']/g;
const DYNAMIC_PREFIX_RE = /`([A-Za-z][A-Za-z0-9_.-]*\.)\$\{/g;
const PLACEHOLDER_RE = /\{(\w+)\}/g;

function resolveImport(fromFile: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(fromFile), spec);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function files(): string[] {
  const seen = new Set<string>();
  const queue: string[] = [];
  const add = (filePath: string) => {
    const abs = resolve(filePath);
    if (!seen.has(abs) && existsSync(abs) && statSync(abs).isFile() && /\.(?:ts|tsx)$/.test(abs) && !abs.endsWith(".test.ts")) {
      seen.add(abs);
      queue.push(abs);
    }
  };
  for (const dir of SETTINGS_DIRS) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { recursive: true }) as string[]) add(join(dir, entry));
  }
  for (const file of ENTRY_FILES) add(file);

  while (queue.length > 0) {
    const current = queue.pop()!;
    const text = readFileSync(current, "utf8");
    for (const match of text.matchAll(IMPORT_RE)) {
      const spec = match[1] ?? match[2];
      if (!spec) continue;
      const target = resolveImport(current, spec);
      if (target && target.startsWith(SRC) && !target.endsWith(".json")) add(target);
    }
  }
  return [...seen].sort();
}

function usedKeys(): string[] {
  const keys = new Set<string>();
  const allEnglishKeys = Object.keys(en);
  for (const file of files()) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(LITERAL_RE)) {
      const key = match[1];
      if (key && Object.hasOwn(en, key)) keys.add(key);
    }
    for (const match of text.matchAll(DYNAMIC_PREFIX_RE)) {
      const prefix = match[1];
      if (!prefix) continue;
      for (const key of allEnglishKeys) if (key.startsWith(prefix)) keys.add(key);
    }
  }
  return [...keys].sort();
}

const LOCALES = (readdirSync("src/locales") as string[]).filter((file) => file.endsWith(".json") && file !== "en.json" && file !== "source-hashes.json");

it("finds the keys Settings renders", () => {
  expect(usedKeys().length).toBeGreaterThan(200);
});

it.each(LOCALES)("%s has every key Settings, Bot settings, and their subviews render", (file) => {
  const pack = JSON.parse(readFileSync(join("src/locales", file), "utf8")) as Record<string, string>;
  expect(usedKeys().filter((key) => !Object.hasOwn(pack, key))).toEqual([]);
});

it.each(LOCALES)("%s keeps matching placeholders for every Settings key", (file) => {
  const pack = JSON.parse(readFileSync(join("src/locales", file), "utf8")) as Record<string, string>;
  const english = en as Record<string, string>;
  const mismatches = usedKeys().filter((key) => {
    const expected = [...new Set([...(english[key]?.matchAll(PLACEHOLDER_RE) ?? [])].map((m) => m[1]))].sort();
    const actual = [...new Set([...(pack[key]?.matchAll(PLACEHOLDER_RE) ?? [])].map((m) => m[1]))].sort();
    return expected.join(",") !== actual.join(",");
  });
  expect(mismatches).toEqual([]);
});
