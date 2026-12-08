// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { AutoUpdaterState } from "../../electron/auto-updater.mjs";
import { AppUpdatesSection } from "./AppUpdatesSection";
import { AutoUpdateBanner } from "./AutoUpdateBanner";
import { SidebarUpdateButton } from "./SidebarUpdateButton";
import { UpdateTransitionOverlay } from "./UpdateTransitionOverlay";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function baseState(overrides: Partial<AutoUpdaterState> = {}): AutoUpdaterState {
  return {
    supported: true,
    packaged: true,
    currentVersion: "0.1.0",
    target: "darwin-arm64",
    enabled: true,
    autoDownload: true,
    autoRestart: false,
    feedUrl: "https://mayjfiles.s3.bitiful.net/lantera/releases",
    defaultFeedUrl: "",
    feedUrlOverridden: true,
    status: "idle",
    installStage: null,
    justUpdatedFrom: null,
    latestVersion: null,
    notes: null,
    releasedAt: null,
    percent: null,
    transferred: 0,
    total: 0,
    autoRestartAt: null,
    autoRestartCancelled: false,
    lastCheckedAt: null,
    error: null,
    ...overrides,
  };
}

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  setLocale("zh");
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
  delete (window as { ogb?: unknown }).ogb;
});

describe("AppUpdatesSection and AutoUpdateBanner", () => {
  it("renders countdown banner and wires immediate restart and later buttons", async () => {
    const install = vi.fn(async () => ({ ok: true, state: baseState({ status: "installing" }) }));
    const cancelRestart = vi.fn(async () => baseState({ status: "ready", autoRestartCancelled: true }));
    const readyState = baseState({
      status: "ready",
      latestVersion: "0.2.0",
      notes: "双端自动更新上线",
      autoRestartAt: Date.now() + 4500,
    });
    Object.assign(window, {
      ogb: {
        updater: {
          state: vi.fn(async () => readyState),
          check: vi.fn(async () => readyState),
          install,
          cancelRestart,
          dismissJustUpdated: vi.fn(async () => readyState),
          configure: vi.fn(async () => readyState),
          onState: vi.fn(() => () => {}),
        },
      },
    });

    root = createRoot(host);
    await act(async () => { root!.render(createElement(AutoUpdateBanner)); });
    await act(async () => { await Promise.resolve(); });

    const banner = host.querySelector("[data-auto-update-banner]");
    expect(banner?.textContent).toContain("v0.2.0");
    expect(banner?.textContent).toContain("双端自动更新上线");

    const buttons = [...host.querySelectorAll<HTMLButtonElement>("button")];
    const restartBtn = buttons.find((btn) => btn.textContent === "立即重启");
    const laterBtn = buttons.find((btn) => btn.textContent === "稍后");
    expect(restartBtn).toBeTruthy();
    expect(laterBtn).toBeTruthy();

    await act(async () => { laterBtn!.click(); });
    expect(cancelRestart).toHaveBeenCalledOnce();

    await act(async () => { restartBtn!.click(); });
    expect(install).toHaveBeenCalledOnce();
  });

  it("allows toggling auto-update and saving a Bitiful feed URL in settings", async () => {
    let listener: ((next: AutoUpdaterState) => void) | null = null;
    const initial = baseState({ feedUrl: "" });
    const configure = vi.fn(async (patch) => {
      const next = baseState({ ...initial, ...patch, feedUrl: patch.feedUrl ?? initial.feedUrl });
      listener?.(next);
      return next;
    });
    const check = vi.fn(async () => baseState({ status: "checking" }));

    Object.assign(window, {
      ogb: {
        updater: {
          state: vi.fn(async () => initial),
          check,
          install: vi.fn(),
          cancelRestart: vi.fn(),
          dismissJustUpdated: vi.fn(),
          configure,
          onState: vi.fn((cb) => { listener = cb; return () => {}; }),
        },
      },
    });

    root = createRoot(host);
    await act(async () => { root!.render(createElement(AppUpdatesSection)); });
    await act(async () => { await Promise.resolve(); });

    const switches = [...host.querySelectorAll<HTMLButtonElement>('button[role="switch"]')];
    expect(switches.length).toBe(2);
    expect(switches[0]?.getAttribute("aria-checked")).toBe("true");
    expect(switches[1]?.getAttribute("aria-checked")).toBe("false");
    await act(async () => { switches[0]!.click(); });
    expect(configure).toHaveBeenCalledWith({ enabled: false, autoDownload: false });

    const input = host.querySelector<HTMLInputElement>('input[type="url"]');
    expect(input).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input!, "https://mayjfiles.s3.bitiful.net/lantera/releases");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const saveBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find((btn) => btn.textContent === "保存");
    expect(saveBtn?.disabled).toBe(false);
    await act(async () => { saveBtn!.click(); });
    expect(configure).toHaveBeenCalledWith({ feedUrl: "https://mayjfiles.s3.bitiful.net/lantera/releases" });
  });

  it("SidebarUpdateButton stays hidden when idle/up-to-date, shows percent while downloading, and restarts only after confirmation", async () => {
    let listener: ((next: AutoUpdaterState) => void) | null = null;
    const install = vi.fn(async () => ({ ok: true, state: baseState({ status: "installing" }) }));
    const idleState = baseState({ status: "up-to-date" });
    Object.assign(window, {
      ogb: {
        updater: {
          state: vi.fn(async () => idleState),
          check: vi.fn(async () => idleState),
          install,
          cancelRestart: vi.fn(async () => idleState),
          dismissJustUpdated: vi.fn(async () => idleState),
          configure: vi.fn(async () => idleState),
          onState: vi.fn((cb) => { listener = cb; return () => {}; }),
        },
      },
    });

    root = createRoot(host);
    await act(async () => { root!.render(createElement(SidebarUpdateButton, { variant: "simple" })); });
    await act(async () => { await Promise.resolve(); });
    expect(host.querySelector("[data-sidebar-update]")).toBeNull();

    await act(async () => {
      listener?.(baseState({ status: "downloading", latestVersion: "0.0.2", percent: 42 }));
    });
    const downloading = host.querySelector<HTMLButtonElement>('[data-sidebar-update="downloading"]');
    expect(downloading?.textContent).toContain("42%");

    await act(async () => {
      listener?.(baseState({
        status: "ready",
        latestVersion: "0.0.2",
        notes: "新增侧边栏更新入口",
        autoRestart: false,
        autoRestartAt: null,
      }));
    });

    const trigger = host.querySelector<HTMLButtonElement>('[data-sidebar-update="ready"]');
    expect(trigger?.textContent).toContain("更新");
    expect(install).not.toHaveBeenCalled();

    await act(async () => { trigger!.click(); });
    const popover = document.body.querySelector("[data-sidebar-update-popover]");
    expect(popover?.textContent).toContain("v0.0.2");
    expect(popover?.textContent).toContain("新增侧边栏更新入口");
    expect(install).not.toHaveBeenCalled();

    const confirmBtn = document.body.querySelector<HTMLButtonElement>("[data-confirm-update-restart]");
    expect(confirmBtn?.textContent).toBe("确认重启并更新");
    await act(async () => { confirmBtn!.click(); });
    expect(install).toHaveBeenCalledOnce();
  });

  it("UpdateTransitionOverlay renders full-stage 3-step install progress and AutoUpdateBanner shows post-update celebration", async () => {
    const dismissJustUpdated = vi.fn(async () => baseState({ justUpdatedFrom: null }));
    const installingState = baseState({
      status: "installing",
      installStage: "closing",
      currentVersion: "0.0.1",
      latestVersion: "0.0.2",
    });
    Object.assign(window, {
      ogb: {
        updater: {
          state: vi.fn(async () => installingState),
          check: vi.fn(async () => installingState),
          install: vi.fn(),
          cancelRestart: vi.fn(),
          dismissJustUpdated,
          configure: vi.fn(),
          onState: vi.fn(() => () => {}),
        },
      },
    });

    root = createRoot(host);
    await act(async () => { root!.render(createElement(UpdateTransitionOverlay)); });
    await act(async () => { await Promise.resolve(); });

    const overlay = host.querySelector("[data-update-transition-overlay]");
    expect(overlay?.textContent).toContain("v0.0.1");
    expect(overlay?.textContent).toContain("v0.0.2");
    expect(overlay?.querySelector('[data-update-step="extracting"]')?.getAttribute("data-step-state")).toBe("done");
    expect(overlay?.querySelector('[data-update-step="closing"]')?.getAttribute("data-step-state")).toBe("active");
    expect(overlay?.querySelector('[data-update-step="relaunching"]')?.getAttribute("data-step-state")).toBe("pending");

    await act(async () => { root!.unmount(); });
    const celebrated = baseState({ currentVersion: "0.0.2", justUpdatedFrom: "0.0.1" });
    Object.assign(window, {
      ogb: {
        updater: {
          state: vi.fn(async () => celebrated),
          check: vi.fn(),
          install: vi.fn(),
          cancelRestart: vi.fn(),
          dismissJustUpdated,
          configure: vi.fn(),
          onState: vi.fn(() => () => {}),
        },
      },
    });
    root = createRoot(host);
    await act(async () => { root!.render(createElement(AutoUpdateBanner)); });
    await act(async () => { await Promise.resolve(); });

    const celebration = host.querySelector("[data-just-updated-banner]");
    expect(celebration?.textContent).toContain("v0.0.2");
    const closeBtn = celebration?.querySelector<HTMLButtonElement>("button");
    await act(async () => { closeBtn!.click(); });
    expect(dismissJustUpdated).toHaveBeenCalledOnce();
  });
});
