import { afterEach, describe, expect, it } from "vitest";
import { loadLocale, setLocale } from "@/lib/i18n";
import { localizeRoutineCardDetail, localizeWebhookCardDetail } from "./routine-card-detail";

const LEGACY_DELETE_DETAIL = [
  "Action: Delete routine",
  "Name: 每天上午 10:00 提醒我做事",
  "For: @听雨 — each run uses that bot's AI and permissions",
  "Schedule: every day at 10:00 China time",
  "Next run: None — this routine will be deleted",
  "Runs on: Bot’s current model, where it usually works",
  "Run limit: No limit",
  "Continuity: Each run starts fresh",
  "While busy: Skip overlapping scheduled occurrences",
  "",
  "Instructions:",
  "Action: keep user instructions verbatim",
].join("\n");

describe("localizeRoutineCardDetail", () => {
  afterEach(() => {
    setLocale("en");
  });

  it("translates historical English routine card details in Chinese mode and preserves instructions verbatim", async () => {
    await loadLocale("zh");
    const localized = localizeRoutineCardDetail(LEGACY_DELETE_DETAIL);
    expect(localized).toBe([
      "操作：删除自动化",
      "名称：每天上午 10:00 提醒我做事",
      "针对：@听雨 — 每次运行均使用该机器人的 AI 和权限",
      "计划：每天 10:00 中国时间",
      "下次运行：无 — 此自动化将被删除",
      "运行环境：机器人当前模型，在其常用工作位置运行",
      "运行上限：无限制",
      "上下文连续性：每次运行全新开始",
      "忙碌时处理：跳过重叠的计划运行",
      "",
      "指令：",
      "Action: keep user instructions verbatim",
    ].join("\n"));
  });

  it("leaves details untouched in English mode", async () => {
    await loadLocale("en");
    expect(localizeRoutineCardDetail(LEGACY_DELETE_DETAIL)).toBe(LEGACY_DELETE_DETAIL);
  });

  it("translates historical English webhook details in Chinese mode", async () => {
    await loadLocale("zh");
    expect(localizeWebhookCardDetail("When another app sends something (only push), 天枢 follows: 总结提交"))
      .toBe("当其他应用发送数据时（仅限 push），天枢 将执行：总结提交");
    expect(localizeWebhookCardDetail("When another app sends something, 天枢 does what it is asked"))
      .toBe("当其他应用发送数据时，天枢 将按请求内容执行");
  });
});
