import { describe, expect, it, vi } from "vitest";

import type { InstanceInfo, ModelSelection } from "@/state/store";
import { choiceIsSelected, modelChoices, withTypedModels } from "./model-choices";
import { offeredEffortLevels } from "../../shared/wire";

vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});

const antigravity = {
  instanceId: "google",
  driverKind: "antigravityAgent",
  displayName: "Google Gemini (Antigravity)",
  snapshot: { state: "available", version: "1.4.3" },
  models: { default: "gemini-3.8-flash", options: [{
    id: "gemini-3.8-flash", label: "Gemini 3.8 Flash",
    variants: [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }],
  }] },
} as InstanceInfo;

describe("Antigravity model choices", () => {
  it("presents each advertised thinking level as a selectable model row", () => {
    const choices = modelChoices(antigravity, antigravity.models.options);
    expect(choices.map((choice) => choice.label)).toEqual([
      "Gemini 3.8 Flash · Low", "Gemini 3.8 Flash · Medium", "Gemini 3.8 Flash · High",
    ]);
    expect(choiceIsSelected(choices[1]!, { instanceId: "google", model: "gemini-3.8-flash", variant: "medium" })).toBe(true);
  });
});

describe("typed model helpers", () => {
  it("passes instance lists through unchanged now that OpenCode typed-model entry is removed", () => {
    const selection: ModelSelection = { instanceId: "google", model: "gemini-3.8-flash" };
    expect(withTypedModels([antigravity], selection, "custom/model")).toEqual([antigravity]);
  });
});

describe("offeredEffortLevels", () => {
  it("falls back cleanly when a partial instance omits models or options", () => {
    expect(offeredEffortLevels({ capabilities: { effortLevels: ["low", "high"] } }, "gpt-5")).toEqual(["low", "high"]);
    expect(offeredEffortLevels({ models: {}, adapter: { capabilities: { effortLevels: ["medium"] } } }, "gpt-5")).toEqual(["medium"]);
    expect(offeredEffortLevels(undefined, "gpt-5")).toEqual([]);
  });
});
