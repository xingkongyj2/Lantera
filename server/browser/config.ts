// `browserEngine` in config.json.
import { z } from "zod";

import { browserEgressConfigSchema, type BrowserEgressConfig } from "./egress/policy.ts";

const CDP_PORT = /^[0-9]{1,5}$/;
const CDP_URL = /^(https?|wss?):\/\/\S+$/i;

/** agent-browser's `--cdp` takes a bare port or an http(s)/ws(s) DevTools URL. */
export function isValidCdpTarget(value: unknown): value is string {
  if (typeof value !== "string" || value === "") return false;
  if (CDP_PORT.test(value)) {
    const port = Number(value);
    return port >= 1 && port <= 65535;
  }
  return CDP_URL.test(value);
}

export type BrowserEngineKind = "agent-browser" | "chrome";
export type BrowserControlMode = "built-in" | "external";
export type ExternalBrowserProfileMode = "dedicated" | "existing";

/** `attachCdpUrl`: a running Chrome that My Chrome profiles or external mode attach to. Config only, never env: the ambient environment must not redirect a bot's browser. */
export const browserEngineConfigSchema = z.object({
  attachCdpUrl: z.string().trim().max(2048).refine((value) => value === "" || isValidCdpTarget(value),
    { message: "browserEngine.attachCdpUrl must be a CDP port (1-65535) or an http(s)/ws(s) URL" }).optional(),
  /** "built-in" runs Lantera's own isolated browser; "external" attaches directly to the user's own browser via CDP. */
  mode: z.enum(["built-in", "external"]).optional(),
  /**
   * How "external" mode connects when `attachCdpUrl` is unset:
   * - "dedicated" (default): launches the user's installed Chrome/Edge/Brave with a persistent Lantera-only `--user-data-dir` and `--remote-debugging-port=0` (zero approval popups across restarts).
   * - "existing": attaches to the user's already-running default browser via `chrome://inspect/#remote-debugging` / port 9222.
   */
  externalProfile: z.enum(["dedicated", "existing"]).optional(),
  idleTimeoutMinutes: z.number().int().min(1).max(60).optional(), // an unused browser closes after this; 10 when unset, 3 on MausBot Cloud
  egress: browserEgressConfigSchema.optional(),
  /** "chrome" runs the bots' browsers on Lantera's own Chrome driver, an early test; agent-browser is the default. */
  engine: z.enum(["agent-browser", "chrome"]).optional(),
  /** "pane" shows the Chrome engine's browser on the desktop app as a real page the person uses directly, an early test; streamed when unset. */
  surface: z.enum(["stream", "pane"]).optional(),
  /** On a Linux server with Xvnc, the new engine's Chrome runs with its window on a private display that the browser panel
   * shows and a person drives as a remote desktop. Off by default. */
  cloudDisplay: z.boolean().optional(),
  /** The user agent the desktop pane presents: Electron's own ("native", the default) or without its Electron token ("cleaned"). */
  paneIdentity: z.enum(["native", "cleaned"]).optional(),
  /** Optional fast API model override for `agent_browser_delegate` isolated browser tasks. */
  worker: z.object({
    enabled: z.boolean().optional(),
    provider: z.enum(["auto", "qwenApi", "deepseek", "openaiCompat", "openrouter", "custom"]).optional(),
    model: z.string().trim().max(128).optional(),
  }).optional(),
});

export interface BrowserEngineConfig {
  attachCdpUrl?: string;
  mode?: BrowserControlMode;
  externalProfile?: ExternalBrowserProfileMode;
  idleTimeoutMinutes?: number;
  egress?: BrowserEgressConfig;
  engine?: BrowserEngineKind;
  surface?: "stream" | "pane";
  cloudDisplay?: boolean;
  paneIdentity?: "native" | "cleaned";
  worker?: {
    enabled?: boolean;
    provider?: "auto" | "qwenApi" | "deepseek" | "openaiCompat" | "openrouter" | "custom";
    model?: string;
  };
}

export function browserControlMode(cfg: { browserEngine?: BrowserEngineConfig }): BrowserControlMode {
  return cfg.browserEngine?.mode === "external" ? "external" : "built-in";
}

export function externalBrowserProfileMode(cfg: { browserEngine?: BrowserEngineConfig }): ExternalBrowserProfileMode {
  return cfg.browserEngine?.externalProfile === "existing" ? "existing" : "dedicated";
}

export function browserEngineKind(
  cfg: { browserEngine?: BrowserEngineConfig },
  options: { desktopPane?: boolean } = {},
): BrowserEngineKind {
  if (cfg.browserEngine?.engine === "chrome") return "chrome";
  if (cfg.browserEngine?.engine === "agent-browser") return "agent-browser";
  if (options.desktopPane) return "chrome";
  return "agent-browser";
}

/**
 * The desktop pane needs the Chrome engine too: it is that engine's browser, shown natively.
 * When Chrome is selected on the desktop app (`desktopPane: true`), native WebContentsView panes
 * are active by default unless `surface: "stream"` is explicitly set or external browser mode is active.
 */
export function browserPaneWanted(
  cfg: { browserEngine?: BrowserEngineConfig },
  options: { desktopPane?: boolean } = {},
): boolean {
  if (browserControlMode(cfg) === "external") return false;
  if (browserEngineKind(cfg, options) !== "chrome") return false;
  if (options.desktopPane) return cfg.browserEngine?.surface !== "stream";
  return cfg.browserEngine?.surface === "pane";
}

/** The bots' browsers should run on a display a person sees: asked for in config, on the new engine, on a server. */
export function cloudDisplayWanted(cfg: { browserEngine?: BrowserEngineConfig }, host: "desktop" | "server" | "container", platform: NodeJS.Platform = process.platform): boolean {
  return browserControlMode(cfg) !== "external" && cfg.browserEngine?.cloudDisplay === true && browserEngineKind(cfg) === "chrome" && host !== "desktop" && platform === "linux";
}
