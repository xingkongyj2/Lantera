// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { BrowserControlModeRow, BrowserProxyRow, BrowserWorkerModelRow, BuiltInBrowserRow, NewBrowserSettings, ServerSitesRow } from "./BrowserSettingsRows";

const fixture = vi.hoisted(() => ({
  config: undefined as Record<string, unknown> | undefined,
  api: vi.fn(),
  dispatch: vi.fn(),
}));
const owner = vi.hoisted(() => ({ value: true as boolean | null }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => owner.value }));
vi.mock("@/state/store", () => ({
  api: fixture.api,
  useStore: () => ({ state: { config: fixture.config }, dispatch: fixture.dispatch }),
}));

let host: HTMLDivElement;
let root: Root;
const render = () => flushSync(() => root.render(createElement(NewBrowserSettings)));
const option = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('button[role="radio"]')].find((button) => button.textContent === label)!;

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("en");
  fixture.config = { browserEngine: { kind: "engine", engine: "agent-browser" } };
  fixture.dispatch.mockImplementation((action: { type: string; config?: Record<string, unknown> }) => {
    if (action.type === "configStatus") fixture.config = action.config;
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("Browser engine selector", () => {
  it("shows agent-browser selected while agent-browser runs the bots' browsers", () => {
    render();
    expect(option("Built-in (CDP)").getAttribute("aria-checked")).toBe("false");
    expect(option("agent-browser").getAttribute("aria-checked")).toBe("true");
  });

  it("switches to chrome as browserEngine.engine and shows the server's answer", async () => {
    const saved = { browserEngine: { kind: "engine", engine: "chrome" } };
    fixture.api.mockResolvedValue(saved);
    render();
    flushSync(() => option("Built-in (CDP)").click());
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: saved }));
    expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/config", {
      method: "PATCH",
      body: JSON.stringify({ browserEngine: { engine: "chrome" } }),
    });
    render();
    expect(option("Built-in (CDP)").getAttribute("aria-checked")).toBe("true");
    expect(option("agent-browser").getAttribute("aria-checked")).toBe("false");
  });

  it("switches to agent-browser and shows a refusal from the server", async () => {
    fixture.config = { browserEngine: { kind: "engine", engine: "chrome" } };
    fixture.api.mockRejectedValue(new Error("stop Scout's turn before switching the browser"));
    render();
    flushSync(() => option("agent-browser").click());
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe("stop Scout's turn before switching the browser"));
    expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/config", {
      method: "PATCH",
      body: JSON.stringify({ browserEngine: { engine: "agent-browser" } }),
    });
    expect(option("Built-in (CDP)").getAttribute("aria-checked")).toBe("true");
  });

  it("stays visible on desktop so the user can choose between Built-in (CDP) and agent-browser", () => {
    fixture.config = { browserEngine: { kind: "engine", engine: "chrome", pane: true } };
    (window as unknown as { ogb?: unknown }).ogb = { browserPane: { show: vi.fn(), hold: vi.fn() } };
    try {
      render();
      expect(option("Built-in (CDP)").getAttribute("aria-checked")).toBe("true");
      expect(option("agent-browser").getAttribute("aria-checked")).toBe("false");
    } finally {
      delete (window as unknown as { ogb?: unknown }).ogb;
    }
  });
});

describe("Open sites on this server", () => {
  const sites = () => host.querySelector<HTMLButtonElement>('button[aria-label="Open sites on this server"]');
  const show = () => flushSync(() => root.render(createElement(ServerSitesRow)));
  afterEach(() => { owner.value = true; });

  it("shows only on a self-hosted server with the built-in browser on, and only to its owner", () => {
    show();
    expect(sites()).toBeNull();
    fixture.config = { features: { browser: false }, browserEngine: { kind: "engine", serverSites: false } };
    show();
    expect(sites()).toBeNull();
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", serverSites: false } };
    owner.value = false;
    show();
    expect(sites()).toBeNull();
    owner.value = true;
    show();
    expect(sites()?.getAttribute("aria-checked")).toBe("false");
  });

  it("turns it on as browserEngine.egress.localNetwork and shows the server's answer", async () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", serverSites: false } };
    const saved = { features: { browser: true }, browserEngine: { kind: "engine", serverSites: true } };
    fixture.api.mockResolvedValue(saved);
    show();
    flushSync(() => sites()!.click());
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: saved }));
    expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/config", {
      method: "PATCH",
      body: JSON.stringify({ browserEngine: { egress: { localNetwork: true } } }),
    });
    show();
    expect(sites()?.getAttribute("aria-checked")).toBe("true");
  });
});

describe("Built-in browser proxy setting", () => {
  const show = () => flushSync(() => root.render(createElement(BrowserProxyRow)));

  it("is owner-only and saves the endpoint without echoing it in the status", async () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", proxyConfigured: false } };
    show();
    expect(host.querySelector('input[aria-label="SOCKS5 proxy"]')).not.toBeNull();
    owner.value = false;
    show();
    expect(host.querySelector('input[aria-label="SOCKS5 proxy"]')).toBeNull();
    owner.value = true;
    fixture.config = { features: { browser: false }, browserEngine: { kind: "engine", proxySaved: true, proxyConfigured: false } };
    show();
    expect(host.querySelector('input[aria-label="SOCKS5 proxy"]')).not.toBeNull();
    expect([...host.querySelectorAll("button")].some((button) => button.textContent === "Remove")).toBe(true);
    fixture.api.mockResolvedValue({ features: { browser: true }, browserEngine: { kind: "engine", proxyConfigured: true } });
    show();
    const input = host.querySelector<HTMLInputElement>('input[aria-label="SOCKS5 proxy"]')!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "socks5://127.0.0.1:1080");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    flushSync(() => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Save")?.click());
    await vi.waitFor(() => expect(fixture.api).toHaveBeenCalledWith("/api/config", expect.objectContaining({
      body: JSON.stringify({ browserEngine: { egress: { proxy: "socks5://127.0.0.1:1080" } } }),
    })));
    const body = JSON.parse(fixture.api.mock.calls[0]![1].body);
    expect(body.browserEngine.egress.proxy).toBe("socks5://127.0.0.1:1080");
    expect(fixture.dispatch.mock.calls[0]![0].config.browserEngine.proxyConfigured).toBe(true);
  });

  it("hides the shared proxy control from Team Cloud admins who are not the owner", () => {
    owner.value = true;
    fixture.config = { team: { id: "team", name: "Team" }, features: { browser: true }, browserEngine: { kind: "engine", proxyEditable: false } };
    show();
    expect(host.querySelector('input[aria-label="SOCKS5 proxy"]')).toBeNull();

    fixture.config = { team: { id: "team", name: "Team" }, features: { browser: true }, browserEngine: { kind: "engine", proxyEditable: true } };
    show();
    expect(host.querySelector('input[aria-label="SOCKS5 proxy"]')).not.toBeNull();
  });
});

describe("Built-in browser without Google Chrome", () => {
  const show = () => flushSync(() => root.render(createElement(BuiltInBrowserRow)));
  const row = () => host.textContent ?? "";

  it("says the bots use a basic browser, and how to fix it, while Google Chrome is not installed", () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", noChrome: true, myChrome: true } };
    show();
    expect(row()).toContain("Ready. Bots use a basic browser because Google Chrome isn't installed.");
    expect(row()).toContain("Many sites block it. Install Google Chrome and restart MausBot.");
    expect(row()).toContain("If a site still blocks bots, give the bot a My Chrome profile in Browser profiles.");
  });

  it("leaves out My Chrome where there is none to use", () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", noChrome: true, myChrome: false } };
    show();
    expect(row()).toContain("Install Google Chrome and restart MausBot.");
    expect(row()).not.toContain("My Chrome");
  });

  it("says only Ready when the bots' browser is Chrome, and nothing of Chrome while the browser is off", () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", myChrome: true } };
    show();
    expect(row()).toContain("Ready");
    expect(row()).not.toContain("Google Chrome");
    fixture.config = { features: { browser: false }, browserEngine: { kind: "engine", noChrome: true, myChrome: true } };
    show();
    expect(row()).not.toContain("Google Chrome");
  });
});

describe("Fast browser worker model selector", () => {
  const show = () => flushSync(() => root.render(createElement(BrowserWorkerModelRow)));
  const picker = () => host.querySelector<HTMLSelectElement>('select[aria-label="Choose fast browser worker model"]');

  it("defaults to auto when built-in browser is enabled and patches provider or disabled state", async () => {
    fixture.config = { features: { browser: false }, browserEngine: { kind: "engine" } };
    show();
    expect(picker()).toBeNull();

    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine" } };
    show();
    expect(picker()?.value).toBe("auto");

    const savedDeepseek = {
      features: { browser: true },
      browserEngine: { kind: "engine", worker: { enabled: true, provider: "deepseek" } },
    };
    fixture.api.mockResolvedValueOnce(savedDeepseek);
    flushSync(() => {
      picker()!.value = "deepseek";
      picker()!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: savedDeepseek }));
    expect(fixture.api).toHaveBeenCalledWith("/api/config", {
      method: "PATCH",
      body: JSON.stringify({ browserEngine: { worker: { enabled: true, provider: "deepseek" } } }),
    });

    show();
    expect(picker()?.value).toBe("deepseek");

    const savedOff = {
      features: { browser: true },
      browserEngine: { kind: "engine", worker: { enabled: false } },
    };
    fixture.api.mockResolvedValueOnce(savedOff);
    flushSync(() => {
      picker()!.value = "off";
      picker()!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: savedOff }));
    expect(fixture.api).toHaveBeenLastCalledWith("/api/config", {
      method: "PATCH",
      body: JSON.stringify({ browserEngine: { worker: { enabled: false } } }),
    });
  });
});

describe("Browser control mode selector", () => {
  const show = () => flushSync(() => root.render(createElement(BrowserControlModeRow)));
  const radio = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('button[role="radio"]')].find((btn) => btn.textContent === label)!;

  it("checks external browser BEFORE switching, stays on built-in with a warning when unavailable, and switches once ready", async () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", engine: "chrome", externalProfile: "existing" } };
    show();
    expect(radio("Built-in browser").getAttribute("aria-checked")).toBe("true");
    expect(radio("External browser").getAttribute("aria-checked")).toBe("false");

    let ready = false;
    const savedExternal = { features: { browser: true }, browserEngine: { kind: "engine", engine: "chrome", mode: "external", externalProfile: "existing" } };
    fixture.api.mockImplementation(async (url: string) => {
      if (url === "/api/browser-engine/external-check") {
        return ready
          ? { available: true, source: "port-9222", browser: "Chrome 158.0", endpoint: "127.0.0.1:9222", needsApproval: false }
          : { available: false, reasonCode: "remote_debugging_off", installedBrowsers: ["Google Chrome"] };
      }
      if (url === "/api/config") return savedExternal;
      throw new Error(`unexpected ${url}`);
    });

    // Attempt switch while unavailable: must NOT PATCH /api/config, must show alert and stay on Built-in.
    flushSync(() => radio("External browser").click());
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain("Google Chrome"));
    expect(host.textContent).toContain("chrome://inspect/#remote-debugging");
    expect(host.textContent).toContain("Kept on Built-in browser mode");
    expect(fixture.api).not.toHaveBeenCalledWith("/api/config", expect.anything());
    expect(radio("Built-in browser").getAttribute("aria-checked")).toBe("true");

    // Now browser becomes reachable: clicking "Check again & switch" probes and commits external mode.
    ready = true;
    const retryBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find((btn) => btn.textContent?.includes("Check again & switch"))!;
    flushSync(() => retryBtn.click());
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: savedExternal }));
    expect(fixture.api).toHaveBeenCalledWith("/api/config", {
      method: "PATCH",
      body: JSON.stringify({ browserEngine: { mode: "external", externalProfile: "existing" } }),
    });
    show();
    await vi.waitFor(() => expect(host.textContent).toContain("Chrome 158.0"));
    expect(radio("External browser").getAttribute("aria-checked")).toBe("true");
  });

  it("shows ready status immediately when already in external mode and browser is detected", async () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", engine: "chrome", mode: "external", externalProfile: "dedicated" } };
    fixture.api.mockResolvedValueOnce({
      available: true,
      source: "dedicated",
      browser: "Chrome 158.0.0.0",
      endpoint: "127.0.0.1:61234",
      needsApproval: false,
      dedicatedProfile: true,
    });
    show();
    await vi.waitFor(() => expect(host.textContent).toContain("Chrome 158.0.0.0"));
    expect(host.textContent).toContain("127.0.0.1:61234");
    expect(host.textContent).toContain("no approval popups");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("defaults to zero-popup dedicated external Chrome and auto-launches it when switching to external mode", async () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", engine: "chrome" } };
    show();
    const savedExternal = { features: { browser: true }, browserEngine: { kind: "engine", engine: "chrome", mode: "external", externalProfile: "dedicated" } };
    let launched = false;
    fixture.api.mockImplementation(async (url: string) => {
      if (url === "/api/browser-engine/external-check") {
        return launched
          ? { available: true, source: "dedicated", browser: "Chrome 158.0", endpoint: "127.0.0.1:62222", needsApproval: false, dedicatedProfile: true }
          : { available: false, reasonCode: "not_running", canAutoLaunch: true, dedicatedProfile: true, launchableBrowser: "Google Chrome" };
      }
      if (url === "/api/browser-engine/external-launch") {
        launched = true;
        return { available: true, source: "dedicated", browser: "Chrome 158.0", endpoint: "127.0.0.1:62222", needsApproval: false, dedicatedProfile: true };
      }
      if (url === "/api/config") return savedExternal;
      throw new Error(`unexpected ${url}`);
    });

    flushSync(() => radio("External browser").click());
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: savedExternal }));
    expect(fixture.api).toHaveBeenCalledWith("/api/browser-engine/external-launch", {
      method: "POST",
      body: JSON.stringify({ externalProfile: "dedicated" }),
    });
    expect(fixture.api).toHaveBeenCalledWith("/api/config", {
      method: "PATCH",
      body: JSON.stringify({ browserEngine: { mode: "external", externalProfile: "dedicated" } }),
    });
  });

  it("imports full default browser data into the dedicated profile and prompts cleanly when Chrome is still running", async () => {
    fixture.config = { features: { browser: true }, browserEngine: { kind: "engine", engine: "chrome", mode: "external", externalProfile: "dedicated" } };
    let quit = false;
    fixture.api.mockImplementation(async (url: string) => {
      if (url === "/api/browser-engine/external-check") {
        return {
          available: false,
          reasonCode: "not_running",
          canAutoLaunch: true,
          dedicatedProfile: true,
          launchableBrowser: "Google Chrome",
        };
      }
      if (url === "/api/browser-engine/external-import") {
        if (!quit) {
          return {
            ok: false,
            browser: "Google Chrome",
            profiles: [],
            copiedFiles: 0,
            copiedBytes: 0,
            skippedEntries: 0,
            errorCode: "source_running",
          };
        }
        return {
          ok: true,
          browser: "Google Chrome",
          profiles: ["Default", "Profile 23"],
          copiedFiles: 42,
          copiedBytes: 2 * 1024 * 1024,
          skippedEntries: 5,
          importedAt: "2026-12-08T08:40:00Z",
        };
      }
      if (url === "/api/browser-engine/external-launch") {
        return {
          available: true,
          source: "dedicated",
          browser: "Chrome 158.0",
          endpoint: "127.0.0.1:63333",
          needsApproval: false,
          dedicatedProfile: true,
          importedFrom: { sourceBrowser: "Google Chrome", importedAt: "2026-12-08T08:40:00Z", profiles: ["Default", "Profile 23"], copiedFiles: 42, copiedBytes: 2 * 1024 * 1024 },
        };
      }
      throw new Error(`unexpected ${url}`);
    });
    show();
    await vi.waitFor(() => expect(host.textContent).toContain("Import all data from default browser"));

    // First attempt while default Chrome is still running shows clear quit prompt.
    const importBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find((btn) => btn.textContent?.includes("Import all data from default browser"))!;
    flushSync(() => importBtn.click());
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain("Quit Google Chrome completely first"));

    // After quitting Chrome, Retry import succeeds and launches the dedicated Chrome automatically.
    quit = true;
    const retryBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find((btn) => btn.textContent?.includes("Retry import"))!;
    flushSync(() => retryBtn.click());
    await vi.waitFor(() => expect(host.textContent).toContain("Imported 2 profiles (42 files, 2.0 MB) from Google Chrome"));
    expect(fixture.api).toHaveBeenCalledWith("/api/browser-engine/external-launch", {
      method: "POST",
      body: JSON.stringify({ cdpUrl: "", externalProfile: "dedicated" }),
    });
  });
});
