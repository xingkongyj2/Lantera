import { describe, expect, it } from "vitest";
import {
  effectivePlace,
  isComputerPlace,
  isRealBrowserPageUrl,
  latestBrowserActivityKey,
  liveScreenPlace,
  liveScreenSurface,
  PLACES,
  placeLabelKey,
  placeOffered,
  resolveActiveScreenSurface,
  toolPlace,
} from "./place";
import { toolSurfaceKind } from "../../shared/tool-surface";

describe("where a conversation works", () => {
  it("lets the conversation's pin win over the bot's Works on, except Off", () => {
    expect(effectivePlace({ computer: "cloud" }, { surface: "browser" })).toBe("browser");
    expect(effectivePlace({ computer: undefined }, { surface: "cloud" })).toBe("cloud");
    expect(effectivePlace({ computer: "browser" }, { surface: "local" })).toBe("local");
    expect(effectivePlace({ computer: "off" }, { surface: "browser" })).toBe("off");
    expect(effectivePlace({ computer: "cloud" }, null)).toBe("cloud");
    expect(effectivePlace({ computer: undefined }, undefined)).toBe("auto");
  });

  it("offers cloud, local, and browser places", () => {
    for (const config of [null, undefined, {}]) {
      expect(PLACES.filter((place) => placeOffered(place, config))).toEqual(["cloud", "local", "browser"]);
    }
  });

  it("names places with one label key each", () => {
    expect(placeLabelKey("cloud")).toBe("place.cloud");
    expect(placeLabelKey("auto")).toBe("place.auto");
    expect(isComputerPlace("cloud")).toBe(true);
    expect(isComputerPlace("local")).toBe(true);
    expect(isComputerPlace("browser")).toBe(false);
    expect(isComputerPlace("auto")).toBe(false);
  });

  it("gives browser tools the browser, computer tools the conversation's computer, and other tools nothing", () => {
    expect(toolPlace("agent_browser_snapshot", "cloud")).toBe("browser");
    expect(toolPlace("mcp__browser__browser_click", "local")).toBe("browser");
    expect(toolPlace("mcp__computer__screenshot", "cloud")).toBe("cloud");
    expect(toolPlace("click", "local")).toBe("local");
    expect(toolPlace("computer_exec", "cloud")).toBe("cloud");
    expect(toolPlace("browser_click", "cloud")).toBe("cloud");
    expect(toolPlace("screenshot", "auto")).toBeNull();
    expect(toolPlace("screenshot", "browser")).toBeNull();
    for (const name of ["Bash", "Read", "list_bots", "recall", "propose_routine", "mcp__agents__ask_bot"]) {
      expect(toolPlace(name, "cloud"), name).toBeNull();
    }
  });

  it("knows when a running tool call is using the bot's screen", () => {
    const messages = [
      { id: "old-click", tool: { name: "mcp__computer__click" } },
      { id: "text" },
      { id: "bash", tool: { name: "Bash" } },
      { id: "snap", tool: { name: "mcp__browser__browser_snapshot" } },
      { id: "shot", tool: { name: "screenshot" } },
      { id: "done", tool: { name: "mcp__browser__browser_navigate", ok: true } },
    ];
    expect(liveScreenPlace(messages, new Set(), "cloud")).toBeNull();
    expect(liveScreenPlace(messages, new Set(["bash"]), "cloud")).toBeNull();
    expect(liveScreenPlace(messages, new Set(["bash", "snap"]), "auto")).toBe("browser");
    expect(liveScreenPlace(messages, new Set(["shot"]), "cloud")).toBe("cloud");
    expect(liveScreenPlace(messages, new Set(["shot"]), "auto")).toBeNull();
    expect(liveScreenPlace(messages, new Set(["text"]), "cloud")).toBeNull();
    expect(liveScreenPlace(messages, new Set(["done", "bash"]), "cloud")).toBeNull();

    expect(liveScreenSurface(messages, new Set(), "browser")).toBeNull();
    expect(liveScreenSurface(messages, new Set(["bash"]), "browser")).toBeNull();
    expect(liveScreenSurface(messages, new Set(["bash", "snap"]), "auto")).toBe("browser");
    expect(liveScreenSurface(messages, new Set(["snap"]), "browser")).toBe("browser");
    expect(liveScreenSurface(messages, new Set(["shot"]), "auto")).toBe("computer");
    expect(liveScreenSurface(messages, new Set(["shot"]), "cloud")).toBe("computer");
    expect(liveScreenSurface(messages, new Set(["shot"]), "browser")).toBeNull();
    expect(liveScreenSurface(messages, new Set(["snap"]), "off")).toBeNull();
    expect(liveScreenSurface(messages, new Set(["done", "bash"]), "browser")).toBeNull();
  });

  it("classifies tool names without guessing computer for unrelated tools", () => {
    expect(toolSurfaceKind("agent_browser_open")).toBe("browser");
    expect(toolSurfaceKind("browser__snapshot")).toBe("browser");
    expect(toolSurfaceKind("computer__click")).toBe("computer");
    expect(toolSurfaceKind("hotkey")).toBe("computer");
    expect(toolSurfaceKind("Bash")).toBeNull();
    expect(toolSurfaceKind("mcp__agents__list_bots")).toBeNull();
  });

  it("follows whichever environment the bot is actively using when both desktop and browser are available", () => {
    const browserThenDesktopLive = [
      { id: "m1", tool: { name: "agent_browser_open", ok: true } },
      { id: "m2", tool: { name: "launch_app" } },
    ];
    expect(resolveActiveScreenSurface({
      messages: browserThenDesktopLive,
      browserEnabled: true,
      hasDesktopSurface: true,
      resolvedPlace: "local",
    })).toBe("computer");

    const desktopThenBrowserLive = [
      { id: "m1", tool: { name: "launch_app", ok: true } },
      { id: "m2", tool: { name: "agent_browser_click" } },
    ];
    expect(resolveActiveScreenSurface({
      messages: desktopThenBrowserLive,
      browserEnabled: true,
      hasDesktopSurface: true,
      resolvedPlace: "local",
    })).toBe("browser");

    const browserFinishedLatest = [
      { id: "m1", tool: { name: "click", ok: true } },
      { id: "m2", tool: { name: "agent_browser_open", ok: true } },
      { id: "m3", tool: { name: "Bash", ok: true } },
    ];
    expect(resolveActiveScreenSurface({
      messages: browserFinishedLatest,
      browserEnabled: true,
      hasDesktopSurface: true,
      resolvedPlace: "local",
    })).toBe("browser");

    expect(resolveActiveScreenSurface({
      messages: browserFinishedLatest,
      browserEnabled: true,
      hasDesktopSurface: true,
      resolvedPlace: "local",
      liveDesktopHeld: true,
    }), "interactive desktop takeover is never yanked away").toBe("computer");

    expect(resolveActiveScreenSurface({
      messages: [{ id: "m1", tool: { name: "click", ok: true } }],
      browserEnabled: true,
      hasDesktopSurface: true,
      helpPlace: "browser",
      resolvedPlace: "local",
    })).toBe("browser");

    expect(resolveActiveScreenSurface({
      messages: [],
      browserEnabled: true,
      hasDesktopSurface: false,
      resolvedPlace: "browser",
    })).toBe("browser");

    expect(resolveActiveScreenSurface({
      messages: [{ id: "m1", tool: { name: "agent_browser_open", ok: true } }],
      browserEnabled: true,
      hasDesktopSurface: false,
      resolvedPlace: "off",
    })).toBe("computer");
  });

  it("tracks browser activity tokens and filters blank browser URLs", () => {
    expect(latestBrowserActivityKey([
      { id: "m1", tool: { name: "agent_browser_open" } },
    ])).toBe("m1:live:");
    expect(latestBrowserActivityKey([
      { id: "m1", tool: { name: "agent_browser_open", ok: true } },
    ], "browser")).toBe("m1:ok:help");
    expect(latestBrowserActivityKey([{ id: "m1", tool: { name: "click", ok: true } }])).toBe("");

    expect(isRealBrowserPageUrl("https://mail.qq.com/")).toBe(true);
    expect(isRealBrowserPageUrl("about:blank")).toBe(false);
    expect(isRealBrowserPageUrl("about:newtab")).toBe(false);
    expect(isRealBrowserPageUrl("chrome://newtab")).toBe(false);
    expect(isRealBrowserPageUrl("")).toBe(false);
  });
});
