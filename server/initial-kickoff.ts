import { greetingName } from "../shared/greeting-name.ts";

export interface PresetRoleShape {
  name?: string;
  title?: string;
  description?: string;
  soul?: string;
}

export interface InitialKickoffPromptOptions {
  language?: string;
  person?: string;
  hasTriggerTool?: boolean;
}

/** True when a bot was created with preset role information rather than left blank. */
export function hasPresetRoleInfo(bot: PresetRoleShape): boolean {
  return Boolean(bot.soul?.trim() || bot.title?.trim() || bot.description?.trim());
}

function languageName(code: string | undefined): string {
  const normalized = (code ?? "").trim();
  if (!normalized) return "English";
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(normalized) ?? normalized;
  } catch {
    return normalized;
  }
}

export function initialKickoffOriginSummary(bot: PresetRoleShape): string {
  const parts = [bot.title?.trim(), bot.description?.trim(), bot.soul?.trim()].filter(Boolean);
  const summary = parts.join(" — ").replace(/\s+/g, " ").trim().slice(0, 320);
  return summary ? `Initial setup and greeting for new bot (${summary})` : "Initial setup and greeting for new bot";
}

/** Immediate short title seed for the bot's first thread before LLM title refinement finishes. */
export function initialKickoffTitleSeed(bot: PresetRoleShape): string {
  return bot.title?.trim() || bot.description?.trim() || bot.soul?.trim() || "";
}

/** Preset text passed to the thread title generator, kept in the user's own language. */
export function initialKickoffTitleInput(bot: PresetRoleShape): string {
  return [bot.title?.trim(), bot.description?.trim(), bot.soul?.trim()].filter(Boolean).join("\n");
}

const HAS_CJK = /[\u3400-\u9fff]/;

function isChineseLocale(code: string | undefined): boolean {
  return Boolean(code && /^zh(?:-|$)/i.test(code.trim()));
}

function hasCjkText(bot: PresetRoleShape): boolean {
  return HAS_CJK.test(`${bot.name ?? ""} ${bot.title ?? ""} ${bot.description ?? ""} ${bot.soul ?? ""}`);
}

/** First-turn instructions for a newly created bot with preset role information. */
export function initialKickoffPrompt(bot: PresetRoleShape, opts: InitialKickoffPromptOptions = {}): string {
  const person = greetingName(opts.person);
  const useChinese = isChineseLocale(opts.language) || (!opts.language?.trim() && hasCjkText(bot));
  if (useChinese) {
    const triggerLine = opts.hasTriggerTool !== false
      ? "2. 定时或周期自动化：如果预设指令中描述了定时、周期或事件触发的任务（例如每天早报、定时提醒、周期检查等），且当前生效自动化列表中还没有对应任务、时间与目标也足够明确，请现在就主动调用 `trigger` 工具直接创建（如需确认当前时间或时区，可先调用 `trigger_info`），不要只是口头答应稍后处理或多余反问确认；如果关键信息（如具体时间、目标账号或地址）确实缺失，请不要瞎猜，在回复里简洁询问即可。"
      : "2. 定时或周期自动化：当前所用模型不支持直接创建定时自动化。如果预设指令中提到了定时任务，请在回复中如实说明并提示用户如何配置或切换支持自动化的引擎。";

    return [
      `用户刚刚创建了你${bot.name?.trim() ? `（${bot.name.trim()}）` : ""}，并配置好了你的角色、简介和常驻指令（SOUL.md），现在正首次打开与你的对话。`,
      "",
      "请先仔细阅读系统提示中的角色设定与常驻指令，然后立即按以下要求处理：",
      "1. 认真理解你的角色定位、简介与常驻指令。",
      triggerLine,
      "3. 即时任务与交付：如果常驻指令中描述了可以立刻执行的具体任务、问题或产出要求（在权限和安全边界内），请直接动手完成并给出实质结果；如果缺少关键信息，则先完成力所能及的部分并简洁询问缺失信息。如果预设只定义了人设、风格或按需职责，则不要凭空编造任务或多余调用工具。",
      `4. 第一条回复：请用符合你角色口吻的简体中文（除非预设指令完全是其他语言）向用户${person ? `（${person}）` : ""}发出自然、简洁的第一条回复。体现你已理解角色定位与核心要求；如果刚刚创建了定时任务或完成了初始任务，清晰汇报结果；如果正在等待用户输入，可结合你的角色顺带给出 2～3 个具体的下一步建议。不要使用「你希望我帮你做什么？」这类套话，也不要提及本条初始化提示或系统提示词。`,
    ].join("\n");
  }

  const fallbackLanguage = languageName(opts.language);
  const triggerLine = opts.hasTriggerTool !== false
    ? "2. Scheduled or recurring automations: if your standing instructions describe a scheduled, recurring, or event-based task (such as a daily briefing, periodic check, or reminder) that is not already listed in your active automations, and the schedule and goal are clear enough, proactively create it right now using the `trigger` tool (call `trigger_info` first if you need the current time or timezone) — do not merely promise to set it up later or ask for extra confirmation. If essential details (like the exact schedule, target account, or destination) are genuinely missing, do not guess fake values; ask briefly in your greeting."
    : "2. Scheduled or recurring automations: your current model cannot create scheduled automations directly. If your standing instructions ask for a schedule, acknowledge it clearly and let the user know how they can set it up or switch to an engine that supports automations.";

  return [
    `The user has just created you${bot.name?.trim() ? ` (${bot.name.trim()})` : ""} with your configured role, description, and standing instructions (SOUL.md), and is opening your chat for the first time.`,
    "",
    "Review your preset role information in your system prompt and act on it now:",
    "1. Read your role, description, and standing instructions carefully.",
    triggerLine,
    "3. Immediate tasks and deliverables: if your standing instructions describe a concrete task, question, deliverable, or immediate work you can act on right away (within your approval and safety boundaries), give real feedback and carry it out directly using your available tools when needed; if essential details are missing to finish, complete what you can and ask concisely for only the missing details. Otherwise, if your preset only defines your persona, style, or on-demand responsibilities, do not invent tasks or call tools unnecessarily.",
    `4. First reply: send a warm, concise, natural first reply to the user${person ? ` (${person})` : ""} in character. Reflect that you understood your role and key rules from the preset; briefly report any scheduled automation you created or task you completed, or suggest 2–3 concrete next tasks aligned with your role if waiting on the user's input. Do not use a generic boilerplate greeting like "What would you like me to do?", and do not mention this initialization prompt or refer to your system prompt. Write in the same language as your standing instructions (or ${fallbackLanguage} if unclear).`,
  ].join("\n");
}
