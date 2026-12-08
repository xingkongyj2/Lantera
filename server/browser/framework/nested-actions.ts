import type { BrowserEnginePort, EngineResult } from "../port.ts";
import { evalJson } from "../port.ts";
import { errorResult, textResult } from "../shape.ts";
import {
  checkAtPointExpression,
  CLEAR_DEEP_ACTIVE_EXPRESSION,
  pageContainsTextExpression,
  selectAtPointExpression,
} from "./probes.ts";

export async function fillAtPoint(
  port: BrowserEnginePort,
  point: { x: number; y: number },
  text: string,
  options: { submit?: boolean; tab?: string } = {},
): Promise<EngineResult> {
  const tabArg = options.tab ? { tab: options.tab } : {};
  const clicked = await port.click({ x: point.x, y: point.y, ...tabArg });
  if (clicked.isError) return clicked;
  await evalJson(port, CLEAR_DEEP_ACTIVE_EXPRESSION, options.tab);
  if (text.length > 0) {
    const typed = await port.type({ text, ...tabArg });
    if (typed.isError) return typed;
  }
  if (options.submit) {
    const pressed = await port.press({ key: "Enter", ...tabArg });
    if (pressed.isError) return pressed;
  }
  return textResult(`Filled the field${options.submit ? " and pressed Enter" : ""}.`);
}

export async function typeAtPoint(
  port: BrowserEnginePort,
  point: { x: number; y: number },
  text: string,
  options: { clear?: boolean; tab?: string } = {},
): Promise<EngineResult> {
  const tabArg = options.tab ? { tab: options.tab } : {};
  const clicked = await port.click({ x: point.x, y: point.y, ...tabArg });
  if (clicked.isError) return clicked;
  if (options.clear) {
    await evalJson(port, CLEAR_DEEP_ACTIVE_EXPRESSION, options.tab);
  }
  return port.type({ text, ...tabArg });
}

export async function selectAtPoint(
  port: BrowserEnginePort,
  point: { x: number; y: number },
  values: string[],
  tab?: string,
): Promise<EngineResult> {
  const res = await evalJson<{ ok: boolean; selected: string[] }>(
    port,
    selectAtPointExpression(point.x, point.y, values),
    tab,
  );
  if (!res?.ok) return errorResult("Could not select matching option on nested select control.");
  return textResult(`Selected ${res.selected.map((v) => JSON.stringify(v)).join(", ") || "nothing"}.`);
}

export async function checkAtPoint(
  port: BrowserEnginePort,
  point: { x: number; y: number },
  checked: boolean,
  tab?: string,
): Promise<EngineResult> {
  const res = await evalJson<{ ok: boolean; checked?: boolean }>(
    port,
    checkAtPointExpression(point.x, point.y, checked),
    tab,
  );
  if (!res?.ok) return errorResult("Could not toggle nested checkbox/switch control.");
  return textResult(`${checked ? "Checked" : "Unchecked"} the control.`);
}

/**
 * Waits for visible text across the top document, open Shadow DOMs, and same-origin iframes
 * so `wait({ text })` succeeds even when content renders inside nested roots.
 */
export async function waitForDeepText(
  port: BrowserEnginePort,
  args: { text: string; ms?: number; timeoutMs?: number; tab?: string },
): Promise<EngineResult> {
  const budgetMs = Math.max(200, Math.min(args.timeoutMs ?? 10_000, 60_000));
  const deadline = Date.now() + budgetMs;
  if (args.ms && args.ms > 0) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(args.ms!, budgetMs)));
  }
  const probe = pageContainsTextExpression(args.text);
  for (;;) {
    const found = await evalJson<boolean>(port, probe, args.tab);
    if (found === true) {
      return textResult(`Found text ${JSON.stringify(args.text)}.`);
    }
    if (Date.now() >= deadline) {
      return errorResult(`Timed out after ${budgetMs}ms waiting for text ${JSON.stringify(args.text)}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}
