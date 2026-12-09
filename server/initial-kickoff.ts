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

/** First-turn instructions for a newly created bot with preset role information. */
export function initialKickoffPrompt(bot: PresetRoleShape, opts: InitialKickoffPromptOptions = {}): string {
  const person = greetingName(opts.person);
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
