import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { launchVerificationServer, runControlOmb } from "../scripts/control-lantera.ts";

describe("new bot initial greeting and preset task execution", () => {
  it("reads preset role info, proactively creates a scheduled routine, and replies with a tailored first greeting", async () => {
    const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
    const planPath = join(fixture.info.dataDir, "room-plan.json");
    const evidence = () => existsSync(`${planPath}.evidence.jsonl`)
      ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${fixture.info.url}${path}`, {
        method,
        headers: { "content-type": "application/json", origin: fixture.info.url },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const value = await response.json() as any;
      return { status: response.status, ok: response.ok, body: value };
    };
    const cli = (...args: string[]) => runControlOmb([...args, "--url", fixture.info.url]) as Promise<any>;

    try {
      // 1. Create a bot with preset role info + a daily scheduled task, deferring the static greeting.
      const created = await api("POST", "/api/bots", {
        name: "早报团子",
        title: "每日科技早报助手",
        useDefaults: false,
        initialGreeting: "defer",
        settings: {
          soul: "每天早上 8:30 自动搜集过去24小时的 AI 重要新闻，整理成 5 条要点发给我。",
        },
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const bot = created.body.bot;
      expect(bot.messages).toEqual([]);

      // Script the fake engine so when the bot greets on kickoff it calls `trigger` to create the daily routine.
      writeFileSync(planPath, JSON.stringify({
        [bot.id]: {
          steps: [
            {
              tool: "trigger",
              arguments: {
                action: "create",
                when: "schedule",
                name: "每日 AI 科技早报",
                instructions: "搜集过去24小时的 AI 重要新闻，整理成 5 条简洁要点发给用户。",
                schedule: { type: "daily", time: "08:30" },
              },
            },
          ],
          reply: "你好！我是早报团子，你的每日科技早报助手。我已经按照预设创建好了每天早上 8:30 的定时任务，随时可以告诉我需要调整的地方。",
        },
      }));

      // 2. Trigger the initial greeting kickoff turn.
      const greeted = await api("POST", `/api/bots/${bot.id}/greet`, {});
      expect(greeted.status, JSON.stringify(greeted.body)).toBe(202);
      expect(greeted.body.started).toBe(true);
      const greetedTask = (greeted.body.bot.tasks as Array<{ threadId: string; title: string }>).find((t) => t.threadId === bot.threadId);
      expect(greetedTask?.title).toBeTruthy();
      expect(greetedTask?.title).not.toBe("New thread");

      await expect.poll(() => evidence().length, { timeout: 20_000 }).toBe(1);
      await cli("wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "20");

      // 3. Verify the model received the preset soul + kickoff instructions.
      const run = evidence()[0];
      expect(run.system).toContain("每日科技早报助手");
      expect(run.system).toContain("每天早上 8:30");
      expect(JSON.stringify(run.prompt)).toContain("trigger");

      // 4. Verify the scheduled routine was proactively created and enabled.
      const routinesRes = await api("GET", "/api/routines");
      expect(routinesRes.ok).toBe(true);
      const botRoutines = (routinesRes.body.routines as any[]).filter((r) => r.botId === bot.id);
      expect(botRoutines).toHaveLength(1);
      expect(botRoutines[0]).toMatchObject({
        name: "每日 AI 科技早报",
        enabled: true,
        schedule: { type: "daily", time: "08:30" },
      });

      // 5. Verify the chat transcript has NO fake user bubble and NO hardcoded static greeting.
      const transcript = await api("GET", `/api/threads/${bot.threadId}/messages`);
      expect(transcript.ok).toBe(true);
      const messages = transcript.body.messages as Array<{ role: string; kind: string; text?: string }>;
      expect(messages.some((m) => m.role === "user")).toBe(false);
      expect(messages.some((m) => m.text?.includes("你希望我帮你做什么") || m.text?.includes("What would you like me to do"))).toBe(false);
      const botReply = messages.find((m) => m.role === "bot" && m.kind === "text");
      expect(botReply?.text).toContain("早报团子");
      expect(botReply?.text).toContain("8:30");

      // 6. Verify /greet is idempotent once the conversation has messages.
      const secondGreet = await api("POST", `/api/bots/${bot.id}/greet`, {});
      expect(secondGreet.status).toBe(200);
      expect(secondGreet.body.started).toBe(false);
      expect(evidence()).toHaveLength(1);

      // 7. Verify initialGreeting=auto starts kickoff immediately for a bot with preset role info.
      writeFileSync(planPath, JSON.stringify({}));
      const autoCreated = await api("POST", "/api/bots", {
        name: "清欢",
        title: "写作润色助手",
        useDefaults: false,
        initialGreeting: "auto",
        settings: { soul: "帮我润色文章与邮件，保持自然表达。" },
      });
      expect(autoCreated.status, JSON.stringify(autoCreated.body)).toBe(201);
      const autoBot = autoCreated.body.bot;
      expect(autoBot.messages).toEqual([]);
      const autoTask = (autoBot.tasks as Array<{ threadId: string; title: string }>).find((t) => t.threadId === autoBot.threadId);
      expect(autoTask?.title).toBeTruthy();
      expect(autoTask?.title).not.toBe("New thread");
      await expect.poll(() => evidence().length, { timeout: 20_000 }).toBe(2);
      await cli("wait", "--bot", autoBot.id, "--task", autoBot.threadId, "--timeout", "20");
      const autoTranscript = await api("GET", `/api/threads/${autoBot.threadId}/messages`);
      expect(autoTranscript.ok).toBe(true);
      const autoMsgs = autoTranscript.body.messages as Array<{ role: string; kind: string; text?: string }>;
      expect(autoMsgs.some((m) => m.role === "user")).toBe(false);
      expect(autoMsgs.some((m) => m.role === "bot" && m.kind === "text")).toBe(true);
      expect(autoMsgs.some((m) => m.text?.includes("你希望我帮你做什么"))).toBe(false);

      // 8. Verify blank bot with initialGreeting=auto falls back to the static setup greeting without starting a turn.
      const blank = await api("POST", "/api/bots", {
        name: "Blank Bot",
        useDefaults: false,
        initialGreeting: "auto",
      });
      expect(blank.status).toBe(201);
      expect(blank.body.bot.messages).toHaveLength(1);
      expect(blank.body.bot.messages[0]).toMatchObject({ role: "bot", kind: "text", setupOffer: true });
      expect(evidence()).toHaveLength(2);
    } finally {
      await fixture.close();
    }
  }, 90_000);
});
