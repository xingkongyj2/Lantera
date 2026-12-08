import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { writeFileAtomic } from "../../atomic.ts";

const MAX_HINTS_PER_HOST = 8;
const MAX_HOSTS = 200;
const MAX_HINT_CHARS = 120;

interface PlaybookFile {
  hosts: Record<string, string[]>;
}

function hostOf(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Lightweight per-domain interaction playbook cache.
 * Stores concise site-specific quirks (e.g. combobox requires dropdown click, lazy-loaded results)
 * rather than brittle DOM coordinates, and injects <= 240 chars into browser worker prompts.
 */
export class SitePlaybookStore {
  readonly #path: string | null;
  readonly #hosts = new Map<string, string[]>();

  constructor(dataDir?: string) {
    this.#path = dataDir ? join(dataDir, "browser", "site-playbooks.json") : null;
    this.#load();
  }

  #load(): void {
    if (!this.#path || !existsSync(this.#path)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.#path, "utf8")) as Partial<PlaybookFile>;
      if (!parsed?.hosts || typeof parsed.hosts !== "object") return;
      for (const [host, hints] of Object.entries(parsed.hosts)) {
        if (!Array.isArray(hints)) continue;
        const clean = hints
          .filter((h): h is string => typeof h === "string" && h.trim().length > 0)
          .map((h) => h.trim().slice(0, MAX_HINT_CHARS))
          .slice(0, MAX_HINTS_PER_HOST);
        if (clean.length) this.#hosts.set(host.toLowerCase(), clean);
      }
    } catch {
      // Corrupt or unreadable playbook file is ignored rather than breaking browser calls.
    }
  }

  #save(): void {
    if (!this.#path) return;
    try {
      mkdirSync(dirname(this.#path), { recursive: true });
      const payload: PlaybookFile = { hosts: Object.fromEntries(this.#hosts.entries()) };
      writeFileAtomic(this.#path, JSON.stringify(payload, null, 2));
    } catch {
      // Persistence failure never blocks browser execution.
    }
  }

  learn(url: string, rawHint: string): void {
    const host = hostOf(url);
    const hint = rawHint.replace(/\s+/g, " ").trim().slice(0, MAX_HINT_CHARS);
    if (!host || !hint) return;
    const list = this.#hosts.get(host) ?? [];
    if (list.some((item) => item.toLowerCase() === hint.toLowerCase())) return;
    list.push(hint);
    while (list.length > MAX_HINTS_PER_HOST) list.shift();
    this.#hosts.delete(host);
    this.#hosts.set(host, list);
    while (this.#hosts.size > MAX_HOSTS) {
      const oldest = this.#hosts.keys().next().value;
      if (oldest) this.#hosts.delete(oldest);
      else break;
    }
    this.#save();
  }

  hintsFor(url: string): string[] {
    const host = hostOf(url);
    return host ? [...(this.#hosts.get(host) ?? [])] : [];
  }

  formatPromptHint(url: string): string | null {
    const host = hostOf(url);
    if (!host) return null;
    const hints = this.#hosts.get(host);
    if (!hints?.length) return null;
    let joined = hints.join("; ");
    if (joined.length > 240) joined = `${joined.slice(0, 237)}...`;
    return `[Site Playbook (${host})]: ${joined}`;
  }
}
