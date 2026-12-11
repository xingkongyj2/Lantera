import { describe, expect, it } from "vitest";
import type { AppConfig } from "./config.ts";
import { settingsTurnFields } from "./turn-settings.ts";

describe("turn fields from Settings", () => {
  it("carries the MCP call timeout, in milliseconds", () => {
    expect(settingsTurnFields({} as AppConfig).mcpCallTimeoutMs).toBe(10 * 60_000);
    expect(settingsTurnFields({ mcp: { callTimeoutMinutes: 2 } } as AppConfig).mcpCallTimeoutMs).toBe(2 * 60_000);
  });

  it("carries the loop guard's corrective rounds only while the guard is on", () => {
    expect(settingsTurnFields({} as AppConfig).toolErrorCorrectiveRounds).toBe(0);
    const on = { loopGuard: { enabled: true, correctiveRounds: 3 } } as AppConfig;
    expect(settingsTurnFields(on).toolErrorCorrectiveRounds).toBe(3);
  });
});