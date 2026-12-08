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
import { normalizeEngineResult } from "../port.ts";
import type { BrowserService, BrowserTarget } from "../service.ts";
import { RESTART_TOOL } from "../tools.ts";

export interface ChromeCdpAdapterOptions {
  service: Pick<BrowserService, "agentRpc">;
  target: BrowserTarget;
  beforeDispatch?: () => void;
  threadId?: string | null;
  nativeDesktopPane?: boolean;
}

const CHROME_CAPABILITIES: Omit<EngineCapabilities, "nativeDesktopPane"> = {
  stableRefs: true,
  nativeScopedSnapshot: false,
  nativeImeInput: false,
  nativeHealthStream: true,
};

/** Adapts Lantera's in-process Chrome/CDP BrowserService to the engine-agnostic BrowserEnginePort. */
export class ChromeCdpAdapter implements BrowserEnginePort {
  readonly id = "chrome" as const;
  readonly session: string;
  readonly capabilities: EngineCapabilities;
  readonly #service: Pick<BrowserService, "agentRpc">;
  readonly #target: BrowserTarget;
  readonly #beforeDispatch?: () => void;
  readonly #threadId?: string | null;

  constructor(options: ChromeCdpAdapterOptions) {
    this.session = options.target.session;
    this.#service = options.service;
    this.#target = options.target;
    this.#beforeDispatch = options.beforeDispatch;
    this.#threadId = options.threadId;
    this.capabilities = {
      ...CHROME_CAPABILITIES,
      nativeDesktopPane: options.nativeDesktopPane === true,
    };
  }

  async #call(name: string, args: object = {}): Promise<EngineResult> {
    const raw = this.#threadId
      ? await this.#service.agentRpc(this.#target, "tools/call", { name, arguments: args }, this.#beforeDispatch, this.#threadId)
      : await this.#service.agentRpc(this.#target, "tools/call", { name, arguments: args }, this.#beforeDispatch);
    return normalizeEngineResult(raw);
  }

  open(args: EngineOpenArgs): Promise<EngineResult> {
    return this.#call("agent_browser_open", args);
  }

  navigate(args: EngineNavigateArgs): Promise<EngineResult> {
    return this.#call("agent_browser_navigate", args);
  }

  snapshot(args: EngineSnapshotArgs = {}): Promise<EngineResult> {
    return this.#call("agent_browser_snapshot", args);
  }

  read(args: EngineReadArgs = {}): Promise<EngineResult> {
    return this.#call("agent_browser_read", args);
  }

  screenshot(args: EngineScreenshotArgs = {}): Promise<EngineResult> {
    return this.#call("agent_browser_screenshot", args);
  }

  click(args: EngineClickArgs): Promise<EngineResult> {
    return this.#call("agent_browser_click", args);
  }

  fill(args: EngineFillArgs): Promise<EngineResult> {
    return this.#call("agent_browser_fill", args);
  }

  type(args: EngineTypeArgs): Promise<EngineResult> {
    return this.#call("agent_browser_type", args);
  }

  press(args: EnginePressArgs): Promise<EngineResult> {
    return this.#call("agent_browser_press", args);
  }

  select(args: EngineSelectArgs): Promise<EngineResult> {
    return this.#call("agent_browser_select", args);
  }

  check(args: EngineCheckArgs): Promise<EngineResult> {
    return this.#call("agent_browser_check", args);
  }

  hover(args: EngineHoverArgs): Promise<EngineResult> {
    return this.#call("agent_browser_hover", args);
  }

  drag(args: EngineDragArgs): Promise<EngineResult> {
    return this.#call("agent_browser_drag", args);
  }

  scroll(args: EngineScrollArgs): Promise<EngineResult> {
    return this.#call("agent_browser_scroll", args);
  }

  upload(args: EngineUploadArgs): Promise<EngineResult> {
    return this.#call("agent_browser_upload", args);
  }

  wait(args: EngineWaitArgs): Promise<EngineResult> {
    return this.#call("agent_browser_wait", args);
  }

  eval(args: EngineEvalArgs): Promise<EngineResult> {
    return this.#call("agent_browser_eval", args);
  }

  dialog(args: EngineDialogArgs): Promise<EngineResult> {
    return this.#call("agent_browser_dialog", args);
  }

  tabs(args: EngineTabsArgs): Promise<EngineResult> {
    return this.#call("agent_browser_tabs", args);
  }

  status(args: EngineStatusArgs = {}): Promise<EngineResult> {
    const toolName = args.as === "url"
      ? "agent_browser_get_url"
      : args.as === "title"
        ? "agent_browser_get_title"
        : "agent_browser_status";
    return this.#call(toolName, args.tab ? { tab: args.tab } : {});
  }

  close(args: EngineCloseArgs = {}): Promise<EngineResult> {
    return this.#call("agent_browser_close", args);
  }

  restart(): Promise<EngineResult> {
    return this.#call(RESTART_TOOL, {});
  }
}
