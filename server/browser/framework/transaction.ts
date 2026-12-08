import { randomBytes } from "node:crypto";

import type { BrowserEnginePort, EngineResult } from "../port.ts";
import { engineResultText, evalJson } from "../port.ts";
import { textResult } from "../shape.ts";
import { FrameworkGuard } from "./guard.ts";
import { checkAtPoint, fillAtPoint, selectAtPoint, typeAtPoint, waitForDeepText } from "./nested-actions.ts";
import {
  denoiseSnapshotTree,
  extractSnapshotBody,
  formatL0Header,
  formatOverlayControls,
  parseSnapshotElements,
  type SnapshotMode,
} from "./observation.ts";
import {
  imeDispatchExpression,
  L0_STATE_PROBE,
  lateResolveExpression,
  pageContainsTextExpression,
  pickOptionExpression,
  settleAndProbeL0Expression,
  type L0PageState,
  type LateResolveResult,
  type PickOptionResult,
} from "./probes.ts";

export interface RunStepInput {
  action: "click" | "fill" | "type" | "fill_and_pick" | "press" | "select" | "check" | "hover" | "scroll" | "wait" | "open" | "navigate";
  ref?: string;
  selector?: string;
  role?: string;
  name?: string;
  text?: string;
  placeholder?: string;
  index?: number;
  x?: number;
  y?: number;
  pick?: string;
  key?: string;
  values?: string[];
  checked?: boolean;
  submit?: boolean;
  clear?: boolean;
  ms?: number;
  dx?: number;
  dy?: number;
  url?: string;
  navAction?: "back" | "forward" | "reload";
  timeoutMs?: number;
  expectText?: string;
  expectUrl?: string;
  expectValue?: string;
}

export interface RunTransactionInput {
  steps: RunStepInput[];
  snapshotAtEnd?: boolean | "none" | SnapshotMode;
  stopOnOverlay?: boolean;
  confirmConsequential?: boolean;
  tab?: string;
}

const hasNonAscii = (text: string) => [...text].some((char) => (char.codePointAt(0) ?? 0) > 0x7f);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const newStamp = () => randomBytes(4).toString("hex");

function hasSemanticQuery(step: RunStepInput): boolean {
  return step.role !== undefined || step.name !== undefined || step.placeholder !== undefined
    || (step.text !== undefined && step.action !== "fill" && step.action !== "type" && step.action !== "fill_and_pick" && step.action !== "wait");
}

interface ResolvedTarget {
  ref?: string;
  selector?: string;
  x?: number;
  y?: number;
  label: string;
  isCombobox: boolean;
}

async function resolveTargetForStep(
  port: BrowserEnginePort,
  guard: FrameworkGuard,
  tabKey: string,
  step: RunStepInput,
  tab?: string,
): Promise<ResolvedTarget | { error: string }> {
  if (step.ref !== undefined) {
    const som = guard.lookupSomSelector(tabKey, step.ref);
    if (som) {
      return som.inNestedRoot && som.point
        ? { x: som.point.x, y: som.point.y, label: som.label || step.ref, isCombobox: som.role === "combobox" }
        : { selector: som.selector, label: som.label || step.ref, isCombobox: som.role === "combobox" };
    }
    const sig = guard.lookupRef(tabKey, step.ref);
    return { ref: step.ref, label: sig?.name || step.ref, isCombobox: sig?.role === "combobox" };
  }
  if (step.selector !== undefined) {
    return { selector: step.selector, label: step.selector, isCombobox: false };
  }
  if (step.x !== undefined && step.y !== undefined) {
    return { x: step.x, y: step.y, label: `${Math.round(step.x)},${Math.round(step.y)}`, isCombobox: false };
  }
  if (hasSemanticQuery(step)) {
    const resolved = await evalJson<LateResolveResult>(
      port,
      lateResolveExpression(
        {
          ...(step.role ? { role: step.role } : {}),
          ...(step.name ? { name: step.name } : {}),
          ...(!step.name && step.text && step.action !== "fill" && step.action !== "type" && step.action !== "fill_and_pick" ? { text: step.text } : {}),
          ...(step.placeholder ? { placeholder: step.placeholder } : {}),
          ...(step.index !== undefined ? { index: step.index } : {}),
        },
        newStamp(),
      ),
      tab,
    );
    if (!resolved?.ok || (!resolved.selector && !resolved.point)) {
      return { error: resolved?.reason ?? "Could not resolve semantic target on the current page." };
    }
    if (resolved.inNestedRoot && resolved.point) {
      return {
        x: resolved.point.x,
        y: resolved.point.y,
        label: resolved.matchedLabel || step.name || step.role || "element",
        isCombobox: resolved.isCombobox === true,
      };
    }
    return {
      selector: resolved.selector,
      label: resolved.matchedLabel || step.name || step.role || "element",
      isCombobox: resolved.isCombobox === true,
    };
  }
  return { error: `Step "${step.action}" requires ref, selector, coordinates, or semantic target (role/name/placeholder).` };
}

/** Rebinds a stale ref to a live selector or viewport point using its cached semantic signature. */
export async function attemptStaleRefRebind(
  port: BrowserEnginePort,
  guard: FrameworkGuard,
  tabKey: string,
  ref: string,
  tab?: string,
): Promise<{ selector?: string; point?: { x: number; y: number }; matchedLabel: string } | null> {
  const sig = guard.lookupRef(tabKey, ref);
  if (!sig || (!sig.name && !sig.role)) return null;
  const resolved = await evalJson<LateResolveResult>(
    port,
    lateResolveExpression({ ...(sig.role ? { role: sig.role } : {}), ...(sig.name ? { name: sig.name } : {}) }, newStamp()),
    tab,
  );
  if (!resolved?.ok || (!resolved.selector && !resolved.point) || (resolved.count !== undefined && resolved.count > 3)) return null;
  return {
    ...(resolved.selector ? { selector: resolved.selector } : {}),
    ...(resolved.point ? { point: resolved.point } : {}),
    matchedLabel: resolved.matchedLabel || sig.name || ref,
  };
}

async function runWithStaleRebind(
  port: BrowserEnginePort,
  guard: FrameworkGuard,
  tabKey: string,
  ref: string | undefined,
  tab: string | undefined,
  run: (override?: { selector?: string; point?: { x: number; y: number } }) => Promise<EngineResult>,
): Promise<{ result: EngineResult; rebound?: string }> {
  const first = await run();
  if (!first.isError || !ref) return { result: first };
  if (!FrameworkGuard.isStaleRefError(engineResultText(first))) return { result: first };
  const rebound = await attemptStaleRefRebind(port, guard, tabKey, ref, tab);
  if (!rebound) return { result: first };
  const retried = await run(rebound);
  return { result: retried, rebound: rebound.matchedLabel };
}

async function checkAssertion(port: BrowserEnginePort, step: RunStepInput, l0: L0PageState | null, tab?: string): Promise<string | null> {
  if (step.expectUrl && l0 && !l0.url.includes(step.expectUrl)) {
    return `Expected URL to contain ${JSON.stringify(step.expectUrl)}, got ${l0.url}.`;
  }
  if (step.expectValue && l0) {
    const wanted = step.expectValue.toLowerCase();
    const matched = l0.activeForm.some((f) => f.value.toLowerCase().includes(wanted))
      || (l0.focus?.value.toLowerCase().includes(wanted) ?? false);
    if (!matched) {
      return `Expected active field value to include ${JSON.stringify(step.expectValue)}, but active form holds [${l0.activeForm.map((f) => `${f.label}=${JSON.stringify(f.value)}`).join(", ")}].`;
    }
  }
  if (step.expectText) {
    const found = await evalJson<boolean>(port, pageContainsTextExpression(step.expectText), tab);
    if (found !== true) {
      return `Expected page text ${JSON.stringify(step.expectText)} did not appear.`;
    }
  }
  return null;
}

/**
 * Runs a fail-fast multi-step browser transaction across any BrowserEnginePort.
 * Supports late-bound semantic targets (including Shadow DOM and same-origin iframes), composite `fill_and_pick`,
 * IME fallback, stale-ref rebind, consequential action & oscillation circuit breakers, inline assertions,
 * and immediate stop on dialogs, unexpected navigation, or new modal/auth overlays.
 */
export async function executeTransaction(
  port: BrowserEnginePort,
  guard: FrameworkGuard,
  tabKey: string,
  input: RunTransactionInput,
): Promise<EngineResult> {
  const { steps, tab } = input;
  const stopOnOverlay = input.stopOnOverlay !== false;
  const ledger: string[] = [];
  let beforeL0 = guard.cachedL0(tabKey) ?? await evalJson<L0PageState>(port, L0_STATE_PROBE, tab);
  const startUrl = beforeL0?.url ?? "";
  const startMode = beforeL0?.mode ?? "normal";
  let interruptedAt: number | null = null;
  let interruptReason = "";

  const guardStep = (stepNo: number, action: string, targetLabel: string, value: string, submit?: boolean): boolean => {
    const consequential = FrameworkGuard.checkConsequentialAction(action, targetLabel, {
      submit,
      confirmed: input.confirmConsequential,
    });
    if (consequential) {
      interruptedAt = stepNo;
      interruptReason = consequential;
      return false;
    }
    const circuit = guard.checkCircuitBreaker(tabKey, { action, targetLabel, value, beforeL0 });
    if (circuit) {
      interruptedAt = stepNo;
      interruptReason = circuit;
      return false;
    }
    return true;
  };

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    const stepNo = i + 1;

    if (step.action === "press" && step.key) {
      const blocked = guard.checkBlindEnter(tabKey, step.key, beforeL0);
      if (blocked) {
        interruptedAt = stepNo;
        interruptReason = blocked;
        break;
      }
    }

    let stepRes: EngineResult = { content: [] };
    let targetLabel = "";
    const stepValue = step.text ?? step.key ?? step.url ?? "";

    switch (step.action) {
      case "open": {
        targetLabel = step.url ?? "page";
        if (!guardStep(stepNo, step.action, targetLabel, stepValue)) break;
        stepRes = await port.open({ ...(step.url ? { url: step.url } : {}), ...(tab ? { tab } : {}) });
        break;
      }
      case "navigate": {
        targetLabel = step.url ?? step.navAction ?? "navigate";
        if (!guardStep(stepNo, step.action, targetLabel, stepValue)) break;
        stepRes = await port.navigate({
          ...(step.url ? { url: step.url } : {}),
          ...(step.navAction ? { action: step.navAction } : {}),
          ...(tab ? { tab } : {}),
        });
        break;
      }
      case "click": {
        const target = await resolveTargetForStep(port, guard, tabKey, step, tab);
        if ("error" in target) { interruptedAt = stepNo; interruptReason = target.error; stepRes = { isError: true, content: [] }; break; }
        targetLabel = target.label;
        if (!guardStep(stepNo, step.action, targetLabel, stepValue)) break;
        const ran = await runWithStaleRebind(port, guard, tabKey, target.ref, tab, (override) =>
          port.click({
            ...(override?.selector
              ? { selector: override.selector }
              : override?.point
                ? { x: override.point.x, y: override.point.y }
                : target.ref
                  ? { ref: target.ref }
                  : target.selector
                    ? { selector: target.selector }
                    : { x: target.x, y: target.y }),
            ...(tab ? { tab } : {}),
          }),
        );
        stepRes = ran.result;
        if (ran.rebound) ledger.push(`Step ${stepNo} (click ${targetLabel}): auto-rebound stale ref → ${ran.rebound}`);
        break;
      }
      case "fill": {
        const target = await resolveTargetForStep(port, guard, tabKey, step, tab);
        if ("error" in target) { interruptedAt = stepNo; interruptReason = target.error; stepRes = { isError: true, content: [] }; break; }
        targetLabel = target.label;
        if (!guardStep(stepNo, step.action, targetLabel, stepValue, step.submit)) break;
        const text = step.text ?? "";
        const ran = await runWithStaleRebind(port, guard, tabKey, target.ref, tab, (override) => {
          const point = override?.point ?? (target.x !== undefined && target.y !== undefined ? { x: target.x, y: target.y } : undefined);
          const sel = override?.selector ?? target.selector;
          if (!sel && !target.ref && point) {
            return fillAtPoint(port, point, text, { submit: step.submit, tab });
          }
          if (override && !override.selector && override.point) {
            return fillAtPoint(port, override.point, text, { submit: step.submit, tab });
          }
          return port.fill({
            ...(override?.selector ? { selector: override.selector } : target.ref ? { ref: target.ref } : { selector: sel }),
            text,
            ...(step.submit ? { submit: true } : {}),
            ...(tab ? { tab } : {}),
          });
        });
        stepRes = ran.result;
        if (!stepRes.isError && text && !port.capabilities.nativeImeInput && hasNonAscii(text)) {
          await evalJson(port, imeDispatchExpression(text), tab);
        }
        if (!stepRes.isError) guard.noteInputAction(tabKey, { targetLabel, typedText: text, isCombobox: target.isCombobox });
        break;
      }
      case "type": {
        const hasTarget = step.ref !== undefined || step.selector !== undefined || (step.x !== undefined && step.y !== undefined) || hasSemanticQuery(step);
        const target = hasTarget ? await resolveTargetForStep(port, guard, tabKey, step, tab) : { label: "focused", isCombobox: beforeL0?.focus?.isCombobox === true };
        if ("error" in target) { interruptedAt = stepNo; interruptReason = target.error; stepRes = { isError: true, content: [] }; break; }
        targetLabel = target.label;
        if (!guardStep(stepNo, step.action, targetLabel, stepValue)) break;
        const text = step.text ?? "";
        const ran = await runWithStaleRebind(port, guard, tabKey, "ref" in target ? target.ref : undefined, tab, (override) => {
          const point = override?.point ?? ("x" in target && target.x !== undefined && target.y !== undefined ? { x: target.x, y: target.y } : undefined);
          const sel = override?.selector ?? ("selector" in target ? target.selector : undefined);
          const refVal = override ? undefined : ("ref" in target ? target.ref : undefined);
          if (!sel && !refVal && point) {
            return typeAtPoint(port, point, text, { clear: step.clear, tab });
          }
          return port.type({
            text,
            ...(sel ? { selector: sel } : refVal ? { ref: refVal } : {}),
            ...(step.clear ? { clear: true } : {}),
            ...(tab ? { tab } : {}),
          });
        });
        stepRes = ran.result;
        if (!stepRes.isError && text && !port.capabilities.nativeImeInput && hasNonAscii(text)) {
          await evalJson(port, imeDispatchExpression(text), tab);
        }
        if (!stepRes.isError) guard.noteInputAction(tabKey, { targetLabel, typedText: text, isCombobox: target.isCombobox });
        break;
      }
      case "fill_and_pick": {
        const target = await resolveTargetForStep(port, guard, tabKey, step, tab);
        if ("error" in target) { interruptedAt = stepNo; interruptReason = target.error; stepRes = { isError: true, content: [] }; break; }
        targetLabel = target.label;
        if (!guardStep(stepNo, step.action, targetLabel, stepValue)) break;
        const text = step.text ?? "";
        const pick = step.pick ?? text;
        const ran = await runWithStaleRebind(port, guard, tabKey, target.ref, tab, (override) => {
          const point = override?.point ?? (target.x !== undefined && target.y !== undefined ? { x: target.x, y: target.y } : undefined);
          const sel = override?.selector ?? target.selector;
          const refVal = override ? undefined : target.ref;
          if (!sel && !refVal && point) {
            return fillAtPoint(port, point, text, { tab });
          }
          return port.fill({
            ...(sel ? { selector: sel } : { ref: refVal }),
            text,
            ...(tab ? { tab } : {}),
          });
        });
        if (ran.result.isError) {
          stepRes = ran.result;
          break;
        }
        if (!port.capabilities.nativeImeInput) {
          await evalJson(port, imeDispatchExpression(text), tab);
        }
        let picked: PickOptionResult | null = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          if (attempt > 0) await sleep(180);
          picked = await evalJson<PickOptionResult>(port, pickOptionExpression(pick), tab);
          if (picked?.picked) break;
        }
        if (!picked?.picked) {
          const opts = picked?.visibleOptions?.length
            ? ` Visible popup options: [${picked.visibleOptions.join(", ")}].`
            : " No visible dropdown options appeared.";
          interruptedAt = stepNo;
          interruptReason = `fill_and_pick filled ${JSON.stringify(text)} into ${targetLabel}, but could not match dropdown option ${JSON.stringify(pick)}.${opts}`;
          stepRes = { isError: true, content: [] };
          break;
        }
        guard.noteInputAction(tabKey, { targetLabel, typedText: text, isCombobox: true });
        stepRes = textResult(`Filled ${JSON.stringify(text)} and picked option ${JSON.stringify(picked.optionText)} (field now ${JSON.stringify(picked.fieldValue ?? "")}).`);
        break;
      }
      case "press": {
        if (!step.key) { interruptedAt = stepNo; interruptReason = 'Step "press" requires key.'; stepRes = { isError: true, content: [] }; break; }
        targetLabel = step.key;
        if (!guardStep(stepNo, step.action, targetLabel, step.key)) break;
        stepRes = await port.press({ key: step.key, ...(tab ? { tab } : {}) });
        break;
      }
      case "select": {
        const target = await resolveTargetForStep(port, guard, tabKey, step, tab);
        if ("error" in target) { interruptedAt = stepNo; interruptReason = target.error; stepRes = { isError: true, content: [] }; break; }
        targetLabel = target.label;
        const vals = step.values ?? (step.text ? [step.text] : []);
        if (!guardStep(stepNo, step.action, targetLabel, vals.join(","))) break;
        const ran = await runWithStaleRebind(port, guard, tabKey, target.ref, tab, (override) => {
          const point = override?.point ?? (target.x !== undefined && target.y !== undefined ? { x: target.x, y: target.y } : undefined);
          const sel = override?.selector ?? target.selector;
          const refVal = override ? undefined : target.ref;
          if (!sel && !refVal && point) {
            return selectAtPoint(port, point, vals, tab);
          }
          return port.select({
            ...(sel ? { selector: sel } : { ref: refVal }),
            values: vals,
            ...(tab ? { tab } : {}),
          });
        });
        stepRes = ran.result;
        break;
      }
      case "check": {
        const target = await resolveTargetForStep(port, guard, tabKey, step, tab);
        if ("error" in target) { interruptedAt = stepNo; interruptReason = target.error; stepRes = { isError: true, content: [] }; break; }
        targetLabel = target.label;
        const checked = step.checked ?? true;
        if (!guardStep(stepNo, step.action, targetLabel, String(checked))) break;
        const ran = await runWithStaleRebind(port, guard, tabKey, target.ref, tab, (override) => {
          const point = override?.point ?? (target.x !== undefined && target.y !== undefined ? { x: target.x, y: target.y } : undefined);
          const sel = override?.selector ?? target.selector;
          const refVal = override ? undefined : target.ref;
          if (!sel && !refVal && point) {
            return checkAtPoint(port, point, checked, tab);
          }
          return port.check({
            ...(sel ? { selector: sel } : { ref: refVal }),
            checked,
            ...(tab ? { tab } : {}),
          });
        });
        stepRes = ran.result;
        break;
      }
      case "hover": {
        const target = await resolveTargetForStep(port, guard, tabKey, step, tab);
        if ("error" in target) { interruptedAt = stepNo; interruptReason = target.error; stepRes = { isError: true, content: [] }; break; }
        targetLabel = target.label;
        stepRes = await port.hover({
          ...(target.ref ? { ref: target.ref } : target.selector ? { selector: target.selector } : { x: target.x, y: target.y }),
          ...(tab ? { tab } : {}),
        });
        break;
      }
      case "scroll": {
        targetLabel = "scroll";
        stepRes = await port.scroll({
          ...(step.dx !== undefined ? { dx: step.dx } : {}),
          ...(step.dy !== undefined ? { dy: step.dy } : {}),
          ...(step.ref ? { ref: step.ref } : step.selector ? { selector: step.selector } : {}),
          ...(tab ? { tab } : {}),
        });
        break;
      }
      case "wait": {
        targetLabel = "wait";
        if (step.text !== undefined && !step.ref && !step.selector && !step.expectUrl) {
          stepRes = await waitForDeepText(port, {
            text: step.text,
            ...(step.ms !== undefined ? { ms: step.ms } : {}),
            ...(step.timeoutMs !== undefined ? { timeoutMs: Math.min(step.timeoutMs, 15_000) } : {}),
            ...(tab ? { tab } : {}),
          });
          break;
        }
        stepRes = await port.wait({
          ...(step.ms !== undefined ? { ms: step.ms } : {}),
          ...(step.text !== undefined ? { text: step.text } : {}),
          ...(step.ref ? { ref: step.ref } : step.selector ? { selector: step.selector } : {}),
          ...(step.expectUrl ? { urlIncludes: step.expectUrl } : {}),
          ...(step.timeoutMs !== undefined ? { timeoutMs: Math.min(step.timeoutMs, 15_000) } : {}),
          ...(tab ? { tab } : {}),
        });
        break;
      }
    }

    if (interruptedAt !== null) break;
    const outputText = engineResultText(stepRes).trim();
    if (stepRes.isError) {
      interruptedAt = stepNo;
      interruptReason = outputText || `Step ${stepNo} (${step.action}) failed.`;
      break;
    }

    const afterL0 = await evalJson<L0PageState>(port, settleAndProbeL0Expression(80, 900), tab);
    const diagNotes = guard.recordAndDiagnose(tabKey, {
      action: step.action,
      targetLabel,
      value: stepValue,
      beforeL0,
      afterL0,
      actionOutputText: outputText,
    });
    const shortOutput = outputText.split("\n")[0]?.slice(0, 140) || "ok";
    ledger.push(`Step ${stepNo} (${step.action} ${targetLabel}): ${shortOutput}`);
    for (const note of diagNotes) ledger.push(`  ${note}`);

    const assertionError = await checkAssertion(port, step, afterL0, tab);
    if (assertionError) {
      interruptedAt = stepNo;
      interruptReason = `Assertion failed after step ${stepNo}: ${assertionError}`;
      beforeL0 = afterL0;
      break;
    }

    const remainingSteps = steps.slice(i + 1);
    if (/opened a (?:alert|confirm|prompt) dialog|opened a dialog/i.test(outputText) && remainingSteps.length > 0) {
      interruptedAt = stepNo + 1;
      interruptReason = "A browser dialog opened; remaining steps skipped until dialog is answered.";
      beforeL0 = afterL0;
      break;
    }
    if (stopOnOverlay && afterL0 && (afterL0.mode === "auth_wall" || afterL0.mode === "modal_open") && startMode !== afterL0.mode && remainingSteps.length > 0) {
      interruptedAt = stepNo + 1;
      interruptReason = `Page entered ${afterL0.mode}; skipped remaining ${remainingSteps.length} step(s) so you can inspect the overlay.`;
      beforeL0 = afterL0;
      break;
    }
    if (step.action !== "open" && step.action !== "navigate" && afterL0 && startUrl && afterL0.url !== startUrl && remainingSteps.some((s) => s.ref !== undefined)) {
      interruptedAt = stepNo + 1;
      interruptReason = `Page navigated to ${afterL0.url}, invalidating refs in remaining steps.`;
      beforeL0 = afterL0;
      break;
    }
    beforeL0 = afterL0;
  }

  const finalL0 = beforeL0 ?? await evalJson<L0PageState>(port, L0_STATE_PROBE, tab);
  guard.noteL0(tabKey, finalL0);
  const completedCount = interruptedAt === null ? steps.length : Math.max(0, interruptedAt - 1);
  const summary = interruptedAt === null
    ? `Completed ${completedCount}/${steps.length} steps.`
    : `Stopped at step ${interruptedAt}/${steps.length} (${completedCount} completed): ${interruptReason}`;

  const parts: Array<string | null> = [
    summary,
    ledger.join("\n"),
    formatL0Header(finalL0),
    formatOverlayControls(finalL0),
  ];

  const wantSnap: SnapshotMode | null = input.snapshotAtEnd === true
    ? "compact"
    : input.snapshotAtEnd === false || input.snapshotAtEnd === "none"
      ? null
      : typeof input.snapshotAtEnd === "string"
        ? input.snapshotAtEnd
        : interruptedAt !== null
          ? "interactive"
          : null;

  if (wantSnap) {
    const snap = await port.snapshot(tab ? { tab } : {});
    if (!snap.isError) {
      const body = extractSnapshotBody(engineResultText(snap));
      const elements = parseSnapshotElements(body.tree);
      guard.recordSnapshot(tabKey, {
        url: finalL0?.url ?? "",
        mode: wantSnap,
        scope: "auto",
        elements,
        l0: finalL0,
      });
      const denoised = denoiseSnapshotTree(body.tree, { mode: wantSnap });
      parts.push([body.header, denoised.tree, body.footer].filter(Boolean).join("\n"));
    }
  }

  return textResult(...parts);
}
