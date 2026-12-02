import { describe, expect, it } from "vitest";

import {
  CREDENTIAL_TARGETS,
  CUSTOM_SECRET_TARGET,
  credentialConfigPatch,
  credentialIsConfigured,
  credentialResumeOutcome,
  credentialSaveRequest,
  desktopCredentialSlot,
  isPendingCredentialRequest,
  isPendingCustomSecretRequest,
  isCredentialTargetId,
  type ConfigCredentialTargetId,
  type CredentialConfig,
} from "../shared/credential-request.ts";

const MAPPINGS: Array<[ConfigCredentialTargetId, CredentialConfig]> = [
  ["boxToken", { box: { token: "secret" } }],
  ["openaiImageApiKey", { imageGen: { key: "secret" } }],
  ["deepseekApiKey", { deepseek: { key: "secret" } }],
  ["qwenApiKey", { qwenApi: { key: "secret" } }],
];

describe("credential request allowlist", () => {
  it("accepts only declared own ids", () => {
    expect(isCredentialTargetId("deepseekApiKey")).toBe(true);
    expect(isCredentialTargetId("qwenApiKey")).toBe(true);
    expect(isCredentialTargetId("jevApiKey")).toBe(false);
    expect(isCredentialTargetId("xaiApiKey")).toBe(false);
    expect(isCredentialTargetId(CUSTOM_SECRET_TARGET)).toBe(false);
    expect(isCredentialTargetId("__proto__")).toBe(false);
    expect(isCredentialTargetId({ toString: () => "deepseekApiKey" })).toBe(false);
  });

  it("maps each id to a fixed config location", () => {
    expect([...MAPPINGS.map(([id]) => id), "onePasswordToken"].sort()).toEqual(Object.keys(CREDENTIAL_TARGETS).sort());
    for (const [id, patch] of MAPPINGS) {
      expect(credentialConfigPatch(id, "secret")).toEqual(patch);
      expect(credentialSaveRequest(id, "secret")).toEqual({ path: "/api/config", method: "PUT", body: patch });
      expect(credentialIsConfigured(patch, id)).toBe(true);
      expect(credentialIsConfigured({}, id)).toBe(false);
    }
  });

  // The token goes to Logins, which checks it with 1Password before keeping it; it never lands in the settings file.
  it("saves a 1Password token through Logins and counts it once Logins holds it", () => {
    expect(credentialSaveRequest("onePasswordToken", "ops_fake")).toEqual({ path: "/api/logins/1password", method: "POST", body: { token: "ops_fake" } });
    expect(credentialIsConfigured({ onePassword: { connected: true } }, "onePasswordToken")).toBe(true);
    expect(credentialIsConfigured({}, "onePasswordToken")).toBe(false);
    expect(CREDENTIAL_TARGETS.onePasswordToken).toMatchObject({ placeholder: "ops_…", helpUrl: "https://developer.1password.com/docs/service-accounts/get-started/" });
  });

  it("checks configured state without exposing values", () => {
    expect(credentialIsConfigured({ deepseek: { key: "secret" } }, "deepseekApiKey")).toBe(true);
    expect(credentialIsConfigured({ deepseek: { key: "" } }, "deepseekApiKey")).toBe(false);
    expect(credentialIsConfigured({ qwenApi: { key: "secret" } }, "qwenApiKey")).toBe(true);
    expect(credentialIsConfigured({ qwenApi: { key: "" } }, "qwenApiKey")).toBe(false);
    expect(credentialIsConfigured({ imageGen: { key: "secret" } }, "openaiImageApiKey")).toBe(true);
    expect(credentialIsConfigured({ imageGen: { key: "" } }, "openaiImageApiKey")).toBe(false);
    expect(Object.keys(CREDENTIAL_TARGETS)).toHaveLength(5);
  });

  it("names the desktop slot a key is saved in, and none for the 1Password token", () => {
    expect(Object.keys(CREDENTIAL_TARGETS).filter((id) => !desktopCredentialSlot(id as never))).toEqual(["onePasswordToken"]);
    expect(desktopCredentialSlot("deepseekApiKey")).toBe("deepseekApiKey");
    expect(desktopCredentialSlot("qwenApiKey")).toBe("qwenApiKey");
  });

  it("supersedes a bot's own pending custom secret of the same name only", () => {
    const card = { kind: "secret", secret: { target: CUSTOM_SECRET_TARGET, label: "Stripe secret key" }, from: { botId: "atlas" } };
    expect(isPendingCustomSecretRequest(card, "stripe SECRET key", "atlas", true)).toBe(true);
    expect(isPendingCustomSecretRequest(card, "Stripe webhook secret", "atlas", true)).toBe(false);
    expect(isPendingCustomSecretRequest(card, "Stripe secret key", "pixel", true)).toBe(false);
    expect(isPendingCustomSecretRequest({ ...card, secret: { ...card.secret, provided: true } }, "Stripe secret key", "atlas", true)).toBe(false);
    expect(isPendingCustomSecretRequest({ ...card, secret: { ...card.secret, target: "deepseekApiKey" } }, "Stripe secret key", "atlas", true)).toBe(false);
  });

  it("describes the DeepSeek and Qwen targets cleanly", () => {
    expect(CREDENTIAL_TARGETS.deepseekApiKey.description).toBe("Runs DeepSeek models with your own key.");
    expect(CREDENTIAL_TARGETS.qwenApiKey.description).toBe("Runs Qwen (DashScope) models with your own key.");
  });

  it("supersedes open room cards only for the bot that requested them", () => {
    const card = {
      kind: "secret",
      secret: { target: "deepseekApiKey" },
      from: { botId: "atlas" },
    };
    expect(isPendingCredentialRequest(card, "deepseekApiKey", "atlas", true)).toBe(true);
    expect(isPendingCredentialRequest(card, "deepseekApiKey", "pixel", true)).toBe(false);
    expect(isPendingCredentialRequest(card, "deepseekApiKey", "pixel", false)).toBe(true);
    expect(isPendingCredentialRequest({ ...card, secret: { ...card.secret, provided: true } }, "deepseekApiKey", "atlas", true)).toBe(false);
    expect(isPendingCredentialRequest({ ...card, secret: { ...card.secret, dismissed: true } }, "deepseekApiKey", "atlas", true)).toBe(false);
    expect(isPendingCredentialRequest({ ...card, secret: { ...card.secret, superseded: true } }, "deepseekApiKey", "atlas", true)).toBe(false);
  });

  it("preserves the original save or decline outcome when retrying", () => {
    expect(credentialResumeOutcome({ provided: true })).toBe("provided");
    expect(credentialResumeOutcome({ dismissed: true })).toBe("dismissed");
    expect(credentialResumeOutcome({})).toBeNull();
    expect(credentialResumeOutcome({ provided: true, dismissed: true })).toBeNull();
  });
});
