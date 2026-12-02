import type { AnyProviderDriver } from "../contracts.ts";
import { AntigravityDriver } from "./antigravity.ts";
import { CodexDriver } from "./codex.ts";
import { KimiAgentDriver } from "./acp/kimi.ts";
import { QwenAgentDriver } from "./acp/qwen.ts";
import { OpenAICompatDriver } from "./openai-compat.ts";

export const BUILT_IN_DRIVERS: readonly AnyProviderDriver[] = [
  KimiAgentDriver,
  CodexDriver,
  QwenAgentDriver,
  AntigravityDriver,
  OpenAICompatDriver,
];
