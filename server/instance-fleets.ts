import {
  DEEPSEEK_DEFAULT_BASE_URL,
  DEEPSEEK_DEFAULT_MODEL,
  QWEN_DEFAULT_BASE_URL,
  QWEN_DEFAULT_MODEL,
} from "../shared/api-providers.ts";
import type { InstanceConfigMap } from "./contracts.ts";

export const CLAUDE_API_INSTANCE = "claudeApi";
export const DEEPSEEK_API_INSTANCE = "deepseek";
export const QWEN_API_INSTANCE = "qwenApi";
export const CUSTOM_API_INSTANCE = "openaiCompat";

export const API_KEY_FLEET: InstanceConfigMap = {
  [DEEPSEEK_API_INSTANCE]: {
    driver: "openai-compat",
    displayName: "DeepSeek",
    access: "api",
    icon: { kind: "preset", preset: "deepseek" },
    config: {
      preset: "deepseek",
      url: DEEPSEEK_DEFAULT_BASE_URL,
      model: DEEPSEEK_DEFAULT_MODEL,
      thinkingEnabled: true,
      thinkingProtocol: "deepseek",
      structuredOutput: "auto",
      apiKeyEnv: "OMB_DEEPSEEK_API_KEY",
    },
  },
  [QWEN_API_INSTANCE]: {
    driver: "openai-compat",
    displayName: "Qwen",
    access: "api",
    icon: { kind: "preset", preset: "qwen" },
    config: {
      preset: "qwen",
      url: QWEN_DEFAULT_BASE_URL,
      model: QWEN_DEFAULT_MODEL,
      thinkingEnabled: false,
      thinkingProtocol: "qwen",
      structuredOutput: "auto",
      apiKeyEnv: "OMB_QWEN_API_KEY",
    },
  },
  [CUSTOM_API_INSTANCE]: {
    driver: "openai-compat",
    displayName: "Custom",
    access: "api",
    icon: { kind: "preset", preset: "custom" },
    config: {
      preset: "custom",
      url: "",
      model: "",
      thinkingEnabled: false,
      thinkingProtocol: "auto",
      structuredOutput: "auto",
      apiKeyEnv: "OPENAI_COMPAT_API_KEY",
    },
  },
};

export const CHATGPT_PLAN_INSTANCE = "chatgpt";

export const SUBSCRIPTION_FLEET: InstanceConfigMap = {
  claude: { driver: "claudeAgent", displayName: "Claude", access: "subscription" },
  kimi: { driver: "kimiAgent", displayName: "Kimi", access: "subscription" },
  codex: { driver: "codex", displayName: "Codex", access: "subscription" },
  qwen: { driver: "qwenAgent", displayName: "Qwen", access: "subscription" },
  antigravity: { driver: "antigravityAgent", displayName: "Google Gemini", access: "subscription" },
  [CHATGPT_PLAN_INSTANCE]: {
    driver: "codex",
    displayName: "ChatGPT plan",
    access: "subscription",
    config: { authMode: "chatgpt-plan" },
  },
};

export const DEFAULT_FLEET: InstanceConfigMap = {
  ...SUBSCRIPTION_FLEET,
  ...API_KEY_FLEET,
};

export const PRODUCT_FLEET_ADDITIONS: InstanceConfigMap = {
  ...SUBSCRIPTION_FLEET,
  ...API_KEY_FLEET,
};
