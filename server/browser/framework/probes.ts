// Engine-agnostic DOM probes executed through BrowserEnginePort.eval so every engine
// (Chrome CDP, agent-browser, or future adapters) exposes uniform L0 state, Shadow-DOM and
// same-origin iframe traversal, smart DOM/fetch quiescence, late-bound resolution,
// dropdown option selection, IME event fallback, and structured extraction.

export interface L0FormField {
  label: string;
  value: string;
  type: string;
  isCombobox: boolean;
}

export interface L0PopupOption {
  text: string;
  selected: boolean;
  focused: boolean;
}

export interface L0OverlayControl {
  role: string;
  text: string;
  selector: string;
}

export interface L0PageState {
  url: string;
  title: string;
  readyState: string;
  mode: "auth_wall" | "modal_open" | "dropdown_open" | "loading" | "normal";
  focus: {
    role: string;
    label: string;
    tag: string;
    value: string;
    isCombobox: boolean;
  } | null;
  activeForm: L0FormField[];
  popupOptions: L0PopupOption[];
  alerts: string[];
  overlayControls: L0OverlayControl[];
}

export interface LateResolveQuery {
  role?: string;
  name?: string;
  text?: string;
  placeholder?: string;
  index?: number;
}

export interface LateResolveResult {
  ok: boolean;
  selector?: string;
  point?: { x: number; y: number };
  inNestedRoot?: boolean;
  matchedLabel?: string;
  isCombobox?: boolean;
  count?: number;
  candidates?: string[];
  reason?: string;
}

export interface PickOptionResult {
  picked: boolean;
  optionText?: string;
  fieldValue?: string;
  visibleOptions: string[];
}

export interface ExtractedPayload {
  kind: string;
  url: string;
  title: string;
  total: number;
  items: unknown[];
}

export interface ScopedSnapshotPayload {
  found: boolean;
  scope: string;
  count: number;
  lines: string[];
}

/**
 * Shared JS helper injected into page probes to recursively enumerate `document`,
 * open `shadowRoot` trees, and accessible same-origin `<iframe>`/`<frame>` documents,
 * along with viewport-coordinate translation across nested frame offsets.
 */
export const ROOTS_HELPER_JS = `
  const collectRoots = (topDoc = document) => {
    const entries = [];
    const seenDocs = new Set();
    const walk = (root, doc, ox, oy) => {
      entries.push({ root, doc, ox, oy, isTop: root === topDoc });
      let all = [];
      try { all = root.querySelectorAll ? [...root.querySelectorAll("*")] : []; } catch { all = []; }
      for (const el of all) {
        if (el.shadowRoot) {
          walk(el.shadowRoot, doc, ox, oy);
        }
        if (el.tagName === "IFRAME" || el.tagName === "FRAME") {
          try {
            const subDoc = el.contentDocument;
            if (subDoc && !seenDocs.has(subDoc)) {
              seenDocs.add(subDoc);
              const r = el.getBoundingClientRect();
              if (r.width > 1 && r.height > 1) {
                walk(subDoc, subDoc, ox + r.left, oy + r.top);
              }
            }
          } catch {}
        }
      }
    };
    seenDocs.add(topDoc);
    walk(topDoc, topDoc, 0, 0);
    return entries;
  };
  const deepActiveElement = (topDoc = document) => {
    let active = topDoc.activeElement;
    for (let depth = 0; active && depth < 12; depth++) {
      if (active.shadowRoot && active.shadowRoot.activeElement) {
        active = active.shadowRoot.activeElement;
        continue;
      }
      if (active.tagName === "IFRAME" || active.tagName === "FRAME") {
        try {
          const sub = active.contentDocument?.activeElement;
          if (sub) { active = sub; continue; }
        } catch {}
      }
      break;
    }
    return active;
  };
  const queryAllRoots = (selector, roots) => {
    const out = [];
    const seen = new Set();
    for (const entry of roots) {
      let list = [];
      try { list = entry.root.querySelectorAll(selector); } catch { list = []; }
      for (const el of list) {
        if (!seen.has(el)) { seen.add(el); out.push({ el, entry }); }
      }
    }
    return out;
  };
`;

const L0_BODY_JS = `
  ${ROOTS_HELPER_JS}
  const clean = (s, max = 80) => String(s || "").replace(/\\s+/g, " ").trim().slice(0, max);
  const visibleIn = (el, doc) => {
    if (!el || el.nodeType !== 1) return false;
    const win = doc?.defaultView || window;
    const style = win.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  };
  const labelOf = (el, root, doc) => {
    if (!el) return "";
    const aria = el.getAttribute("aria-label");
    if (aria) return clean(aria, 60);
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy && doc) {
      const txt = labelledBy.split(/\\s+/).map((id) => doc.getElementById(id)?.textContent || "").join(" ");
      if (txt.trim()) return clean(txt, 60);
    }
    if (el.id && root?.querySelector) {
      const lbl = root.querySelector('label[for="' + CSS.escape(el.id) + '"]') || doc?.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lbl) return clean(lbl.textContent, 60);
    }
    const wrapping = el.closest?.("label");
    if (wrapping) return clean(wrapping.textContent, 60);
    if (el.tagName === "INPUT" && (el.type === "button" || el.type === "submit")) return clean(el.value, 60);
    return clean(el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || el.textContent, 60);
  };
  const isCombo = (el) => {
    if (!el) return false;
    const role = (el.getAttribute("role") || "").toLowerCase();
    const ac = (el.getAttribute("aria-autocomplete") || "").toLowerCase();
    const hasPopup = (el.getAttribute("aria-haspopup") || "").toLowerCase();
    const ph = (el.getAttribute("placeholder") || "").toLowerCase();
    return role === "combobox" || Boolean(ac) || hasPopup === "listbox" || Boolean(el.getAttribute("list"))
      || /简拼|全拼|回车键选中|上下键|autocomplete|选择站点|城市/.test(ph);
  };
  const uniqueSelector = (el, entry) => {
    if (!el || el.nodeType !== 1 || !entry.isTop) return "";
    if (el.id) return "#" + CSS.escape(el.id);
    const name = el.getAttribute("name");
    if (name && document.querySelectorAll(el.tagName.toLowerCase() + '[name="' + CSS.escape(name) + '"]').length === 1) {
      return el.tagName.toLowerCase() + '[name="' + CSS.escape(name) + '"]';
    }
    const parts = [];
    let cur = el;
    for (let depth = 0; cur && cur.nodeType === 1 && depth < 5; depth++) {
      let part = cur.tagName.toLowerCase();
      if (cur.id) { parts.unshift("#" + CSS.escape(cur.id)); break; }
      const parent = cur.parentElement;
      if (parent) {
        const same = [...parent.children].filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(cur) + 1) + ")";
      }
      parts.unshift(part);
      cur = parent;
    }
    return parts.join(" > ");
  };

  const roots = collectRoots(document);
  const active = deepActiveElement(document);
  const activeDoc = active?.ownerDocument || document;
  const focus = active && active !== activeDoc.body && active !== activeDoc.documentElement
    ? {
        role: clean(active.getAttribute("role") || active.tagName.toLowerCase(), 30),
        label: labelOf(active, active.getRootNode?.() || activeDoc, activeDoc),
        tag: active.tagName.toLowerCase(),
        value: active.type === "password" ? "***" : clean("value" in active ? active.value : active.textContent, 80),
        isCombobox: isCombo(active),
      }
    : null;

  const activeForm = [];
  for (const { el, entry } of queryAllRoots("input, select, textarea", roots)) {
    if (activeForm.length >= 12) break;
    const type = (el.getAttribute("type") || el.tagName.toLowerCase()).toLowerCase();
    if (type === "hidden" || type === "submit" || type === "button" || type === "image") continue;
    if (!visibleIn(el, entry.doc)) continue;
    let val = "";
    if (type === "password") val = el.value ? "***" : "";
    else if (type === "checkbox" || type === "radio") val = el.checked ? "checked" : "unchecked";
    else if (el.tagName === "SELECT") val = clean(el.options?.[el.selectedIndex]?.text || el.value, 60);
    else val = clean(el.value, 60);
    const label = labelOf(el, entry.root, entry.doc);
    if (!label && !val) continue;
    activeForm.push({ label: label || type, value: val, type, isCombobox: isCombo(el) });
  }

  const popupOptions = [];
  const seenOpts = new Set();
  for (const { el, entry } of queryAllRoots('[role="option"], [role="listbox"] li, .ac_results li, .cityline, .dropdown-menu li, .el-select-dropdown__item, .ant-select-item-option, [class*="suggest"] li, [class*="dropdown"] [role="menuitem"], [id*="citem_"]', roots)) {
    if (popupOptions.length >= 12 || !visibleIn(el, entry.doc)) continue;
    const text = clean(el.innerText || el.textContent, 60);
    if (!text || seenOpts.has(text)) continue;
    seenOpts.add(text);
    const cls = typeof el.className === "string" ? el.className.toLowerCase() : "";
    const selected = el.getAttribute("aria-selected") === "true" || /active|selected|current|hover|highlight|ac_over|citylineover/.test(cls);
    const focused = el === active || el.getAttribute("aria-current") === "true";
    popupOptions.push({ text, selected, focused });
  }

  const modals = queryAllRoots('dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"], .modal.show, .modal-login, .el-dialog, .ant-modal, [class*="login-box"], [class*="modal-login"], [class*="modal-dialog"]', roots)
    .filter(({ el, entry }) => visibleIn(el, entry.doc) && el.getBoundingClientRect().width >= 180 && el.getBoundingClientRect().height >= 80);
  if (!modals.length) {
    const centerHit = document.elementFromPoint(Math.floor(innerWidth / 2), Math.floor(innerHeight / 2));
    let cur = centerHit;
    for (let depth = 0; cur && cur !== document.body && depth < 12; depth++, cur = cur.parentElement) {
      const st = getComputedStyle(cur);
      const z = Number(st.zIndex) || 0;
      const r = cur.getBoundingClientRect();
      if ((st.position === "fixed" || st.position === "absolute") && z >= 100 && r.width >= 200 && r.height >= 120) {
        if (cur.querySelector('button, a[href], input:not([type="hidden"]), [role="button"]')) {
          modals.push({ el: cur, entry: roots[0] });
          break;
        }
      }
    }
  }
  modals.sort((a, b) => (Number((b.entry.doc.defaultView || window).getComputedStyle(b.el).zIndex) || 0) - (Number((a.entry.doc.defaultView || window).getComputedStyle(a.el).zIndex) || 0));
  const topModal = modals[0] || null;
  const overlayControls = [];
  if (topModal) {
    for (const el of topModal.el.querySelectorAll('button, a[href], input:not([type="hidden"]), [role="button"], [role="tab"], [role="link"]')) {
      if (overlayControls.length >= 15 || !visibleIn(el, topModal.entry.doc)) continue;
      const text = labelOf(el, topModal.entry.root, topModal.entry.doc);
      if (!text) continue;
      overlayControls.push({ role: clean(el.getAttribute("role") || el.tagName.toLowerCase(), 24), text, selector: uniqueSelector(el, topModal.entry) });
    }
  }

  const alerts = [];
  const seenAlerts = new Set();
  for (const { el, entry } of queryAllRoots('[role="alert"], .el-message, .ant-message, .toast, .error-msg, .err-msg, [class*="error-tip"], [class*="alert-danger"]', roots)) {
    if (alerts.length >= 5 || !visibleIn(el, entry.doc)) continue;
    const text = clean(el.innerText || el.textContent, 120);
    if (text && !seenAlerts.has(text)) { seenAlerts.add(text); alerts.push(text); }
  }

  const hasPasswordVisible = queryAllRoots('input[type="password"]', roots).some(({ el, entry }) => visibleIn(el, entry.doc));
  const hasCaptcha = Boolean(document.querySelector('iframe[src*="captcha"], iframe[src*="turnstile"], iframe[src*="recaptcha"], [class*="captcha"]'));
  const isLoading = document.readyState !== "complete" || queryAllRoots('[aria-busy="true"]', roots).length > 0;
  const mode = (hasPasswordVisible && topModal) || hasCaptcha
    ? "auth_wall"
    : topModal
      ? "modal_open"
      : popupOptions.length > 0
        ? "dropdown_open"
        : isLoading
          ? "loading"
          : "normal";

  return {
    url: location.href,
    title: clean(document.title, 120),
    readyState: document.readyState,
    mode,
    focus,
    activeForm,
    popupOptions,
    alerts,
    overlayControls,
  };
`;

/** Reads compact L0 state across top document, Shadow DOMs, and same-origin iframes. */
export const L0_STATE_PROBE = `(() => {${L0_BODY_JS}})()`;

/**
 * Waits for DOM mutations to settle (`quietMs` without mutations, capped at `maxWaitMs`)
 * and immediately returns the fresh L0 state in one single eval round-trip.
 * Static pages settle in ~`quietMs`; async XHR/fetch table renders wait up to `maxWaitMs` without premature reads.
 */
export function settleAndProbeL0Expression(quietMs = 80, maxWaitMs = 900): string {
  return `(() => new Promise((resolve) => {
    const start = performance.now();
    let timer = null;
    let observer = null;
    const done = () => {
      if (observer) { try { observer.disconnect(); } catch {} observer = null; }
      if (timer) { clearTimeout(timer); timer = null; }
      resolve((() => {${L0_BODY_JS}})());
    };
    const arm = () => {
      if (timer) clearTimeout(timer);
      const left = ${maxWaitMs} - (performance.now() - start);
      if (left <= 0) { done(); return; }
      timer = setTimeout(done, Math.min(${quietMs}, left));
    };
    try {
      if (document.documentElement) {
        observer = new MutationObserver(() => arm());
        observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      }
    } catch {}
    arm();
  }))()`;
}

/** Dispatches standard composition and keyboard events on the deep active editable element (including inside Shadow DOM / same-origin iframes). */
export function imeDispatchExpression(text: string): string {
  const encoded = JSON.stringify(text);
  return `(() => {
    ${ROOTS_HELPER_JS}
    const el = deepActiveElement(document);
    const doc = el?.ownerDocument || document;
    const win = doc.defaultView || window;
    if (!el || el === doc.body || el === doc.documentElement) return { ok: false };
    const text = ${encoded};
    try { el.dispatchEvent(new win.CompositionEvent("compositionstart", { bubbles: true, cancelable: true, data: text })); } catch {}
    try { el.dispatchEvent(new win.InputEvent("input", { bubbles: true, inputType: "insertCompositionText", data: text })); } catch {
      try { el.dispatchEvent(new win.Event("input", { bubbles: true })); } catch {}
    }
    try { el.dispatchEvent(new win.CompositionEvent("compositionend", { bubbles: true, cancelable: true, data: text })); } catch {}
    const last = text.slice(-1) || "Unidentified";
    try { el.dispatchEvent(new win.KeyboardEvent("keyup", { bubbles: true, cancelable: true, key: last })); } catch {}
    return { ok: true, value: "value" in el ? String(el.value ?? "") : String(el.textContent ?? "") };
  })()`;
}

/** Resolves a late-bound semantic target across top document, Shadow DOM, and same-origin iframes, prioritizing active overlays. */
export function lateResolveExpression(query: LateResolveQuery, stamp: string): string {
  return `((query, stamp) => {
    ${ROOTS_HELPER_JS}
    const clean = (s) => String(s || "").replace(/\\s+/g, " ").trim();
    const norm = (s) => clean(s).toLowerCase();
    const visibleIn = (el, doc) => {
      if (!el || el.nodeType !== 1) return false;
      const win = doc?.defaultView || window;
      const st = win.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const roleOf = (el) => {
      const explicit = norm(el.getAttribute("role"));
      if (explicit) return explicit;
      const tag = el.tagName.toLowerCase();
      if (tag === "a" && el.hasAttribute("href")) return "link";
      if (tag === "button") return "button";
      if (tag === "textarea") return "textbox";
      if (tag === "select") return "combobox";
      if (tag === "option") return "option";
      if (tag === "li") return "listitem";
      if (tag === "input") {
        const type = norm(el.getAttribute("type") || "text");
        if (type === "checkbox") return "checkbox";
        if (type === "radio") return "radio";
        if (type === "submit" || type === "button" || type === "reset") return "button";
        if (type === "search") return "searchbox";
        return "textbox";
      }
      return tag;
    };
    const labelOf = (el, root, doc) => {
      const parts = [];
      const aria = el.getAttribute("aria-label");
      if (aria) parts.push(aria);
      if (el.id && root?.querySelector) {
        const lbl = root.querySelector('label[for="' + CSS.escape(el.id) + '"]') || doc?.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (lbl) parts.push(lbl.textContent || "");
      }
      const wrap = el.closest?.("label");
      if (wrap) parts.push(wrap.textContent || "");
      const ph = el.getAttribute("placeholder");
      if (ph) parts.push(ph);
      const title = el.getAttribute("title");
      if (title) parts.push(title);
      if (el.tagName === "INPUT" && (el.type === "button" || el.type === "submit")) parts.push(el.value || "");
      parts.push(el.innerText || el.textContent || "");
      return clean(parts.filter(Boolean).join(" "));
    };
    const isCombo = (el) => {
      const role = roleOf(el);
      const ac = norm(el.getAttribute("aria-autocomplete"));
      const ph = norm(el.getAttribute("placeholder"));
      return role === "combobox" || Boolean(ac) || /简拼|全拼|回车键选中|上下键|autocomplete|选择/.test(ph);
    };

    const wantRole = norm(query.role);
    const wantName = norm(query.name);
    const wantText = norm(query.text);
    const wantPh = norm(query.placeholder);

    const allRoots = collectRoots(document);
    const modalHits = queryAllRoots('dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"], [role="listbox"], .ac_results, .dropdown-menu, .el-select-dropdown, .ant-select-dropdown', allRoots)
      .filter(({ el, entry }) => visibleIn(el, entry.doc));
    const searchPasses = modalHits.length
      ? [
          modalHits.map(({ el, entry }) => ({ root: el, doc: entry.doc, ox: entry.ox, oy: entry.oy, isTop: entry.isTop, isOverlay: true })),
          allRoots.map((entry) => ({ ...entry, isOverlay: false })),
        ]
      : [allRoots.map((entry) => ({ ...entry, isOverlay: false }))];

    const selector = 'a, button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="textbox"], [role="searchbox"], [role="combobox"], [role="option"], [role="listitem"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], li, [onclick], [tabindex]';
    const matches = [];
    const seen = new Set();

    for (const pass of searchPasses) {
      for (const entry of pass) {
        let nodes = [];
        try { nodes = entry.root.querySelectorAll(selector); } catch { nodes = []; }
        for (const el of nodes) {
          if (seen.has(el) || !visibleIn(el, entry.doc)) continue;
          seen.add(el);
          const r = roleOf(el);
          if (wantRole) {
            const roleAlias = wantRole === "textbox" ? (r === "textbox" || r === "searchbox" || r === "combobox")
              : wantRole === "option" ? (r === "option" || r === "listitem" || r === "menuitem" || r === "link" || r === "button")
              : r === wantRole;
            if (!roleAlias) continue;
          }
          const label = labelOf(el, entry.root, entry.doc);
          const lNorm = norm(label);
          const ownText = norm(el.innerText || el.textContent || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "");
          const phNorm = norm(el.getAttribute("placeholder") || "");
          let score = entry.isOverlay ? 20 : 0;
          if (wantPh) {
            if (!phNorm.includes(wantPh)) continue;
            score += phNorm === wantPh ? 50 : 25;
          }
          const needle = wantName || wantText;
          if (needle) {
            if (!lNorm.includes(needle) && !ownText.includes(needle)) continue;
            if (ownText === needle || lNorm === needle) score += 100;
            else if (ownText.startsWith(needle) || lNorm.startsWith(needle)) score += 60;
            else score += 30;
            if (label.length > needle.length * 4 + 40) score -= 20;
          }
          matches.push({ el, entry, score, label: clean(el.innerText || el.textContent || label).slice(0, 80) || label.slice(0, 80), isCombobox: isCombo(el) });
        }
      }
      if (matches.length > 0 && pass[0]?.isOverlay) break;
    }

    matches.sort((a, b) => b.score - a.score);
    if (!matches.length) return { ok: false, count: 0, reason: "No matching visible element found." };
    const idx = typeof query.index === "number" && query.index >= 0 ? query.index : 0;
    const picked = matches[idx];
    if (!picked) return { ok: false, count: matches.length, reason: "Requested match index out of range." };

    try { picked.el.scrollIntoView?.({ block: "nearest", inline: "nearest" }); } catch {}
    const rect = picked.el.getBoundingClientRect();
    const point = {
      x: Math.max(1, Math.round(picked.entry.ox + rect.left + rect.width / 2)),
      y: Math.max(1, Math.round(picked.entry.oy + rect.top + rect.height / 2)),
    };
    const isTopDoc = picked.el.getRootNode?.() === document;
    if (isTopDoc) {
      for (const prev of document.querySelectorAll("[data-lantera-target]")) prev.removeAttribute("data-lantera-target");
      picked.el.setAttribute("data-lantera-target", stamp);
    }
    return {
      ok: true,
      ...(isTopDoc ? { selector: '[data-lantera-target="' + stamp + '"]' } : {}),
      point,
      inNestedRoot: !isTopDoc,
      matchedLabel: picked.label,
      isCombobox: picked.isCombobox,
      count: matches.length,
      candidates: matches.slice(0, 5).map((m) => m.label),
    };
  })(${JSON.stringify(query)}, ${JSON.stringify(stamp)})`;
}

/** Finds and clicks a matching option in an open autocomplete/dropdown popup across Shadow DOMs and same-origin iframes. */
export function pickOptionExpression(pickText: string): string {
  return `((wanted) => {
    ${ROOTS_HELPER_JS}
    const clean = (s) => String(s || "").replace(/\\s+/g, " ").trim();
    const norm = (s) => clean(s).toLowerCase();
    const visibleIn = (el, doc) => {
      if (!el || el.nodeType !== 1) return false;
      const win = doc?.defaultView || window;
      const st = win.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const roots = collectRoots(document);
    const needle = norm(wanted);
    const containers = '[role="listbox"], .ac_results, .dropdown-menu, .el-select-dropdown, .ant-select-dropdown, [class*="suggest"], [class*="autocomplete"], [class*="dropdown"], [id*="citem"], [id*="panel_cities"]';
    const itemSelector = '[role="option"], [role="menuitem"], .cityline, .ac_results li, .el-select-dropdown__item, .ant-select-item-option, [id*="citem_"], li, a, span, div';
    const pool = [];
    const seen = new Set();
    for (const { el, entry } of queryAllRoots('[role="option"], .cityline, .ac_results li, .el-select-dropdown__item, .ant-select-item-option, [id*="citem_"]', roots)) {
      if (visibleIn(el, entry.doc) && !seen.has(el)) { seen.add(el); pool.push({ el, entry }); }
    }
    if (!pool.length) {
      for (const { el: box, entry } of queryAllRoots(containers, roots)) {
        if (!visibleIn(box, entry.doc)) continue;
        for (const el of box.querySelectorAll(itemSelector)) {
          if (seen.has(el) || !visibleIn(el, entry.doc)) continue;
          if (el.children.length > 3) continue;
          const t = clean(el.innerText || el.textContent);
          if (!t || t.length > 60) continue;
          seen.add(el);
          pool.push({ el, entry });
        }
      }
    }
    const candidates = pool
      .map(({ el, entry }) => ({ el, entry, text: clean(el.innerText || el.textContent).slice(0, 80) }))
      .filter((item) => item.text.length > 0);
    const visibleOptions = [...new Set(candidates.map((c) => c.text))].slice(0, 12);
    const scored = candidates
      .map((c) => {
        const t = norm(c.text);
        let score = 0;
        if (t === needle) score = 100;
        else if (t.startsWith(needle + "(") || t.startsWith(needle + " ") || t.startsWith(needle)) score = 80 - Math.min(20, t.length - needle.length);
        else if (t.includes(needle)) score = 40;
        return { ...c, score };
      })
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score);

    const active = deepActiveElement(document);
    if (!scored.length) {
      return {
        picked: false,
        fieldValue: active && "value" in active ? clean(active.value) : "",
        visibleOptions,
      };
    }
    const best = scored[0];
    const win = best.entry.doc?.defaultView || window;
    try { best.el.dispatchEvent(new win.MouseEvent("mousedown", { bubbles: true, cancelable: true })); } catch {}
    try { best.el.dispatchEvent(new win.MouseEvent("mouseup", { bubbles: true, cancelable: true })); } catch {}
    try { best.el.click(); } catch {}
    const afterActive = deepActiveElement(document) || active;
    const afterVal = afterActive && "value" in afterActive ? clean(afterActive.value) : "";
    return {
      picked: true,
      optionText: best.text,
      fieldValue: afterVal,
      visibleOptions,
    };
  })(${JSON.stringify(pickText)})`;
}

export interface ExtractProbeArgs {
  kind: "auto" | "tables" | "lists" | "links" | "forms";
  selector?: string;
  filter?: string;
  maxItems: number;
}

/** Extracts compact structured tables, repeating lists/cards, links, or forms across top document, Shadow DOMs, and same-origin iframes. */
export function extractExpression(args: ExtractProbeArgs): string {
  return `((opts) => {
    ${ROOTS_HELPER_JS}
    const clean = (s, max = 140) => String(s || "").replace(/\\s+/g, " ").trim().slice(0, max);
    const visibleIn = (el, doc) => {
      if (!el || el.nodeType !== 1) return false;
      const win = doc?.defaultView || window;
      const st = win.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const allRoots = collectRoots(document);
    let scopedRoots = allRoots;
    if (opts.selector) {
      const matched = queryAllRoots(opts.selector, allRoots);
      if (!matched.length) return { kind: opts.kind, url: location.href, title: clean(document.title, 120), total: 0, items: [] };
      scopedRoots = matched.map(({ el, entry }) => ({ root: el, doc: entry.doc, ox: entry.ox, oy: entry.oy, isTop: entry.isTop }));
    }
    const filter = (opts.filter || "").trim().toLowerCase();
    const matchesFilter = (obj) => !filter || JSON.stringify(obj).toLowerCase().includes(filter);
    const limit = Math.max(1, Math.min(100, opts.maxItems || 30));

    const extractTables = () => {
      const rows = [];
      for (const { el: table, entry } of queryAllRoots("table", scopedRoots)) {
        if (!visibleIn(table, entry.doc)) continue;
        const headerCells = [...table.querySelectorAll("thead th, thead td")];
        let headers = headerCells.map((c) => clean(c.innerText || c.textContent, 40));
        const bodyRows = [...table.querySelectorAll("tbody tr, tr")].filter((tr) => visibleIn(tr, entry.doc) && tr.querySelectorAll("td").length > 0);
        if (!headers.length && bodyRows.length) {
          const firstThs = [...table.querySelectorAll("tr th")];
          if (firstThs.length) headers = firstThs.map((c) => clean(c.innerText || c.textContent, 40));
        }
        for (const tr of bodyRows) {
          const cells = [...tr.querySelectorAll("td")].map((td) => clean(td.innerText || td.textContent, 100));
          if (!cells.some(Boolean)) continue;
          const row = {};
          cells.forEach((val, idx) => {
            const key = headers[idx] || ("col_" + (idx + 1));
            row[key] = val;
          });
          if (matchesFilter(row)) rows.push(row);
        }
      }
      return rows;
    };

    const extractLinks = () => {
      const links = [];
      const seen = new Set();
      for (const { el: a, entry } of queryAllRoots("a[href]", scopedRoots)) {
        if (!visibleIn(a, entry.doc)) continue;
        const text = clean(a.innerText || a.textContent || a.getAttribute("aria-label"), 100);
        const href = a.href || a.getAttribute("href") || "";
        if (!text || !href || href.startsWith("javascript:")) continue;
        const key = text + "|" + href;
        if (seen.has(key)) continue;
        seen.add(key);
        const item = { text, href };
        if (matchesFilter(item)) links.push(item);
      }
      return links;
    };

    const extractForms = () => {
      const fields = [];
      for (const { el, entry } of queryAllRoots("input, select, textarea", scopedRoots)) {
        const type = (el.getAttribute("type") || el.tagName.toLowerCase()).toLowerCase();
        if (type === "hidden" || !visibleIn(el, entry.doc)) continue;
        const label = clean(
          el.getAttribute("aria-label")
          || (el.id && (entry.root.querySelector?.('label[for="' + CSS.escape(el.id) + '"]') || entry.doc.querySelector('label[for="' + CSS.escape(el.id) + '"]'))?.textContent)
          || el.closest?.("label")?.textContent
          || el.getAttribute("placeholder")
          || el.getAttribute("name")
          || type,
          80
        );
        const item = {
          label,
          type,
          name: el.getAttribute("name") || "",
          value: type === "password" ? (el.value ? "***" : "") : (type === "checkbox" || type === "radio" ? (el.checked ? "checked" : "unchecked") : clean(el.value, 80)),
          ...(el.tagName === "SELECT" ? { options: [...el.options].slice(0, 15).map((o) => clean(o.text, 50)) } : {}),
        };
        if (matchesFilter(item)) fields.push(item);
      }
      return fields;
    };

    const extractLists = () => {
      const groups = new Map();
      for (const { el, entry } of queryAllRoots("li, article, [role='listitem'], [role='row'], section > div, main > div > div", scopedRoots)) {
        if (!visibleIn(el, entry.doc)) continue;
        const text = clean(el.innerText || el.textContent, 240);
        if (text.length < 8) continue;
        const parent = el.parentElement;
        if (!parent) continue;
        const key = parent.tagName + "|" + (typeof parent.className === "string" ? parent.className.slice(0, 40) : "") + "|" + el.tagName;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ text, href: el.querySelector("a[href]")?.href || undefined });
      }
      const best = [...groups.values()].filter((g) => g.length >= 3).sort((a, b) => b.length - a.length)[0] || [];
      return best.filter(matchesFilter);
    };

    let kind = opts.kind;
    let items = [];
    if (kind === "tables") items = extractTables();
    else if (kind === "links") items = extractLinks();
    else if (kind === "forms") items = extractForms();
    else if (kind === "lists") items = extractLists();
    else {
      const tables = extractTables();
      if (tables.length >= 2 || (tables.length === 1 && scopedRoots.length > 1)) { kind = "tables"; items = tables; }
      else {
        const lists = extractLists();
        if (lists.length >= 3) { kind = "lists"; items = lists; }
        else {
          const forms = extractForms();
          if (forms.length >= 2) { kind = "forms"; items = forms; }
          else { kind = "links"; items = extractLinks(); }
        }
      }
    }
    return {
      kind,
      url: location.href,
      title: clean(document.title, 120),
      total: items.length,
      items: items.slice(0, limit),
    };
  })(${JSON.stringify(args)})`;
}

/** Extracts a compact interactive tree limited to a CSS selector subtree or the visible viewport (across Shadow DOM & same-origin iframes). */
export function scopedSnapshotExpression(args: { selector?: string; scope: "viewport" | "overlay" | "subtree"; maxNodes?: number }): string {
  return `((opts) => {
    ${ROOTS_HELPER_JS}
    const clean = (s, max = 90) => String(s || "").replace(/\\s+/g, " ").trim().slice(0, max);
    const allRoots = collectRoots(document);
    let scopedRoots = allRoots;
    if (opts.selector) {
      const hits = queryAllRoots(opts.selector, allRoots);
      if (!hits.length) return { found: false, scope: opts.scope, count: 0, lines: [] };
      scopedRoots = hits.map(({ el, entry }) => ({ root: el, doc: entry.doc, ox: entry.ox, oy: entry.oy, isTop: entry.isTop }));
    }
    const visibleIn = (el, entry) => {
      if (!el || el.nodeType !== 1) return false;
      const win = entry.doc?.defaultView || window;
      const st = win.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return false;
      if (opts.scope === "viewport") {
        const vx = entry.ox + r.left;
        const vy = entry.oy + r.top;
        return vy + r.height > 0 && vx + r.width > 0 && vy < innerHeight && vx < innerWidth;
      }
      return true;
    };
    const roleOf = (el) => {
      const explicit = (el.getAttribute("role") || "").trim().toLowerCase();
      if (explicit) return explicit;
      const tag = el.tagName.toLowerCase();
      if (tag === "a" && el.hasAttribute("href")) return "link";
      if (tag === "button") return "button";
      if (tag === "textarea") return "textbox";
      if (tag === "select") return "combobox";
      if (tag === "input") {
        const t = (el.getAttribute("type") || "text").toLowerCase();
        if (t === "checkbox") return "checkbox";
        if (t === "radio") return "radio";
        if (t === "submit" || t === "button") return "button";
        return "textbox";
      }
      if (/^h[1-6]$/.test(tag)) return "heading";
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
      return clean(el.getAttribute("placeholder") || el.getAttribute("title") || el.innerText || el.textContent, 70);
    };
    const uniqueSelector = (el, entry) => {
      if (!entry.isTop) return "";
      if (el.id) return "#" + CSS.escape(el.id);
      const name = el.getAttribute("name");
      if (name && document.querySelectorAll(el.tagName.toLowerCase() + '[name="' + CSS.escape(name) + '"]').length === 1) {
        return el.tagName.toLowerCase() + '[name="' + CSS.escape(name) + '"]';
      }
      const parts = [];
      let cur = el;
      for (let d = 0; cur && cur.nodeType === 1 && d < 5; d++) {
        let p = cur.tagName.toLowerCase();
        if (cur.id) { parts.unshift("#" + CSS.escape(cur.id)); break; }
        const parent = cur.parentElement;
        if (parent) {
          const same = [...parent.children].filter((c) => c.tagName === cur.tagName);
          if (same.length > 1) p += ":nth-of-type(" + (same.indexOf(cur) + 1) + ")";
        }
        parts.unshift(p);
        cur = parent;
      }
      return parts.join(" > ");
    };
    const limit = Math.min(200, opts.maxNodes || 120);
    const lines = [];
    for (const { el, entry } of queryAllRoots('h1, h2, h3, button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="textbox"], [role="combobox"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="alert"]', scopedRoots)) {
      if (lines.length >= limit) break;
      if (!visibleIn(el, entry)) continue;
      const role = roleOf(el);
      const label = labelOf(el, entry);
      const val = "value" in el && el.type !== "password" ? clean(el.value, 50) : "";
      if (!label && !val) continue;
      const sel = uniqueSelector(el, entry);
      const r = el.getBoundingClientRect();
      const loc = sel ? "[selector=" + sel + "]" : "[point=" + Math.round(entry.ox + r.left + r.width / 2) + "," + Math.round(entry.oy + r.top + r.height / 2) + "]";
      const states = [];
      if (el.disabled || el.getAttribute("aria-disabled") === "true") states.push("[disabled]");
      if (el.getAttribute("aria-selected") === "true") states.push("[selected]");
      if ((el.type === "checkbox" || el.type === "radio") && el.checked) states.push("[checked]");
      lines.push("- " + role + (label ? " " + JSON.stringify(label) : "") + (states.length ? " " + states.join(" ") : "") + " " + loc + (val ? ": " + val : ""));
    }
    return { found: true, scope: opts.scope, count: lines.length, lines };
  })(${JSON.stringify(args)})`;
}

export const DEEP_POINT_HELPER_JS = `
  const deepElementFromPoint = (topDoc, vx, vy) => {
    let doc = topDoc;
    let x = vx;
    let y = vy;
    let el = doc.elementFromPoint(x, y);
    for (let depth = 0; el && depth < 12; depth++) {
      if (el.shadowRoot && el.shadowRoot.elementFromPoint) {
        const inner = el.shadowRoot.elementFromPoint(x, y);
        if (inner && inner !== el) { el = inner; continue; }
      }
      if (el.tagName === "IFRAME" || el.tagName === "FRAME") {
        try {
          const subDoc = el.contentDocument;
          if (subDoc) {
            const r = el.getBoundingClientRect();
            x -= r.left;
            y -= r.top;
            doc = subDoc;
            const subEl = subDoc.elementFromPoint(x, y);
            if (subEl) { el = subEl; continue; }
          }
        } catch {}
      }
      break;
    }
    return el;
  };
`;

/** Clears the deep active input/textarea (including inside Shadow DOM or same-origin iframes) via its frame prototype setter. */
export const CLEAR_DEEP_ACTIVE_EXPRESSION = `(() => {
  ${ROOTS_HELPER_JS}
  const el = deepActiveElement(document);
  const doc = el?.ownerDocument || document;
  const win = doc.defaultView || window;
  if (!el || el === doc.body || el === doc.documentElement) return { ok: false };
  if ("value" in el) {
    const proto = el.tagName === "TEXTAREA" ? win.HTMLTextAreaElement?.prototype : win.HTMLInputElement?.prototype;
    const setter = proto && Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, "");
    else el.value = "";
  } else if (el.isContentEditable) {
    el.textContent = "";
  }
  try { el.dispatchEvent(new win.Event("input", { bubbles: true })); } catch {}
  return { ok: true };
})()`;

export function selectAtPointExpression(x: number, y: number, values: string[]): string {
  return `((vx, vy, wanted) => {
    ${DEEP_POINT_HELPER_JS}
    const el = deepElementFromPoint(document, vx, vy);
    const select = el?.tagName === "SELECT" ? el : el?.closest?.("select");
    if (!select) return { ok: false, selected: [] };
    const win = (select.ownerDocument || document).defaultView || window;
    const picked = [];
    const wantedNorm = wanted.map((v) => String(v).trim().toLowerCase());
    for (const opt of [...select.options]) {
      const text = String(opt.text || "").trim();
      const val = String(opt.value || "").trim();
      const hit = wantedNorm.includes(val.toLowerCase()) || wantedNorm.includes(text.toLowerCase());
      if (hit) {
        opt.selected = true;
        picked.push(text || val);
        if (!select.multiple) break;
      } else if (select.multiple) {
        opt.selected = false;
      }
    }
    try { select.dispatchEvent(new win.Event("input", { bubbles: true })); } catch {}
    try { select.dispatchEvent(new win.Event("change", { bubbles: true })); } catch {}
    return { ok: picked.length > 0, selected: picked };
  })(${Math.round(x)}, ${Math.round(y)}, ${JSON.stringify(values)})`;
}

export function checkAtPointExpression(x: number, y: number, checked: boolean): string {
  return `((vx, vy, targetChecked) => {
    ${DEEP_POINT_HELPER_JS}
    const el = deepElementFromPoint(document, vx, vy);
    if (!el) return { ok: false };
    const cur = "checked" in el && (el.type === "checkbox" || el.type === "radio")
      ? Boolean(el.checked)
      : el.getAttribute("aria-checked") === "true";
    if (cur !== targetChecked) el.click?.();
    const after = "checked" in el && (el.type === "checkbox" || el.type === "radio")
      ? Boolean(el.checked)
      : el.getAttribute("aria-checked") === "true";
    return { ok: true, checked: after };
  })(${Math.round(x)}, ${Math.round(y)}, ${JSON.stringify(checked)})`;
}

export function pageContainsTextExpression(needle: string): string {
  return `((wanted) => {
    ${ROOTS_HELPER_JS}
    for (const { root } of collectRoots(document)) {
      const container = root.body || root;
      const text = (container && (container.innerText || container.textContent)) || "";
      if (text.includes(wanted)) return true;
    }
    return false;
  })(${JSON.stringify(needle)})`;
}
