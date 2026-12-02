import { afterEach, describe, expect, it } from "vitest";

import { engineDisplayName } from "./engine-name";
import { setLocale } from "./i18n";

afterEach(() => setLocale("en"));

describe("engineDisplayName", () => {
  it("translates only the server's own default names", () => {
    setLocale("zh");
    expect(engineDisplayName({ instanceId: "deepseek", displayName: "DeepSeek API" })).toBe("DeepSeek API");
    expect(engineDisplayName({ instanceId: "qwenApi", displayName: "Qwen API" })).toBe("千问 API");
    expect(engineDisplayName({ instanceId: "openaiCompat", displayName: "Custom API" })).toBe("自定义 API");
    expect(engineDisplayName({ instanceId: "deepseek", displayName: "Work key" })).toBe("Work key");
    expect(engineDisplayName({ instanceId: "codex", displayName: "Qwen API" })).toBe("Qwen API");
    setLocale("en");
    expect(engineDisplayName({ instanceId: "qwenApi", displayName: "Qwen API" })).toBe("Qwen API");
  });
});
