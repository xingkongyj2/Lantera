import { createHash } from "node:crypto";

import type { L0PageState } from "./probes.ts";

export interface ElementSignature {
  role: string;
  name: string;
  rawText: string;
}

export interface SnapshotElement {
  ref: string;
  role: string;
  name: string;
  value: string;
  states: string[];
  rawLine: string;
  signature: ElementSignature;
}

export type SnapshotMode = "compact" | "interactive" | "diff" | "full";

const INTERACTIVE_ROLES = new Set([
  "button", "link", "textbox", "searchbox", "combobox", "listbox", "option",
  "checkbox", "radio", "switch", "menuitem", "menuitemcheckbox", "menuitemradio",
  "tab", "slider", "spinbutton", "treeitem", "gridcell", "row",
]);

/** Form & widget controls only (excludes `link`/banner ads so rotating promo carousels never mask state oscillation). */
const FORM_WIDGET_ROLES = new Set([
  "textbox", "searchbox", "combobox", "listbox", "option",
  "spinbutton", "checkbox", "radio", "switch", "button",
]);

const LANDMARK_ROLES = new Set([
  "dialog", "alertdialog", "alert", "heading", "navigation", "main", "form", "status", "table",
]);

const WRAPPER_LINE_RE = /^\s*-\s+(?:generic|none|presentation|group|section|div)\s*$/iu;
const REF_LINE_RE = /^(\s*-\s+)([a-zA-Z0-9_-]+)(?:\s+"([^"]*)")?(.*?)(?:\[ref=(e\d+)\]|@(e\d+))(.*)$/u;

/** Extracts the accessibility tree body from either Chrome CDP text or agent-browser's JSON envelope. */
export function extractSnapshotBody(rawText: string): { header: string; tree: string; footer: string } {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { data?: { snapshot?: unknown; url?: unknown; title?: unknown }; snapshot?: unknown };
      const snap = typeof parsed?.data?.snapshot === "string"
        ? parsed.data.snapshot
        : typeof parsed?.snapshot === "string"
          ? parsed.snapshot
          : null;
      if (snap !== null) {
        const url = typeof parsed?.data?.url === "string" ? parsed.data.url : "";
        const title = typeof parsed?.data?.title === "string" ? parsed.data.title : "";
        const header = url ? `Page: ${title ? `${JSON.stringify(title)} at ` : ""}${url}` : "";
        return { header, tree: snap, footer: "" };
      }
    } catch {
      // Plain text snapshot.
    }
  }
  const lines = rawText.split("\n");
  const firstTreeIdx = lines.findIndex((line) => /^\s*-\s+\S/u.test(line));
  if (firstTreeIdx < 0) return { header: rawText, tree: "", footer: "" };
  let lastTreeIdx = lines.length - 1;
  while (lastTreeIdx > firstTreeIdx && !/^\s*-\s+\S/u.test(lines[lastTreeIdx]!)) lastTreeIdx--;
  return {
    header: lines.slice(0, firstTreeIdx).join("\n").trim(),
    tree: lines.slice(firstTreeIdx, lastTreeIdx + 1).join("\n"),
    footer: lines.slice(lastTreeIdx + 1).join("\n").trim(),
  };
}

/** Parses element refs and semantic signatures from any engine's accessibility tree text. */
export function parseSnapshotElements(tree: string): SnapshotElement[] {
  const elements: SnapshotElement[] = [];
  for (const line of tree.split("\n")) {
    const match = REF_LINE_RE.exec(line);
    if (!match) continue;
    const role = (match[2] ?? "").toLowerCase();
    const name = (match[3] ?? "").trim();
    const middle = (match[4] ?? "").trim();
    const ref = match[5] ?? match[6] ?? "";
    const tail = (match[7] ?? "").trim();
    if (!ref) continue;
    const valueMatch = /:\s*(.+)$/.exec(tail) ?? /:\s*(.+)$/.exec(middle);
    const value = valueMatch ? valueMatch[1]!.trim() : "";
    const states = [...`${middle} ${tail}`.matchAll(/\[([a-zA-Z0-9_=:-]+)\]/g)]
      .map((m) => m[1]!)
      .filter((s) => !s.startsWith("ref="));
    elements.push({
      ref,
      role,
      name,
      value,
      states,
      rawLine: line.trim(),
      signature: {
        role,
        name,
        rawText: line.replace(/\[ref=e\d+\]|@e\d+/gu, "").replace(/\s+/g, " ").trim().slice(0, 160),
      },
    });
  }
  return elements;
}

const stripRefs = (line: string) => line.replace(/\[ref=e\d+\]|@e\d+/gu, "").replace(/\s+/g, " ").trim();

function patternKey(line: string): string {
  const indent = /^(\s*)/.exec(line)?.[1]?.length ?? 0;
  const role = /^\s*-\s+([a-zA-Z0-9_-]+)/.exec(line)?.[1]?.toLowerCase() ?? "other";
  return `${indent}:${role}`;
}

/**
 * Compresses accessibility tree noise without altering existing element refs:
 * - removes empty layout wrappers (`generic`, `none`, `presentation`)
 * - in `interactive` mode keeps only actionable elements + landmarks/headings/alerts
 * - in `compact` mode collapses long runs of repeating sibling rows (≥10) while keeping head & tail
 */
export function denoiseSnapshotTree(
  tree: string,
  options: { mode?: SnapshotMode; maxChars?: number } = {},
): { tree: string; collapsedLines: number } {
  const mode = options.mode ?? "compact";
  if (mode === "full" || !tree) return { tree, collapsedLines: 0 };

  const rawLines = tree.split("\n");
  const filtered: string[] = [];
  let collapsedLines = 0;

  for (const line of rawLines) {
    if (!line.trim()) continue;
    if (WRAPPER_LINE_RE.test(line)) {
      collapsedLines++;
      continue;
    }
    if (mode === "interactive") {
      const role = /^\s*-\s+([a-zA-Z0-9_-]+)/.exec(line)?.[1]?.toLowerCase() ?? "";
      const hasRef = /\[ref=e\d+\]|@e\d+/u.test(line);
      if (!hasRef && !INTERACTIVE_ROLES.has(role) && !LANDMARK_ROLES.has(role)) {
        collapsedLines++;
        continue;
      }
    }
    filtered.push(line);
  }

  // Collapse repetitive sibling runs (e.g. 50 identical table/list rows) when the tree is large.
  const out: string[] = [];
  const REPEAT_THRESHOLD = 10;
  const KEEP_HEAD = 6;
  const KEEP_TAIL = 2;
  let i = 0;
  while (i < filtered.length) {
    const key = patternKey(filtered[i]!);
    const role = key.split(":")[1] ?? "";
    let j = i + 1;
    while (j < filtered.length && patternKey(filtered[j]!) === key) j++;
    const runLen = j - i;
    if (runLen >= REPEAT_THRESHOLD && (role === "listitem" || role === "row" || role === "link" || role === "text" || role === "statictext" || role === "cell" || role === "option")) {
      for (let k = i; k < i + KEEP_HEAD; k++) out.push(filtered[k]!);
      const hidden = runLen - KEEP_HEAD - KEEP_TAIL;
      collapsedLines += hidden;
      const indent = /^(\s*)/.exec(filtered[i]!)?.[1] ?? "";
      out.push(`${indent}- … (${hidden} similar ${role} items collapsed; use agent_browser_extract or mode="full" to inspect all)`);
      for (let k = j - KEEP_TAIL; k < j; k++) out.push(filtered[k]!);
    } else {
      for (let k = i; k < j; k++) out.push(filtered[k]!);
    }
    i = j;
  }

  let result = out.join("\n");
  const maxChars = options.maxChars ?? 14_000;
  if (result.length > maxChars) {
    const kept: string[] = [];
    let used = 0;
    for (const line of out) {
      if (used + line.length + 1 > maxChars) break;
      kept.push(line);
      used += line.length + 1;
    }
    const dropped = out.length - kept.length;
    collapsedLines += dropped;
    kept.push(`… (${dropped} more lines omitted; use agent_browser_extract or agent_browser_read with a selector)`);
    result = kept.join("\n");
  }
  return { tree: result, collapsedLines };
}

/**
 * Computes a ref-independent semantic fingerprint focused on interactive controls and form state
 * for snapshot no-op deduplication.
 */
export function controlStateSignature(url: string, elements: readonly SnapshotElement[], l0: L0PageState | null): string {
  let urlPath = url;
  try {
    const parsed = new URL(url);
    urlPath = `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    // Keep raw URL string when unparseable.
  }
  const controls = elements
    .filter((el) => INTERACTIVE_ROLES.has(el.role))
    .map((el) => `${el.role}|${el.name}|${el.value}|${el.states.join(",")}`)
    .slice(0, 200);
  const payload = {
    url: urlPath,
    mode: l0?.mode ?? "unknown",
    controls,
    form: l0?.activeForm.map((f) => `${f.label}=${f.value}`) ?? [],
    popup: l0?.popupOptions.map((o) => `${o.text}${o.selected ? "*" : ""}`) ?? [],
    alerts: l0?.alerts ?? [],
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 24);
}

/**
 * Computes a carousel-immune & ref-independent control-state signature strictly from form values,
 * popup options, page mode, and non-link form widgets. Rotating banner ads (`<a>`/`heading`) and
 * `[ref=eN]` renumbering never alter this signature, enabling exact A <-> B oscillation tracking.
 */
export function transitionControlSignature(url: string, elements: readonly SnapshotElement[], l0: L0PageState | null): string {
  let urlPath = url;
  try {
    const parsed = new URL(url);
    urlPath = `${parsed.origin}${parsed.pathname}`;
  } catch {
    // Keep raw URL string when unparseable.
  }
  const widgetControls = elements
    .filter((el) => FORM_WIDGET_ROLES.has(el.role))
    .map((el) => `${el.role}|${el.name}|${el.states.join(",")}`)
    .slice(0, 120);
  const payload = {
    url: urlPath,
    mode: l0?.mode ?? "unknown",
    form: l0?.activeForm.map((f) => `${f.label}=${f.value}`) ?? [],
    popup: l0?.popupOptions.map((o) => `${o.text}${o.selected ? "*" : ""}`) ?? [],
    alerts: l0?.alerts ?? [],
    widgets: l0?.activeForm.length ? [] : widgetControls,
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 24);
}

/** Computes a concise line-level delta between two snapshot element lists (capped at 60 lines). */
export function computeElementDelta(before: readonly SnapshotElement[], after: readonly SnapshotElement[]): string {
  const beforeLines = new Set(before.map((el) => stripRefs(el.rawLine)));
  const afterByNorm = new Map<string, string>();
  for (const el of after) {
    const norm = stripRefs(el.rawLine);
    if (!afterByNorm.has(norm)) afterByNorm.set(norm, el.rawLine);
  }
  const added: string[] = [];
  const removed: string[] = [];
  for (const [norm, raw] of afterByNorm) {
    if (!beforeLines.has(norm)) added.push(`+ ${raw}`);
  }
  for (const line of beforeLines) {
    if (!afterByNorm.has(line)) removed.push(`- ${line}`);
  }
  if (!added.length && !removed.length) return "";
  const lines = [
    ...added.slice(0, 40),
    ...(added.length > 40 ? [`+ … (${added.length - 40} more added)`] : []),
    ...removed.slice(0, 20),
    ...(removed.length > 20 ? [`- … (${removed.length - 20} more removed)`] : []),
  ];
  return lines.join("\n");
}

/** Formats the compact L0 header (~100-250 bytes) attached to actions and observations. */
export function formatL0Header(l0: L0PageState | null): string | null {
  if (!l0) return null;
  const parts: string[] = [`mode=${l0.mode}`];
  if (l0.focus) {
    const val = l0.focus.value ? `=${JSON.stringify(l0.focus.value)}` : "";
    parts.push(`focus=${l0.focus.role}${l0.focus.label ? ` ${JSON.stringify(l0.focus.label)}` : ""}${val}`);
  }
  if (l0.activeForm.length > 0) {
    const fields = l0.activeForm
      .slice(0, 6)
      .map((f) => `${f.label}=${JSON.stringify(f.value)}`)
      .join(", ");
    parts.push(`form=[${fields}]`);
  }
  if (l0.popupOptions.length > 0) {
    const opts = l0.popupOptions
      .slice(0, 8)
      .map((o) => `${o.text}${o.selected || o.focused ? "*" : ""}`)
      .join(" | ");
    parts.push(`popup=[${opts}]`);
  }
  if (l0.alerts.length > 0) {
    parts.push(`alerts=[${l0.alerts.slice(0, 3).map((a) => JSON.stringify(a)).join(", ")}]`);
  }
  return `[State: ${parts.join(" ; ")}]`;
}

/** Formats top-layer modal/overlay controls when an engine lacks native overlay-first snapshots. */
export function formatOverlayControls(l0: L0PageState | null): string | null {
  if (!l0 || (l0.mode !== "modal_open" && l0.mode !== "auth_wall") || !l0.overlayControls.length) return null;
  const lines = l0.overlayControls
    .slice(0, 12)
    .map((c) => `- ${c.role} ${JSON.stringify(c.text)} [selector=${c.selector}]`);
  return `[Active Overlay Controls (${l0.mode}) — prioritize these before background page elements]:\n${lines.join("\n")}`;
}
