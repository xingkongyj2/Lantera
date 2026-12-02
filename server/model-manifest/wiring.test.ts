import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { expect, it } from "vitest";

import { DATA_DIR } from "../config.ts";
import { BUNDLED_MODEL_MANIFEST } from "./bundled.ts";
import { modelManifestCachePath } from "./manifest.ts";

// The store is one per process and the drivers read it as they load, so its cache is seeded before they are imported.
const newer = new Date(Date.now() + 60_000).toISOString();
const path = modelManifestCachePath(DATA_DIR);
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, JSON.stringify({
  fetchedAtMs: Date.now(),
  manifest: {
    version: 1,
    updatedAt: newer,
    engines: {
      kimi: {
        default: "kimi-synthetic-1",
        models: [
          { id: "kimi-synthetic-2", name: "Kimi Synthetic 2", status: "current", contextWindow: 512_000 },
          { id: "kimi-synthetic-1", name: "Kimi Synthetic 1", status: "current" },
        ],
      },
      antigravity: {
        default: BUNDLED_MODEL_MANIFEST.engines.antigravity.default,
        models: BUNDLED_MODEL_MANIFEST.engines.antigravity.models,
      },
    },
    prices: { "kimi-synthetic-2": { inputPerMillion: 7, outputPerMillion: 9, asOf: "2026-11-10", source: "https://platform.moonshot.cn/x" } },
  },
}));

const [{ KimiAgentDriver }, { AntigravityDriver }, { listPriceFor }, { readStartupModelCache, writeStartupModelCache }] = await Promise.all([
  import("../drivers/acp/kimi.ts"),
  import("../drivers/antigravity.ts"),
  import("../model-prices.ts"),
  import("../startup-model-catalog.ts"),
]);

it("a list on disk reaches the picker and the price table", () => {
  const catalog = KimiAgentDriver.models;
  expect(catalog.options.map((option) => option.id)).toEqual(["kimi-synthetic-2", "kimi-synthetic-1"]);
  expect(catalog.options[0]).toMatchObject({ contextWindow: 512_000 });
  expect(catalog.default).toBe("kimi-synthetic-1");
  expect(listPriceFor("kimi-synthetic-2")).toMatchObject({ inputPerMillion: 7, outputPerMillion: 9 });
});

it("keeps the bundled list for Antigravity when unchanged", () => {
  const bundled = BUNDLED_MODEL_MANIFEST.engines.antigravity.models.map((model) => model.id);
  expect(AntigravityDriver.models.options.map((option) => option.id)).toEqual(bundled);
});

it("the startup list keeps a model's update mark", () => {
  const id = "manifest-wiring";
  writeStartupModelCache(id, { default: "a", options: [{ id: "a", label: "A", needsCliUpdate: "2.1.321" }] });
  expect(readStartupModelCache(id)?.options[0]?.needsCliUpdate).toBe("2.1.321");
});
