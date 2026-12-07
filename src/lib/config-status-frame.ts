import type { ConfigStatus } from "@/state/config-status";

export type ConfigStatusFrame = Pick<
  ConfigStatus,
  "pausedByPerson" | "heldBots" | "anthropic" | "deepseek" | "qwenApi" | "treg" | "openaiCompat" | "box" | "vps" | "rooms" | "mcp" | "threads" | "automaticRecovery" | "cacheKeepWarm" | "decider" | "helpers" | "imageGen" | "savedKeys" | "profile" | "everyBotRules" | "language" | "features" | "onboarding" | "browserEngine" | "browserProfiles" | "budgets" | "billing" | "workspaceBanner" | "toolGroups"
>;

const PLACE_FIELDS = ["computerName", "newBots", "decisions", "safetyFloor", "routinesUnreadable"];

function placeFields(frame: object, held: ConfigStatus | null | undefined): Partial<ConfigStatus> {
  const carried = PLACE_FIELDS.some((field) => field in frame);
  const source = (carried ? frame : held ?? {}) as Record<string, unknown>;
  return Object.fromEntries(PLACE_FIELDS.flatMap((field) => source[field] === undefined ? [] : [[field, source[field]]]));
}

export function configStatusFromFrame(frame: ConfigStatusFrame, held?: ConfigStatus | null): ConfigStatus {
  return {
    ...placeFields(frame, held),
    anthropic: frame.anthropic,
    deepseek: frame.deepseek,
    qwenApi: frame.qwenApi,
    treg: frame.treg,
    openaiCompat: frame.openaiCompat,
    toolGroups: frame.toolGroups,
    box: frame.box,
    vps: frame.vps,
    rooms: frame.rooms,
    mcp: frame.mcp,
    threads: frame.threads,
    automaticRecovery: frame.automaticRecovery,
    cacheKeepWarm: frame.cacheKeepWarm,
    decider: frame.decider, helpers: frame.helpers,
    imageGen: frame.imageGen,
    savedKeys: frame.savedKeys,
    profile: frame.profile, everyBotRules: frame.everyBotRules,
    language: frame.language,
    features: frame.features,
    onboarding: frame.onboarding,
    browserEngine: frame.browserEngine,
    browserProfiles: frame.browserProfiles,
    budgets: frame.budgets,
    billing: frame.billing,
    ...(frame.pausedByPerson ? { pausedByPerson: frame.pausedByPerson } : {}),
    ...(frame.heldBots ? { heldBots: frame.heldBots } : {}),
    ...(frame.workspaceBanner ? { workspaceBanner: frame.workspaceBanner } : {}),
  };
}
