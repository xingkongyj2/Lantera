import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Bot, Group } from "@/state/store";
import zh from "@/locales/zh.json";
import { loadLocale, setLocale } from "@/lib/i18n";
import { DEFAULT_BOT_NAME } from "../../shared/default-bot";
import { pickBotName } from "../../server/names";
import { ChatHomeStage, mascotHomePalette } from "./ChatHomeStage";
import { GroupEmptyStage } from "./GroupEmptyStage";
import { SidebarModeIcon } from "./SidePanelIcon";
import { SidebarBrandHeader, SidebarSimpleNavTop } from "./SidebarSimpleTop";
import { botChatGroups, openBotChatCount } from "./sidebar-bot-chats";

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
  it("groups open and archived chats cleanly while omitting routine runs", () => {
    const groups = botChatGroups(sampleBot(), {});
    expect(groups.open.map((task) => task.threadId)).toEqual(["t1", "t2"]);
    expect(groups.archived.map((task) => task.threadId)).toEqual(["t3"]);
    expect(groups.totalOpen).toBe(2);
    expect(openBotChatCount(sampleBot())).toBe(2);
  });

  it("uses 参谋长, 我的助手, 工作空间, 天枢 default name, and 2-4 char random bot names", () => {
    expect(zh["sidebar.section.manager"]).toBe("参谋长");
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

  it("renders SidebarModeIcon for single and split studio modes", () => {
    const single = renderToStaticMarkup(createElement(SidebarModeIcon, { split: false }));
    expect(single).toContain('data-sidebar-mode-icon="single"');
    const split = renderToStaticMarkup(createElement(SidebarModeIcon, { split: true }));
    expect(split).toContain('data-sidebar-mode-icon="split"');
    expect(split).toContain('d="M12.25 7.25v9.5"');
  });

  it("renders minimal animated ChatHomeStage with clickable mascot, bot name, and composer without extra clutter", () => {
    const manager = sampleBot({ id: "maus", name: DEFAULT_BOT_NAME, chiefOfStaff: true });
    const html = renderToStaticMarkup(
      createElement(ChatHomeStage, {
        bot: manager,
        composer: createElement("div", { "data-test-composer": "" }, "composer"),
        onOpenProfile: () => {},
      }),
    );
    expect(html).toContain("data-home-stage");
    expect(html).toContain("data-home-wallpaper");
    expect(html).toContain("data-home-avatar");
    expect(html).toContain("天枢");
    expect(html).toContain("data-home-composer");
    expect(html).toContain("data-test-composer");
    expect(html).not.toContain("data-home-clock");
    expect(html).not.toContain("data-home-prompt");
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

  it("renders centered Terrace Geometry Lantera wordmark in SidebarBrandHeader and SidebarSimpleNavTop regardless of language", async () => {
    try {
      for (const locale of ["zh", "en"] as const) {
        await loadLocale(locale);
        for (const compact of [false, true]) {
          const html = renderToStaticMarkup(createElement(SidebarBrandHeader, { compact }));
          expect(html).toContain('data-sidebar-brand=""');
          expect(html).toContain("justify-center");
          expect(html).toContain("w-full");
          expect(html).toContain('data-sidebar-brand-title=""');
          expect(html).toContain('aria-label="Lantera"');
          expect(html).toContain("<svg");
          expect(html).toContain('stroke="currentColor"');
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
      expect(navTop).toContain('aria-label="Lantera"');
      expect(navTop).toContain("pt-0");
      expect(navTop).toContain("pb-1.5 pt-1");
      expect(navTop).toContain("搜索");
      expect(navTop).not.toContain("兰台");
      expect(navTop).not.toContain("<img");
    } finally {
      setLocale("en");
    }
  });
});
