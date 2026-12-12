import { ANTIGRAVITY_RELEASE_VERSION } from "./drivers/antigravity-release.ts";

export const LATEST = "latest";

export interface EngineVersionPin {
  /** The version Install gives and the updater moves to, or LATEST. */
  target: string;
  /** The oldest version this release's driver is known to work with; the target when no older one was checked. */
  minimum: string;
  /** The arguments that start the engine's ACP server: a new copy must answer `initialize` there before it replaces one. */
  acp?: readonly string[];
  formerNpm?: readonly string[];
}

export const ENGINE_VERSIONS: Readonly<Record<string, EngineVersionPin>> = {
  claudeAgent: { target: LATEST, minimum: "2.1.267" },
  codex: { target: "0.167.0", minimum: "0.146.0" },
  kimiAgent: { target: "2.5.2", minimum: "2.4.1", acp: ["acp"] },
  qwenAgent: { target: LATEST, minimum: "0.24.0", acp: ["--acp"] },
  antigravityAgent: { target: ANTIGRAVITY_RELEASE_VERSION, minimum: ANTIGRAVITY_RELEASE_VERSION },
};

/** The exact npm version Install asks for; undefined follows npm's `latest` tag. */
export function pinnedNpmVersion(driverKind: string): string | undefined {
  const target = ENGINE_VERSIONS[driverKind]?.target;
  return target && target !== LATEST ? target : undefined;
}
