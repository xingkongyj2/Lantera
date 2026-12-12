// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { resetEngineInstallJobsForTests } from "@/state/engine-install";
import type { InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  apiCalls: [] as Array<{ path: string; method?: string; body?: unknown }>,
  apiResponse: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  refreshInstances: vi.fn(async () => {}),
  refreshModels: vi.fn(async () => {}),
}));

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(async (path: string, init?: { method?: string; body?: string }) => {
    fixture.apiCalls.push({ path, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
    if (path === "/api/instances/install-jobs") return fixture.apiResponse.jobs ?? { jobs: {} };
    if (path.endsWith("/install")) return fixture.apiResponse.install ?? {
      accepted: true,
      job: { instanceId: "qwen", operation: "install", phase: "downloading", percent: 18, startedAt: 1, updatedAt: 1 },
    };
    if (path.endsWith("/uninstall")) return fixture.apiResponse.uninstall ?? {
      accepted: true,
      job: { instanceId: "qwen", operation: "uninstall", phase: "uninstalling", percent: 25, startedAt: 1, updatedAt: 1 },
    };
    if (path.endsWith("/auth/sign-out")) return { instances: [] };
    return {};
  }),
  useStore: () => ({
    state: { instances: [], bots: [], config: {} },
    dispatch: fixture.dispatch,
    refreshInstances: fixture.refreshInstances,
    refreshModels: fixture.refreshModels,
  }),
}));

const { CliEnginePanel } = await import("./CliEnginePanel");

const qwen = (extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "qwen",
  driverKind: "qwenAgent",
  displayName: "Qwen",
  cliDefault: "qwen",
  snapshot: { state: "unavailable" },
  models: { default: "", options: [] },
  install: { server: { package: "@qwen-code/qwen-code" }, signInCommand: "qwen" },
  ...extra,
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  resetEngineInstallJobsForTests();
  fixture.apiCalls = [];
  fixture.apiResponse = {};
  fixture.dispatch.mockReset();
  fixture.refreshInstances.mockClear();
  fixture.refreshModels.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.unstubAllGlobals();
  resetEngineInstallJobsForTests();
});

const render = async (instance: InstanceInfo) => {
  await act(async () => { root.render(createElement(CliEnginePanel, { instance })); });
};

describe("CliEnginePanel", () => {
  it("starts a background install with a progress bar that survives closing and reopening the dialog", async () => {
    await render(qwen());
    expect(host.querySelector('[data-cli-auth-status="not-installed"]')?.textContent).toBe("Not installed");

    const installBtn = host.querySelector<HTMLButtonElement>('[data-cli-install="qwen"]')!;
    await act(async () => { installBtn.click(); });

    expect(fixture.apiCalls.some((call) => call.path === "/api/instances/qwen/install" && (call.body as { background?: boolean })?.background === true)).toBe(true);
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("18");
    expect(host.textContent).toContain("18%");

    // Simulate closing the Settings dialog completely.
    await act(async () => { root.unmount(); });
    expect(host.innerHTML).toBe("");

    // Server continues downloading in the background while dialog is closed.
    publishLiveFrame({
      kind: "engine.install",
      instanceId: "qwen",
      job: { instanceId: "qwen", operation: "install", phase: "extracting", percent: 68, startedAt: 1, updatedAt: 2 },
    });

    // Reopen dialog: progress bar immediately resumes at 68%.
    root = createRoot(host);
    fixture.apiResponse.jobs = {
      jobs: {
        qwen: { instanceId: "qwen", operation: "install", phase: "extracting", percent: 68, startedAt: 1, updatedAt: 2 },
      },
    };
    await render(qwen());
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("68");
    expect(host.textContent).toContain("Extracting…");
    expect(host.textContent).toContain("68%");
  });

  it("shows clear signed-out and signed-in indicators and opens the CLI in terminal with one click", async () => {
    const openCliTerminal = vi.fn(async () => true);
    vi.stubGlobal("window", Object.assign(window, { ogb: { platform: "darwin", openCliTerminal, remoteClient: { active: false } } }));

    await render(qwen({
      snapshot: { state: "available", authenticated: false, version: "0.24.0" },
      install: { server: { package: "@qwen-code/qwen-code" }, signInCommand: "qwen", installedByApp: true },
    }));

    expect(host.querySelector('[data-cli-auth-status="signed-out"]')?.textContent).toBe("Not signed in");
    expect(host.textContent).toContain("v0.24.0");
    const termBtn = host.querySelector<HTMLButtonElement>('[data-cli-open-terminal="qwen"]')!;
    await act(async () => { termBtn.click(); });
    expect(openCliTerminal).toHaveBeenCalledWith("qwen");
    expect(termBtn.textContent).toContain("Terminal opened");

    // Returning focus to the app refreshes instances so a terminal login is picked up automatically.
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(fixture.refreshInstances).toHaveBeenCalledTimes(1);

    await render(qwen({
      snapshot: { state: "available", authenticated: true, version: "0.24.0", account: { email: "alice@example.test", method: "login" } },
      install: { server: { package: "@qwen-code/qwen-code" }, signInCommand: "qwen", installedByApp: true },
    }));
    expect(host.querySelector('[data-cli-auth-status="signed-in"]')?.textContent).toBe("Signed in");
    expect(host.textContent).toContain("alice@example.test");
  });

  it("offers inline two-step uninstall only for app-installed CLIs and shows uninstall progress", async () => {
    // System-installed CLI (not installed by Lantera): no uninstall button.
    await render(qwen({
      snapshot: { state: "available", authenticated: true, version: "0.24.0" },
      install: { server: { package: "@qwen-code/qwen-code" }, installedByApp: false },
    }));
    expect(host.querySelector('[data-cli-uninstall="qwen"]')).toBeNull();

    // App-installed CLI: inline confirm then background uninstall with progress bar.
    await render(qwen({
      snapshot: { state: "available", authenticated: true, version: "0.24.0" },
      install: { server: { package: "@qwen-code/qwen-code" }, installedByApp: true },
    }));
    const uninstallBtn = host.querySelector<HTMLButtonElement>('[data-cli-uninstall="qwen"]')!;
    await act(async () => { uninstallBtn.click(); });
    const confirmBtn = host.querySelector<HTMLButtonElement>('[data-cli-uninstall-confirm="qwen"]')!;
    expect(confirmBtn).not.toBeNull();

    await act(async () => { confirmBtn.click(); });
    expect(fixture.apiCalls.some((call) => call.path === "/api/instances/qwen/uninstall" && (call.body as { background?: boolean })?.background === true)).toBe(true);
    expect(host.querySelector('[data-cli-operation="uninstall"]')).not.toBeNull();
    expect(host.textContent).toContain("Uninstalling…");
  });
});
