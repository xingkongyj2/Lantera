import { randomBytes } from "node:crypto";

import type { Decider } from "../../decider/index.ts";
import type { BrowserEnginePort, EngineResult } from "../port.ts";
import { engineResultText, evalJson } from "../port.ts";
import { textResult } from "../shape.ts";
import { FrameworkGuard } from "./guard.ts";
import { checkAtPoint, fillAtPoint, selectAtPoint, typeAtPoint } from "./nested-actions.ts";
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
  pickOptionExpression,
  ROOTS_HELPER_JS,
  settleAndProbeL0Expression,
  type L0PageState,
  type PickOptionResult,
} from "./probes.ts";

export const FAST_SELECT_MIN_PTOP = 0.80;
export const FAST_SELECT_MIN_MARGIN = 0.25;
export const FAST_SELECT_TIMEOUT_MS = 2_500;
const MAX_CANDIDATES = 240;

export interface FastActStepInput {
  intent: string;
  action?: "click" | "fill" | "type" | "fill_and_pick" | "select" | "check" | "hover";
  text?: string;
  pick?: string;
  values?: string[];
  checked?: boolean;
  submit?: boolean;
}

export interface FastActInput {
  steps: FastActStepInput[];
  snapshotAtEnd?: "none" | SnapshotMode;
  confirmConsequential?: boolean;
  tab?: string;
}

interface CandidateItem {
  id: string;
  role: string;
  label: string;
  value: string;
  placeholder: string;
  selector: string;
  point: { x: number; y: number };
  inNestedRoot: boolean;
  inOverlay: boolean;
  isCombobox: boolean;
  disabled: boolean;
}

interface CandidateProbePayload {
  url: string;
  title: string;
  hasOverlay: boolean;
  candidates: CandidateItem[];
}

const hasNonAscii = (text: string) => [...text].some((char) => (char.codePointAt(0) ?? 0) > 0x7f);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const newToken = () => randomBytes(4).toString("hex");

/** Stamps up to 240 visible interactive candidates (overlay-first, piercing Shadow DOM and same-origin iframes). */
export function actCandidatesExpression(stamp: string): string {
  return `((stamp, maxCount) => {
    ${ROOTS_HELPER_JS}
    const clean = (s, max = 90) => String(s || "").replace(/\\s+/g, " ").trim().slice(0, max);
    const visibleIn = (el, doc) => {
      if (!el || el.nodeType !== 1) return false;
      const win = doc?.defaultView || window;
      const st = win.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const roleOf = (el) => {
      const explicit = (el.getAttribute("role") || "").trim().toLowerCase();
      if (explicit) return explicit;
      const tag = el.tagName.toLowerCase();
      if (tag === "a" && el.hasAttribute("href")) return "link";
      if (tag === "button") return "button";
      if (tag === "textarea") return "textbox";
      if (tag === "select") return "combobox";
      if (tag === "option") return "option";
      if (tag === "input") {
        const t = (el.getAttribute("type") || "text").toLowerCase();
        if (t === "checkbox") return "checkbox";
        if (t === "radio") return "radio";
        if (t === "submit" || t === "button" || t === "reset") return "button";
        if (t === "search") return "searchbox";
        return "textbox";
      }
      return tag;
    };
    const labelOf = (el, entry) => {
      const aria = el.getAttribute("aria-label");
      if (aria) return clean(aria, 70);
      if (el.id) {
        const lbl = entry.root.querySelector?.('label[for="' + CSS.escape(el.id) + '"]') || entry.doc.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (lbl) return clean(lbl.textContent, 70);
      }
      const wrap = el.closest?.("label");
      if (wrap) return clean(wrap.textContent, 70);
      if (el.tagName === "INPUT" && (el.type === "button" || el.type === "submit")) return clean(el.value, 70);
      return clean(el.getAttribute("placeholder") || el.getAttribute("title") || el.innerText || el.textContent || el.getAttribute("name"), 70);
    };
    const isCombo = (el, role) => {
      const ac = (el.getAttribute("aria-autocomplete") || "").toLowerCase();
      const ph = (el.getAttribute("placeholder") || "").toLowerCase();
      return role === "combobox" || Boolean(ac) || /简拼|全拼|回车键选中|上下键|autocomplete|选择/.test(ph);
    };

    for (const prev of document.querySelectorAll("[data-lantera-cand]")) prev.removeAttribute("data-lantera-cand");

    const allRoots = collectRoots(document);
    const overlays = queryAllRoots('dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"], [role="listbox"], .modal.show, .el-dialog, .ant-modal, .ac_results, .dropdown-menu', allRoots)
      .filter(({ el, entry }) => visibleIn(el, entry.doc) && el.getBoundingClientRect().width >= 80 && el.getBoundingClientRect().height >= 30);
    const searchEntries = overlays.length
      ? [
          ...overlays.map(({ el, entry }) => ({ root: el, doc: entry.doc, ox: entry.ox, oy: entry.oy, isTop: entry.isTop, inOverlay: true })),
          ...allRoots.map((entry) => ({ ...entry, inOverlay: false })),
        ]
      : allRoots.map((entry) => ({ ...entry, inOverlay: false }));
    const query = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="textbox"], [role="searchbox"], [role="combobox"], [role="option"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]';

    const seen = new Set();
    const candidates = [];
    let seq = 0;
    for (const entry of searchEntries) {
      let nodes = [];
      try { nodes = entry.root.querySelectorAll(query); } catch { nodes = []; }
      for (const el of nodes) {
        if (candidates.length >= maxCount) break;
        if (seen.has(el) || !visibleIn(el, entry.doc)) continue;
        seen.add(el);
        const role = roleOf(el);
        const label = labelOf(el, entry);
        const placeholder = clean(el.getAttribute("placeholder"), 50);
        const value = "value" in el && el.type !== "password" ? clean(el.value, 50) : "";
        if (!label && !placeholder && !value) continue;
        const id = "c" + (++seq);
        const attr = stamp + "-" + id;
        const isTopDoc = el.getRootNode?.() === document;
        if (isTopDoc) el.setAttribute("data-lantera-cand", attr);
        const r = el.getBoundingClientRect();
        candidates.push({
          id,
          role,
          label: label || placeholder || role,
          value,
          placeholder,
          selector: isTopDoc ? '[data-lantera-cand="' + attr + '"]' : "",
          point: {
            x: Math.max(1, Math.round(entry.ox + r.left + r.width / 2)),
            y: Math.max(1, Math.round(entry.oy + r.top + r.height / 2)),
          },
          inNestedRoot: !isTopDoc,
          inOverlay: entry.inOverlay,
          isCombobox: isCombo(el, role),
          disabled: Boolean(el.disabled) || el.getAttribute("aria-disabled") === "true",
        });
      }
      if (candidates.length >= maxCount) break;
    }
    return { url: location.href, title: clean(document.title, 120), hasOverlay: overlays.length > 0, candidates };
  })(${JSON.stringify(stamp)}, ${MAX_CANDIDATES})`;
}

function describeCandidate(c: CandidateItem): string {
  const parts = [`[${c.role}] ${c.label}`];
  if (c.placeholder && c.placeholder !== c.label) parts.push(`placeholder:${c.placeholder}`);
  if (c.value) parts.push(`value:${c.value}`);
  if (c.inOverlay) parts.push("in-overlay");
  if (c.disabled) parts.push("disabled");
  return parts.join(" ");
}

function inferAction(step: FastActStepInput): NonNullable<FastActStepInput["action"]> {
  if (step.action) return step.action;
  if (step.pick !== undefined) return "fill_and_pick";
  if (step.text !== undefined) return "fill";
  if (step.values !== undefined) return "select";
  if (step.checked !== undefined) return "check";
  return "click";
}

function scoreLocalCandidate(intent: string, action: string, c: CandidateItem): number {
  const q = intent.trim().toLowerCase();
  if (!q) return 0;
  const label = c.label.toLowerCase();
  const ph = c.placeholder.toLowerCase();
  let score = c.inOverlay ? 15 : 0;
  if (c.disabled) score -= 40;
  if (label === q || ph === q) score += 100;
  else if (label.startsWith(q) || ph.startsWith(q)) score += 70;
  else if (label.includes(q) || ph.includes(q)) score += 45;
  else {
    const tokens = q.split(/[\s,，/]+/).filter((t) => t.length >= 2);
    const hits = tokens.filter((t) => label.includes(t) || ph.includes(t)).length;
    if (hits > 0 && hits === tokens.length) score += 55;
    else if (hits > 0) score += 20 * hits;
  }
  const wantsInput = action === "fill" || action === "type" || action === "fill_and_pick";
  const isInput = c.role === "textbox" || c.role === "searchbox" || c.role === "combobox";
  if (wantsInput && isInput) score += 25;
  if (!wantsInput && (c.role === "button" || c.role === "link" || c.role === "option" || c.role === "tab")) score += 10;
  return score;
}

type SelectionOutcome =
  | { ok: true; candidate: CandidateItem; via: string; pTop?: number; margin?: number }
  | { ok: false; reason: string; topCandidates: string[] };

async function selectCandidate(
  step: FastActStepInput,
  action: string,
  payload: CandidateProbePayload,
  decider: Pick<Decider, "choose"> | undefined,
): Promise<SelectionOutcome> {
  const { candidates } = payload;
  if (!candidates.length) {
    return { ok: false, reason: "No visible interactive elements found on the page.", topCandidates: [] };
  }

  if (decider) {
    const options: Record<string, string> = {};
    for (const c of candidates) options[c.id] = describeCandidate(c);
    options.NONE = "No visible element matches the intent, or the page is blocked by a login modal, CAPTCHA, or error.";

    const decided = await decider.choose(
      "browserSelect",
      { url: payload.url, title: payload.title, hasOverlay: payload.hasOverlay, action, intent: step.intent },
      {
        instructions: `Select the single best interactive element for intent "${step.intent}" (action: ${action}). Prefer elements marked in-overlay when a modal/dropdown is open. Choose NONE if no element clearly matches or the page is blocked.`,
        options,
      },
      { timeoutMs: FAST_SELECT_TIMEOUT_MS },
    );

    if (decided.ok) {
      const { choice, pTop, margin, probabilities } = decided.answers;
      const ranked = Object.entries(probabilities)
        .filter(([k]) => k !== "NONE")
        .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
        .slice(0, 5)
        .map(([k, p]) => {
          const item = candidates.find((c) => c.id === k);
          return `${item ? describeCandidate(item) : k} (p=${(p ?? 0).toFixed(2)})`;
        });
      if (choice === "NONE") {
        return { ok: false, reason: `Decider selected NONE (pTop=${pTop.toFixed(2)}) — no clear matching control.`, topCandidates: ranked };
      }
      if (pTop < FAST_SELECT_MIN_PTOP || margin < FAST_SELECT_MIN_MARGIN) {
        return {
          ok: false,
          reason: `Decider confidence below safety gate (pTop=${pTop.toFixed(2)} < ${FAST_SELECT_MIN_PTOP} or margin=${margin.toFixed(2)} < ${FAST_SELECT_MIN_MARGIN}). Returning candidates instead of guessing.`,
          topCandidates: ranked,
        };
      }
      const picked = candidates.find((c) => c.id === choice);
      if (picked) return { ok: true, candidate: picked, via: `decider:${decided.provider}`, pTop, margin };
    }
  }

  const scored = candidates
    .map((c) => ({ c, score: scoreLocalCandidate(step.intent, action, c) }))
    .filter((x) => x.score >= 60)
    .sort((a, b) => b.score - a.score);
  const top5 = scored.slice(0, 5).map((x) => describeCandidate(x.c));
  if (!scored.length) {
    return {
      ok: false,
      reason: `No high-confidence local match for "${step.intent}" (configure a Decider under Settings → Decisions & extraction for fuzzy semantic selection, or pass ref/selector directly).`,
      topCandidates: candidates.slice(0, 5).map(describeCandidate),
    };
  }
  const best = scored[0]!;
  const second = scored[1];
  if (second && best.score - second.score < 20) {
    return {
      ok: false,
      reason: `Ambiguous local match for "${step.intent}" between multiple elements.`,
      topCandidates: top5,
    };
  }
  return { ok: true, candidate: best.c, via: "local-match" };
}

/**
 * Executes 1-8 semantic browser steps using System-1 Decider (calibrated probability gate)
 * or strict local fallback across any BrowserEnginePort. Never guesses on low confidence.
 */
export async function executeFastAct(
  port: BrowserEnginePort,
  guard: FrameworkGuard,
  tabKey: string,
  input: FastActInput,
  decider: Pick<Decider, "choose"> | undefined,
): Promise<EngineResult> {
  const { steps, tab } = input;
  const ledger: string[] = [];
  let interruptedAt: number | null = null;
  let interruptReason = "";
  let topCandidates: string[] = [];
  let lastAfterL0: L0PageState | null = null;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    const stepNo = i + 1;
    const action = inferAction(step);

    const payload = await evalJson<CandidateProbePayload>(port, actCandidatesExpression(newToken()), tab);
    if (!payload) {
      interruptedAt = stepNo;
      interruptReason = "Could not inspect interactive elements on the current page.";
      break;
    }

    const selection = await selectCandidate(step, action, payload, decider);
    if (!selection.ok) {
      interruptedAt = stepNo;
      interruptReason = selection.reason;
      topCandidates = selection.topCandidates;
      break;
    }

    const chosen = selection.candidate;
    const consequentialBlock = FrameworkGuard.checkConsequentialAction(action, chosen.label, {
      submit: step.submit,
      confirmed: input.confirmConsequential,
    });
    if (consequentialBlock) {
      interruptedAt = stepNo;
      interruptReason = consequentialBlock;
      break;
    }

    const beforeL0 = lastAfterL0 ?? guard.cachedL0(tabKey) ?? await evalJson<L0PageState>(port, L0_STATE_PROBE, tab);
    const circuitBlock = guard.checkCircuitBreaker(tabKey, {
      action,
      targetLabel: chosen.label,
      value: step.text,
      beforeL0,
    });
    if (circuitBlock) {
      interruptedAt = stepNo;
      interruptReason = circuitBlock;
      break;
    }

    let stepRes: EngineResult;
    const usePoint = chosen.inNestedRoot || !chosen.selector;

    if (action === "click") {
      stepRes = await port.click({
        ...(usePoint ? { x: chosen.point.x, y: chosen.point.y } : { selector: chosen.selector }),
        ...(tab ? { tab } : {}),
      });
    } else if (action === "hover") {
      stepRes = await port.hover({
        ...(usePoint ? { x: chosen.point.x, y: chosen.point.y } : { selector: chosen.selector }),
        ...(tab ? { tab } : {}),
      });
    } else if (action === "select") {
      const vals = step.values ?? (step.text ? [step.text] : []);
      stepRes = usePoint
        ? await selectAtPoint(port, chosen.point, vals, tab)
        : await port.select({ selector: chosen.selector, values: vals, ...(tab ? { tab } : {}) });
    } else if (action === "check") {
      const checked = step.checked ?? true;
      stepRes = usePoint
        ? await checkAtPoint(port, chosen.point, checked, tab)
        : await port.check({ selector: chosen.selector, checked, ...(tab ? { tab } : {}) });
    } else if (action === "type") {
      const text = step.text ?? "";
      stepRes = usePoint
        ? await typeAtPoint(port, chosen.point, text, { tab })
        : await port.type({ selector: chosen.selector, text, ...(tab ? { tab } : {}) });
      if (!stepRes.isError && text && !port.capabilities.nativeImeInput && hasNonAscii(text)) {
        await evalJson(port, imeDispatchExpression(text), tab);
      }
      if (!stepRes.isError) guard.noteInputAction(tabKey, { targetLabel: chosen.label, typedText: text, isCombobox: chosen.isCombobox });
    } else if (action === "fill") {
      const text = step.text ?? "";
      stepRes = usePoint
        ? await fillAtPoint(port, chosen.point, text, { submit: step.submit, tab })
        : await port.fill({ selector: chosen.selector, text, ...(step.submit ? { submit: true } : {}), ...(tab ? { tab } : {}) });
      if (!stepRes.isError && text && !port.capabilities.nativeImeInput && hasNonAscii(text)) {
        await evalJson(port, imeDispatchExpression(text), tab);
      }
      if (!stepRes.isError) guard.noteInputAction(tabKey, { targetLabel: chosen.label, typedText: text, isCombobox: chosen.isCombobox });
    } else {
      const text = step.text ?? "";
      const wantPick = step.pick ?? text;
      stepRes = usePoint
        ? await fillAtPoint(port, chosen.point, text, { tab })
        : await port.fill({ selector: chosen.selector, text, ...(tab ? { tab } : {}) });
      if (!stepRes.isError) {
        if (!port.capabilities.nativeImeInput) await evalJson(port, imeDispatchExpression(text), tab);
        let picked: PickOptionResult | null = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          if (attempt > 0) await sleep(160);
          picked = await evalJson<PickOptionResult>(port, pickOptionExpression(wantPick), tab);
          if (picked?.picked) break;
        }
        if (!picked?.picked && decider && picked?.visibleOptions.length) {
          const popupOptions: Record<string, string> = {};
          picked.visibleOptions.forEach((opt, idx) => { popupOptions[`o${idx + 1}`] = opt; });
          popupOptions.NONE = "None of the visible dropdown options match.";
          const popupPick = await decider.choose(
            "browserSelect",
            { intent: step.intent, typed: text, wantPick },
            { instructions: `Pick the dropdown option matching "${wantPick}" for "${step.intent}".`, options: popupOptions },
            { timeoutMs: FAST_SELECT_TIMEOUT_MS },
          );
          if (popupPick.ok && popupPick.answers.choice !== "NONE" && popupPick.answers.pTop >= FAST_SELECT_MIN_PTOP) {
            const chosenOptText = popupOptions[popupPick.answers.choice];
            if (chosenOptText) {
              picked = await evalJson<PickOptionResult>(port, pickOptionExpression(chosenOptText), tab);
            }
          }
        }
        if (!picked?.picked) {
          interruptedAt = stepNo;
          interruptReason = `Filled "${text}" into ${chosen.label}, but could not pick popup option "${wantPick}".`;
          topCandidates = picked?.visibleOptions ?? [];
          break;
        }
        guard.noteInputAction(tabKey, { targetLabel: chosen.label, typedText: text, isCombobox: true });
        stepRes = textResult(`Filled "${text}" and picked "${picked.optionText}" (field now "${picked.fieldValue ?? ""}").`);
      }
    }

    if (stepRes.isError) {
      interruptedAt = stepNo;
      interruptReason = engineResultText(stepRes) || `Step ${stepNo} failed.`;
      break;
    }

    const afterL0 = await evalJson<L0PageState>(port, settleAndProbeL0Expression(80, 900), tab);
    lastAfterL0 = afterL0;
    const diag = guard.recordAndDiagnose(tabKey, {
      action,
      targetLabel: chosen.label,
      value: step.text,
      beforeL0,
      afterL0,
      actionOutputText: engineResultText(stepRes),
    });
    const probText = selection.pTop !== undefined ? ` p=${selection.pTop.toFixed(2)}` : "";
    ledger.push(`Step ${stepNo} (${action} "${step.intent}" → ${chosen.label} via ${selection.via}${probText}): ${engineResultText(stepRes).split("\n")[0]?.slice(0, 120) || "ok"}`);
    for (const note of diag) ledger.push(`  ${note}`);

    if (afterL0 && (afterL0.mode === "auth_wall" || afterL0.mode === "modal_open") && beforeL0?.mode !== afterL0.mode && i < steps.length - 1) {
      interruptedAt = stepNo + 1;
      interruptReason = `Page entered ${afterL0.mode}; paused remaining ${steps.length - stepNo} step(s).`;
      break;
    }
  }

  const finalL0 = lastAfterL0 ?? await evalJson<L0PageState>(port, L0_STATE_PROBE, tab);
  guard.noteL0(tabKey, finalL0);
  const completed = interruptedAt === null ? steps.length : Math.max(0, interruptedAt - 1);
  const headline = interruptedAt === null
    ? `Completed ${completed}/${steps.length} semantic step(s).`
    : `Paused at step ${interruptedAt}/${steps.length} (${completed} completed): ${interruptReason}`;
  const candidateLine = topCandidates.length ? `Top candidates: ${topCandidates.join(" | ")}` : null;

  const parts: Array<string | null> = [
    headline,
    ledger.join("\n"),
    candidateLine,
    formatL0Header(finalL0),
    formatOverlayControls(finalL0),
  ];

  const wantSnap: SnapshotMode | null = input.snapshotAtEnd && input.snapshotAtEnd !== "none"
    ? input.snapshotAtEnd
    : null;
  if (wantSnap) {
    const snap = await port.snapshot(tab ? { tab } : {});
    if (!snap.isError) {
      const body = extractSnapshotBody(engineResultText(snap));
      const elements = parseSnapshotElements(body.tree);
      guard.recordSnapshot(tabKey, { url: finalL0?.url ?? "", mode: wantSnap, scope: "auto", elements, l0: finalL0 });
      const denoised = denoiseSnapshotTree(body.tree, { mode: wantSnap });
      parts.push([body.header, denoised.tree, body.footer].filter(Boolean).join("\n"));
    }
  }

  return textResult(...parts);
}
