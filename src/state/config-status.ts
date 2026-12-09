// What GET /api/config tells the app about the server and its settings (re-exported by store.tsx).
import type { EffortLevel } from "../../shared/wire";
import type { ImageComplexity, ImageProvider } from "../../shared/image-generation";
import type { ToolGroup } from "../../shared/tool-groups";
import type { OnboardingStatus } from "@/lib/onboarding";
import type { ModelSelection } from "./store";

export interface SavedKey { configured: boolean; last4?: string }

export type NestedKeyName = "jevApiKey" | "openrouterDeciderKey" | "workersAiToken" | "customDeciderKey" | "aliyunImageApiKey" | "openaiImageApiKey" | "customImageApiKey" | "geminiImageApiKey";

export interface ImageSlotStatus { provider: ImageProvider; model: string; configured: boolean }

export interface ApiProviderStatus extends SavedKey {
  url?: string;
  model?: string;
  provider?: string;
  enabled?: boolean;
  thinkingEnabled?: boolean;
  thinkingProtocol?: "auto" | "deepseek" | "qwen" | "none";
  structuredOutput?: "auto" | "json_schema" | "json_object" | "prompt";
}

/** GET /api/config — configured flags only; secrets are never echoed. */
export interface ConfigStatus {
  workspaceBanner?: import("@/lib/place-banner").BannerSummary | null;
  deepseek?: ApiProviderStatus;
  qwenApi?: ApiProviderStatus;
  toolGroups?: ToolGroup[];
  treg?: SavedKey;
  anthropic?: SavedKey & { everyClaudeBot?: boolean };
  openaiCompat?: ApiProviderStatus;
  budgets?: { monthlyUsd?: number; warnAtPercent?: number };
  billing?: { currency?: string; prices?: Record<string, { inputPerMillion: number; outputPerMillion: number; cachedInputPerMillion?: number }> };
  box: SavedKey & {
    provider?: import("../../shared/cloud-sandbox").CloudSandboxProvider;
    region?: string;
    domain?: string;
    template?: string;
  };
  vps: { configured: boolean; sshAlias: string; servers?: { name: string; sshAlias: string; memoryGb?: number; cpus?: number }[]; memoryGb?: number; cpus?: number };
  rooms: { turnTimeoutMinutes: number };
  mcp?: { callTimeoutMinutes: number };
  newBots?: { effort?: EffortLevel };
  pausedByPerson?: { bots: string[]; departments: string[]; all?: true };
  heldBots?: string[];
  routinesUnreadable?: true;
  threads?: { maxConcurrentPerBot: number; eventLogMaxBytes?: number; eventLogRetentionDays?: number };
  automaticRecovery?: { enabled: boolean; backup?: ModelSelection };
  cacheKeepWarm?: { enabled: boolean; windowMinutes: number };
  decider?: {
    provider: "jev" | "workersai" | "openrouter" | "custom" | "gemini";
    chosen?: "jev" | "openrouter";
    model?: string;
    api?: "chat" | "decisions" | "systemone";
    baseUrl?: string;
    customBaseUrl?: string;
    customModel?: string;
    customApi?: "systemone" | "decisions" | "chat";
    jevConfigured?: boolean;
    customConfigured?: boolean;
    configured: boolean;
    keySource?: "own" | "shared";
    sharedKey?: boolean;
    enabled: boolean;
    jobs: { roomRouting: boolean; browserSelect?: boolean };
  };
  helpers?: {
    own: { jev: boolean; custom?: boolean; workersAi: boolean; openrouter: boolean };
    sharedKey?: boolean;
    workersAiAccountId?: string;
    extraction: { provider?: "jev" | "workersai" | "openrouter"; ready: boolean };
  };
  savedKeys?: Partial<Record<NestedKeyName, SavedKey>>;
  imageGen?: {
    configured: boolean;
    provider?: ImageProvider;
    model?: string;
    primary?: ImageSlotStatus;
    fallback?: ImageSlotStatus | null;
    ready?: boolean;
    maxPerTurn?: number;
    complexity?: ImageComplexity;
    customUrl?: string;
    customModel?: string;
    aliyunUrl?: string;
    aliyunConfigured?: boolean;
    aliyunSharedFromQwen?: boolean;
    openaiConfigured?: boolean;
    xaiConfigured?: boolean;
    customKeyConfigured?: boolean;
    geminiConfigured?: boolean;
    openrouterConfigured?: boolean;
  };
  profile?: { name: string; email: string; aboutMe?: string; avatarUrl?: string };
  everyBotRules?: string;
  language?: string;
  computerName?: string;
  features?: { skillAuthoring: boolean; skillReview?: boolean; skillReviewSteps?: number; showToolCalls?: boolean; browser?: boolean; sharedComputers?: boolean; claudeUserMcp?: boolean; skillsLibrary?: boolean; shareLearnedSkills?: "off" | "ask" | "auto"; roomMemoryCapture?: boolean; savedSteps?: boolean; savedStepsHere?: boolean; usbPhoneTakeover?: boolean; skillBurger?: boolean; threadTabs?: boolean; roomFeed?: boolean; roomFeedSince?: number; suggestedReplies?: boolean };
  onboarding?: OnboardingStatus;
  browserEngine?: BrowserEngineSummary;
  browserProfiles?: BrowserProfile[];
}

export interface BrowserEngineSummary {
  kind: "engine" | "unavailable";
  reason?: string;
  installable?: boolean;
  version?: string;
  chrome?: string;
  noChrome?: true;
  installing?: boolean;
  installError?: string;
  myChrome?: boolean;
  myChromeOn?: { name: string; device: "PC" | "Mac" | "computer"; online: boolean };
  myChromeLendable?: true;
  engine?: "agent-browser" | "chrome";
  mode?: "built-in" | "external";
  externalProfile?: "dedicated" | "existing";
  attachCdpUrl?: string;
  pane?: true;
  desktopView?: true;
  cookieImport?: true;
  serverSites?: boolean;
  proxyConfigured?: boolean;
  proxySaved?: boolean;
  proxyEditable?: boolean;
  worker?: {
    enabled?: boolean;
    provider?: "auto" | "qwenApi" | "deepseek" | "openaiCompat" | "openrouter" | "custom";
    model?: string;
  };
}

export interface ExternalProfileImportMeta {
  sourceBrowser: string;
  importedAt: string;
  profiles: string[];
  copiedFiles: number;
  copiedBytes: number;
}

export interface ExternalProfileImportResult {
  ok: boolean;
  browser?: string;
  profiles: string[];
  copiedFiles: number;
  copiedBytes: number;
  skippedEntries: number;
  importedAt?: string;
  errorCode?: "source_not_found" | "source_running" | "target_running" | "copy_failed";
  error?: string;
}

export interface ExternalBrowserProbe {
  available: boolean;
  source?: "dedicated" | "cdp-url" | "port-9222" | "port-9229" | "devtools-active-port";
  browser?: string;
  endpoint?: string;
  needsApproval?: boolean;
  dedicatedProfile?: boolean;
  importedFrom?: ExternalProfileImportMeta;
  remoteDebuggingEnabled?: boolean;
  canAutoLaunch?: boolean;
  launchableBrowser?: string;
  reasonCode?: "configured_unreachable" | "remote_debugging_off" | "not_running" | "no_browser_found";
  installedBrowsers?: string[];
  checkedEndpoint?: string;
  detail?: string;
}

export interface BrowserProfile {
  id: string;
  name: string;
  browser?: "chrome";
  partitionId?: string;
}
