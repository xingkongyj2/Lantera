import { randomBytes } from "node:crypto";
import type { BrowserRuntime, BrowserSpawnSpec } from "../../browser-runtime.ts";
import type { StepContext } from "../../browser-steps.ts";
import type {
  BrowserEnginePort,
  EngineCapabilities,
  EngineCheckArgs,
  EngineClickArgs,
  EngineCloseArgs,
  EngineDialogArgs,
  EngineDragArgs,
  EngineEvalArgs,
  EngineFillArgs,
  EngineHoverArgs,
  EngineNavigateArgs,
  EngineOpenArgs,
  EnginePressArgs,
  EngineReadArgs,
  EngineResult,
  EngineScreenshotArgs,
  EngineScrollArgs,
  EngineSelectArgs,
  EngineSnapshotArgs,
  EngineStatusArgs,
  EngineTabsArgs,
  EngineTypeArgs,
  EngineUploadArgs,
  EngineWaitArgs,
} from "../port.ts";
import { engineResultText, normalizeEngineResult } from "../port.ts";
import { errorResult, textResult } from "../shape.ts";
import { RESTART_TOOL } from "../tools.ts";

export interface AgentBrowserAdapterOptions {
  runtime: Pick<BrowserRuntime, "agentRpc">;
  session: string;
  spec: BrowserSpawnSpec;
  beforeDispatch?: () => void;
  ctx?: StepContext;
}

const AGENT_BROWSER_CAPABILITIES: EngineCapabilities = {
  stableRefs: false,
  nativeScopedSnapshot: false,
  nativeImeInput: false,
  nativeHealthStream: false,
  nativeDesktopPane: false,
};

/** agent-browser 0.37 takes element refs as `@eN` inside `selector`. */
function toAgentBrowserSelector(target: { ref?: string; selector?: string }): string | undefined {
  if (target.ref !== undefined) {
    const trimmed = target.ref.trim();
    return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
  }
  return target.selector;
}

/** BrowserThreadTabs identifies agent-browser tabs by `tN`; bare digits are treated as 0-based indices, so preserve `tN`. */
function toAgentBrowserTab(tab: string | undefined): string | undefined {
  if (!tab) return undefined;
  const trimmed = tab.trim();
  if (!trimmed) return undefined;
  return /^\d+$/u.test(trimmed) ? `t${trimmed}` : trimmed;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/**
 * Adapts external `agent-browser` (and My Chrome attachment sessions) to the unified BrowserEnginePort.
 * Absorbs agent-browser 0.37 naming differences (`@eN`, `selector`, `uncheck`, `tab_*`, `wait_*`, `script`).
 */
export class AgentBrowserAdapter implements BrowserEnginePort {
  readonly id = "agent-browser" as const;
  readonly session: string;
  readonly capabilities: EngineCapabilities = AGENT_BROWSER_CAPABILITIES;
  readonly #runtime: Pick<BrowserRuntime, "agentRpc">;
  readonly #spec: BrowserSpawnSpec;
  readonly #beforeDispatch?: () => void;
  readonly #ctx?: StepContext;

  constructor(options: AgentBrowserAdapterOptions) {
    this.session = options.session;
    this.#runtime = options.runtime;
    this.#spec = options.spec;
    this.#beforeDispatch = options.beforeDispatch;
    this.#ctx = options.ctx;
  }

  async #call(name: string, args: Record<string, unknown> = {}): Promise<EngineResult> {
    const raw = await this.#runtime.agentRpc(
      this.session,
      this.#spec,
      "tools/call",
      { name, arguments: args },
      this.#beforeDispatch,
      this.#ctx,
    );
    return normalizeEngineResult(raw);
  }

  async open(args: EngineOpenArgs): Promise<EngineResult> {
    if (args.tab === "new") {
      const opened = await this.#call("agent_browser_tab_new", args.url ? { url: args.url } : {});
      if (opened.isError) return opened;
      return this.snapshot();
    }
    if (args.tab) {
      const switched = await this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(args.tab) });
      if (switched.isError) return switched;
    }
    if (args.url !== undefined && args.url.trim() !== "") {
      const opened = await this.#call("agent_browser_open", { url: args.url });
      if (opened.isError) return opened;
      const snap = await this.snapshot();
      return snap.isError ? opened : textResult(engineResultText(opened), engineResultText(snap));
    }
    return this.snapshot();
  }

  async navigate(args: EngineNavigateArgs): Promise<EngineResult> {
    if (args.tab) {
      const switched = await this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(args.tab) });
      if (switched.isError) return switched;
    }
    if (args.url !== undefined) return this.#call("agent_browser_open", { url: args.url });
    if (args.action === "back") return this.#call("agent_browser_back");
    if (args.action === "forward") return this.#call("agent_browser_forward");
    if (args.action === "reload") return this.#call("agent_browser_reload");
    return errorResult("Pass url or action (back, forward or reload).");
  }

  async snapshot(args: EngineSnapshotArgs = {}): Promise<EngineResult> {
    if (args.tab) {
      const switched = await this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(args.tab) });
      if (switched.isError) return switched;
    }
    const snap = await this.#call("agent_browser_snapshot", {});
    if (snap.isError || !args.includeImage) return snap;
    const shot = await this.#call("agent_browser_screenshot", {});
    if (shot.isError) return snap;
    return { content: [...snap.content, ...shot.content] };
  }

  async read(args: EngineReadArgs = {}): Promise<EngineResult> {
    if (args.tab) {
      const switched = await this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(args.tab) });
      if (switched.isError) return switched;
    }
    const selector = toAgentBrowserSelector(args);
    if (selector) return this.#call("agent_browser_get_text", { selector });
    return this.#call("agent_browser_read", {});
  }

  async screenshot(args: EngineScreenshotArgs = {}): Promise<EngineResult> {
    if (args.tab) {
      const switched = await this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(args.tab) });
      if (switched.isError) return switched;
    }
    const selector = toAgentBrowserSelector(args);
    return this.#call("agent_browser_screenshot", {
      ...(args.fullPage === true ? { fullPage: true } : {}),
      ...(selector ? { selector } : {}),
    });
  }

  async click(args: EngineClickArgs): Promise<EngineResult> {
    if (args.tab) {
      const switched = await this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(args.tab) });
      if (switched.isError) return switched;
    }
    const selector = toAgentBrowserSelector(args);
    if (selector) {
      if (args.clickCount === 2) return this.#call("agent_browser_dblclick", { selector });
      return this.#call("agent_browser_click", {
        selector,
        ...(args.button && args.button !== "left" ? { button: args.button } : {}),
      });
    }
    if (args.x !== undefined && args.y !== undefined) {
      return this.#call("agent_browser_eval", {
        script: `(() => {
          let doc = document;
          let x = ${Math.round(args.x)};
          let y = ${Math.round(args.y)};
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
          if (!el) return { clicked: false, error: "No element at point" };
          el.focus?.();
          el.click?.();
          return { clicked: true, tag: el.tagName };
        })()`,
      });
    }
    return errorResult("Name the element with ref, selector, or x and y.");
  }

  async #switchTab(tab: string | undefined): Promise<EngineResult | null> {
    if (!tab) return null;
    const switched = await this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(tab) });
    return switched.isError ? switched : null;
  }

  async fill(args: EngineFillArgs): Promise<EngineResult> {
    const switched = await this.#switchTab(args.tab);
    if (switched) return switched;
    const selector = toAgentBrowserSelector(args);
    if (!selector) return errorResult("Name the field with ref or selector.");
    const filled = await this.#call("agent_browser_fill", { selector, text: args.text });
    if (filled.isError || !args.submit) return filled;
    const submitted = await this.#call("agent_browser_press", { key: "Enter" });
    return submitted.isError ? submitted : textResult(engineResultText(filled), engineResultText(submitted));
  }

  async type(args: EngineTypeArgs): Promise<EngineResult> {
    const switched = await this.#switchTab(args.tab);
    if (switched) return switched;
    let selector = toAgentBrowserSelector(args);
    if (!selector) {
      // agent-browser 0.37 requires a non-empty string selector for agent_browser_type; resolve the deep focused control first.
      const stamp = randomBytes(4).toString("hex");
      const probed = await this.#call("agent_browser_eval", {
        script: `((stamp, text, clear) => {
          let active = document.activeElement;
          for (let d = 0; active && d < 12; d++) {
            if (active.shadowRoot && active.shadowRoot.activeElement) { active = active.shadowRoot.activeElement; continue; }
            if (active.tagName === "IFRAME" || active.tagName === "FRAME") {
              try { const sub = active.contentDocument?.activeElement; if (sub) { active = sub; continue; } } catch {}
            }
            break;
          }
          const doc = active?.ownerDocument || document;
          const win = doc.defaultView || window;
          if (!active || active === doc.body || active === doc.documentElement) return { mode: "none" };
          if (active.getRootNode?.() === document) {
            for (const prev of document.querySelectorAll("[data-lantera-focus]")) prev.removeAttribute("data-lantera-focus");
            active.setAttribute("data-lantera-focus", stamp);
            return { mode: "selector", selector: '[data-lantera-focus="' + stamp + '"]' };
          }
          if ("value" in active) {
            const proto = active.tagName === "TEXTAREA" ? win.HTMLTextAreaElement?.prototype : win.HTMLInputElement?.prototype;
            const setter = proto && Object.getOwnPropertyDescriptor(proto, "value")?.set;
            const nextVal = clear ? text : String(active.value ?? "") + text;
            if (setter) setter.call(active, nextVal);
            else active.value = nextVal;
            try { active.dispatchEvent(new win.InputEvent("input", { bubbles: true, data: text, inputType: "insertText" })); } catch {
              try { active.dispatchEvent(new win.Event("input", { bubbles: true })); } catch {}
            }
            return { mode: "inserted" };
          }
          if (active.isContentEditable) {
            if (clear) active.textContent = "";
            try { doc.execCommand("insertText", false, text); } catch { active.textContent = (active.textContent || "") + text; }
            return { mode: "inserted" };
          }
          return { mode: "none" };
        })(${JSON.stringify(stamp)}, ${JSON.stringify(args.text)}, ${JSON.stringify(Boolean(args.clear))})`,
      });
      if (probed.isError) return probed;
      const rawText = engineResultText(probed);
      const parsed = parseJsonObject(rawText);
      const unwrapped = parsed?.success === true && parsed.data && typeof parsed.data === "object"
        ? ((parsed.data as { result?: unknown }).result as Record<string, unknown> | undefined)
        : parsed;
      const info = typeof unwrapped === "string" ? parseJsonObject(unwrapped) : unwrapped;
      if (info?.mode === "inserted") return textResult(`Typed ${[...args.text].length} characters.`);
      if (info?.mode === "selector" && typeof info.selector === "string") {
        selector = info.selector;
      } else {
        return errorResult("No focused editable element to type into. Pass ref or selector, or click the input first.");
      }
    }
    if (args.clear && selector) {
      const cleared = await this.#call("agent_browser_fill", { selector, text: "" });
      if (cleared.isError) return cleared;
    }
    return this.#call("agent_browser_type", { selector, text: args.text });
  }

  async press(args: EnginePressArgs): Promise<EngineResult> {
    const switched = await this.#switchTab(args.tab);
    if (switched) return switched;
    const chord = args.modifiers?.length ? [...args.modifiers, args.key].join("+") : args.key;
    return this.#call("agent_browser_press", { key: chord });
  }

  async select(args: EngineSelectArgs): Promise<EngineResult> {
    const switched = await this.#switchTab(args.tab);
    if (switched) return switched;
    const selector = toAgentBrowserSelector(args);
    if (!selector) return errorResult("Name the select element with ref or selector.");
    return this.#call("agent_browser_select", { selector, value: args.values[0] ?? "", values: args.values });
  }

  async check(args: EngineCheckArgs): Promise<EngineResult> {
    const switched = await this.#switchTab(args.tab);
    if (switched) return switched;
    const selector = toAgentBrowserSelector(args);
    if (!selector) return errorResult("Name the checkbox or radio with ref or selector.");
    return this.#call(args.checked === false ? "agent_browser_uncheck" : "agent_browser_check", { selector });
  }

  async hover(args: EngineHoverArgs): Promise<EngineResult> {
    const switched = await this.#switchTab(args.tab);
    if (switched) return switched;
    const selector = toAgentBrowserSelector(args);
    if (!selector) return errorResult("Hover requires a ref or selector on agent-browser.");
    return this.#call("agent_browser_hover", { selector });
  }

  async drag(args: EngineDragArgs): Promise<EngineResult> {
    const source = toAgentBrowserSelector(args.from);
    const target = toAgentBrowserSelector(args.to);
    if (!source || !target) return errorResult("Drag requires ref or selector endpoints on agent-browser.");
    return this.#call("agent_browser_drag", { source, target });
  }

  scroll(args: EngineScrollArgs): Promise<EngineResult> {
    const dx = args.dx ?? 0;
    const dy = args.dy ?? (args.dx === undefined ? 600 : 0);
    const selector = toAgentBrowserSelector(args);
    if (Math.abs(dx) > Math.abs(dy)) {
      return this.#call("agent_browser_scroll", {
        direction: dx >= 0 ? "right" : "left",
        amount: Math.abs(Math.round(dx)),
        ...(selector ? { selector } : {}),
      });
    }
    return this.#call("agent_browser_scroll", {
      direction: dy >= 0 ? "down" : "up",
      amount: Math.abs(Math.round(dy)),
      ...(selector ? { selector } : {}),
    });
  }

  async upload(args: EngineUploadArgs): Promise<EngineResult> {
    const selector = toAgentBrowserSelector(args);
    if (!selector) return errorResult("Upload requires a ref or selector on agent-browser.");
    return this.#call("agent_browser_upload", { selector, files: args.files });
  }

  async wait(args: EngineWaitArgs): Promise<EngineResult> {
    if (args.ms !== undefined) {
      const r = await this.#call("agent_browser_wait_ms", { ms: args.ms });
      if (r.isError) return r;
    }
    if (args.text !== undefined) {
      const r = await this.#call("agent_browser_wait_for_text", {
        text: args.text,
        ...(args.timeoutMs !== undefined ? { waitTimeoutMs: args.timeoutMs } : {}),
      });
      if (r.isError) return r;
    }
    const selector = toAgentBrowserSelector(args);
    if (selector) {
      const r = await this.#call("agent_browser_wait_for_selector", {
        selector,
        ...(args.timeoutMs !== undefined ? { waitTimeoutMs: args.timeoutMs } : {}),
      });
      if (r.isError) return r;
    }
    if (args.load) {
      const r = await this.#call("agent_browser_wait_for_load", {
        state: args.load,
        ...(args.timeoutMs !== undefined ? { waitTimeoutMs: args.timeoutMs } : {}),
      });
      if (r.isError) return r;
    }
    if (args.urlIncludes) {
      const deadline = Date.now() + (args.timeoutMs ?? 10_000);
      while (Date.now() < deadline) {
        const cur = await this.#call("agent_browser_get_url");
        if (!cur.isError && engineResultText(cur).includes(args.urlIncludes)) return textResult(`URL matched ${args.urlIncludes}.`);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return errorResult(`Timed out waiting for URL containing ${JSON.stringify(args.urlIncludes)}.`);
    }
    return textResult("Done waiting.");
  }

  async eval(args: EngineEvalArgs): Promise<EngineResult> {
    if (args.tab) {
      const switched = await this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(args.tab) });
      if (switched.isError) return switched;
    }
    return this.#call("agent_browser_eval", { script: args.expression });
  }

  dialog(args: EngineDialogArgs): Promise<EngineResult> {
    return this.#call("agent_browser_dialog", {
      action: args.accept ? "accept" : "dismiss",
      ...(args.promptText !== undefined ? { promptText: args.promptText } : {}),
    });
  }

  tabs(args: EngineTabsArgs): Promise<EngineResult> {
    if (args.action === "list") return this.#call("agent_browser_tab_list");
    if (args.action === "new") return this.#call("agent_browser_tab_new", args.url ? { url: args.url } : {});
    if (args.action === "switch") return this.#call("agent_browser_tab_switch", { tab: toAgentBrowserTab(args.tab) });
    return this.#call("agent_browser_tab_close", args.tab ? { tab: toAgentBrowserTab(args.tab) } : {});
  }

  async status(args: EngineStatusArgs = {}): Promise<EngineResult> {
    if (args.as === "url") return this.#call("agent_browser_get_url");
    if (args.as === "title") return this.#call("agent_browser_get_title");
    const [urlRes, titleRes, tabsRes] = await Promise.all([
      this.#call("agent_browser_get_url"),
      this.#call("agent_browser_get_title"),
      this.#call("agent_browser_tab_list"),
    ]);
    if (urlRes.isError) return urlRes;
    const urlText = engineResultText(urlRes);
    const titleText = titleRes.isError ? "" : engineResultText(titleRes);
    const urlJson = parseJsonObject(urlText);
    const titleJson = parseJsonObject(titleText);
    const tabsJson = tabsRes.isError ? null : parseJsonObject(engineResultText(tabsRes));
    const url = typeof (urlJson?.data as { url?: unknown } | undefined)?.url === "string"
      ? (urlJson!.data as { url: string }).url
      : urlText.trim();
    const title = typeof (titleJson?.data as { title?: unknown } | undefined)?.title === "string"
      ? (titleJson!.data as { title: string }).title
      : titleText.trim();
    const rawTabs = Array.isArray((tabsJson?.data as { tabs?: unknown } | undefined)?.tabs)
      ? (tabsJson!.data as { tabs: Array<Record<string, unknown>> }).tabs
      : [];
    const tabs = rawTabs.map((t, index) => ({
      tab: typeof t.tabId === "string" ? (t.tabId.startsWith("t") ? t.tabId : `t${t.tabId}`) : `t${index + 1}`,
      url: typeof t.url === "string" ? t.url : "",
      title: typeof t.title === "string" ? t.title : "",
      active: t.active === true,
    }));
    const activeTab = tabs.find((t) => t.active)?.tab ?? (tabs[0]?.tab ?? null);
    return textResult(JSON.stringify({
      tab: activeTab,
      url: url && url !== "about:blank" ? url : null,
      title,
      loading: false,
      tabs,
      heldByPerson: false,
      dialog: null,
      fileChooser: null,
      signInPrompt: null,
      downloads: [],
    }));
  }

  close(args: EngineCloseArgs = {}): Promise<EngineResult> {
    if (args.tab) return this.#call("agent_browser_tab_close", { tab: toAgentBrowserTab(args.tab) });
    return this.#call("agent_browser_close");
  }

  restart(): Promise<EngineResult> {
    return this.#call(RESTART_TOOL, {});
  }
}
