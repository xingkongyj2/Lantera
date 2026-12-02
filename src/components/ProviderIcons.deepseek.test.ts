import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { InstanceInfo } from "@/state/store";

import { providerName } from "./EngineLibrary";
import { DeepSeekMark, PresetProviderMark, ProviderMark } from "./ProviderIcons";

describe("DeepSeek in the renderer", () => {
  it("names API as the driver family for openai-compat instances", () => {
    expect(providerName({ driverKind: "openai-compat" } as InstanceInfo)).toBe("API");
  });

  it("draws the DeepSeek whale for the deepseek mark and the deepseek preset alike", () => {
    const own = renderToStaticMarkup(createElement(DeepSeekMark, { size: 20 }));
    expect(own).toContain("<svg");
    expect(own).toContain('width="20"');
    expect(renderToStaticMarkup(createElement(ProviderMark, { driverKind: "deepseek", size: 20 }))).toBe(own);
    expect(renderToStaticMarkup(createElement(PresetProviderMark, { preset: "deepseek", size: 20 }))).toBe(own);
  });
});
