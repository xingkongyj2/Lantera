import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadLocale, setLocale } from "@/lib/i18n";
import { CreateHubModal, SidebarCreateHub } from "./CreateHubModal";
import { SidebarBrandHeader, SidebarSimpleNavTop } from "./SidebarSimpleTop";

let dom: Window;
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  dom = new Window();
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    HTMLButtonElement: dom.HTMLButtonElement,
    Event: dom.Event,
    KeyboardEvent: dom.KeyboardEvent,
    Node: dom.Node,
  });
  host = dom.document.createElement("div") as unknown as HTMLDivElement;
  dom.document.body.append(host as unknown as Parameters<typeof dom.document.body.append>[0]);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  dom.close();
  setLocale("en");
});

function renderHub(overrides: Partial<Parameters<typeof SidebarCreateHub>[0]> = {}) {
  const props: Parameters<typeof SidebarCreateHub>[0] = {
    open: true,
    onClose: vi.fn(),
    plusBot: { id: "tianshu", name: "天枢" },
    plusRoomBusy: false,
    remoteClient: false,
    onNewBotTask: vi.fn(),
    onNewRoomTask: vi.fn(),
    onNewBot: vi.fn(),
    onNewRoom: vi.fn(),
    onNewTeam: vi.fn(),
    onImport: vi.fn(),
    ...overrides,
  };
  flushSync(() => root.render(createElement(SidebarCreateHub, props)));
  return props;
}

describe("CreateHubModal", () => {
  it("renders concise Chinese labels and unified Lucide icons without redundant hint text", async () => {
    await loadLocale("zh");
    renderHub();

    const dialog = dom.document.querySelector("[data-create-hub-modal]")!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain("新建");

    const items = [...dialog.querySelectorAll("[data-create-hub-item]")];
    expect(items.map((el) => el.getAttribute("data-create-hub-item"))).toEqual([
      "new-conversation",
      "new-bot",
      "new-space",
      "new-department",
      "import",
    ]);
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      "与天枢对话",
      "新建助手",
      "新建工作空间",
      "添加部门",
      "导入助手…",
    ]);

    const expectedIcons = [
      "lucide-message-square-plus",
      "lucide-bot",
      "lucide-users",
      "lucide-folder-plus",
      "lucide-import",
    ];
    items.forEach((item, index) => {
      const svg = item.querySelector("svg.lucide");
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("class")).toContain(expectedIcons[index]!);
      expect(item.querySelector("kbd")).toBeNull();
    });

    expect(dialog.textContent).not.toContain("选择你想创建的内容");
    expect(dialog.textContent).not.toContain("按数字键");
    expect(dialog.textContent).not.toContain("立即开启");
    expect(dialog.textContent).not.toContain("小团子助手");
  });

  it("renders cleanly in English and omits department/import for remote clients", () => {
    setLocale("en");
    renderHub({ plusBot: undefined, plusRoom: { id: "room-1", name: "Launch" }, remoteClient: true });

    const dialog = dom.document.querySelector("[data-create-hub-modal]")!;
    const items = [...dialog.querySelectorAll("[data-create-hub-item]")];
    expect(items.map((el) => el.getAttribute("data-create-hub-item"))).toEqual([
      "new-conversation",
      "new-bot",
      "new-space",
    ]);
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      "New thread in Launch",
      "New assistant",
      "New group chat",
    ]);
  });

  it("supports keyboard navigation, number shortcuts, Escape, and respects close button focus on Enter", () => {
    const props = renderHub();
    const dialog = dom.document.querySelector("[data-create-hub-modal]")! as unknown as HTMLElement;

    const fireWindowKey = (key: string) => {
      const event = new dom.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      dom.window.dispatchEvent(event);
    };

    flushSync(() => fireWindowKey("ArrowDown"));
    flushSync(() => {
      dialog.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as KeyboardEvent);
    });
    expect(props.onNewBot).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);

    const closeBtn = dialog.querySelector('button[aria-label="Close"]') as unknown as HTMLButtonElement;
    closeBtn.focus();
    flushSync(() => {
      closeBtn.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as KeyboardEvent);
    });
    expect(props.onNewBot).toHaveBeenCalledTimes(1);

    flushSync(() => fireWindowKey("3"));
    expect(props.onNewRoom).toHaveBeenCalledTimes(1);

    flushSync(() => {
      dialog.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }) as unknown as KeyboardEvent);
    });
    expect(props.onClose).toHaveBeenCalledTimes(3);
  });

  it("does not trigger a disabled room thread action", () => {
    const props = renderHub({ plusBot: undefined, plusRoom: { id: "r1", name: "Busy" }, plusRoomBusy: true });
    const first = dom.document.querySelector('[data-create-hub-item="new-conversation"]') as unknown as HTMLButtonElement;
    expect(first.disabled).toBe(true);

    flushSync(() => {
      dom.window.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "1", bubbles: true, cancelable: true }));
    });
    expect(props.onNewRoomTask).not.toHaveBeenCalled();
  });

  it("uses unified SquarePlus icon for the sidebar New button", async () => {
    await loadLocale("zh");
    const html = renderToStaticMarkup(createElement(SidebarSimpleNavTop, { onSearch: () => {}, onCreate: () => {} }));
    expect(html).toContain('data-sidebar-new-item=""');
    expect(html).toContain("lucide-square-plus");
    expect(html).not.toContain("lucide-square-pen");
    expect(renderToStaticMarkup(createElement(SidebarBrandHeader))).toContain("Lantera");
    expect(renderToStaticMarkup(createElement(CreateHubModal, { open: false, onClose: () => {}, primary: [], secondary: [] }))).toBe("");
  });
});
