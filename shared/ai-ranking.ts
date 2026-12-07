export interface RankableAi {
  driverKind: string;
  access?: string;
  snapshot?: { freeFallback?: boolean };
}

export type AiTestState = "testing" | "passed" | "failed" | "untestable";
export const AI_TEST_REASONS = [
  "signed_out", "timeout", "empty", "credits", "usage_limit", "rate_limit", "overloaded", "server", "tool_schema", "tool_count",
  "image_content", "model_no_route", "refused", "other",
] as const;
export type AiTestReason = (typeof AI_TEST_REASONS)[number];

const TIERS: Readonly<Record<string, number>> = {
  claudeAgent: 0,
  codex: 1,
  antigravityAgent: 2,
  kimiAgent: 3,
  qwenAgent: 4,
};
const OTHER = 5;

export function freeFallback(_instance: RankableAi): boolean {
  return false;
}

function tier(instance: RankableAi): number {
  if (instance.access === "custom" || instance.access === "api") return OTHER;
  return TIERS[instance.driverKind] ?? OTHER;
}

export function rankAis<T extends RankableAi>(instances: readonly T[]): T[] {
  return instances.map((instance, index) => ({ instance, index, tier: tier(instance) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map(({ instance }) => instance);
}

interface SignInSnapshot {
  state: string;
  authenticated?: boolean;
  account?: { email?: string; organization?: string; method?: string };
  chatgptPlan?: boolean;
  freeFallback?: boolean;
}

export function aiSignInKey(snapshot: SignInSnapshot): string {
  return JSON.stringify([
    snapshot.state, snapshot.authenticated ?? null, snapshot.account?.email ?? null, snapshot.account?.organization ?? null,
    snapshot.account?.method ?? null, snapshot.chatgptPlan === true, snapshot.freeFallback === true,
  ]);
}
