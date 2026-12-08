import type { BrowserEnginePort, EngineResult } from "../port.ts";
import { engineResultText, evalJson } from "../port.ts";
import { withParts } from "../shape.ts";
import type { FrameworkGuard } from "./guard.ts";
import { ROOTS_HELPER_JS } from "./probes.ts";

export interface SomMark {
  id: string;
  role: string;
  label: string;
  selector: string;
  point: { x: number; y: number };
  inNestedRoot?: boolean;
  rect: { x: number; y: number; w: number; h: number };
}

interface SomPayload {
  marks: SomMark[];
}

const MAX_SOM_MARKS = 60;

/**
 * Injects temporary high-contrast Set-of-Mark badges (`m1..m60`) onto visible interactive
 * elements inside the viewport/active overlay (including open Shadow DOMs and same-origin iframes)
 * so models can visually ground icon buttons, canvases, and custom widgets, then act by ref `mN`.
 */
export const SOM_ANNOTATE_EXPRESSION = `((maxMarks) => {
  ${ROOTS_HELPER_JS}
  const clean = (s, max = 60) => String(s || "").replace(/\\s+/g, " ").trim().slice(0, max);
  const visibleIn = (el, entry) => {
    if (!el || el.nodeType !== 1) return false;
    const win = entry.doc?.defaultView || window;
    const st = win.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    const vx = entry.ox + r.left;
    const vy = entry.oy + r.top;
    return r.width > 4 && r.height > 4 && vy + r.height > 0 && vx + r.width > 0 && vy < innerHeight && vx < innerWidth;
  };
  const roleOf = (el) => {
    const r = (el.getAttribute("role") || "").trim().toLowerCase();
    if (r) return r;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button") return "button";
    if (tag === "input") return (el.getAttribute("type") || "text").toLowerCase() === "checkbox" ? "checkbox" : "textbox";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    return tag;
  };
  const labelOf = (el) => clean(
    el.getAttribute("aria-label")
    || el.getAttribute("title")
    || el.getAttribute("placeholder")
    || el.innerText
    || el.textContent
    || el.getAttribute("alt")
    || el.getAttribute("name")
    || el.tagName.toLowerCase(),
    50
  );

  document.getElementById("__lantera_som_overlay")?.remove();
  for (const prev of document.querySelectorAll("[data-lantera-som]")) prev.removeAttribute("data-lantera-som");

  const overlay = document.createElement("div");
  overlay.id = "__lantera_som_overlay";
  overlay.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;";

  const allRoots = collectRoots(document);
  const modals = queryAllRoots('dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"], .modal.show, .el-dialog, .ant-modal', allRoots)
    .filter(({ el, entry }) => visibleIn(el, entry));
  const searchRoots = modals.length
    ? [
        ...modals.map(({ el, entry }) => ({ root: el, doc: entry.doc, ox: entry.ox, oy: entry.oy, isTop: entry.isTop })),
        ...allRoots,
      ]
    : allRoots;
  const selector = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="textbox"], [role="combobox"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [onclick], td[class*="day"], td[class*="date"], canvas';

  const marks = [];
  const seen = new Set();
  for (const entry of searchRoots) {
    let nodes = [];
    try { nodes = entry.root.querySelectorAll(selector); } catch { nodes = []; }
    for (const el of nodes) {
      if (marks.length >= maxMarks) break;
      if (seen.has(el) || !visibleIn(el, entry)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      const vx = entry.ox + r.left;
      const vy = entry.oy + r.top;
      const id = "m" + (marks.length + 1);
      const isTopDoc = el.getRootNode?.() === document;
      if (isTopDoc) el.setAttribute("data-lantera-som", id);

      const box = document.createElement("div");
      box.style.cssText = "position:fixed;left:" + Math.round(vx) + "px;top:" + Math.round(vy) + "px;width:" + Math.round(r.width) + "px;height:" + Math.round(r.height) + "px;border:1.5px solid #e11d48;box-sizing:border-box;pointer-events:none;";
      const tag = document.createElement("span");
      tag.textContent = id;
      tag.style.cssText = "position:absolute;left:-1px;top:-1px;background:#0b0b0c;color:#ffffff;font:600 10px/12px ui-monospace,SFMono-Regular,Menlo,monospace;padding:1px 3px;border-radius:2px;pointer-events:none;";
      box.appendChild(tag);
      overlay.appendChild(box);

      marks.push({
        id,
        role: roleOf(el),
        label: labelOf(el),
        selector: isTopDoc ? '[data-lantera-som="' + id + '"]' : "",
        point: {
          x: Math.max(1, Math.round(vx + r.width / 2)),
          y: Math.max(1, Math.round(vy + r.height / 2)),
        },
        inNestedRoot: !isTopDoc,
        rect: { x: Math.round(vx), y: Math.round(vy), w: Math.round(r.width), h: Math.round(r.height) },
      });
    }
    if (marks.length >= maxMarks) break;
  }
  document.documentElement.appendChild(overlay);
  return { marks };
})(${MAX_SOM_MARKS})`;

/** Removes the temporary Set-of-Mark visual overlay while preserving `data-lantera-som` target hooks. */
export const SOM_CLEANUP_EXPRESSION = `(() => {
  document.getElementById("__lantera_som_overlay")?.remove();
  return { cleaned: true };
})()`;

/**
 * Captures a Set-of-Mark annotated viewport screenshot through any BrowserEnginePort,
 * indexes `m1..mN` selectors and viewport points in FrameworkGuard for direct subsequent clicks/fills,
 * and always strips the temporary overlay from the live page afterwards.
 */
export async function executeAnnotatedScreenshot(
  port: BrowserEnginePort,
  guard: FrameworkGuard,
  tabKey: string,
  args: { fullPage?: boolean; tab?: string },
): Promise<EngineResult> {
  const marked = await evalJson<SomPayload>(port, SOM_ANNOTATE_EXPRESSION, args.tab);
  let shot: EngineResult;
  try {
    shot = await port.screenshot({
      ...(args.fullPage === true ? { fullPage: true } : {}),
      ...(args.tab ? { tab: args.tab } : {}),
    });
  } finally {
    await evalJson(port, SOM_CLEANUP_EXPRESSION, args.tab).catch(() => undefined);
  }
  if (shot.isError || !marked?.marks.length) return shot;

  guard.recordSomMarks(tabKey, marked.marks);
  const legend = marked.marks
    .map((m) => `${m.id}: [${m.role}] ${JSON.stringify(m.label)}`)
    .join(" | ");
  const header = `[Set-of-Mark (${marked.marks.length} controls) — act directly with ref="mN" in agent_browser_click / fill / run]:\n${legend}`;
  const existing = engineResultText(shot);
  return withParts(
    { content: shot.content.filter((part) => part.type !== "text") },
    existing ? `${existing}\n${header}` : header,
  );
}
