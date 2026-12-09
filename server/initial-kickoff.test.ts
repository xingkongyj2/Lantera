import { describe, expect, it } from "vitest";
import {
  hasPresetRoleInfo,
  initialKickoffOriginSummary,
  initialKickoffPrompt,
  initialKickoffTitleInput,
  initialKickoffTitleSeed,
} from "./initial-kickoff.ts";

describe("initial kickoff", () => {
  it("detects when a bot has preset role info vs blank", () => {
    expect(hasPresetRoleInfo({})).toBe(false);
    expect(hasPresetRoleInfo({ name: "Ada", title: "  ", description: "", soul: "\n\t" })).toBe(false);
    expect(hasPresetRoleInfo({ title: "资料研究员" })).toBe(true);
    expect(hasPresetRoleInfo({ description: "Summarizes weekly notes" })).toBe(true);
    expect(hasPresetRoleInfo({ soul: "每天早上 8:00 汇总科技新闻" })).toBe(true);
  });

  it("instructs bots with trigger tools in Chinese when language is zh", () => {
    const prompt = initialKickoffPrompt(
      { name: "早报君", title: "每日早报助手", soul: "每天早上8点汇总AI新闻" },
      { language: "zh", person: "小明", hasTriggerTool: true },
    );
    expect(prompt).toContain("早报君");
    expect(prompt).toContain("小明");
    expect(prompt).toContain("`trigger`");
    expect(prompt).toContain("`trigger_info`");
    expect(prompt).toContain("简体中文");
    expect(prompt).toContain("不要凭空编造任务");
    expect(prompt).toContain("你希望我帮你做什么");
  });

  it("instructs bots in English when language is en", () => {
    const prompt = initialKickoffPrompt(
      { name: "Scout", title: "Daily Briefing", soul: "Summarize AI news every morning at 8am." },
      { language: "en", person: "Alex", hasTriggerTool: true },
    );
    expect(prompt).toContain("Scout");
    expect(prompt).toContain("Alex");
    expect(prompt).toContain("`trigger`");
    expect(prompt).toContain("English");
    expect(prompt).toContain("do not invent tasks or call tools unnecessarily");
    expect(prompt).toContain("concrete task, question, deliverable");
    expect(prompt).toContain("What would you like me to do?");
  });

  it("omits trigger tool instructions when the engine does not mount agents MCP", () => {
    const prompt = initialKickoffPrompt(
      { name: "Scout", title: "Researcher", soul: "Check news daily at 9am." },
      { language: "en", hasTriggerTool: false },
    );
    expect(prompt).not.toContain("`trigger`");
    expect(prompt).toContain("cannot create scheduled automations directly");
    expect(prompt).toContain("English");
  });

  it("builds a bounded origin summary", () => {
    const summary = initialKickoffOriginSummary({ title: "科技早报", soul: "每天早上 8:00 抓取新闻" });
    expect(summary).toContain("科技早报");
    expect(summary).toContain("每天早上 8:00 抓取新闻");
    expect(initialKickoffOriginSummary({ soul: "x".repeat(500) }).length).toBeLessThan(400);
  });

  it("derives immediate and LLM thread title inputs from preset role info", () => {
    expect(initialKickoffTitleSeed({ title: "通用助手", soul: "每天上午10点提醒我干活" })).toBe("通用助手");
    expect(initialKickoffTitleSeed({ soul: "每天上午10点提醒我干活" })).toBe("每天上午10点提醒我干活");
    expect(initialKickoffTitleInput({ title: "通用助手", soul: "每天上午10点提醒我干活" })).toBe("通用助手\n每天上午10点提醒我干活");
  });
});
