import type { BrowserEnginePort, EngineResult } from "../port.ts";
import { engineResultText, evalJson } from "../port.ts";
import { errorResult, textResult } from "../shape.ts";
import { extractExpression, settleAndProbeL0Expression, type ExtractedPayload } from "./probes.ts";

export interface ExtractInput {
  kind?: "auto" | "tables" | "lists" | "links" | "forms";
  urls?: string[];
  selector?: string;
  filter?: string;
  maxItems?: number;
  format?: "markdown" | "json";
  tab?: string;
}

const MAX_PARALLEL_URLS = 4;
const escapeCell = (value: unknown) => String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();

function toMarkdownTable(rows: Array<Record<string, unknown>>): string {
  if (!rows.length) return "(empty)";
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].slice(0, 12);
  if (!keys.length) return "(empty)";
  const header = `| ${keys.map(escapeCell).join(" | ")} |`;
  const sep = `| ${keys.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${keys.map((key) => escapeCell(row[key])).join(" | ")} |`);
  return [header, sep, ...body].join("\n");
}

function formatExtracted(payload: ExtractedPayload, format: "markdown" | "json"): string {
  const shown = payload.items.length;
  const head = `Extracted ${shown}${payload.total > shown ? ` of ${payload.total}` : ""} ${payload.kind} item(s) from ${payload.title ? `${JSON.stringify(payload.title)} at ` : ""}${payload.url}:`;
  if (!shown) {
    return `${head}\n(no matching items found; adjust selector/filter or inspect with agent_browser_snapshot)`;
  }
  if (format === "json") {
    const body = JSON.stringify(payload.items);
    const trimmed = body.length > 14_000 ? `${body.slice(0, 14_000)}… (truncated; pass a narrower filter or smaller maxItems)` : body;
    return `${head}\n${trimmed}`;
  }
  const records = payload.items.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item));
  const body = records.length === payload.items.length
    ? toMarkdownTable(records)
    : payload.items.map((item, idx) => `${idx + 1}. ${typeof item === "string" ? item : JSON.stringify(item)}`).join("\n");
  const trimmed = body.length > 14_000 ? `${body.slice(0, 14_000)}\n… (truncated; narrow with filter or maxItems)` : body;
  return `${head}\n${trimmed}`;
}

function parseActiveTabFromStatus(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as { tab?: unknown };
    return typeof parsed?.tab === "string" && /^t[1-9]\d{0,8}$/u.test(parsed.tab) ? parsed.tab : null;
  } catch {
    return null;
  }
}

function parseOpenedTabId(raw: string): string | null {
  const direct = /\bOpened\s+(t[1-9]\d{0,8})\b/i.exec(raw)?.[1] ?? /\b(t[1-9]\d{0,8})\b/.exec(raw)?.[1];
  if (direct) return direct;
  try {
    const parsed = JSON.parse(raw) as { tabId?: unknown; tab?: unknown; data?: { tabId?: unknown; tab?: unknown } };
    const rawId = parsed?.data?.tabId ?? parsed?.data?.tab ?? parsed?.tabId ?? parsed?.tab;
    if (typeof rawId === "number" && rawId >= 1) return `t${rawId}`;
    if (typeof rawId === "string" && /^\d+$/u.test(rawId)) return `t${rawId}`;
    if (typeof rawId === "string" && /^t[1-9]\d{0,8}$/u.test(rawId)) return rawId;
  } catch {
    // Non-JSON tab answer.
  }
  return null;
}

async function executeMultiUrlExtract(port: BrowserEnginePort, input: ExtractInput, urls: string[]): Promise<EngineResult> {
  const format = input.format ?? "markdown";
  const statusRes = await port.status();
  const originalTab = statusRes.isError ? null : parseActiveTabFromStatus(engineResultText(statusRes));
  const tempTabIds: string[] = [];
  let unnumberedTabsOpened = 0;
  const slots: Array<{ url: string; tabId: string | null; error?: string }> = [];

  try {
    for (const url of urls) {
      const opened = await port.tabs({ action: "new" });
      if (opened.isError) {
        slots.push({ url, tabId: null, error: engineResultText(opened) || "Failed to open temporary tab." });
        continue;
      }
      const tabId = parseOpenedTabId(engineResultText(opened));
      if (tabId) {
        tempTabIds.push(tabId);
        const nav = await port.navigate({ url, readiness: "none", tab: tabId });
        if (nav.isError) {
          slots.push({ url, tabId, error: engineResultText(nav) || `Failed to navigate to ${url}.` });
        } else {
          slots.push({ url, tabId });
        }
      } else {
        unnumberedTabsOpened++;
        const nav = await port.navigate({ url, readiness: "load" });
        slots.push(nav.isError ? { url, tabId: null, error: engineResultText(nav) } : { url, tabId: null });
      }
    }

    const expr = extractExpression({
      kind: input.kind ?? "auto",
      ...(input.selector ? { selector: input.selector } : {}),
      ...(input.filter ? { filter: input.filter } : {}),
      maxItems: input.maxItems ?? 20,
    });

    const results: Array<{ url: string; payload: ExtractedPayload | null; error?: string }> = [];
    for (const slot of slots) {
      if (slot.error) {
        results.push({ url: slot.url, payload: null, error: slot.error });
        continue;
      }
      const targetTab = slot.tabId ?? undefined;
      if (targetTab) {
        await port.wait({ load: "load", timeoutMs: 12_000, tab: targetTab }).catch(() => undefined);
      }
      await evalJson(port, settleAndProbeL0Expression(60, 500), targetTab).catch(() => null);
      const payload = await evalJson<ExtractedPayload>(port, expr, targetTab);
      results.push({
        url: slot.url,
        payload,
        ...(payload ? {} : { error: "Could not extract structured data from page." }),
      });
    }

    if (format === "json") {
      const jsonItems = results.map((entry) =>
        entry.payload
          ? { url: entry.payload.url, title: entry.payload.title, kind: entry.payload.kind, total: entry.payload.total, items: entry.payload.items }
          : { url: entry.url, error: entry.error ?? "Extraction failed", total: 0, items: [] },
      );
      return textResult(
        `Extracted structured data across ${urls.length} URL(s) in temporary tabs:\n${JSON.stringify(jsonItems).slice(0, 24_000)}`,
      );
    }

    const sections = results.map((entry, idx) => {
      const prefix = `### [${idx + 1}/${urls.length}] ${entry.payload?.title ? `${entry.payload.title} — ` : ""}${entry.payload?.url ?? entry.url}`;
      if (!entry.payload) return `${prefix}\nError: ${entry.error ?? "Extraction failed."}`;
      return `${prefix}\n${formatExtracted(entry.payload, "markdown")}`;
    });
    return textResult(
      `Extracted structured data across ${urls.length} URL(s) in temporary tabs:`,
      sections.join("\n\n"),
    );
  } finally {
    for (const tabId of tempTabIds) {
      await port.tabs({ action: "close", tab: tabId }).catch(() => undefined);
    }
    for (let i = 0; i < unnumberedTabsOpened; i++) {
      await port.tabs({ action: "close" }).catch(() => undefined);
    }
    if (originalTab && !tempTabIds.includes(originalTab)) {
      await port.tabs({ action: "switch", tab: originalTab }).catch(() => undefined);
    }
  }
}

/**
 * Extracts compact structured tables, repeating lists, links, or forms through any BrowserEnginePort.
 * When `urls` (1..4) is provided, opens temporary tabs with concurrent background loading, extracts from each,
 * and always closes all temporary tabs while restoring the original tab.
 */
export async function executeExtract(port: BrowserEnginePort, input: ExtractInput): Promise<EngineResult> {
  if (input.urls && input.urls.length > 0) {
    return executeMultiUrlExtract(port, input, input.urls.slice(0, MAX_PARALLEL_URLS));
  }
  const payload = await evalJson<ExtractedPayload>(
    port,
    extractExpression({
      kind: input.kind ?? "auto",
      ...(input.selector ? { selector: input.selector } : {}),
      ...(input.filter ? { filter: input.filter } : {}),
      maxItems: input.maxItems ?? 30,
    }),
    input.tab,
  );
  if (!payload) {
    return errorResult("Could not extract structured data from the current page. Ensure a page is open and ready, or try agent_browser_read.");
  }
  return textResult(formatExtracted(payload, input.format ?? "markdown"));
}
