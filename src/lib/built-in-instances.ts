/** The server's default instances by id, with their driver kinds. */
export const BUILT_IN_INSTANCE_DRIVERS: Readonly<Record<string, string>> = {
  claude: "claudeAgent",
  kimi: "kimiAgent",
  codex: "codex",
  chatgpt: "codex",
  qwen: "qwenAgent",
  antigravity: "antigravityAgent",
  deepseek: "openai-compat",
  qwenApi: "openai-compat",
  openaiCompat: "openai-compat",
};
