import { controlStateSignature, transitionControlSignature, type ElementSignature, type SnapshotElement, type SnapshotMode } from "./observation.ts";
import type { L0PageState } from "./probes.ts";

interface SnapshotRecord {
  url: string;
  mode: SnapshotMode;
  scope: string;
  fingerprint: string;
  elements: SnapshotElement[];
  timestamp: number;
}

interface TransitionRecord {
  urlPath: string;
  beforeSig: string;
  afterSig: string;
  action: string;
  target: string;
  value: string;
}

interface RecentInputRecord {
  targetLabel: string;
  typedText: string;
  isCombobox: boolean;
  timestamp: number;
}

export interface SomTargetRecord {
  selector: string;
  point?: { x: number; y: number };
  inNestedRoot?: boolean;
  label: string;
  role: string;
}

interface TabGuardState {
  lastSnapshot: SnapshotRecord | null;
  lastL0: L0PageState | null;
  lastL0At: number;
  refMap: Map<string, ElementSignature>;
  somMap: Map<string, SomTargetRecord>;
  transitions: TransitionRecord[];
  transitionCounts: Map<string, number>;
  attemptTransitionMax: Map<string, number>;
  bounceCounts: Map<string, number>;
  navCounts: Map<string, number>;
  navAttemptMax: Map<string, number>;
  lastInput: RecentInputRecord | null;
  repeatClick: { key: string; count: number } | null;
}

const MAX_TRANSITIONS = 10;
const DEFAULT_L0_CACHE_TTL_MS = 5_000;

const STALE_REF_PATTERNS = [
  /stale-ref/i,
  /no longer on the page/i,
  /unknown ref/i,
  /element not found/i,
  /no element matches/i,
  /cannot find element/i,
  /not found/i,
];

const CONSEQUENTIAL_LABEL_PATTERNS = [
  /立即支付|确认支付|确认付款|立即付款|去支付|提交并支付|确认扣款|确认转账|立即转账|立即购买并支付/,
  /确认退票|立即退票|删除账号|注销账号|永久删除|清空数据|销毁数据/,
  /\b(?:pay\s+now|confirm\s+payment|submit\s+payment|authorize\s+payment|wire\s+transfer|confirm\s+transfer|delete\s+account|close\s+account|permanently\s+delete|confirm\s+refund)\b/i,
];

function urlPathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url;
  }
}

function normalizeRefKey(ref: string): string {
  const trimmed = ref.trim();
  return trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;
}

function attemptKeyOf(beforeSig: string, action: string, targetLabel: string, value: string): string {
  return `${beforeSig}|${action}|${targetLabel.trim().toLowerCase()}|${value}`;
}

/**
 * Engine-agnostic per-session state machine providing 0-token guards:
 * - No-op snapshot dedup and short-lived L0 state caching
 * - Cached ref semantic signatures and Set-of-Mark coordinates (across Shadow DOM & iframes)
 * - Combobox/autocomplete blind-Enter interception
 * - Consequential irreversible payment/destructive action hardware gate
 * - Form bounce-back, silent no-op, A<->B state oscillation diagnostics, and 3rd-cycle hard circuit breaker
 */
export class FrameworkGuard {
  readonly #tabs = new Map<string, TabGuardState>();

  #tab(key: string): TabGuardState {
    let state = this.#tabs.get(key);
    if (!state) {
      state = {
        lastSnapshot: null,
        lastL0: null,
        lastL0At: 0,
        refMap: new Map(),
        somMap: new Map(),
        transitions: [],
        transitionCounts: new Map(),
        attemptTransitionMax: new Map(),
        bounceCounts: new Map(),
        navCounts: new Map(),
        navAttemptMax: new Map(),
        lastInput: null,
        repeatClick: null,
      };
      this.#tabs.set(key, state);
    }
    return state;
  }

  clearSession(sessionPrefix: string): void {
    for (const key of this.#tabs.keys()) {
      if (key === sessionPrefix || key.startsWith(`${sessionPrefix}:`)) {
        this.#tabs.delete(key);
      }
    }
  }

  lastSnapshot(tabKey: string): SnapshotRecord | null {
    return this.#tabs.get(tabKey)?.lastSnapshot ?? null;
  }

  lastL0(tabKey: string): L0PageState | null {
    return this.#tabs.get(tabKey)?.lastL0 ?? null;
  }

  noteL0(tabKey: string, l0: L0PageState | null): void {
    if (!l0) return;
    const state = this.#tab(tabKey);
    state.lastL0 = l0;
    state.lastL0At = Date.now();
  }

  /** Reuses the most recent post-action/post-snapshot L0 probe within `maxAgeMs` to cut redundant before-action evals. */
  cachedL0(tabKey: string, maxAgeMs = DEFAULT_L0_CACHE_TTL_MS): L0PageState | null {
    const state = this.#tabs.get(tabKey);
    if (!state?.lastL0) return null;
    if (Date.now() - state.lastL0At > maxAgeMs) return null;
    return state.lastL0;
  }

  /** Stores latest snapshot elements and indexes ref semantic signatures for stale-ref self-healing. */
  recordSnapshot(
    tabKey: string,
    info: { url: string; mode: SnapshotMode; scope: string; elements: SnapshotElement[]; l0: L0PageState | null },
  ): { fingerprint: string; previous: SnapshotRecord | null } {
    const state = this.#tab(tabKey);
    const previous = state.lastSnapshot;
    const fingerprint = controlStateSignature(info.url, info.elements, info.l0);
    const now = Date.now();
    state.lastSnapshot = {
      url: info.url,
      mode: info.mode,
      scope: info.scope,
      fingerprint,
      elements: info.elements,
      timestamp: now,
    };
    if (info.l0) {
      state.lastL0 = info.l0;
      state.lastL0At = now;
    }
    if (info.elements.length > 0) {
      state.refMap.clear();
      for (const el of info.elements) {
        state.refMap.set(normalizeRefKey(el.ref), el.signature);
      }
    }
    return { fingerprint, previous };
  }

  /** Returns a concise reuse notice when the page has not changed since the last equivalent snapshot. */
  checkNoOpSnapshot(
    tabKey: string,
    args: { mode: SnapshotMode; scope: string; includeImage?: boolean; save?: boolean },
    currentL0: L0PageState | null,
  ): string | null {
    if (args.includeImage || args.save || args.mode === "full" || args.mode === "diff") return null;
    const prev = this.#tabs.get(tabKey)?.lastSnapshot;
    if (!prev || !currentL0) return null;
    if (prev.mode !== args.mode || prev.scope !== args.scope) return null;
    if (currentL0.readyState !== "complete") return null;
    const currentFp = controlStateSignature(currentL0.url, prev.elements, currentL0);
    if (currentFp !== prev.fingerprint) return null;
    const lastL0 = this.#tabs.get(tabKey)?.lastL0;
    if (lastL0 && JSON.stringify(lastL0.activeForm) !== JSON.stringify(currentL0.activeForm)) return null;
    if (lastL0 && JSON.stringify(lastL0.popupOptions) !== JSON.stringify(currentL0.popupOptions)) return null;
    if (lastL0 && lastL0.mode !== currentL0.mode) return null;
    return `Unchanged since last snapshot (${prev.elements.length} refs still valid at ${currentL0.url}). Act directly on existing refs, use agent_browser_extract for tables/lists, or pass mode="full" / includeImage=true to force refresh.`;
  }

  lookupRef(tabKey: string, ref: string): ElementSignature | null {
    return this.#tabs.get(tabKey)?.refMap.get(normalizeRefKey(ref)) ?? null;
  }

  recordSomMarks(
    tabKey: string,
    marks: ReadonlyArray<{ id: string; selector: string; point?: { x: number; y: number }; inNestedRoot?: boolean; label: string; role: string }>,
  ): void {
    const state = this.#tab(tabKey);
    state.somMap.clear();
    for (const mark of marks) {
      state.somMap.set(mark.id.toLowerCase(), {
        selector: mark.selector,
        ...(mark.point ? { point: mark.point } : {}),
        ...(mark.inNestedRoot ? { inNestedRoot: true } : {}),
        label: mark.label,
        role: mark.role,
      });
    }
  }

  lookupSomSelector(tabKey: string, ref: string): SomTargetRecord | null {
    return this.#tabs.get(tabKey)?.somMap.get(normalizeRefKey(ref).toLowerCase()) ?? null;
  }

  static isStaleRefError(text: string): boolean {
    return STALE_REF_PATTERNS.some((pattern) => pattern.test(text));
  }

  /**
   * Code-level safety gate refusing unconfirmed clicks or form-submitting fills on irreversible
   * payment, wire-transfer, refund, or account-deletion controls.
   */
  static checkConsequentialAction(
    action: string,
    targetLabel: string,
    options: { submit?: boolean; confirmed?: boolean } = {},
  ): string | null {
    if (options.confirmed) return null;
    const triggers = action === "click" || (action === "fill" && options.submit === true);
    if (!triggers) return null;
    const label = targetLabel.trim();
    if (!label) return null;
    if (!CONSEQUENTIAL_LABEL_PATTERNS.some((pattern) => pattern.test(label))) return null;
    return `[Consequential Action Gate] Blocked unconfirmed irreversible action on ${JSON.stringify(label)}. Ask the user for explicit approval first (or let them complete payment/deletion in the browser panel), and pass confirmConsequential=true only after user confirmation.`;
  }

  noteInputAction(tabKey: string, info: { targetLabel: string; typedText: string; isCombobox: boolean }): void {
    const state = this.#tab(tabKey);
    state.lastInput = { ...info, timestamp: Date.now() };
  }

  /**
   * Prevents blind Enter from confirming a mismatched default suggestion in an autocomplete/combobox
   * (e.g. typed "潜江" while option "北京北" is highlighted).
   */
  checkBlindEnter(tabKey: string, key: string, l0: L0PageState | null): string | null {
    if (key.toLowerCase() !== "enter" || !l0) return null;
    const state = this.#tabs.get(tabKey);
    const recent = state?.lastInput;
    if (!recent || Date.now() - recent.timestamp > 30_000) return null;
    const isCombo = recent.isCombobox || l0.focus?.isCombobox === true || l0.mode === "dropdown_open";
    if (!isCombo || l0.popupOptions.length === 0) return null;
    const highlighted = l0.popupOptions.filter((opt) => opt.selected || opt.focused);
    if (!highlighted.length) return null;
    const wanted = recent.typedText.trim().toLowerCase();
    if (!wanted) return null;
    const matched = highlighted.some((opt) => opt.text.toLowerCase().includes(wanted));
    if (matched) return null;
    const shown = l0.popupOptions.slice(0, 8).map((o) => `${o.text}${o.selected || o.focused ? " (highlighted)" : ""}`).join(", ");
    return `[Framework Guard] Blocked Enter: the highlighted dropdown option (${highlighted.map((o) => JSON.stringify(o.text)).join(", ")}) does not match what you typed (${JSON.stringify(recent.typedText)}). Visible options: [${shown}]. Click the matching option directly or use agent_browser_run with action "fill_and_pick" (or try pinyin/initials if the list did not filter).`;
  }

  /**
   * Hard circuit breaker refusing the >=3rd identical execution of an oscillating or repeatedly
   * bouncing action from the exact same control state, forcing a strategy switch instead of burning turns.
   */
  checkCircuitBreaker(
    tabKey: string,
    info: { action: string; targetLabel: string; value?: string; beforeL0: L0PageState | null },
  ): string | null {
    if (!info.beforeL0) return null;
    const state = this.#tabs.get(tabKey);
    if (!state) return null;
    const elements = state.lastSnapshot?.elements ?? [];
    const beforeSig = transitionControlSignature(info.beforeL0.url, elements, info.beforeL0);
    const aKey = attemptKeyOf(beforeSig, info.action, info.targetLabel, info.value ?? "");

    const priorTransitions = state.attemptTransitionMax.get(aKey) ?? 0;
    const priorBounces = state.bounceCounts.get(aKey) ?? 0;
    if (priorTransitions >= 2 || priorBounces >= 2) {
      return `[Circuit Breaker] Refused repeating ${info.action} on ${JSON.stringify(info.targetLabel)} (cycle #${Math.max(priorTransitions, priorBounces) + 1} from identical control state). Previous identical attempts oscillated or bounced back without net progress. Switch strategy now: use agent_browser_run with action="fill_and_pick", click a visible popup option directly, or inspect active modals/alerts.`;
    }

    const beforePath = urlPathOf(info.beforeL0.url);
    const navPrefix = `${beforePath}|${info.action}|${info.targetLabel.trim().toLowerCase()}`;
    const priorNavLoops = state.navAttemptMax.get(navPrefix) ?? 0;
    if (priorNavLoops >= 2) {
      return `[Circuit Breaker] Refused repeating navigation loop via ${info.action} on ${JSON.stringify(info.targetLabel)} (cycle #${priorNavLoops + 1} from ${beforePath}). Verify prerequisites, sign-in state, or error messages before navigating again.`;
    }
    return null;
  }

  /**
   * Records a state transition and returns root-cause diagnostic hints for:
   * - Form value bounce-back
   * - Silent no-op actions
   * - A <-> B state oscillation (immune to banner/carousel churn)
   * - Repeated clicking / blind pagination (>= 3 consecutive clicks on the same control)
   */
  recordAndDiagnose(
    tabKey: string,
    info: {
      action: string;
      targetLabel: string;
      value?: string;
      beforeL0: L0PageState | null;
      afterL0: L0PageState | null;
      actionOutputText: string;
    },
  ): string[] {
    const state = this.#tab(tabKey);
    const notes: string[] = [];
    const elements = state.lastSnapshot?.elements ?? [];
    const beforeSig = info.beforeL0 ? transitionControlSignature(info.beforeL0.url, elements, info.beforeL0) : "";
    const afterSig = info.afterL0 ? transitionControlSignature(info.afterL0.url, elements, info.afterL0) : "";
    if (info.afterL0) {
      state.lastL0 = info.afterL0;
      state.lastL0At = Date.now();
    }

    let bouncedBack = false;
    if (info.afterL0) {
      const checkField = (label: string, typedRaw: string, verb: string) => {
        const typed = typedRaw.trim();
        if (!typed) return;
        const focusedVal = info.afterL0!.focus?.value?.trim() ?? "";
        const matchingField = info.afterL0!.activeForm.find((f) =>
          label && f.label.toLowerCase().includes(label.toLowerCase()),
        );
        const fallbackField = !matchingField && !focusedVal && info.afterL0!.activeForm.length === 1
          ? info.afterL0!.activeForm[0]
          : undefined;
        const actualVal = matchingField?.value ?? (focusedVal || fallbackField?.value || "");
        if (actualVal && !actualVal.toLowerCase().includes(typed.toLowerCase()) && !typed.toLowerCase().includes(actualVal.toLowerCase())) {
          bouncedBack = true;
          notes.push(`[Diagnosis] Field value bounced back to ${JSON.stringify(actualVal)} instead of ${JSON.stringify(typed)} after ${verb}. This control likely requires selecting an option from its popup list (use fill_and_pick in agent_browser_run).`);
        }
      };
      if ((info.action === "fill" || info.action === "type") && info.value) {
        checkField(info.targetLabel, info.value, info.action);
      } else if (
        (info.action === "press" || info.action === "click")
        && state.lastInput
        && Date.now() - state.lastInput.timestamp <= 30_000
        && info.beforeL0
        && urlPathOf(info.beforeL0.url) === urlPathOf(info.afterL0.url)
      ) {
        const recent = state.lastInput;
        state.lastInput = null;
        checkField(recent.targetLabel, recent.typedText, `${info.action} (following fill/type)`);
      }
    }

    if (bouncedBack && beforeSig) {
      const aKey = attemptKeyOf(beforeSig, info.action, info.targetLabel, info.value ?? "");
      state.bounceCounts.set(aKey, (state.bounceCounts.get(aKey) ?? 0) + 1);
    }

    if (beforeSig && afterSig) {
      const beforePath = urlPathOf(info.beforeL0?.url ?? "");
      const afterPath = urlPathOf(info.afterL0?.url ?? "");
      const record: TransitionRecord = {
        urlPath: afterPath,
        beforeSig,
        afterSig,
        action: info.action,
        target: info.targetLabel,
        value: info.value ?? "",
      };
      state.transitions.push(record);
      if (state.transitions.length > MAX_TRANSITIONS) state.transitions.shift();

      const silentNoOp = beforeSig === afterSig
        && !/page is now|appeared|disappeared|opened a|dialog/i.test(info.actionOutputText)
        && (info.action === "click" || info.action === "press");
      if (silentNoOp && info.afterL0?.readyState === "complete") {
        notes.push(`[Diagnosis] ${info.action} produced no observable change in URL, form values, popups, or alerts (silent no-op). Verify whether a prerequisite field, dropdown confirmation, or overlay is blocking progress.`);
      }

      let oscillated = false;
      if (beforeSig !== afterSig) {
        const aKey = attemptKeyOf(beforeSig, info.action, info.targetLabel, info.value ?? "");
        const tKey = `${aKey}|${afterSig}`;
        const repeatCount = (state.transitionCounts.get(tKey) ?? 0) + 1;
        state.transitionCounts.set(tKey, repeatCount);
        const prevMax = state.attemptTransitionMax.get(aKey) ?? 0;
        if (repeatCount > prevMax) state.attemptTransitionMax.set(aKey, repeatCount);
        if (repeatCount >= 2) oscillated = true;

        const moving = state.transitions.filter((t) => t.beforeSig !== t.afterSig);
        if (moving.length >= 3) {
          const a = moving.at(-3);
          const b = moving.at(-2);
          const c = moving.at(-1);
          if (a && b && c && c.afterSig === b.beforeSig && (a.beforeSig === b.beforeSig || a.afterSig === c.afterSig)) {
            oscillated = true;
          }
        }
      }
      if (oscillated) {
        notes.push(`[Diagnosis] State oscillation detected (controls alternating back and forth without net progress, e.g. value bouncing back). Stop repeating the same sequence and switch strategy (use fill_and_pick, click a dropdown option directly, or inspect alerts/overlays).`);
      }

      if (beforePath && afterPath && beforePath !== afterPath) {
        const navPrefix = `${beforePath}|${info.action}|${info.targetLabel.trim().toLowerCase()}`;
        const navKey = `${navPrefix}|${afterPath}`;
        const navCount = (state.navCounts.get(navKey) ?? 0) + 1;
        state.navCounts.set(navKey, navCount);
        const prevNavMax = state.navAttemptMax.get(navPrefix) ?? 0;
        if (navCount > prevNavMax) state.navAttemptMax.set(navPrefix, navCount);
        if (navCount >= 2) {
          notes.push(`[Diagnosis] Repeated navigation loop detected (${beforePath} → ${afterPath}, ${navCount}x). Stop bouncing between pages and verify prerequisites or sign-in state.`);
        }
      }
    }

    if (info.action === "click" && info.targetLabel) {
      const key = `${urlPathOf(info.afterL0?.url ?? "")}|${info.targetLabel.toLowerCase()}`;
      if (state.repeatClick?.key === key) {
        state.repeatClick.count += 1;
      } else {
        state.repeatClick = { key, count: 1 };
      }
      if (state.repeatClick.count >= 3) {
        notes.push(`[Diagnosis] Clicked ${JSON.stringify(info.targetLabel)} ${state.repeatClick.count} times in a row on this page. Avoid blind pagination or repeated clicking; use search/filter input, fill_and_pick, or agent_browser_extract instead.`);
      }
    } else if (info.action !== "snapshot" && info.action !== "wait") {
      state.repeatClick = null;
    }

    return notes;
  }
}
