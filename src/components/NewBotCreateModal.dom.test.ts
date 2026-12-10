// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { makeNewBot, setNewBotCreator } from "@/lib/new-bot";
import type { Action, Bot } from "@/state/store";
import { NewBotCreateHost } from "./NewBotCreateModal";
import { MASCOT_KEYS } from "./tuanzi/mascots";

let host: HTMLDivElement;
let root: Root;

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function makeServer(failPost?: string) {
  const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  let bot: Bot | null = null;
  const request = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ method, path, body });
    if (path === "/api/bot-defaults") {
      return {
        defaults: { profile: {}, memory: {}, skills: [], routines: [] },
        modelSelection: { instanceId: "claude", model: "sonnet" },
        suggestedName: "望舒",
      };
    }
    if (path === "/api/bots" && method === "POST") {
      if (failPost) throw new Error(failPost);
      bot = {
        id: "created-1",
        threadId: "created-1-main",
        name: String(body.name ?? ""),
        title: String(body.title ?? ""),
        description: "",
        soul: "",
        color: "green",
        notifications: true,
        unread: false,
        messages: [],
        modelSelection: body.modelSelection ?? { instanceId: "", model: "" },
      } as Bot;
      return { bot };
    }
    if (path === "/api/bots/created-1" && method === "PATCH") {
      bot = { ...bot!, ...body };
      return { bot };
    }
    return {};
  });
  return { calls, request: request as never };
}

beforeEach(() => {
  setLocale("zh");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => {
    root.render(createElement(NewBotCreateHost));
  });
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  setNewBotCreator(null);
  setLocale("en");
});

describe("NewBotCreateHost & NewBotCreateModal", () => {
  it("opens with all avatars tiled flat, default selected, no input placeholders, and all fields required", async () => {
    const { calls, request } = makeServer();
    const dispatch = vi.fn<(action: Action) => void>();

    const pending = makeNewBot({ type: "newBot" }, [], dispatch, false, request);
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-new-bot-create-modal]")).not.toBeNull();
    });

    // Only defaults prefetch may occur; zero POST /api/bots before user confirms.
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/bots")).toBe(false);

    // All Tuanzi avatars are tiled flat with one default selected.
    const avatarButtons = document.body.querySelectorAll<HTMLButtonElement>("[data-new-bot-tuanzi]");
    expect(avatarButtons.length).toBe(MASCOT_KEYS.length);
    const selectedAvatars = document.body.querySelectorAll<HTMLButtonElement>('[data-new-bot-tuanzi][aria-pressed="true"]');
    expect(selectedAvatars.length).toBe(1);

    // No placeholders or visual asterisk markers inside labels/inputs, and all three fields are required.
    const nameInput = document.body.querySelector<HTMLInputElement>("#new-bot-name-input")!;
    const roleInput = document.body.querySelector<HTMLInputElement>("#new-bot-role-input")!;
    const soulInput = document.body.querySelector<HTMLTextAreaElement>("#new-bot-soul-input")!;
    expect(nameInput.placeholder).toBe("");
    expect(roleInput.placeholder).toBe("");
    expect(soulInput.placeholder).toBe("");
    const modal = document.body.querySelector<HTMLElement>("[data-new-bot-create-modal]")!;
    for (const label of modal.querySelectorAll("label")) {
      expect(label.textContent).not.toContain("*");
    }

    const submitBtn = document.body.querySelector<HTMLButtonElement>("[data-new-bot-submit]")!;
    expect(submitBtn.disabled).toBe(true);

    // Filling only name (or name + role) keeps submit disabled.
    flushSync(() => setInputValue(nameInput, "青瓷"));
    expect(submitBtn.disabled).toBe(true);
    flushSync(() => setInputValue(roleInput, "研究员"));
    expect(submitBtn.disabled).toBe(true);
    flushSync(() => setInputValue(soulInput, "先给结论。"));
    expect(submitBtn.disabled).toBe(false);

    // IME composing Escape must not close the dialog.
    const dialog = document.body.querySelector<HTMLElement>("[data-new-bot-create-modal]")!;
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }));
    expect(document.body.querySelector("[data-new-bot-create-modal]")).not.toBeNull();

    // Real Escape cancels cleanly with zero bots created.
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await pending;
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-new-bot-create-modal]")).toBeNull();
    });
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/bots")).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("lets the user pick an avatar from the flat grid, enter name, choose role preset, and creates the configured bot", async () => {
    const { calls, request } = makeServer();
    const dispatch = vi.fn<(action: Action) => void>();
    const onCreated = vi.fn();

    const pending = makeNewBot({ type: "newBot", onCreated }, [], dispatch, false, request);
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-new-bot-create-modal]")).not.toBeNull();
    });

    // Pick a Tuanzi avatar directly from the flat grid.
    flushSync(() => {
      document.body.querySelector<HTMLButtonElement>('[data-new-bot-tuanzi="peach-cheer"]')!.click();
    });

    // Enter name and pick the research role preset.
    const nameInput = document.body.querySelector<HTMLInputElement>("#new-bot-name-input")!;
    flushSync(() => {
      setInputValue(nameInput, "松间月");
    });
    expect(document.body.querySelector("[data-new-bot-preview-name]")!.textContent).toBe("松间月");

    flushSync(() => {
      document.body.querySelector<HTMLButtonElement>('[data-new-bot-preset="research"]')!.click();
    });
    const roleInput = document.body.querySelector<HTMLInputElement>("#new-bot-role-input")!;
    const soulInput = document.body.querySelector<HTMLTextAreaElement>("#new-bot-soul-input")!;
    expect(roleInput.value).toBe("资料研究员");
    expect(soulInput.value.length).toBeGreaterThan(10);

    // Submit creation.
    const submitBtn = document.body.querySelector<HTMLButtonElement>("[data-new-bot-submit]")!;
    expect(submitBtn.disabled).toBe(false);
    submitBtn.click();

    await pending;
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-new-bot-create-modal]")).toBeNull();
    });

    const post = calls.find((c) => c.method === "POST" && c.path === "/api/bots");
    const patch = calls.find((c) => c.method === "PATCH" && c.path === "/api/bots/created-1");
    expect(post?.body).toMatchObject({ name: "松间月", title: "资料研究员" });
    expect(patch?.body).toMatchObject({
      name: "松间月",
      title: "资料研究员",
      soul: soulInput.value,
      mascotBody: "tuanzi-peach-cheer",
      color: "orange",
      avatarCrop: "mascot",
    });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "botAdded" }));
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: "created-1", name: "松间月" }));
  });

  it("keeps the form open and shows an inline error when creation fails", async () => {
    const { request } = makeServer("名称冲突");
    const dispatch = vi.fn<(action: Action) => void>();

    const pending = makeNewBot({ type: "newBot" }, [], dispatch, false, request);
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-new-bot-create-modal]")).not.toBeNull();
    });

    const nameInput = document.body.querySelector<HTMLInputElement>("#new-bot-name-input")!;
    const roleInput = document.body.querySelector<HTMLInputElement>("#new-bot-role-input")!;
    const soulInput = document.body.querySelector<HTMLTextAreaElement>("#new-bot-soul-input")!;
    flushSync(() => {
      setInputValue(nameInput, "青瓷");
      setInputValue(roleInput, "研究员");
      setInputValue(soulInput, "先给结论。");
    });

    document.body.querySelector<HTMLButtonElement>("[data-new-bot-submit]")!.click();

    await vi.waitFor(() => {
      const alert = document.body.querySelector('[role="alert"]');
      expect(alert?.textContent).toContain("名称冲突");
    });
    expect(nameInput.value).toBe("青瓷");

    // Closing afterward resolves cleanly.
    const dialog = document.body.querySelector<HTMLElement>("[data-new-bot-create-modal]")!;
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await pending;
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-new-bot-create-modal]")).toBeNull();
    });
  });

  it("never overwrites or clears user-written role instructions when changing role or presets", async () => {
    const { request } = makeServer();
    const dispatch = vi.fn<(action: Action) => void>();

    const pending = makeNewBot({ type: "newBot" }, [], dispatch, false, request);
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-new-bot-create-modal]")).not.toBeNull();
    });

    const roleInput = document.body.querySelector<HTMLInputElement>("#new-bot-role-input")!;
    const soulInput = document.body.querySelector<HTMLTextAreaElement>("#new-bot-soul-input")!;
    const researchBtn = document.body.querySelector<HTMLButtonElement>('[data-new-bot-preset="research"]')!;
    const coderBtn = document.body.querySelector<HTMLButtonElement>('[data-new-bot-preset="coder"]')!;

    // 1. User writes custom instructions first: clicking, switching, or untoggling presets leaves soul intact.
    flushSync(() => setInputValue(soulInput, "只输出三点核心结论。"));
    flushSync(() => researchBtn.click());
    expect(roleInput.value).toBe("资料研究员");
    expect(soulInput.value).toBe("只输出三点核心结论。");

    flushSync(() => coderBtn.click());
    expect(roleInput.value).toBe("研发工程师");
    expect(soulInput.value).toBe("只输出三点核心结论。");

    flushSync(() => coderBtn.click());
    expect(roleInput.value).toBe("");
    expect(soulInput.value).toBe("只输出三点核心结论。");

    flushSync(() => setInputValue(roleInput, "自定义角色"));
    expect(soulInput.value).toBe("只输出三点核心结论。");

    // 2. Clearing custom instructions lets presets populate soul again until edited.
    flushSync(() => setInputValue(soulInput, ""));
    flushSync(() => researchBtn.click());
    const researchSoul = soulInput.value;
    expect(researchSoul.length).toBeGreaterThan(10);

    // Switching presets while untouched still updates soul.
    flushSync(() => coderBtn.click());
    const coderSoul = soulInput.value;
    expect(coderSoul).not.toBe(researchSoul);
    expect(coderSoul.length).toBeGreaterThan(10);

    // Once the user edits the preset-filled instructions, later preset switches or untoggling cannot change it.
    const editedSoul = `${coderSoul} 必须附带单测。`;
    flushSync(() => setInputValue(soulInput, editedSoul));
    flushSync(() => researchBtn.click());
    expect(roleInput.value).toBe("资料研究员");
    expect(soulInput.value).toBe(editedSoul);

    flushSync(() => researchBtn.click());
    expect(roleInput.value).toBe("");
    expect(soulInput.value).toBe(editedSoul);

    const dialog = document.body.querySelector<HTMLElement>("[data-new-bot-create-modal]")!;
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await pending;
  });
});
