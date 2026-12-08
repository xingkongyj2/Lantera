import type { BrowserEngineKind } from "./config.ts";
import type { Content, ToolResult } from "./shape.ts";

/** Engine-level capability flags negotiated with the browser framework so the framework never branches on engine names. */
export interface EngineCapabilities {
  /** Whether element refs stay stable when another read or snapshot occurs on the same unchanged page. */
  readonly stableRefs: boolean;
  /** Whether the engine natively supports overlay-first and selector-scoped snapshots. */
  readonly nativeScopedSnapshot: boolean;
  /** Whether the engine natively emits full IME composition/keyup events for non-ASCII input. */
  readonly nativeImeInput: boolean;
  /** Whether the engine natively streams page network/console health diagnostics. */
  readonly nativeHealthStream: boolean;
  /** Whether the engine renders natively inside the desktop pane. */
  readonly nativeDesktopPane: boolean;
}

export type EngineTarget =
  | { ref: string }
  | { selector: string }
  | { x: number; y: number };

export type EngineElementTarget =
  | { ref: string }
  | { selector: string };

export type EngineResult = ToolResult;

export interface EngineOpenArgs {
  url?: string;
  tab?: string;
}

export interface EngineNavigateArgs {
  url?: string;
  action?: "back" | "forward" | "reload";
  readiness?: "load" | "domcontentloaded" | "networkidle" | "none";
  tab?: string;
}

export interface EngineSnapshotArgs {
  includeImage?: boolean;
  save?: boolean;
  tab?: string;
}

export interface EngineReadArgs {
  url?: string;
  ref?: string;
  selector?: string;
  offset?: number;
  maxChars?: number;
  tab?: string;
}

export interface EngineScreenshotArgs {
  fullPage?: boolean;
  ref?: string;
  selector?: string;
  tab?: string;
}

export interface EngineClickArgs {
  ref?: string;
  selector?: string;
  x?: number;
  y?: number;
  button?: "left" | "right" | "middle";
  clickCount?: number;
  tab?: string;
}

export interface EngineFillArgs {
  ref?: string;
  selector?: string;
  text: string;
  submit?: boolean;
  tab?: string;
}

export interface EngineTypeArgs {
  text: string;
  ref?: string;
  selector?: string;
  clear?: boolean;
  tab?: string;
}

export interface EnginePressArgs {
  key: string;
  modifiers?: Array<"Alt" | "Control" | "Meta" | "Shift" | "ControlOrMeta">;
  tab?: string;
}

export interface EngineSelectArgs {
  ref?: string;
  selector?: string;
  values: string[];
  tab?: string;
}

export interface EngineCheckArgs {
  ref?: string;
  selector?: string;
  checked?: boolean;
  tab?: string;
}

export interface EngineHoverArgs {
  ref?: string;
  selector?: string;
  x?: number;
  y?: number;
  tab?: string;
}

export interface EngineDragArgs {
  from: { ref?: string; selector?: string; x?: number; y?: number };
  to: { ref?: string; selector?: string; x?: number; y?: number };
  tab?: string;
}

export interface EngineScrollArgs {
  dx?: number;
  dy?: number;
  ref?: string;
  selector?: string;
  tab?: string;
}

export interface EngineUploadArgs {
  files: string[];
  ref?: string;
  selector?: string;
  tab?: string;
}

export interface EngineWaitArgs {
  ms?: number;
  text?: string;
  ref?: string;
  selector?: string;
  gone?: boolean;
  urlIncludes?: string;
  load?: "load" | "domcontentloaded" | "networkidle";
  timeoutMs?: number;
  tab?: string;
}

export interface EngineEvalArgs {
  expression: string;
  world?: "isolated" | "page";
  tab?: string;
}

export interface EngineDialogArgs {
  accept: boolean;
  promptText?: string;
  tab?: string;
}

export interface EngineTabsArgs {
  action: "list" | "new" | "switch" | "close";
  url?: string;
  tab?: string;
}

export interface EngineStatusArgs {
  tab?: string;
  as?: "url" | "title";
}

export interface EngineCloseArgs {
  tab?: string;
}

/**
 * Uniform browser driver port consumed by the engine-agnostic browser framework.
 * Concrete adapters wrap Chrome CDP, agent-browser, or future browser engines behind this contract.
 */
export interface BrowserEnginePort {
  readonly id: BrowserEngineKind | string;
  readonly session: string;
  readonly capabilities: EngineCapabilities;

  open(args: EngineOpenArgs): Promise<EngineResult>;
  navigate(args: EngineNavigateArgs): Promise<EngineResult>;
  snapshot(args?: EngineSnapshotArgs): Promise<EngineResult>;
  read(args?: EngineReadArgs): Promise<EngineResult>;
  screenshot(args?: EngineScreenshotArgs): Promise<EngineResult>;
  click(args: EngineClickArgs): Promise<EngineResult>;
  fill(args: EngineFillArgs): Promise<EngineResult>;
  type(args: EngineTypeArgs): Promise<EngineResult>;
  press(args: EnginePressArgs): Promise<EngineResult>;
  select(args: EngineSelectArgs): Promise<EngineResult>;
  check(args: EngineCheckArgs): Promise<EngineResult>;
  hover(args: EngineHoverArgs): Promise<EngineResult>;
  drag(args: EngineDragArgs): Promise<EngineResult>;
  scroll(args: EngineScrollArgs): Promise<EngineResult>;
  upload(args: EngineUploadArgs): Promise<EngineResult>;
  wait(args: EngineWaitArgs): Promise<EngineResult>;
  eval(args: EngineEvalArgs): Promise<EngineResult>;
  dialog(args: EngineDialogArgs): Promise<EngineResult>;
  tabs(args: EngineTabsArgs): Promise<EngineResult>;
  status(args?: EngineStatusArgs): Promise<EngineResult>;
  close(args?: EngineCloseArgs): Promise<EngineResult>;
  restart(): Promise<EngineResult>;
}

export function normalizeEngineResult(raw: unknown): EngineResult {
  if (raw && typeof raw === "object" && Array.isArray((raw as { content?: unknown }).content)) {
    const record = raw as { content: Content[]; isError?: unknown };
    return record.isError === true
      ? { isError: true, content: record.content }
      : { content: record.content };
  }
  if (typeof raw === "string") {
    return { content: [{ type: "text", text: raw }] };
  }
  return { content: [{ type: "text", text: raw === undefined ? "" : JSON.stringify(raw) }] };
}

export function engineResultText(result: EngineResult): string {
  return result.content
    .filter((part): part is { type: "text"; text: string } => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n");
}

function unwrapEvalPayload(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  // agent-browser 0.37 wraps eval outputs in `{ success: true, data: { result: ... } }`.
  if (record.success === true && record.data && typeof record.data === "object" && !Array.isArray(record.data)) {
    const data = record.data as Record<string, unknown>;
    if ("result" in data) return data.result;
    if ("value" in data) return data.value;
  }
  if ("result" in record && Object.keys(record).length <= 2) return record.result;
  return value;
}

/** Evaluates a JS expression that returns a JSON-serializable object via any BrowserEnginePort adapter. */
export async function evalJson<T>(port: BrowserEnginePort, expression: string, tab?: string): Promise<T | null> {
  const result = await port.eval({ expression, world: "isolated", ...(tab ? { tab } : {}) });
  if (result.isError) return null;
  const text = engineResultText(result).trim();
  if (!text) return null;
  try {
    let parsed: unknown = JSON.parse(text);
    parsed = unwrapEvalPayload(parsed);
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        // String result was not double-encoded JSON.
      }
    }
    return parsed as T;
  } catch {
    return null;
  }
}
