import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { writeFileAtomic } from "../../atomic.ts";
import type { EngineResult } from "../port.ts";
import { engineResultText } from "../port.ts";

const MAX_WORKFLOWS_PER_HOST = 12;
const MAX_HOSTS = 120;
const MAX_CONSECUTIVE_FAILURES = 2;

export interface WorkflowRunStepTemplate {
  action: string;
  selector?: string;
  role?: string;
  name?: string;
  placeholder?: string;
  index?: number;
  textTemplate?: string;
  pickTemplate?: string;
  key?: string;
  valuesTemplate?: string[];
  checked?: boolean;
  submit?: boolean;
  clear?: boolean;
  ms?: number;
  dx?: number;
  dy?: number;
  urlTemplate?: string;
  navAction?: "back" | "forward" | "reload";
  expectTextTemplate?: string;
  expectUrlTemplate?: string;
  expectValueTemplate?: string;
}

export interface WorkflowActStepTemplate {
  intentTemplate: string;
  action?: "click" | "fill" | "type" | "fill_and_pick" | "select" | "check" | "hover";
  textTemplate?: string;
  pickTemplate?: string;
  valuesTemplate?: string[];
  checked?: boolean;
  submit?: boolean;
}

export type WorkflowBlockTemplate =
  | { kind: "run"; steps: WorkflowRunStepTemplate[] }
  | { kind: "act"; steps: WorkflowActStepTemplate[] }
  | {
      kind: "extract";
      extractKind?: "auto" | "tables" | "lists" | "links" | "forms";
      selector?: string;
      filterTemplate?: string;
      maxItems?: number;
      saveKey?: string;
    };

export interface WorkflowTemplate {
  host: string;
  goalSignature: string;
  blocks: WorkflowBlockTemplate[];
  failures: number;
  updatedAt: number;
}

interface WorkflowFile {
  hosts: Record<string, WorkflowTemplate[]>;
}

export type RecordedWorkerBlock =
  | { kind: "run"; steps: ReadonlyArray<Record<string, unknown>> }
  | { kind: "act"; steps: ReadonlyArray<Record<string, unknown>> }
  | {
      kind: "extract";
      extractKind?: "auto" | "tables" | "lists" | "links" | "forms";
      selector?: string;
      filter?: string;
      maxItems?: number;
      saveKey?: string;
    };

function hostOf(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Parses JSON objects or `key=value` / `key: value` lines into a slot dictionary for workflow parameterization. */
export function parseWorkflowInputs(rawInputs?: string): Record<string, string> {
  if (!rawInputs || !rawInputs.trim()) return {};
  const trimmed = rawInputs.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if ((typeof v === "string" || typeof v === "number" || typeof v === "boolean") && String(v).trim()) {
            out[k.trim()] = String(v).trim();
          }
        }
        return out;
      }
    } catch {
      // Fall back to key-value parsing.
    }
  }
  const out: Record<string, string> = {};
  for (const part of trimmed.split(/[\n,;，；]+/)) {
    const match = /^([A-Za-z0-9_\u4e00-\u9fa5]{1,32})\s*[:=：]\s*(.+)$/.exec(part.trim());
    if (match?.[1] && match[2]?.trim()) {
      out[match[1].trim()] = match[2].trim();
    }
  }
  return out;
}

function templatizeText(value: string, slots: Record<string, string>): string {
  let out = value;
  const entries = Object.entries(slots)
    .filter(([, v]) => v.length > 0)
    .sort((a, b) => b[1].length - a[1].length);
  for (const [key, val] of entries) {
    if (out.includes(val)) {
      out = out.split(val).join(`{{${key}}}`);
    }
  }
  return out;
}

function instantiateText(template: string, slots: Record<string, string>): string | null {
  let missing = false;
  const rendered = template.replace(/\{\{([A-Za-z0-9_\u4e00-\u9fa5]+)\}\}/g, (_full, key: string) => {
    const val = slots[key];
    if (val === undefined) {
      missing = true;
      return "";
    }
    return val;
  });
  return missing ? null : rendered;
}

function computeGoalSignature(goal: string, slots: Record<string, string>): string {
  return templatizeText(goal, slots).replace(/\s+/g, " ").trim().toLowerCase().slice(0, 240);
}

function buildRunStepTemplate(raw: Record<string, unknown>, slots: Record<string, string>): WorkflowRunStepTemplate | null {
  const action = typeof raw.action === "string" ? raw.action : "";
  if (!action) return null;
  const hasSemanticOrSelector = typeof raw.role === "string"
    || typeof raw.name === "string"
    || typeof raw.placeholder === "string"
    || typeof raw.selector === "string";
  const needsTarget = !["press", "scroll", "wait", "open", "navigate"].includes(action);
  if (typeof raw.ref === "string" && !hasSemanticOrSelector) return null;
  if (needsTarget && !hasSemanticOrSelector) return null;

  return {
    action,
    ...(typeof raw.selector === "string" ? { selector: raw.selector } : {}),
    ...(typeof raw.role === "string" ? { role: raw.role } : {}),
    ...(typeof raw.name === "string" ? { name: templatizeText(raw.name, slots) } : {}),
    ...(typeof raw.placeholder === "string" ? { placeholder: raw.placeholder } : {}),
    ...(typeof raw.index === "number" ? { index: raw.index } : {}),
    ...(typeof raw.text === "string" ? { textTemplate: templatizeText(raw.text, slots) } : {}),
    ...(typeof raw.pick === "string" ? { pickTemplate: templatizeText(raw.pick, slots) } : {}),
    ...(typeof raw.key === "string" ? { key: raw.key } : {}),
    ...(Array.isArray(raw.values) ? { valuesTemplate: raw.values.filter((v): v is string => typeof v === "string").map((v) => templatizeText(v, slots)) } : {}),
    ...(typeof raw.checked === "boolean" ? { checked: raw.checked } : {}),
    ...(typeof raw.submit === "boolean" ? { submit: raw.submit } : {}),
    ...(typeof raw.clear === "boolean" ? { clear: raw.clear } : {}),
    ...(typeof raw.ms === "number" ? { ms: raw.ms } : {}),
    ...(typeof raw.dx === "number" ? { dx: raw.dx } : {}),
    ...(typeof raw.dy === "number" ? { dy: raw.dy } : {}),
    ...(typeof raw.url === "string" ? { urlTemplate: templatizeText(raw.url, slots) } : {}),
    ...(raw.navAction === "back" || raw.navAction === "forward" || raw.navAction === "reload" ? { navAction: raw.navAction } : {}),
    ...(typeof raw.expectText === "string" ? { expectTextTemplate: templatizeText(raw.expectText, slots) } : {}),
    ...(typeof raw.expectUrl === "string" ? { expectUrlTemplate: templatizeText(raw.expectUrl, slots) } : {}),
    ...(typeof raw.expectValue === "string" ? { expectValueTemplate: templatizeText(raw.expectValue, slots) } : {}),
  };
}

function instantiateRunStep(tpl: WorkflowRunStepTemplate, slots: Record<string, string>): Record<string, unknown> | null {
  const name = tpl.name !== undefined ? instantiateText(tpl.name, slots) : undefined;
  const text = tpl.textTemplate !== undefined ? instantiateText(tpl.textTemplate, slots) : undefined;
  const pick = tpl.pickTemplate !== undefined ? instantiateText(tpl.pickTemplate, slots) : undefined;
  const url = tpl.urlTemplate !== undefined ? instantiateText(tpl.urlTemplate, slots) : undefined;
  const expectText = tpl.expectTextTemplate !== undefined ? instantiateText(tpl.expectTextTemplate, slots) : undefined;
  const expectUrl = tpl.expectUrlTemplate !== undefined ? instantiateText(tpl.expectUrlTemplate, slots) : undefined;
  const expectValue = tpl.expectValueTemplate !== undefined ? instantiateText(tpl.expectValueTemplate, slots) : undefined;
  if ([name, text, pick, url, expectText, expectUrl, expectValue].includes(null)) return null;

  let values: string[] | undefined;
  if (tpl.valuesTemplate) {
    values = [];
    for (const item of tpl.valuesTemplate) {
      const rendered = instantiateText(item, slots);
      if (rendered === null) return null;
      values.push(rendered);
    }
  }

  return {
    action: tpl.action,
    ...(tpl.selector ? { selector: tpl.selector } : {}),
    ...(tpl.role ? { role: tpl.role } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(tpl.placeholder ? { placeholder: tpl.placeholder } : {}),
    ...(tpl.index !== undefined ? { index: tpl.index } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(pick !== undefined ? { pick } : {}),
    ...(tpl.key ? { key: tpl.key } : {}),
    ...(values ? { values } : {}),
    ...(tpl.checked !== undefined ? { checked: tpl.checked } : {}),
    ...(tpl.submit !== undefined ? { submit: tpl.submit } : {}),
    ...(tpl.clear !== undefined ? { clear: tpl.clear } : {}),
    ...(tpl.ms !== undefined ? { ms: tpl.ms } : {}),
    ...(tpl.dx !== undefined ? { dx: tpl.dx } : {}),
    ...(tpl.dy !== undefined ? { dy: tpl.dy } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(tpl.navAction ? { navAction: tpl.navAction } : {}),
    ...(expectText !== undefined ? { expectText } : {}),
    ...(expectUrl !== undefined ? { expectUrl } : {}),
    ...(expectValue !== undefined ? { expectValue } : {}),
  };
}

/**
 * Per-domain parameterized semantic workflow cache.
 * Records successful ref-free `run` / `act` / `extract` sequences with `{{slot}}` input placeholders,
 * replays matching `agent_browser_delegate` goals at 0 LLM tokens, and self-evicts stale templates on UI drift.
 */
export class SiteWorkflowStore {
  readonly #path: string | null;
  readonly #hosts = new Map<string, WorkflowTemplate[]>();

  constructor(dataDir?: string) {
    this.#path = dataDir ? join(dataDir, "browser", "site-workflows.json") : null;
    this.#load();
  }

  #load(): void {
    if (!this.#path || !existsSync(this.#path)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.#path, "utf8")) as Partial<WorkflowFile>;
      if (!parsed?.hosts || typeof parsed.hosts !== "object") return;
      for (const [host, list] of Object.entries(parsed.hosts)) {
        if (!Array.isArray(list)) continue;
        const valid = list
          .filter((item): item is WorkflowTemplate =>
            Boolean(item) && typeof item.goalSignature === "string" && Array.isArray(item.blocks) && item.blocks.length > 0,
          )
          .slice(0, MAX_WORKFLOWS_PER_HOST);
        if (valid.length) this.#hosts.set(host.toLowerCase(), valid);
      }
    } catch {
      // Ignore unreadable workflow cache file.
    }
  }

  #save(): void {
    if (!this.#path) return;
    try {
      mkdirSync(dirname(this.#path), { recursive: true });
      const payload: WorkflowFile = { hosts: Object.fromEntries(this.#hosts.entries()) };
      writeFileAtomic(this.#path, JSON.stringify(payload, null, 2));
    } catch {
      // Persistence failure never interrupts browser execution.
    }
  }

  recordSuccess(url: string, goal: string, rawInputs: string | undefined, recorded: ReadonlyArray<RecordedWorkerBlock>): boolean {
    const host = hostOf(url);
    if (!host || !recorded.length || recorded.length > 10) return false;
    const slots = parseWorkflowInputs(rawInputs);
    const goalSignature = computeGoalSignature(goal, slots);
    if (!goalSignature) return false;

    const blocks: WorkflowBlockTemplate[] = [];
    for (const block of recorded) {
      if (block.kind === "run") {
        const steps: WorkflowRunStepTemplate[] = [];
        for (const step of block.steps) {
          const tpl = buildRunStepTemplate(step, slots);
          if (!tpl) return false;
          steps.push(tpl);
        }
        if (steps.length) blocks.push({ kind: "run", steps });
      } else if (block.kind === "act") {
        const steps: WorkflowActStepTemplate[] = [];
        for (const step of block.steps) {
          if (typeof step.intent !== "string" || !step.intent.trim()) return false;
          steps.push({
            intentTemplate: templatizeText(step.intent, slots),
            ...(typeof step.action === "string" ? { action: step.action as WorkflowActStepTemplate["action"] } : {}),
            ...(typeof step.text === "string" ? { textTemplate: templatizeText(step.text, slots) } : {}),
            ...(typeof step.pick === "string" ? { pickTemplate: templatizeText(step.pick, slots) } : {}),
            ...(Array.isArray(step.values) ? { valuesTemplate: step.values.filter((v): v is string => typeof v === "string").map((v) => templatizeText(v, slots)) } : {}),
            ...(typeof step.checked === "boolean" ? { checked: step.checked } : {}),
            ...(typeof step.submit === "boolean" ? { submit: step.submit } : {}),
          });
        }
        if (steps.length) blocks.push({ kind: "act", steps });
      } else if (block.kind === "extract") {
        blocks.push({
          kind: "extract",
          ...(block.extractKind ? { extractKind: block.extractKind } : {}),
          ...(block.selector ? { selector: block.selector } : {}),
          ...(block.filter ? { filterTemplate: templatizeText(block.filter, slots) } : {}),
          ...(block.maxItems ? { maxItems: block.maxItems } : {}),
          ...(block.saveKey ? { saveKey: block.saveKey } : {}),
        });
      }
    }
    if (!blocks.length) return false;

    const list = (this.#hosts.get(host) ?? []).filter((item) => item.goalSignature !== goalSignature);
    list.push({
      host,
      goalSignature,
      blocks,
      failures: 0,
      updatedAt: Date.now(),
    });
    while (list.length > MAX_WORKFLOWS_PER_HOST) list.shift();
    this.#hosts.delete(host);
    this.#hosts.set(host, list);
    while (this.#hosts.size > MAX_HOSTS) {
      const oldest = this.#hosts.keys().next().value;
      if (oldest) this.#hosts.delete(oldest);
      else break;
    }
    this.#save();
    return true;
  }

  findMatch(url: string, goal: string, rawInputs?: string): WorkflowTemplate | null {
    const host = hostOf(url);
    if (!host) return null;
    const list = this.#hosts.get(host);
    if (!list?.length) return null;
    const slots = parseWorkflowInputs(rawInputs);
    const sig = computeGoalSignature(goal, slots);
    return list.find((item) => item.goalSignature === sig) ?? null;
  }

  noteOutcome(host: string, goalSignature: string, ok: boolean): void {
    const list = this.#hosts.get(host);
    if (!list) return;
    const idx = list.findIndex((item) => item.goalSignature === goalSignature);
    if (idx < 0) return;
    const target = list[idx]!;
    if (ok) {
      target.failures = 0;
      target.updatedAt = Date.now();
    } else {
      target.failures += 1;
      if (target.failures >= MAX_CONSECUTIVE_FAILURES) {
        list.splice(idx, 1);
      }
    }
    if (list.length === 0) this.#hosts.delete(host);
    this.#save();
  }

  /**
   * Attempts a 0-LLM-token replay of a previously learned semantic workflow.
   * Aborts immediately and returns `{ replayed: false }` on any missing slot, failed step, diagnostic warning, or empty extraction.
   */
  async tryReplay(args: {
    url: string;
    goal: string;
    inputs?: string;
    tab?: string;
    executeTool: (name: string, toolArgs: Record<string, unknown>) => Promise<EngineResult>;
  }): Promise<
    | { replayed: true; stepsUsed: number; scratchpad: Record<string, string>; summary: string }
    | { replayed: false }
  > {
    const tpl = this.findMatch(args.url, args.goal, args.inputs);
    if (!tpl) return { replayed: false };
    const slots = parseWorkflowInputs(args.inputs);
    const tabArg = args.tab ? { tab: args.tab } : {};

    const instantiated: Array<{ tool: string; toolArgs: Record<string, unknown>; saveKey?: string }> = [];
    for (const block of tpl.blocks) {
      if (block.kind === "run") {
        const steps: Array<Record<string, unknown>> = [];
        for (const stepTpl of block.steps) {
          const step = instantiateRunStep(stepTpl, slots);
          if (!step) return { replayed: false };
          steps.push(step);
        }
        instantiated.push({ tool: "agent_browser_run", toolArgs: { steps, ...tabArg } });
      } else if (block.kind === "act") {
        const steps: Array<Record<string, unknown>> = [];
        for (const stepTpl of block.steps) {
          const intent = instantiateText(stepTpl.intentTemplate, slots);
          const text = stepTpl.textTemplate !== undefined ? instantiateText(stepTpl.textTemplate, slots) : undefined;
          const pick = stepTpl.pickTemplate !== undefined ? instantiateText(stepTpl.pickTemplate, slots) : undefined;
          if (intent === null || text === null || pick === null) return { replayed: false };
          let values: string[] | undefined;
          if (stepTpl.valuesTemplate) {
            values = [];
            for (const v of stepTpl.valuesTemplate) {
              const rendered = instantiateText(v, slots);
              if (rendered === null) return { replayed: false };
              values.push(rendered);
            }
          }
          steps.push({
            intent,
            ...(stepTpl.action ? { action: stepTpl.action } : {}),
            ...(text !== undefined ? { text } : {}),
            ...(pick !== undefined ? { pick } : {}),
            ...(values ? { values } : {}),
            ...(stepTpl.checked !== undefined ? { checked: stepTpl.checked } : {}),
            ...(stepTpl.submit !== undefined ? { submit: stepTpl.submit } : {}),
          });
        }
        instantiated.push({ tool: "agent_browser_act", toolArgs: { steps, ...tabArg } });
      } else {
        const filter = block.filterTemplate !== undefined ? instantiateText(block.filterTemplate, slots) : undefined;
        if (filter === null) return { replayed: false };
        instantiated.push({
          tool: "agent_browser_extract",
          toolArgs: {
            ...(block.extractKind ? { kind: block.extractKind } : {}),
            ...(block.selector ? { selector: block.selector } : {}),
            ...(filter !== undefined ? { filter } : {}),
            ...(block.maxItems ? { maxItems: block.maxItems } : {}),
            ...tabArg,
          },
          saveKey: block.saveKey || "results",
        });
      }
    }

    const scratchpad: Record<string, string> = {};
    let stepsUsed = 0;
    for (const call of instantiated) {
      stepsUsed++;
      const res = await args.executeTool(call.tool, call.toolArgs);
      const out = engineResultText(res);
      const failed = Boolean(res.isError)
        || /^Stopped at step|^Paused at step/m.test(out)
        || /bounced back|State oscillation detected|\[Circuit Breaker\]|\[Consequential Action Gate\]|\[Framework Guard\]|mode=auth_wall/i.test(out)
        || (call.tool === "agent_browser_extract" && /\(no matching items found/i.test(out));
      if (failed) {
        this.noteOutcome(tpl.host, tpl.goalSignature, false);
        return { replayed: false };
      }
      if (call.saveKey) {
        scratchpad[call.saveKey] = out.slice(0, 2_500);
      }
    }

    this.noteOutcome(tpl.host, tpl.goalSignature, true);
    const firstScratch = Object.values(scratchpad)[0];
    const summary = firstScratch
      ? `Replayed verified workflow at 0 LLM tokens.\n${firstScratch.slice(0, 600)}`
      : `Replayed verified ${stepsUsed}-step workflow for "${args.goal}" at 0 LLM tokens.`;
    return { replayed: true, stepsUsed, scratchpad, summary };
  }
}
