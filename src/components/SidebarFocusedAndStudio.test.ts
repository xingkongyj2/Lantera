import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Action, Bot, Group } from "@/state/store";
import { StoreProvider } from "@/state/store";
import zh from "@/locales/zh.json";
import { loadLocale, setLocale } from "@/lib/i18n";
import { DEFAULT_BOT_NAME } from "../../shared/default-bot";
import { pickBotName } from "../../server/names";
import { ChatHomeStage, botHomeSummary, mascotHomePalette } from "./ChatHomeStage";
import { GroupEmptyStage } from "./GroupEmptyStage";
import { SidebarModeIcon } from "./SidePanelIcon";
import { SidebarStudioRail } from "./SidebarSimpleRail";
import { LanteraMark, SidebarBrandHeader, SidebarSimpleNavTop } from "./SidebarSimpleTop";
import { botChatGroups, groupChatGroups, openBotChatCount, selectBotChat } from "./sidebar-bot-chats";

const sampleBot = (patch: Partial<Bot> = {}): Bot => ({
  id: "yunqi",
  threadId: "t1",
  mainThreadId: "t1",
  name: "云旗",
  title: "方案与策略",
  description: "负责增长策略、竞品拆解与方案评审",
  color: "orange",
  notifications: true,
  unread: false,
  busy: false,
  messages: [],
  modelSelection: { instanceId: "test", model: "m" },
  tasks: [
    { threadId: "t1", title: "Q4 增长策略", createdAt: 100, updatedAt: 400, busy: false, activity: "idle", pinned: true },
    { threadId: "t2", title: "竞品矩阵", createdAt: 200, updatedAt: 300, busy: false, activity: "idle" },
    { threadId: "t3", title: "已归档旧稿", createdAt: 50, updatedAt: 50, busy: false, activity: "idle", archivedAt: 60 },
    { threadId: "r1", title: "定时任务执行", createdAt: 350, updatedAt: 350, busy: false, activity: "idle", routineRunId: "run-1" },
  ],
  ...patch,
});

const sampleGroup = (): Group => ({
  id: "ws-1",
  threadId: "gt-1",
  name: "产品发布工作空间",
  description: "跨助手协同推进 Q4 版本上线",
  bulletin: "",
  memberIds: ["maus", "yunqi", "nanshan"],
  messages: [],
  unread: false,
  defaultResponder: { kind: "auto" },
  createdAt: 100,
  tasks: [{ threadId: "gt-1", title: "上线节奏对齐", createdAt: 100, updatedAt: 200 }],
});

describe("Sidebar A+C merged, animated Bot Home, and Workspace empty stage", () => {
  it("lists all chats flat without an archived fold while omitting routine runs", () => {
    const groups = botChatGroups(sampleBot(), {});
    expect(groups.open.map((task) => task.threadId)).toEqual(["t1", "t2", "t3"]);
    expect(groups.archived).toEqual([]);
    expect(groups.totalOpen).toBe(3);
    expect(openBotChatCount(sampleBot())).toBe(3);
  });

  it("includes ended (closedBy) threads in bot and group menus while hiding empty untitled conversations until content arrives", () => {
    const emptyMainBot = sampleBot({
      threadId: "t-empty",
      mainThreadId: "t-empty",
      messages: [],
      tasks: [
        { threadId: "t-empty", title: "New thread", createdAt: 500, updatedAt: 500, busy: false, activity: "idle" },
        { threadId: "t-ended", title: "Phase 5 Handoff", createdAt: 100, updatedAt: 400, lastThreadOrderAt: 400, busy: false, activity: "idle", closedBy: { botId: "pm", name: "需求经理", at: 400 } },
        { threadId: "t-active", title: "Ongoing API task", createdAt: 200, updatedAt: 350, lastThreadOrderAt: 350, busy: false, activity: "idle" },
      ],
    });
    const botGroups = botChatGroups(emptyMainBot, {});
    expect(botGroups.open.map((task) => task.threadId)).toEqual(["t-active", "t-ended"]);
    expect(botGroups.ended).toEqual([]);
    expect(openBotChatCount(emptyMainBot)).toBe(2);

    const withMessage = {
      ...emptyMainBot,
      messages: [{ id: "m1", role: "user" as const, kind: "text" as const, text: "hi", at: 600 }],
    };
    expect(botChatGroups(withMessage, {}).open.map((task) => task.threadId)).toEqual([
      "t-empty",
      "t-active",
      "t-ended",
    ]);
    expect(openBotChatCount(withMessage)).toBe(3);

    const room: Group = {
      ...sampleGroup(),
      threadId: "gt-new",
      messages: [],
      tasks: [
        { threadId: "gt-new", title: "New task", createdAt: 900, updatedAt: 900 },
        { threadId: "gt-ended", title: "Retrospective", createdAt: 100, updatedAt: 450, lastThreadOrderAt: 450, closedBy: { kind: "bot", id: "pm", name: "需求经理" } },
        { threadId: "gt-live", title: "Bug triage", createdAt: 200, updatedAt: 420, lastThreadOrderAt: 420 },
      ],
    };
    expect(groupChatGroups(room, []).open.map((task) => task.threadId)).toEqual(["gt-ended", "gt-live"]);
    expect(
      groupChatGroups(
        { ...room, messages: [{ id: "gm1", role: "user", kind: "text", text: "@天枢 check", at: 950 }] },
        [],
      ).open.map((task) => task.threadId),
    ).toEqual(["gt-new", "gt-ended", "gt-live"]);
  });

  it("orders conversations by when they were created, whatever was written in them last", () => {
    const bot = sampleBot({
      threadId: "t-old-main",
      mainThreadId: "t-old-main",
      tasks: [
        { threadId: "t-old-main", title: "Old main thread", createdAt: 100, updatedAt: 900, lastThreadOrderAt: 900, busy: false, activity: "idle" },
        { threadId: "t-mid", title: "Mid update", createdAt: 200, updatedAt: 500, busy: false, activity: "idle" },
        { threadId: "t-newest", title: "Newest chat", createdAt: 300, updatedAt: 450, busy: false, activity: "idle" },
      ],
    });
    expect(botChatGroups(bot, {}).open.map((task) => task.threadId)).toEqual(["t-newest", "t-mid", "t-old-main"]);
  });

  it("uses 我的助手, 工作空间, 天枢 default name, and 2-4 char random bot names", () => {
    expect(zh["sidebar.section.myBots"]).toBe("我的助手");
    expect(zh["sidebar.section.channels"]).toBe("工作空间");
    expect(zh["composer.placeholder.bot"]).toBe("有什么想法，告诉{name}…");
    expect(zh["composer.placeholder.homeGroup"]).toContain("@");
    expect(DEFAULT_BOT_NAME).toBe("天枢");
    const picked = new Set<string>();
    const lengths = new Set<number>();
    for (let i = 0; i < 96; i++) {
      const name = pickBotName(picked);
      picked.add(name);
      lengths.add([...name].length);
    }
    expect(picked.has(DEFAULT_BOT_NAME)).toBe(false);
    expect([...lengths].sort()).toEqual([2, 3, 4]);
  });

  it("renders SidebarModeIcon for single and split studio modes only", () => {
    const single = renderToStaticMarkup(createElement(SidebarModeIcon, { split: false }));
    expect(single).toContain('data-sidebar-mode-icon="single"');
    expect(single).not.toContain('d="M11.75 9.25 14.5 12l-2.75 2.75"');
    const split = renderToStaticMarkup(createElement(SidebarModeIcon, { split: true }));
    expect(split).toContain('data-sidebar-mode-icon="split"');
    expect(split).toContain('d="M12.25 7.25v9.5"');
    expect(split).not.toContain('d="M11.75 9.25 14.5 12l-2.75 2.75"');
  });

  it("renders Horizon backdrop by default for Tianshu and Contours backdrop for other bots, and lets each change independently", async () => {
    const {
      OTHER_ASSISTANT_DEFAULT_BACKDROP,
      TIANSHU_DEFAULT_BACKDROP,
      setOtherAssistantBackdrop,
      setTianshuBackdrop,
    } = await import("@/lib/assistant-backdrop");
    setTianshuBackdrop(TIANSHU_DEFAULT_BACKDROP);
    setOtherAssistantBackdrop(OTHER_ASSISTANT_DEFAULT_BACKDROP);

    const manager = sampleBot({ id: "maus", name: DEFAULT_BOT_NAME, chiefOfStaff: true });
    const tianshuHtml = renderToStaticMarkup(
      createElement(ChatHomeStage, {
        bot: manager,
        composer: createElement("div", { "data-test-composer": "" }, "composer"),
        onOpenProfile: () => {},
      }),
    );
    expect(tianshuHtml).toContain('data-home-stage="tianshu"');
    expect(tianshuHtml).toContain('data-home-wallpaper="horizon"');
    expect(tianshuHtml).toContain('data-home-backdrop="horizon"');
    expect(tianshuHtml).toContain("max-w-[580px]");
    expect(tianshuHtml).not.toContain('data-tianshu-orbit="outer"');
    expect(tianshuHtml).toContain("data-home-avatar");
    expect(tianshuHtml).toContain('data-sidebar-brand-icon=""');
    expect(tianshuHtml).toContain('data-sidebar-brand-title=""');
    expect(tianshuHtml).toContain("天枢");
    expect(tianshuHtml).toContain('data-home-composer="tianshu"');
    expect(tianshuHtml).not.toContain("data-home-hints");
    expect(tianshuHtml).not.toContain(">/<");
    expect(tianshuHtml).not.toContain(">@<");
    expect(tianshuHtml).not.toContain("Quick search");
    expect(tianshuHtml).not.toContain("快速检索");
    expect(tianshuHtml).toContain("data-test-composer");

    const assistant = sampleBot({
      id: "yunqi",
      name: "云旗",
      section: "增长团队",
      title: "产品策略",
      description: "负责增长方案与竞品分析",
      chiefOfStaff: false,
    });
    const otherHtml = renderToStaticMarkup(
      createElement(ChatHomeStage, {
        bot: assistant,
        composer: createElement("div", { "data-test-composer": "" }, "composer"),
        onOpenProfile: () => {},
      }),
    );
    expect(otherHtml).toContain('data-home-stage=""');
    expect(otherHtml).toContain('data-home-wallpaper="contours"');
    expect(otherHtml).toContain('data-home-backdrop="contours"');
    expect(otherHtml).toContain("max-w-[580px]");
    expect(otherHtml).not.toContain("home-caustics-backdrop");
    expect(otherHtml).not.toContain("tianshu-ring-backdrop");
    expect(otherHtml).toContain("home-mascot-medallion");
    expect(otherHtml).toContain("data-home-avatar");
    expect(otherHtml).toContain("云旗");
    expect(otherHtml).toContain("data-home-subtitle");
    expect(otherHtml).toContain("增长团队 · 产品策略");
    expect(otherHtml).toContain("data-home-description");
    expect(otherHtml).toContain("负责增长方案与竞品分析");
    expect(otherHtml).toContain("data-home-composer");
    expect(otherHtml).not.toContain("data-home-hints");
    expect(otherHtml).not.toContain(">/<");
    expect(otherHtml).not.toContain(">@<");
    expect(otherHtml).toContain("data-test-composer");
    expect(otherHtml).not.toContain('data-home-stage="tianshu"');
    expect(otherHtml).not.toContain('data-sidebar-brand-title=""');
    expect(otherHtml).not.toContain("data-home-clock");
    expect(otherHtml).not.toContain("data-home-prompt");

    setTianshuBackdrop("dotwave");
    setOtherAssistantBackdrop("inkwash");
    const overriddenTianshu = renderToStaticMarkup(
      createElement(ChatHomeStage, {
        bot: manager,
        composer: createElement("div", { "data-test-composer": "" }, "composer"),
        onOpenProfile: () => {},
      }),
    );
    const overriddenOther = renderToStaticMarkup(
      createElement(ChatHomeStage, {
        bot: assistant,
        composer: createElement("div", { "data-test-composer": "" }, "composer"),
        onOpenProfile: () => {},
      }),
    );
    expect(overriddenTianshu).toContain('data-home-wallpaper="dotwave"');
    expect(overriddenOther).toContain('data-home-wallpaper="inkwash"');
    setTianshuBackdrop(TIANSHU_DEFAULT_BACKDROP);
    setOtherAssistantBackdrop(OTHER_ASSISTANT_DEFAULT_BACKDROP);

    expect(
      botHomeSummary({
        name: "月白风清",
        title: "",
        description: "",
        soul: "# 角色定位\n- 负责梳理文档、追踪信息流与日常协作。\n- 其他细节",
      }),
    ).toBe("负责梳理文档、追踪信息流与日常协作。");
    expect(botHomeSummary({ name: "云深", title: "研究助手", description: "研究助手", soul: "" })).toBeNull();
    const indigo = mascotHomePalette({ color: "purple", mascotBody: "tuanzi-indigo-chill", mascotBodyColor: null });
    const peach = mascotHomePalette({ color: "orange", mascotBody: "tuanzi-peach-spook", mascotBodyColor: null });
    const oat = mascotHomePalette({ color: "chrome", mascotBody: "tuanzi-oat-grumpy", mascotBodyColor: null });
    const partyInk = mascotHomePalette({ color: "chrome", mascotBody: "tuanzi-party-whistle", mascotBodyColor: null });
    const sproutInk = mascotHomePalette({ color: "chrome", mascotBody: "tuanzi-blob", mascotBodyColor: null });
    const cream = mascotHomePalette({ color: "silver", mascotBody: "tuanzi-cream-shy", mascotBodyColor: null });
    const customHex = mascotHomePalette({ color: "chrome", mascotBody: null, mascotBodyColor: "#12ab9f" });
    const carved = mascotHomePalette({ color: "pink", mascotBody: "star", mascotBodyColor: null });
    expect(indigo.primary).not.toBe(peach.primary);
    expect(peach.primary).not.toBe(oat.primary);
    expect(partyInk.secondary).not.toBe(sproutInk.secondary);
    expect(cream.primary).not.toBe(cream.secondary);
    expect(customHex.primary).not.toBe(sproutInk.primary);
    expect(carved.primary).not.toBe(indigo.primary);
  });

  it("renders dedicated GroupEmptyStage showing workspace member count and each bot's role", () => {
    const members: Bot[] = [
      sampleBot({ id: "maus", name: "MausBot", title: "总控管家", description: "统筹安排与任务拆解", chiefOfStaff: true }),
      sampleBot({ id: "yunqi", name: "云旗", title: "产品策略", description: "负责增长方案与竞品分析" }),
      sampleBot({ id: "nanshan", name: "南山", title: "深度研究", description: "资料检索与趋势研判" }),
    ];
    const html = renderToStaticMarkup(
      createElement(GroupEmptyStage, {
        group: sampleGroup(),
        members,
        remoteClient: false,
        composer: createElement("div", { "data-test-group-composer": "" }, "composer"),
        onOpenMembers: () => {},
        onOpenSettings: () => {},
        onMentionBot: () => {},
      }),
    );
    expect(html).toContain("data-group-empty-stage");
    expect(html).toContain("data-group-empty-wallpaper");
    expect(html).toContain('data-group-member-count="3"');
    expect(html).toContain("产品发布工作空间");
    expect(html).toContain("统筹安排与任务拆解");
    expect(html).toContain("负责增长方案与竞品分析");
    expect(html).toContain("资料检索与趋势研判");
    expect(html).toContain("data-test-group-composer");
  });

  it("renders centered Terrace Geometry Lantera mark and wordmark in SidebarBrandHeader and SidebarSimpleNavTop regardless of language", async () => {
    try {
      for (const locale of ["zh", "en"] as const) {
        await loadLocale(locale);
        for (const compact of [false, true]) {
          const html = renderToStaticMarkup(createElement(SidebarBrandHeader, { compact }));
          expect(html).toContain('data-sidebar-brand=""');
          expect(html).toContain("justify-center");
          expect(html).toContain("w-full");
          expect(html).toContain('data-sidebar-brand-icon=""');
          expect(html).toContain('data-sidebar-brand-title=""');
          expect(html.indexOf('data-sidebar-brand-icon=""')).toBeLessThan(html.indexOf('data-sidebar-brand-title=""'));
          expect(html).toContain('aria-label="Lantera"');
          expect(html).toContain("<svg");
          expect(html).toContain('stroke="currentColor"');
          expect(html).toContain(compact ? "size-[18px]" : "size-[21px]");
          expect(html).toContain(compact ? "h-[15px]" : "h-[18px]");
          expect(html).not.toContain("兰台");
          expect(html).not.toContain("<img");
          expect(html).not.toContain("app-icon.svg");
        }
      }
      await loadLocale("zh");
      const navTop = renderToStaticMarkup(
        createElement(SidebarSimpleNavTop, { onSearch: () => {}, onCreate: () => {} }),
      );
      expect(navTop).toContain('data-sidebar-brand=""');
      expect(navTop).toContain('data-sidebar-brand-icon=""');
      expect(navTop.indexOf('data-sidebar-brand-icon=""')).toBeLessThan(navTop.indexOf('data-sidebar-brand-title=""'));
      expect(navTop).toContain('aria-label="Lantera"');
      expect(navTop).toContain("pt-0");
      expect(navTop).toContain("pb-1.5 pt-1");
      expect(navTop).toContain("搜索");
      expect(navTop).not.toContain("兰台");
      expect(navTop).not.toContain("<img");
      const mark = renderToStaticMarkup(createElement(LanteraMark, { className: "size-[22px]" }));
      expect(mark).toContain('data-sidebar-brand-icon=""');
      expect(mark).toContain('aria-hidden="true"');
      expect(mark).toContain('size-[22px]');
      vi.stubGlobal("window", { location: { protocol: "http:", search: "" } });
      const rail = renderToStaticMarkup(
        createElement(
          StoreProvider,
          null,
          createElement(SidebarStudioRail, {
            lights: false,
            phone: false,
            framed: false,
            topBar: true,
            inboxRunning: false,
            bots: [],
            groups: [],
            selectedId: null,
            activeView: "chat",
            botRow: () => {
              throw new Error("unused");
            },
            onToggleMode: () => {},
            onSearch: () => {},
            onSelectGroup: () => {},
            onRoomMenu: () => {},
            plusControl: null,
          }),
        ),
      );
      expect(rail).toContain('data-sidebar-brand-mark=""');
      expect(rail).toContain('data-sidebar-brand-icon=""');
      expect(rail).toContain("w-[56px]");
      expect(rail).toContain("size-[22px]");
      expect(rail).not.toContain("app-icon.svg");

      const tianshu = sampleBot({ id: "maus", name: "天枢", mascotBody: "tuanzi-indigo-chill" });
      const yunqi = sampleBot({ id: "yunqi", name: "云旗", mascotBody: "tuanzi-peach-spook" });
      const withGroups = renderToStaticMarkup(
        createElement(
          StoreProvider,
          null,
          createElement(SidebarStudioRail, {
            lights: false,
            phone: false,
            framed: false,
            topBar: true,
            inboxRunning: false,
            bots: [],
            memberLookupBots: [tianshu, yunqi],
            groups: [
              { ...sampleGroup(), id: "ws-members", name: "协作群", memberIds: ["maus", "yunqi"] },
              { ...sampleGroup(), id: "ws-empty", name: "空群", memberIds: [] },
            ],
            selectedId: null,
            activeView: "chat",
            botRow: () => {
              throw new Error("unused");
            },
            onToggleMode: () => {},
            onSearch: () => {},
            onSelectGroup: () => {},
            onRoomMenu: () => {},
            plusControl: null,
          }),
        ),
      );
      expect(withGroups).toContain('data-sidebar-group-row="ws-members"');
      expect(withGroups).toContain('data-sidebar-group-row="ws-empty"');
      expect(withGroups).not.toContain("bg-inset/70");
      expect((withGroups.match(/lucide-users/g) ?? []).length).toBe(1);
    } finally {
      vi.unstubAllGlobals();
      setLocale("en");
    }
  });

  it("hides unstarted default-bot helperIntro threads until real user/assistant messages arrive", () => {
    const introMessages = [
      { id: "m-intro", role: "bot" as const, kind: "options" as const, at: 1025, text: "intro", helperIntro: true as const },
      {
        id: "m-follow",
        role: "bot" as const,
        kind: "text" as const,
        at: 1030,
        text: "",
        helperFollowup: { ai: "none" as const, apps: [], bots: 0, routines: 0 },
      },
    ];
    const starter = sampleBot({
      id: "tianshu",
      name: "天枢",
      threadId: "t-intro",
      tasks: [{ threadId: "t-intro", title: "New thread", createdAt: 1000, updatedAt: 1025, lastThreadOrderAt: 1030, busy: false, activity: "idle" }],
      messages: introMessages,
    });
    expect(openBotChatCount(starter)).toBe(0);
    expect(botChatGroups(starter, {}).open).toEqual([]);

    const dispatched: Action[] = [];
    selectBotChat((action) => dispatched.push(action), starter, {});
    expect(dispatched).toEqual([{ type: "newTask", botId: "tianshu" }]);

    const switchedAfterSend = sampleBot({
      id: "tianshu",
      name: "天枢",
      threadId: "t-real",
      tasks: [
        { threadId: "t-intro", title: "New thread", createdAt: 1000, updatedAt: 1025, busy: false, activity: "idle" },
        { threadId: "t-real", title: "今日待办", createdAt: 2000, updatedAt: 2050, lastThreadOrderAt: 2050, busy: false, activity: "idle" },
      ],
      messages: [{ id: "u1", role: "user", kind: "text", at: 2010, text: "今日待办" }],
    });
    expect(openBotChatCount(switchedAfterSend)).toBe(1);
    expect(botChatGroups(switchedAfterSend, {}).open.map((task) => task.threadId)).toEqual(["t-real"]);

    const starterWithReply = {
      ...starter,
      messages: [...introMessages, { id: "u0", role: "user" as const, kind: "text" as const, at: 1500, text: "你好" }],
    };
    expect(openBotChatCount(starterWithReply)).toBe(1);
    expect(botChatGroups(starterWithReply, {}).open.map((task) => task.threadId)).toEqual(["t-intro"]);
  });

  it("opens the conversation the bot was left on, never the one written in last", () => {
    const leftOnOlder = sampleBot({ threadId: "t2" });
    const dispatched: Action[] = [];
    selectBotChat((action) => dispatched.push(action), leftOnOlder, {});
    expect(dispatched).toEqual([{ type: "select", id: "yunqi" }]);
  });

  it("opens the room thread the bot is working in when it has no chat of its own to show", () => {
    const idle = sampleBot({ tasks: [{ threadId: "t1", title: "New thread", createdAt: 1000, busy: false, activity: "idle" }] });
    expect(botChatGroups(idle, {}).open).toEqual([]);
    const room = { ...sampleGroup(), busyBotId: "yunqi", tasks: [{ threadId: "gt-2", title: "写一个最简单的计算器", createdAt: 200, updatedAt: 300, busyBotId: "yunqi" }] };
    const dispatched: Action[] = [];
    selectBotChat((action) => dispatched.push(action), idle, {}, [room]);
    expect(dispatched).toEqual([
      { type: "select", id: "ws-1" },
      { type: "switchGroupTask", groupId: "ws-1", threadId: "gt-2" },
    ]);
  });

  it("opens the room thread the bot is working in even when it has chats of its own", () => {
    const busyInRoom = sampleBot({
      threadId: "t1",
      tasks: [{ threadId: "t1", title: "hello", createdAt: 1000, updatedAt: 1100, busy: false, activity: "idle" }],
    });
    expect(botChatGroups(busyInRoom, {}).open.map((task) => task.threadId)).toEqual(["t1"]);
    const room = { ...sampleGroup(), busyBotId: "yunqi", tasks: [{ threadId: "gt-2", title: "写一个最简单的计算器", createdAt: 200, updatedAt: 300, busyBotId: "yunqi" }] };
    const dispatched: Action[] = [];
    selectBotChat((action) => dispatched.push(action), busyInRoom, {}, [room]);
    expect(dispatched).toEqual([
      { type: "select", id: "ws-1" },
      { type: "switchGroupTask", groupId: "ws-1", threadId: "gt-2" },
    ]);
  });

  it("hides a newly created bot's unstarted initial greeting thread until a real message is sent", () => {
    const freshBot = sampleBot({
      id: "xuenihongzhao",
      name: "雪泥鸿爪",
      threadId: "t-greet",
      mainThreadId: "t-greet",
      tasks: [
        { threadId: "t-greet", title: "New thread", createdAt: 2000, updatedAt: 2000, lastThreadOrderAt: 2000, busy: false, activity: "idle" },
      ],
      messages: [
        { id: "m-greet", role: "bot", kind: "text", at: 2000, text: "你好，我是 雪泥鸿爪。你希望我帮你做什么？" },
      ],
    });
    expect(openBotChatCount(freshBot)).toBe(0);
    expect(botChatGroups(freshBot, {}).open).toEqual([]);

    const afterUserSent: Bot = {
      ...freshBot,
      tasks: [
        { threadId: "t-greet", title: "New thread", createdAt: 2000, updatedAt: 2500, lastThreadOrderAt: 2500, busy: false, activity: "idle" },
      ],
      messages: [
        ...freshBot.messages,
        { id: "m-u1", role: "user" as const, kind: "text" as const, at: 2500, text: "帮我查车票" },
      ],
    };
    expect(openBotChatCount(afterUserSent)).toBe(1);
    expect(botChatGroups(afterUserSent, {}).open.map((task) => task.threadId)).toEqual(["t-greet"]);
  });
});
