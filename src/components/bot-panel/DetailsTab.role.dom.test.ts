// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({
  flushBotPatches: vi.fn(async () => undefined),
  patch: vi.fn(),
  api: vi.fn(async () => ({ soul: "", revision: "1", bytes: 0, limit: 24000, file: "", drift: false })),
}));

vi.mock("@/state/store", () => ({
  currentTaskBot: (bot: Bot) => bot,
  useStore: () => ({ dispatch: vi.fn(), flushBotPatches: fixture.flushBotPatches }),
}));
vi.mock("@/state/store-select", () => ({
  useStoreActions: () => ({ flushBotPatches: fixture.flushBotPatches }),
  useStoreSelector: (select: (state: { newChat: null; instances: [] }) => unknown) => select({ newChat: null, instances: [] }),
}));
vi.mock("../ChatMoreMenu", () => ({ useChatMoreItems: () => ({ items: [] }) }));
vi.mock("../ModelPicker", () => ({
  ModelPicker: () => createElement("div", { "data-stub-model": "" }),
  EffortRow: () => createElement("div", { "data-stub-effort": "" }),
}));
vi.mock("./Keeps", () => ({ BotKeeps: () => createElement("div", { "data-stub-keeps": "" }) }));
vi.mock("./TryAsking", () => ({ TryAsking: () => null }));
vi.mock("../bot-settings/BotEditorContext", () => ({
  useBotEditor: () => ({ request: fixture.api, draft: false }),
}));

const { DetailsTab } = await import("./DetailsTab");

let host: HTMLDivElement;
let root: Root;

function makeBot(soul: string): Bot {
  return {
    id: "ticket-bot",
    threadId: "ticket-bot-main",
    name: "买票助手",
    title: "购票顾问",
    description: "",
    soul,
    color: "green",
    notifications: true,
    unread: false,
    messages: [],
    modelSelection: { instanceId: "claude", model: "sonnet" },
  } as Bot;
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  setLocale("zh");
  fixture.flushBotPatches.mockClear();
  fixture.patch.mockClear();
  fixture.api.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  setLocale("en");
});

describe("DetailsTab role instructions card", () => {
  it("shows role instructions preview in Details and opens the modal editor to update soul", () => {
    const bot = makeBot("优先比较直达和高铁方案，列出出发时间与票价。");
    flushSync(() => {
      root.render(
        createElement(DetailsTab, {
          bot,
          derived: { patch: fixture.patch, botRoutines: [] } as never,
          onOpen: vi.fn(),
        }),
      );
    });

    const card = host.querySelector<HTMLElement>('[data-panel-card="role-instructions"]');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain("角色设定");
    expect(card!.textContent).toContain("优先比较直达和高铁方案");

    const trigger = host.querySelector<HTMLButtonElement>('[data-panel-edit="role"]')!;
    flushSync(() => trigger.click());

    const dialog = document.body.querySelector<HTMLElement>('[data-panel-dialog="soul"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain("角色设定");
    expect(dialog!.querySelector('[data-panel-row="soul-changes"]')).toBeNull();

    const textarea = dialog!.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(textarea.value).toBe("优先比较直达和高铁方案，列出出发时间与票价。");

    flushSync(() => setTextareaValue(textarea, "只推荐二等座和直达车次。"));
    expect(fixture.patch).toHaveBeenCalledWith({ soul: "只推荐二等座和直达车次。" });

    const doneBtn = dialog!.querySelector<HTMLButtonElement>('[data-panel-done="soul"]')!;
    flushSync(() => doneBtn.click());

    expect(document.body.querySelector('[data-panel-dialog="soul"]')).toBeNull();
    expect(fixture.flushBotPatches).toHaveBeenCalledWith("ticket-bot");
    expect(document.activeElement).toBe(trigger);
  });
});
