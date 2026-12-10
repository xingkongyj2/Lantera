import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Bot, Group } from "@/state/store";
import { StoreProvider } from "@/state/store";

vi.mock("@/lib/interface-mode", async (original) => ({
  ...(await original<typeof import("@/lib/interface-mode")>()),
  useAdvancedMode: () => true,
  readAdvancedMode: () => true,
}));

const featureFixture = { threadTabs: false };

vi.mock("@/lib/use-feature", () => ({
  useFeature: (name: string) => name === "threadTabs" && featureFixture.threadTabs,
}));

import { AppTopBar } from "./AppTopBar";
import { ActivityRun } from "./ActivityRun";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { ChatView } from "./ChatView";
import { GroupView } from "./GroupView";
import { chiefOfStaffBadge } from "./BotRole";
import { buildCreateHubActions } from "./CreateHubModal";
import { plainBotBubble } from "./chat-bubble";
import { CodeBlock } from "./CodeBlock";
import { HelperIntro } from "./HelperIntro";
import { sidePanelCls } from "./bot-panel/side-panel";
import { Card } from "./bot-panel/rows";
import { RichTable } from "./RichTable";
import { SidebarFooterNav } from "./SidebarFooterNav";
import { SidebarInboxRow } from "./SidebarInboxRow";
import { BotListItem, GroupListItem } from "./Sidebar";
import { SidebarSimpleBotCard } from "./SidebarSimpleBotCard";
import { ToolActivity } from "./ToolActivity";
import { ConfirmDialogCard } from "./ConfirmDialog";
import { Select } from "./Select";
import { AppsEmpty } from "./published-apps/LocalAppsSection";
import { LocalAppCard } from "./published-apps/LocalAppCard";
import { TriggersPage } from "./TriggersPage";

const makeBot = (patch: Partial<Bot> = {}): Bot => ({
  id: "bot-adv",
  threadId: "t-1",
  mainThreadId: "t-1",
  name: "天枢",
  title: "总管",
  description: "负责日常协调",
  color: "blue",
  chiefOfStaff: true,
  notifications: true,
  unread: false,
  busy: false,
  messages: [],
  modelSelection: { instanceId: "claude", model: "claude-sonnet" },
  tasks: [{ threadId: "t-1", title: "日常协调", createdAt: 100, updatedAt: 200, busy: false, activity: "idle" }],
  ...patch,
});

const makeGroup = (): Group => ({
  id: "group-adv",
  threadId: "gt-1",
  name: "架构组",
  description: "架构讨论",
  bulletin: "",
  memberIds: ["bot-adv"],
  messages: [],
  unread: false,
  defaultResponder: { kind: "auto" },
  createdAt: 100,
  tasks: [{ threadId: "gt-1", title: "方案评审", createdAt: 100, updatedAt: 200 }],
});

describe("Advanced mode visual style alignment with Simple mode", () => {
  it("renders unified AppTopBar for bots, groups, and inbox without Simple RoomPanel toggle", () => {
    const botHtml = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(AppTopBar, {
        bot: makeBot(),
        activeView: "chat",
        roomPanelOpen: false,
      })),
    );
    expect(botHtml).toContain("data-app-top-bar=");
    expect(botHtml).toContain("data-top-bar-title=");
    expect(botHtml).toContain("data-top-bar-panel=");
    expect(botHtml).toContain("天枢");

    const groupHtml = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(AppTopBar, {
        group: makeGroup(),
        activeView: "chat",
        roomPanelOpen: false,
      })),
    );
    expect(groupHtml).toContain("架构组");
    expect(groupHtml).not.toContain("data-top-bar-panel=");

    const inboxHtml = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(AppTopBar, {
        activeView: "chat",
        inboxOpen: true,
        roomPanelOpen: false,
      })),
    );
    expect(inboxHtml).toContain("data-top-bar-title=");
  });

  it("renders multi-tab HeaderThreadTabs in AppTopBar without duplicating tabs or bot pill in ChatView when threadTabs is enabled", () => {
    featureFixture.threadTabs = true;
    vi.stubGlobal("window", { ogb: undefined, location: { protocol: "http:", search: "" }, innerWidth: 1280 });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    try {
      const multiThreadBot = makeBot({
        tasks: [
          { threadId: "t-1", title: "日常协调", createdAt: 100, updatedAt: 300, busy: false, activity: "idle" },
          { threadId: "t-2", title: "方案评审", createdAt: 200, updatedAt: 250, busy: false, activity: "idle" },
        ],
      });
      const topBarHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(AppTopBar, {
          bot: multiThreadBot,
          activeView: "chat",
          roomPanelOpen: false,
        })),
      );
      expect(topBarHtml).toContain("data-app-top-bar-tabs=");
      expect(topBarHtml).toContain("data-thread-tabs=");
      expect(topBarHtml).toContain("data-thread-tabs-bot=");
      expect(topBarHtml).toContain("data-thread-tabs-new=");
      expect(topBarHtml).toContain("日常协调");
      expect(topBarHtml).toContain("方案评审");
      expect(topBarHtml).not.toContain("data-top-bar-title=");

      const chatHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(ChatView, {
          bot: multiThreadBot,
          topBar: true,
        })),
      );
      expect(chatHtml).not.toContain("data-thread-tabs=");
      expect(chatHtml).not.toContain('data-look="chat-header"');
      expect(chatHtml).not.toContain("data-chathead-pill=");
      expect(chatHtml).not.toContain('data-testid="chat-more"');
      expect(chatHtml).toContain('data-home-stage="tianshu"');
      expect(chatHtml).toContain('data-tianshu-composer=""');

      featureFixture.threadTabs = false;
      const chatNoTabsHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(ChatView, {
          bot: multiThreadBot,
          topBar: true,
        })),
      );
      expect(chatNoTabsHtml).not.toContain('data-look="chat-header"');
      expect(chatNoTabsHtml).not.toContain("data-chathead-pill=");
      expect(chatNoTabsHtml).toContain('data-home-stage="tianshu"');

      const regularBotHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(ChatView, {
          bot: makeBot({ id: "bot-regular", name: "月白风清", chiefOfStaff: false }),
          topBar: true,
        })),
      );
      expect(regularBotHtml).toContain('data-home-stage=""');
      expect(regularBotHtml).toContain('data-home-avatar=""');
      expect(regularBotHtml).toContain('data-tianshu-composer=""');

      const groupEmptyHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(GroupView, {
          group: makeGroup(),
          topBar: true,
        })),
      );
      expect(groupEmptyHtml).toContain('data-group-empty-stage=""');
      expect(groupEmptyHtml).toContain("group-home-composer");

      const panelHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(BotSettingsDialog, {
          bot: multiThreadBot,
        })),
      );
      expect(panelHtml).toContain('data-testid="chat-more"');
      expect(panelHtml).toContain('data-bot-settings-activity=""');
      expect(panelHtml).toContain('data-bot-settings-scroller=""');
      expect(panelHtml).toContain("space-y-1.5 overflow-y-auto");
      expect(panelHtml).not.toContain("flex-col gap-1 overflow-y-auto");
    } finally {
      featureFixture.threadTabs = false;
      vi.unstubAllGlobals();
    }
  });

  it("hides bot threads in the left sidebar in both Simple and Advanced modes when threadTabs is enabled", () => {
    vi.stubGlobal("window", { ogb: undefined, location: { protocol: "http:", search: "" }, innerWidth: 1280 });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    const multiThreadBot = makeBot({
      tasks: [
        { threadId: "t-1", title: "日常协调", createdAt: 100, updatedAt: 300, busy: false, activity: "idle" },
        { threadId: "t-2", title: "方案评审", createdAt: 200, updatedAt: 250, busy: false, activity: "idle", unread: true },
      ],
    });
    const rowProps = {
      bot: multiThreadBot,
      selected: true,
      deleting: false,
      mascotMotion: null,
      reveal: null,
      pendingQueued: {},
      instances: [],
      density: "comfortable" as const,
      query: "",
      locale: "zh",
      dispatch: () => {},
      onMenu: () => {},
      renameRequest: 0,
    };
    try {
      featureFixture.threadTabs = false;
      const simpleOff = renderToStaticMarkup(createElement(StoreProvider, null, createElement(SidebarSimpleBotCard, rowProps)));
      expect(simpleOff).toContain("data-sidebar-focused-card=");
      expect(simpleOff).toContain("data-sidebar-chat-row=");
      expect(simpleOff).toContain("日常协调");

      const advOff = renderToStaticMarkup(createElement(StoreProvider, null, createElement(BotListItem, rowProps)));
      expect(advOff).toContain("aria-expanded=");
      expect(advOff).toContain("data-sidebar-bot-activity=");

      featureFixture.threadTabs = true;
      const simpleOn = renderToStaticMarkup(createElement(StoreProvider, null, createElement(SidebarSimpleBotCard, rowProps)));
      expect(simpleOn).not.toContain("data-sidebar-focused-card=");
      expect(simpleOn).not.toContain("data-sidebar-chat-row=");
      expect(simpleOn).not.toContain("日常协调");
      expect(simpleOn).toContain("data-sidebar-bot-row=");

      const advOn = renderToStaticMarkup(createElement(StoreProvider, null, createElement(BotListItem, rowProps)));
      expect(advOn).not.toContain("aria-expanded=");
      expect(advOn).not.toContain("data-sidebar-bot-activity=");
      expect(advOn).not.toContain("data-sidebar-thread-row=");
      expect(advOn).not.toContain("方案评审");
      expect(advOn).toContain("data-sidebar-bot-row=");
    } finally {
      featureFixture.threadTabs = false;
      vi.unstubAllGlobals();
    }
  });

  it("includes New chat and Archived bots in CreateHub actions when provided", () => {
    const actions = buildCreateHubActions({
      onNewChat: () => {},
      onNewBot: () => {},
      onNewRoom: () => {},
      onNewTeam: () => {},
      archived: { count: 3, open: () => {} },
    });
    const all = [...actions.primary, ...actions.secondary];
    expect(all.map((item) => item.key)).toContain("new-chat");
    expect(all.find((item) => item.key === "archived")?.badge).toBe("3");
  });

  it("aligns sidebar inbox row and footer nav rows to SheetMate floating cards", () => {
    const inboxHtml = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(SidebarInboxRow, {
        icons: false,
        large: false,
        compact: true,
        running: false,
      })),
    );
    expect(inboxHtml).toContain("h-9");
    expect(inboxHtml).toContain("rounded-xl");

    const footerHtml = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(SidebarFooterNav, {
        density: "comfortable",
      })),
    );
    expect(footerHtml).toContain("h-9");
    expect(footerHtml).toContain("rounded-xl");
    expect(footerHtml).toContain("text-[13.5px]");

    const collapsedFooterHtml = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(SidebarFooterNav, {
        density: "comfortable",
        collapsed: true,
        onToggleCollapsed: () => {},
      })),
    );
    expect(collapsedFooterHtml).toContain('data-sidebar-tools-collapsed=""');
    expect(collapsedFooterHtml).toContain("rounded-xl");
    expect(collapsedFooterHtml).toContain("bg-composer/60");
  });

  it("unifies bot bubbles, chief badge, code blocks, tables, helper intro, and tool pills", () => {
    expect(plainBotBubble(false)).toBe(plainBotBubble(true));

    const badgeHtml = renderToStaticMarkup(chiefOfStaffBadge(makeBot())!);
    expect(badgeHtml).toContain("bg-warning/12");
    expect(badgeHtml).toContain("text-warning");

    const codeHtml = renderToStaticMarkup(createElement(CodeBlock, { lang: "ts", code: "const x = 1;" }));
    expect(codeHtml).toContain("rounded-xl");
    expect(codeHtml).toContain("bg-ink/[0.04]");
    expect(codeHtml).toContain("TypeScript");

    const tableHtml = renderToStaticMarkup(
      createElement(RichTable, {
        columns: [{ text: "Name" }, { text: "Score" }],
        rows: [[{ text: "A" }, { text: "10" }]],
      }),
    );
    expect(tableHtml).toContain("rounded-[16px]");
    expect(tableHtml).toContain("bg-composer");

    const introHtml = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(HelperIntro, {
        botId: "bot-adv",
        threadId: "t-1",
        message: { id: "m1", role: "bot", kind: "text", text: "", at: 1 },
        answered: false,
      })),
    );
    expect(introHtml).toContain("shadow-(--shadow-float)");
    expect(introHtml).toContain("bg-composer");

    const runHtml = renderToStaticMarkup(
      createElement(ActivityRun, {
        messages: [{ id: "m2", role: "bot", kind: "activity", text: "", at: 1, tool: { name: "bash", ok: true } }],
        children: null,
      }),
    );
    expect(runHtml).toContain("bg-composer");
    expect(runHtml).toContain("shadow-(--shadow-float)");

    const toolHtml = renderToStaticMarkup(
      createElement(ToolActivity, {
        tool: { name: "bash", ok: true, input: "ls", output: "ok" },
      }),
    );
    expect(toolHtml).toContain("bg-composer");
    expect(toolHtml).toContain("shadow-(--shadow-float)");
  });

  it("aligns side panels, default width, and bot-panel cards across modes", () => {
    const advPanel = sidePanelCls(false, false);
    const simplePanel = sidePanelCls(false, true);
    expect(advPanel).toContain("bg-app");
    expect(advPanel).toContain("border-ink/[0.06]");
    expect(advPanel).toContain("[--side-panel-w:320px]");
    expect(simplePanel).toContain("[--side-panel-w:320px]");
    expect(advPanel).toContain("md:relative");

    const cardHtml = renderToStaticMarkup(createElement(Card, { label: "Model", children: createElement("div", null, "row") }));
    expect(cardHtml).toContain("bg-composer");
    expect(cardHtml).toContain("ring-ink/[0.06]");

    const footerSrc = readFileSync(resolve(process.cwd(), "src/components/SidebarFooterNav.tsx"), "utf8");
    expect(footerSrc).toContain("ToolsMarkIcon");
    expect(footerSrc).not.toContain("LayoutGrid");

    const pickerSrc = readFileSync(resolve(process.cwd(), "src/components/ModelPicker.tsx"), "utf8");
    expect(pickerSrc).not.toContain("ModelPickerFull");
    expect(pickerSrc).not.toContain("fullPane");
    expect(pickerSrc).not.toContain("useAdvancedMode");

    const dialogSrc = readFileSync(resolve(process.cwd(), "src/components/BotSettingsDialog.tsx"), "utf8");
    expect(dialogSrc).toContain("useBotPanelWidth");
    expect(dialogSrc).toContain("SidePanelResizeHandle");
    expect(dialogSrc).toContain("computer-surface-card");

    const avatarCardSrc = readFileSync(resolve(process.cwd(), "src/components/BotProfileAvatarCard.tsx"), "utf8");
    expect(avatarCardSrc).toContain("settingsCardCls");
    expect(avatarCardSrc).toContain("computer-screen-frame");
    expect(avatarCardSrc).toContain("settingsSegmentedTrackCls");
    expect(avatarCardSrc).not.toContain("bg-card");
    expect(avatarCardSrc).not.toContain("bg-control");

    const newChatSrc = readFileSync(resolve(process.cwd(), "src/components/SidebarNewChatPanel.tsx"), "utf8");
    expect(newChatSrc).toContain("data-new-chat-backdrop=");
    expect(newChatSrc).toContain('aria-modal="true"');
    expect(newChatSrc).toContain('data-look="dialog"');
    expect(newChatSrc).not.toContain("fixed top-0 z-40");
  });

  it("includes SheetMate .ui-pill, [data-bot-settings-panel] switches, and unified [data-chat-bubble] rules in styles.css", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toContain(":is(#bot-panel, [data-bot-settings-panel]) [data-switch]");
    expect(css).toContain("[data-settings-look] [data-switch]");
    expect(css).not.toContain("inset 0 0 0 1px var(--switch-outline)");
    expect(css).toContain("[data-chat-bubble] .chat-md .chat-code-block");
    expect(css).toContain("[data-chat-bubble].user-bubble-colored");
    expect(css).toMatch(/@scope \(\[data-skin="sheetmate"\][\s\S]*?\.ui-pill\s*\{/);
    expect(css).toMatch(/@scope \(\[data-skin="sheetmate"\][\s\S]*?\.ui-button-primary\s*\{/);
    expect(css).toMatch(/@scope \(\[data-skin="sheetmate"\][\s\S]*?\[data-switch\]\s*\{/);
    expect(css).toContain('[data-look="app"]:not(:has(aside[data-sidebar])) main');
    expect(css).toContain("main aside)");
  });

  it("unifies Tools pages, Select, ConfirmDialog, and removes hardcoded dark color-scheme on date/time inputs", () => {
    vi.stubGlobal("window", { ogb: undefined, location: { protocol: "http:", search: "" }, innerWidth: 1280 });
    try {
      const triggersHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(TriggersPage, { onBack: () => {}, onOpenRoom: () => {} })),
      );
      expect(triggersHtml).toContain("ui-button ui-button-primary");
      expect(triggersHtml).toContain("bg-ink/[0.05]");
      expect(triggersHtml).not.toContain("bg-accent text-accent-ink");

      const emptyAppsHtml = renderToStaticMarkup(
        createElement(AppsEmpty, { title: "No apps", hint: "Ask a bot", data: "apps-empty" }),
      );
      expect(emptyAppsHtml).toContain("bg-composer");
      expect(emptyAppsHtml).not.toContain("bg-accent/10");

      const cardHtml = renderToStaticMarkup(
        createElement(LocalAppCard, {
          app: {
            id: "a1",
            name: "Dashboard",
            botId: "bot-adv",
            bot: { name: "天枢", color: "blue" },
            threadId: "t-1",
            messageId: "m1",
            rev: 0,
            versions: [{ rev: 0, at: 100 }],
            createdAt: 100,
            updatedAt: 200,
            chat: true,
            manifest: { name: "Dashboard" },
          },
          bot: makeBot(),
          onOpen: () => {},
          onRename: () => {},
          onRemove: () => {},
        }),
      );
      expect(cardHtml).toContain("bg-composer");
      expect(cardHtml).toContain("shadow-(--shadow-float)");

      const selectHtml = renderToStaticMarkup(
        createElement(Select, { value: "a", onChange: () => {} }, createElement("option", { value: "a" }, "A")),
      );
      expect(selectHtml).toContain("bg-composer");
      expect(selectHtml).toContain("shadow-(--shadow-float)");

      const confirmHtml = renderToStaticMarkup(
        createElement(ConfirmDialogCard, {
          open: true,
          tone: "neutral",
          title: "Confirm",
          body: "Proceed?",
          confirmLabel: "OK",
          onCancel: () => {},
          onConfirm: () => {},
        }),
      );
      expect(confirmHtml).toContain("ui-modal");
      expect(confirmHtml).toContain("ui-button ui-button-primary");
      expect(confirmHtml).not.toContain("bg-accent text-white");

      const routinePageSrc = readFileSync(resolve(process.cwd(), "src/components/RoutineCalendarPage.tsx"), "utf8");
      const cronFieldsSrc = readFileSync(resolve(process.cwd(), "src/components/routines/CronScheduleFields.tsx"), "utf8");
      expect(routinePageSrc).not.toContain("[color-scheme:dark]");
      expect(cronFieldsSrc).not.toContain("[color-scheme:dark]");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("aligns Advanced sidebar bot rows, group rows, chief header, and section headers with Simple mode", () => {
    vi.stubGlobal("window", { ogb: undefined, location: { protocol: "http:", search: "" }, innerWidth: 1280 });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    try {
      featureFixture.threadTabs = true;
      const idleBot = makeBot({
        messages: [{ id: "m1", role: "bot", kind: "text", text: "早上好，现在是上午 9:30，今天", at: 1_700_000_000_000 }],
      });
      const botHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(BotListItem, {
          bot: idleBot,
          selected: true,
          deleting: false,
          mascotMotion: null,
          reveal: null,
          pendingQueued: {},
          instances: [{ instanceId: "claude", driverKind: "claude", displayName: "Claude" } as never],
          density: "comfortable",
          query: "",
          locale: "zh",
          dispatch: () => {},
          onMenu: () => {},
          renameRequest: 0,
        })),
      );
      expect(botHtml).toContain("h-[42px]");
      expect(botHtml).toContain('data-testid="chief-crown"');
      expect(botHtml).not.toContain('data-testid="model-badge"');
      expect(botHtml).not.toContain('data-testid="bot-role"');
      expect(botHtml).not.toContain("早上好，现在是上午 9:30，今天");

      const busyBotHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(BotListItem, {
          bot: makeBot({ chiefOfStaff: false, busy: true }),
          selected: false,
          deleting: false,
          mascotMotion: null,
          reveal: null,
          pendingQueued: {},
          instances: [],
          density: "comfortable",
          query: "",
          locale: "zh",
          dispatch: () => {},
          onMenu: () => {},
          renameRequest: 0,
        })),
      );
      expect(busyBotHtml).toContain('data-testid="working-dot"');

      const idleGroup = {
        ...makeGroup(),
        messages: [{ id: "gm1", role: "user", kind: "text", text: "你们能干什么", at: 1_700_000_000_000 }],
      } as Group;
      const groupHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(GroupListItem, {
          group: idleGroup,
          density: "comfortable",
          onMenu: () => {},
        })),
      );
      expect(groupHtml).toContain("h-[42px]");
      expect(groupHtml).toContain('data-group-actions="group-adv"');
      expect(groupHtml).not.toContain("你们能干什么");
      expect(groupHtml).not.toContain(">架构讨论<");

      const heroBotHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(BotListItem, {
          bot: idleBot,
          selected: false,
          deleting: false,
          mascotMotion: null,
          reveal: null,
          pendingQueued: {},
          instances: [{ instanceId: "claude", driverKind: "claude", displayName: "Claude" } as never],
          density: "comfortable",
          query: "",
          locale: "zh",
          dispatch: () => {},
          onMenu: () => {},
          renameRequest: 0,
          hero: true,
        })),
      );
      expect(heroBotHtml).toContain('data-sidebar-manager=""');
      expect(heroBotHtml).toContain("h-[52px]");
      expect(heroBotHtml).toContain("rounded-[14px]");
      expect(heroBotHtml).toContain('data-testid="chief-crown"');
      expect(heroBotHtml).not.toContain('data-testid="model-badge"');
      expect(heroBotHtml).not.toContain("早上好，现在是上午 9:30，今天");

      const simpleHeroHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(SidebarSimpleBotCard, {
          bot: idleBot,
          selected: false,
          deleting: false,
          mascotMotion: null,
          reveal: null,
          pendingQueued: {},
          instances: [],
          density: "comfortable",
          query: "",
          locale: "zh",
          dispatch: () => {},
          onMenu: () => {},
          renameRequest: 0,
          manager: true,
        })),
      );
      expect(simpleHeroHtml).toContain('data-sidebar-manager=""');
      expect(simpleHeroHtml).toContain("h-[52px]");
      expect(simpleHeroHtml).toContain("rounded-[14px]");

      const archivedBot = makeBot({
        tasks: [
          { threadId: "t-1", title: "你能干什么", createdAt: 100, updatedAt: 300, busy: false, activity: "idle" },
          { threadId: "t-2", title: "在干嘛", createdAt: 90, updatedAt: 200, busy: false, activity: "idle", archivedAt: 250 },
        ],
      });
      featureFixture.threadTabs = false;
      const flatCardHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(SidebarSimpleBotCard, {
          bot: archivedBot,
          selected: true,
          deleting: false,
          mascotMotion: null,
          reveal: null,
          pendingQueued: {},
          instances: [],
          density: "comfortable",
          query: "",
          locale: "zh",
          dispatch: () => {},
          onMenu: () => {},
          renameRequest: 0,
          manager: true,
        })),
      );
      expect(flatCardHtml).toContain("你能干什么");
      expect(flatCardHtml).toContain("在干嘛");
      expect(flatCardHtml).toContain("p-1 ");
      expect(flatCardHtml).toContain("h-[44px]");
      expect(flatCardHtml).not.toContain("my-1 ");
      expect(flatCardHtml).not.toContain("已归档");
      expect(flatCardHtml).not.toContain("Archived (");

      const sidebarSrc = readFileSync(resolve(process.cwd(), "src/components/Sidebar.tsx"), "utf8");
      const naturalStart = sidebarSrc.indexOf("const naturalSectionIds");
      expect(sidebarSrc).toContain("const unifiedDesk = !phone && density !== \"icons\";");
      expect(sidebarSrc).toContain("unifiedDesk ? <SidebarSimpleBotCard");
      expect(sidebarSrc).toContain("unifiedDesk ? (\n                        <SidebarSimpleGroupCard");
      expect(sidebarSrc).toContain('[BOTS_SECTION_ID]: "sidebar.section.myBots"');
      expect(sidebarSrc.indexOf("[BOTS_SECTION_ID]", naturalStart)).toBeLessThan(sidebarSrc.indexOf("[CHANNELS_SECTION_ID]", naturalStart));
      expect(sidebarSrc).toContain("line\n");
      expect(sidebarSrc).not.toContain("line={simple}");
      expect(sidebarSrc).not.toContain("<BotModelBadge");
      expect(sidebarSrc).not.toContain("flex h-[30px] items-center ps-2 pe-2.5");
    } finally {
      featureFixture.threadTabs = false;
      vi.unstubAllGlobals();
    }
  });

  it("unifies intro-only TianShu threads into TianshuHomeStage and keeps Context stats before Send/Stop in Composer", () => {
    vi.stubGlobal("window", { ogb: undefined, location: { protocol: "http:", search: "" }, innerWidth: 1280 });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    try {
      const introOnlyBot = makeBot({
        defaultBot: {},
        threadId: "t-intro",
        tasks: [{ threadId: "t-intro", title: "New thread", createdAt: 100, updatedAt: 120, busy: false, activity: "idle" }],
        messages: [
          { id: "m-intro", role: "bot", kind: "options", at: 100, text: "intro", helperIntro: true },
          { id: "m-follow", role: "bot", kind: "text", at: 120, text: "follow", helperFollowup: { ai: "none", apps: [], bots: 0, routines: 0 } },
        ],
      });
      const homeHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(ChatView, { bot: introOnlyBot, topBar: true })),
      );
      expect(homeHtml).toContain('data-home-stage="tianshu"');
      expect(homeHtml).not.toContain("data-helper-followup");

      const topBarHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(AppTopBar, { bot: introOnlyBot, activeView: "chat", roomPanelOpen: false })),
      );
      expect(topBarHtml).not.toContain("未命名对话");

      const realBot = makeBot({
        messages: [{ id: "u-1", role: "user", kind: "text", at: 100, text: "hi" }],
      });
      const idleHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(ChatView, { bot: realBot, topBar: true })),
      );
      const idleActions = idleHtml.slice(idleHtml.indexOf("data-composer-actions"));
      expect(idleActions.indexOf("data-composer-context")).toBeGreaterThan(-1);
      expect(idleActions.indexOf("data-composer-context")).toBeLessThan(idleActions.indexOf('aria-label="Send message"'));

      const busyBot = makeBot({
        busy: true,
        tasks: [{ threadId: "t-1", title: "日常协调", createdAt: 100, updatedAt: 200, busy: true, activity: "working" }],
        messages: [{ id: "u-1", role: "user", kind: "text", at: 100, text: "hi" }],
      });
      const busyHtml = renderToStaticMarkup(
        createElement(StoreProvider, null, createElement(ChatView, { bot: busyBot, topBar: true })),
      );
      const busyActions = busyHtml.slice(busyHtml.indexOf("data-composer-actions"));
      expect(busyActions.indexOf("data-composer-context")).toBeGreaterThan(-1);
      expect(busyActions.indexOf("data-composer-stop=\"slot\"")).toBeGreaterThan(-1);
      expect(busyActions.indexOf("data-composer-context")).toBeLessThan(busyActions.indexOf('data-composer-stop="slot"'));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
