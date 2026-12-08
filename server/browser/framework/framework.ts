import type { AppConfig } from "../../config.ts";
import type { Decider } from "../../decider/index.ts";
import type { BrowserEnginePort, EngineResult } from "../port.ts";
import { engineResultText, evalJson } from "../port.ts";
import { errorResult, textResult, withParts } from "../shape.ts";
import { parseToolCall, TOOL_LIST, type ToolCall } from "../tools.ts";
import { executeDelegate } from "./delegate.ts";
import { executeExtract } from "./extract.ts";
import { executeFastAct } from "./fast-select.ts";
import { FrameworkGuard, type SomTargetRecord } from "./guard.ts";
import { checkAtPoint, fillAtPoint, selectAtPoint, typeAtPoint, waitForDeepText } from "./nested-actions.ts";
import {
  computeElementDelta,
  denoiseSnapshotTree,
  extractSnapshotBody,
  formatL0Header,
  formatOverlayControls,
  parseSnapshotElements,
  type SnapshotMode,
} from "./observation.ts";
import { SitePlaybookStore } from "./playbook.ts";
import {
  imeDispatchExpression,
  L0_STATE_PROBE,
  scopedSnapshotExpression,
  settleAndProbeL0Expression,
  type L0PageState,
  type ScopedSnapshotPayload,
} from "./probes.ts";
import { executeAnnotatedScreenshot } from "./som.ts";
import { attemptStaleRefRebind, executeTransaction } from "./transaction.ts";
import { SiteWorkflowStore } from "./workflow.ts";
import { completeWorkerJson, resolveWorkerEndpoint, type WorkerCompleteFn } from "./worker-model.ts";

export interface BrowserFrameworkOptions {
  /** Optional System-1 Decider for sub-second `agent_browser_act` element selection. */
  decider?: Pick<Decider, "choose">;
  /** Live config accessor used to resolve fast API models for `agent_browser_delegate`. */
  config?: () => AppConfig;
  /** Data directory for persisting lightweight per-domain Site Playbook hints and semantic workflows. */
  dataDir?: string;
  /** Optional override for `agent_browser_delegate` LLM calls (primarily for deterministic testing). */
  workerComplete?: WorkerCompleteFn;
  fetchImpl?: typeof fetch;
}

const hasNonAscii = (text: string) => [...text].some((char) => (char.codePointAt(0) ?? 0) > 0x7f);

function tabKeyOf(port: BrowserEnginePort, tab: string | undefined): string {
  return `${port.session}:${tab ?? "front"}`;
}

/**
 * Engine-agnostic browser agent framework.
 * Exposes one uniform tool catalog and applies tiered L0/L1/L2 observation, smart DOM quiescence,
 * Shadow-DOM & same-origin iframe traversal, transactional micro-programs, multi-tab structured extraction,
 * System-1 Decider semantic selection, on-demand Set-of-Mark visual grounding, isolated O(1) sub-agent delegation,
 * 0-token parameterized workflow replay, consequential action gates, and hard anti-oscillation circuit breakers
 * identically across every BrowserEnginePort adapter.
 */
export class BrowserFramework {
  readonly #guard = new FrameworkGuard();
  readonly #decider?: Pick<Decider, "choose">;
  readonly #config?: () => AppConfig;
  readonly #playbook: SitePlaybookStore;
  readonly #workflows: SiteWorkflowStore;
  readonly #workerComplete?: WorkerCompleteFn;
  readonly #fetchImpl?: typeof fetch;

  constructor(options: BrowserFrameworkOptions = {}) {
    this.#decider = options.decider;
    this.#config = options.config;
    this.#playbook = new SitePlaybookStore(options.dataDir);
    this.#workflows = new SiteWorkflowStore(options.dataDir);
    this.#workerComplete = options.workerComplete;
    this.#fetchImpl = options.fetchImpl;
  }

  get playbook(): SitePlaybookStore {
    return this.#playbook;
  }

  get workflows(): SiteWorkflowStore {
    return this.#workflows;
  }

  toolsList(): { tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> } {
    return { tools: TOOL_LIST.map((tool) => ({ ...tool })) };
  }

  clearSession(session: string): void {
    this.#guard.clearSession(session);
  }

  async executeCall(port: BrowserEnginePort, rawName: unknown, rawArgs: unknown): Promise<EngineResult> {
    const parsed = parseToolCall(rawName, rawArgs);
    if (!parsed.ok) return errorResult(parsed.error);
    return this.#dispatch(port, parsed.call);
  }

  #resolveSomInput<T extends { ref?: string; selector?: string; x?: number; y?: number }>(
    tabKey: string,
    input: T,
  ): { input: T; som?: SomTargetRecord } {
    if (!input.ref) return { input };
    const som = this.#guard.lookupSomSelector(tabKey, input.ref);
    if (!som) return { input };
    if (som.inNestedRoot && som.point) {
      return {
        input: { ...input, ref: undefined, selector: undefined, x: som.point.x, y: som.point.y },
        som,
      };
    }
    return {
      input: { ...input, ref: undefined, selector: som.selector },
      som,
    };
  }

  async #beforeL0(port: BrowserEnginePort, tabKey: string, tab?: string): Promise<L0PageState | null> {
    return this.#guard.cachedL0(tabKey) ?? evalJson<L0PageState>(port, L0_STATE_PROBE, tab);
  }

  async #dispatch(port: BrowserEnginePort, call: ToolCall): Promise<EngineResult> {
    switch (call.name) {
      case "agent_browser_run": {
        const tabKey = tabKeyOf(port, call.input.tab);
        return executeTransaction(port, this.#guard, tabKey, call.input);
      }
      case "agent_browser_act": {
        const tabKey = tabKeyOf(port, call.input.tab);
        return executeFastAct(port, this.#guard, tabKey, call.input, this.#decider);
      }
      case "agent_browser_delegate": {
        const complete: WorkerCompleteFn | null = this.#workerComplete
          ?? (() => {
            const endpoint = resolveWorkerEndpoint(this.#config?.());
            if (!endpoint) return null;
            return (messages, options) => completeWorkerJson(endpoint, messages, { ...options, fetchImpl: this.#fetchImpl });
          })();
        return executeDelegate(port, call.input, {
          executeTool: (name, args) => this.executeCall(port, name, args),
          complete,
          playbook: this.#playbook,
          workflows: this.#workflows,
        });
      }
      case "agent_browser_extract": {
        return executeExtract(port, call.input);
      }
      case "agent_browser_open": {
        const result = await port.open(call.input);
        if (result.isError) return result;
        const tabKey = tabKeyOf(port, call.input.tab === "new" ? undefined : call.input.tab);
        const l0 = await evalJson<L0PageState>(port, L0_STATE_PROBE, call.input.tab === "new" ? undefined : call.input.tab);
        const shaped = this.#shapeSnapshotResult(port, tabKey, result, { mode: "compact", scope: "auto", l0 });
        const playbookHint = l0?.url ? this.#playbook.formatPromptHint(l0.url) : null;
        return withParts(shaped, playbookHint);
      }
      case "agent_browser_snapshot": {
        const mode: SnapshotMode = call.input.mode ?? "compact";
        const scope = call.input.scope ?? "auto";
        const tabKey = tabKeyOf(port, call.input.tab);
        const currentL0 = await evalJson<L0PageState>(port, L0_STATE_PROBE, call.input.tab);
        this.#guard.noteL0(tabKey, currentL0);

        const explicitSelector = call.input.selector
          ?? (call.input.ref ? this.#guard.lookupSomSelector(tabKey, call.input.ref)?.selector || undefined : undefined);
        if (explicitSelector || (scope === "viewport" && !port.capabilities.nativeScopedSnapshot && !call.input.includeImage && !call.input.save)) {
          const scoped = await evalJson<ScopedSnapshotPayload>(
            port,
            scopedSnapshotExpression({
              ...(explicitSelector ? { selector: explicitSelector } : {}),
              scope: explicitSelector ? "subtree" : "viewport",
            }),
            call.input.tab,
          );
          if (scoped?.found) {
            const label = explicitSelector ? `subtree ${explicitSelector}` : "viewport";
            const body = scoped.lines.length
              ? scoped.lines.join("\n")
              : `(no visible interactive elements inside ${label})`;
            return textResult(
              formatL0Header(currentL0),
              `Scoped snapshot (${label}, ${scoped.count} controls):\n${body}`,
            );
          }
          if (explicitSelector) {
            return errorResult(`No visible element matches selector ${JSON.stringify(explicitSelector)} for scoped snapshot.`);
          }
        }

        const noOp = this.#guard.checkNoOpSnapshot(
          tabKey,
          { mode, scope, includeImage: call.input.includeImage, save: call.input.save },
          currentL0,
        );
        if (noOp) {
          return textResult(noOp, formatL0Header(currentL0));
        }

        const result = await port.snapshot({
          ...(call.input.includeImage !== undefined ? { includeImage: call.input.includeImage } : {}),
          ...(call.input.save !== undefined ? { save: call.input.save } : {}),
          ...(call.input.tab ? { tab: call.input.tab } : {}),
        });
        if (result.isError) return result;
        return this.#shapeSnapshotResult(port, tabKey, result, { mode, scope, l0: currentL0 });
      }
      case "agent_browser_screenshot": {
        if (call.input.annotate === true) {
          const tabKey = tabKeyOf(port, call.input.tab);
          return executeAnnotatedScreenshot(port, this.#guard, tabKey, {
            fullPage: call.input.fullPage,
            tab: call.input.tab,
          });
        }
        return port.screenshot(call.input);
      }
      case "agent_browser_click": {
        const tabKey = tabKeyOf(port, call.input.tab);
        const beforeL0 = await this.#beforeL0(port, tabKey, call.input.tab);
        const { input: resolvedInput, som } = this.#resolveSomInput(tabKey, call.input);
        const targetLabel = som?.label
          || (call.input.ref ? this.#guard.lookupRef(tabKey, call.input.ref)?.name : undefined)
          || call.input.ref || call.input.selector || `${call.input.x ?? 0},${call.input.y ?? 0}`;

        const consequential = FrameworkGuard.checkConsequentialAction("click", targetLabel, {
          confirmed: call.input.confirmConsequential,
        });
        if (consequential) return errorResult(consequential);

        const circuit = this.#guard.checkCircuitBreaker(tabKey, { action: "click", targetLabel, beforeL0 });
        if (circuit) return errorResult(circuit);

        const { confirmConsequential: _confirm, ...clickArgs } = resolvedInput;
        let result = await port.click(clickArgs);
        let reboundNote: string | null = null;
        if (result.isError && clickArgs.ref && FrameworkGuard.isStaleRefError(engineResultText(result))) {
          const rebound = await attemptStaleRefRebind(port, this.#guard, tabKey, clickArgs.ref, clickArgs.tab);
          if (rebound) {
            result = await port.click({
              ...clickArgs,
              ref: undefined,
              ...(rebound.selector ? { selector: rebound.selector } : rebound.point ? { x: rebound.point.x, y: rebound.point.y } : {}),
            });
            if (!result.isError) reboundNote = `[Self-Healed] Auto-rebound stale ${clickArgs.ref} to ${JSON.stringify(rebound.matchedLabel)}.`;
          }
        }
        return this.#afterAction(port, tabKey, result, {
          action: "click",
          targetLabel,
          beforeL0,
          tab: call.input.tab,
          extraNote: reboundNote,
        });
      }
      case "agent_browser_fill": {
        const tabKey = tabKeyOf(port, call.input.tab);
        const beforeL0 = await this.#beforeL0(port, tabKey, call.input.tab);
        const { input: resolvedInput, som } = this.#resolveSomInput(tabKey, call.input);
        const sig = call.input.ref ? this.#guard.lookupRef(tabKey, call.input.ref) : null;
        const targetLabel = som?.label || sig?.name || call.input.ref || call.input.selector || "field";

        const consequential = FrameworkGuard.checkConsequentialAction("fill", targetLabel, {
          submit: call.input.submit,
        });
        if (consequential) return errorResult(consequential);

        const circuit = this.#guard.checkCircuitBreaker(tabKey, {
          action: "fill",
          targetLabel,
          value: call.input.text,
          beforeL0,
        });
        if (circuit) return errorResult(circuit);

        let result: EngineResult;
        if (som?.inNestedRoot && som.point) {
          result = await fillAtPoint(port, som.point, call.input.text, { submit: call.input.submit, tab: call.input.tab });
        } else {
          result = await port.fill(resolvedInput);
        }
        let reboundNote: string | null = null;
        if (result.isError && resolvedInput.ref && FrameworkGuard.isStaleRefError(engineResultText(result))) {
          const rebound = await attemptStaleRefRebind(port, this.#guard, tabKey, resolvedInput.ref, resolvedInput.tab);
          if (rebound) {
            result = rebound.selector
              ? await port.fill({ ...resolvedInput, ref: undefined, selector: rebound.selector })
              : rebound.point
                ? await fillAtPoint(port, rebound.point, call.input.text, { submit: call.input.submit, tab: call.input.tab })
                : result;
            if (!result.isError) reboundNote = `[Self-Healed] Auto-rebound stale ${resolvedInput.ref} to ${JSON.stringify(rebound.matchedLabel)}.`;
          }
        }
        const isCombo = som?.role === "combobox" || sig?.role === "combobox" || beforeL0?.focus?.isCombobox === true;
        if (!result.isError && call.input.text && !port.capabilities.nativeImeInput && hasNonAscii(call.input.text)) {
          await evalJson(port, imeDispatchExpression(call.input.text), call.input.tab);
        }
        if (!result.isError) {
          this.#guard.noteInputAction(tabKey, { targetLabel, typedText: call.input.text, isCombobox: isCombo });
        }
        return this.#afterAction(port, tabKey, result, {
          action: "fill",
          targetLabel,
          value: call.input.text,
          beforeL0,
          tab: call.input.tab,
          extraNote: reboundNote,
        });
      }
      case "agent_browser_type": {
        const tabKey = tabKeyOf(port, call.input.tab);
        const beforeL0 = await this.#beforeL0(port, tabKey, call.input.tab);
        const { input: resolvedInput, som } = this.#resolveSomInput(tabKey, call.input);
        const sig = call.input.ref ? this.#guard.lookupRef(tabKey, call.input.ref) : null;
        const targetLabel = som?.label || sig?.name || call.input.ref || call.input.selector || beforeL0?.focus?.label || "focused";

        const circuit = this.#guard.checkCircuitBreaker(tabKey, {
          action: "type",
          targetLabel,
          value: call.input.text,
          beforeL0,
        });
        if (circuit) return errorResult(circuit);

        const result = som?.inNestedRoot && som.point
          ? await typeAtPoint(port, som.point, call.input.text, { clear: call.input.clear, tab: call.input.tab })
          : await port.type(resolvedInput);
        const isCombo = som?.role === "combobox" || sig?.role === "combobox" || beforeL0?.focus?.isCombobox === true;
        if (!result.isError && call.input.text && !port.capabilities.nativeImeInput && hasNonAscii(call.input.text)) {
          await evalJson(port, imeDispatchExpression(call.input.text), call.input.tab);
        }
        if (!result.isError) {
          this.#guard.noteInputAction(tabKey, { targetLabel, typedText: call.input.text, isCombobox: isCombo });
        }
        return this.#afterAction(port, tabKey, result, {
          action: "type",
          targetLabel,
          value: call.input.text,
          beforeL0,
          tab: call.input.tab,
        });
      }
      case "agent_browser_press": {
        const tabKey = tabKeyOf(port, call.input.tab);
        const beforeL0 = await this.#beforeL0(port, tabKey, call.input.tab);
        const blocked = this.#guard.checkBlindEnter(tabKey, call.input.key, beforeL0);
        if (blocked) return errorResult(blocked);
        const circuit = this.#guard.checkCircuitBreaker(tabKey, {
          action: "press",
          targetLabel: call.input.key,
          value: call.input.key,
          beforeL0,
        });
        if (circuit) return errorResult(circuit);
        const result = await port.press(call.input);
        return this.#afterAction(port, tabKey, result, {
          action: "press",
          targetLabel: call.input.key,
          value: call.input.key,
          beforeL0,
          tab: call.input.tab,
        });
      }
      case "agent_browser_select": {
        const tabKey = tabKeyOf(port, call.input.tab);
        const beforeL0 = await this.#beforeL0(port, tabKey, call.input.tab);
        const { input: resolvedInput, som } = this.#resolveSomInput(tabKey, call.input);
        const targetLabel = som?.label || call.input.ref || call.input.selector || "select";
        const circuit = this.#guard.checkCircuitBreaker(tabKey, {
          action: "select",
          targetLabel,
          value: call.input.values.join(","),
          beforeL0,
        });
        if (circuit) return errorResult(circuit);
        const result = som?.inNestedRoot && som.point
          ? await selectAtPoint(port, som.point, call.input.values, call.input.tab)
          : await port.select(resolvedInput);
        return this.#afterAction(port, tabKey, result, {
          action: "select",
          targetLabel,
          value: call.input.values.join(","),
          beforeL0,
          tab: call.input.tab,
        });
      }
      case "agent_browser_check": {
        const tabKey = tabKeyOf(port, call.input.tab);
        const beforeL0 = await this.#beforeL0(port, tabKey, call.input.tab);
        const { input: resolvedInput, som } = this.#resolveSomInput(tabKey, call.input);
        const targetLabel = som?.label || call.input.ref || call.input.selector || "checkbox";
        const circuit = this.#guard.checkCircuitBreaker(tabKey, { action: "check", targetLabel, beforeL0 });
        if (circuit) return errorResult(circuit);
        const result = som?.inNestedRoot && som.point
          ? await checkAtPoint(port, som.point, call.input.checked ?? true, call.input.tab)
          : await port.check(resolvedInput);
        return this.#afterAction(port, tabKey, result, {
          action: "check",
          targetLabel,
          beforeL0,
          tab: call.input.tab,
        });
      }
      case "agent_browser_hover": {
        const tabKey = tabKeyOf(port, call.input.tab);
        const { input: resolvedInput } = this.#resolveSomInput(tabKey, call.input);
        return port.hover(resolvedInput);
      }
      case "agent_browser_navigate": {
        const tabKey = tabKeyOf(port, call.input.tab);
        const res = await port.navigate(call.input);
        if (!res.isError) {
          const l0 = await evalJson<L0PageState>(port, L0_STATE_PROBE, call.input.tab);
          this.#guard.noteL0(tabKey, l0);
        }
        return res;
      }
      case "agent_browser_read":
        return port.read(call.input);
      case "agent_browser_drag":
        return port.drag(call.input);
      case "agent_browser_scroll":
        return port.scroll(call.input);
      case "agent_browser_upload":
        return port.upload(call.input);
      case "agent_browser_wait": {
        if (
          call.input.text !== undefined
          && !call.input.ref
          && !call.input.selector
          && !call.input.gone
          && !call.input.urlIncludes
          && !call.input.load
        ) {
          return waitForDeepText(port, {
            text: call.input.text,
            ...(call.input.ms !== undefined ? { ms: call.input.ms } : {}),
            ...(call.input.timeoutMs !== undefined ? { timeoutMs: call.input.timeoutMs } : {}),
            ...(call.input.tab ? { tab: call.input.tab } : {}),
          });
        }
        return port.wait(call.input);
      }
      case "agent_browser_eval":
        return port.eval(call.input);
      case "agent_browser_dialog":
        return port.dialog(call.input);
      case "agent_browser_tabs":
        return port.tabs(call.input);
      case "agent_browser_status":
        return port.status({ ...(call.input.tab ? { tab: call.input.tab } : {}), ...(call.as ? { as: call.as } : {}) });
      case "agent_browser_close": {
        const res = await port.close(call.input);
        if (!call.input.tab) this.#guard.clearSession(port.session);
        return res;
      }
      case "restart_browser": {
        const res = await port.restart();
        this.#guard.clearSession(port.session);
        return res;
      }
    }
  }

  #shapeSnapshotResult(
    port: BrowserEnginePort,
    tabKey: string,
    raw: EngineResult,
    options: { mode: SnapshotMode; scope: string; l0: L0PageState | null },
  ): EngineResult {
    const rawText = engineResultText(raw);
    const body = extractSnapshotBody(rawText);
    const elements = parseSnapshotElements(body.tree);
    const { previous } = this.#guard.recordSnapshot(tabKey, {
      url: options.l0?.url ?? "",
      mode: options.mode,
      scope: options.scope,
      elements,
      l0: options.l0,
    });

    const overlayBlock = !port.capabilities.nativeScopedSnapshot ? formatOverlayControls(options.l0) : null;
    const l0Header = formatL0Header(options.l0);
    let mainBody: string;

    if (options.mode === "diff" && previous) {
      const delta = computeElementDelta(previous.elements, elements);
      mainBody = delta
        ? `${body.header ? `${body.header}\n` : ""}Changed elements since last snapshot:\n${delta}`
        : `No element changes since last snapshot (${elements.length} refs current).`;
    } else if (options.scope === "overlay" && overlayBlock) {
      mainBody = [body.header, overlayBlock].filter(Boolean).join("\n");
    } else {
      const denoised = denoiseSnapshotTree(body.tree, { mode: options.mode });
      mainBody = [body.header, overlayBlock, denoised.tree, body.footer].filter(Boolean).join("\n");
    }

    const finalText = [l0Header, mainBody].filter(Boolean).join("\n");
    const nonTextParts = raw.content.filter((part) => part.type !== "text");
    return {
      content: [{ type: "text", text: finalText }, ...nonTextParts],
    };
  }

  async #afterAction(
    port: BrowserEnginePort,
    tabKey: string,
    result: EngineResult,
    info: { action: string; targetLabel: string; value?: string; beforeL0: L0PageState | null; tab?: string; extraNote?: string | null },
  ): Promise<EngineResult> {
    const afterL0 = await evalJson<L0PageState>(port, settleAndProbeL0Expression(80, 900), info.tab);
    if (result.isError) {
      this.#guard.noteL0(tabKey, afterL0);
      const overlayHelp = formatOverlayControls(afterL0);
      return withParts(result, formatL0Header(afterL0), overlayHelp);
    }
    const diagNotes = this.#guard.recordAndDiagnose(tabKey, {
      action: info.action,
      targetLabel: info.targetLabel,
      value: info.value,
      beforeL0: info.beforeL0,
      afterL0,
      actionOutputText: engineResultText(result),
    });

    let dropdownHint: string | null = null;
    if ((info.action === "fill" || info.action === "type") && info.value && afterL0?.popupOptions.length) {
      const needle = info.value.trim().toLowerCase();
      const matched = afterL0.popupOptions.some((o) => o.text.toLowerCase().includes(needle));
      if (!matched) {
        dropdownHint = `[Dropdown Hint] Popup options did not filter to match ${JSON.stringify(info.value)}; try pinyin/initials, click a visible option directly, or use agent_browser_run fill_and_pick.`;
      }
    }

    if (afterL0?.url && diagNotes.some((n) => n.includes("bounced back"))) {
      this.#playbook.learn(afterL0.url, `${info.targetLabel} requires selecting an option from its popup list (use fill_and_pick).`);
    }

    return withParts(
      result,
      info.extraNote,
      formatL0Header(afterL0),
      dropdownHint,
      afterL0 && (afterL0.mode === "modal_open" || afterL0.mode === "auth_wall") && info.beforeL0?.mode !== afterL0.mode
        ? formatOverlayControls(afterL0)
        : null,
      ...diagNotes,
    );
  }
}
