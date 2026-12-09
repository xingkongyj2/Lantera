import type { BotAvatarCrop } from "../../shared/bot-avatar";
import type { BotBodyId } from "../../shared/bot-body";
import { botAvatarUrlFromStoredPath } from "../../shared/bot-avatar";
import type { NewBotDefaults } from "../../shared/new-bot-defaults";
import type { MausColor } from "../../shared/wire";
import { api, type Action, type Bot, type ModelSelection } from "@/state/store";
import { BotCreationDraft } from "./bot-creation-draft";
import { imageAttachmentFromFile } from "./composer-attachments";
import { createConfiguredBot } from "./create-configured-bot";
import { activeLocale, t } from "./i18n";

export interface BotDefaultsAnswer { defaults: NewBotDefaults; modelSelection: ModelSelection; suggestedName: string }

export interface NewBotProfileInput {
  name: string;
  title: string;
  soul: string;
  color?: MausColor;
  mascotBody?: BotBodyId | null;
  avatarFile?: File | null;
  avatarCrop?: BotAvatarCrop;
  avatarZoom?: number;
  avatarFocusX?: number;
  avatarFocusY?: number;
  rolePreset?: string;
}

export interface NewBotCreateRequest {
  action: Extract<Action, { type: "newBot" }>;
  bots: readonly Bot[];
  dispatch: (action: Action) => void;
  showThreads: boolean;
  request: typeof api;
}

/** The saved New bot defaults, with the workspace's default AI when they name none; `named` also gives the bot a name. */
export function startingTemplate(answer: BotDefaultsAnswer, named: boolean): NewBotDefaults {
  const template = structuredClone(answer.defaults);
  const selection = template.profile.modelSelection;
  if (!selection || (selection.instanceId === "" && selection.model === "")) template.profile.modelSelection = answer.modelSelection;
  if (named) template.profile.name = template.profile.name?.trim() || answer.suggestedName;
  return template;
}

/** `name`, or the first "name 2", "name 3"… that no bot here has. */
export function freeName(name: string, bots: ReadonlyArray<Pick<Bot, "name">>): string {
  const taken = new Set(bots.map((bot) => bot.name.trim().toLowerCase()));
  if (!taken.has(name.trim().toLowerCase())) return name;
  for (let next = 2; ; next++) if (!taken.has(`${name} ${next}`.toLowerCase())) return `${name} ${next}`;
}

export function announceNewBot(dispatch: (action: Action) => void, bot: Bot, warnings: readonly string[],
  { preserveSelection = false }: { preserveSelection?: boolean; showThreads?: boolean; source?: string; role?: string; paused?: boolean }) {
  dispatch({ type: "botAdded", bot, preserveSelection });
  if (warnings.length) dispatch({ type: "error", message: warnings.join("\n") });
}

let nameAsker: (() => Promise<string | null>) | null = null;
export function setNewBotNameAsker(ask: (() => Promise<string | null>) | null): void { nameAsker = ask; }

let botCreator: ((req: NewBotCreateRequest) => Promise<void>) | null = null;
export function setNewBotCreator(opener: ((req: NewBotCreateRequest) => Promise<void>) | null): void { botCreator = opener; }

export async function createNewBotFromProfile(
  input: NewBotProfileInput,
  { action, dispatch, showThreads, request = api, defaults }: Omit<NewBotCreateRequest, "bots" | "request"> & {
    request?: typeof api;
    defaults?: BotDefaultsAnswer;
  },
): Promise<Bot> {
  const name = input.name.trim();
  if (!name) throw new Error(t("newBot.nameRequired"));
  const title = input.title.trim();
  const soul = input.soul.trim();
  const crop: BotAvatarCrop = input.avatarCrop ?? "mascot";
  const usesPhoto = crop !== "mascot" && Boolean(input.avatarFile);

  let made: { bot: Bot; warnings: string[]; startsOnAsk: boolean; paused?: true };
  if (typeof window !== "undefined" && window.ogb?.remoteClient?.active) {
    let avatarUrl: string | undefined;
    if (usesPhoto && input.avatarFile) {
      const uploaded = await imageAttachmentFromFile(input.avatarFile);
      const stored = uploaded && botAvatarUrlFromStoredPath(uploaded.path);
      if (!stored) throw new Error(t("newBot.avatar.storeFailed"));
      avatarUrl = stored;
    }
    const { bot } = await request<{ bot: Bot }>("/api/bots", {
      method: "POST",
      body: JSON.stringify({
        name,
        ...(title ? { title } : {}),
        ...(action.section === undefined ? {} : { section: action.section }),
        ...(soul || title ? { initialGreeting: "auto", language: activeLocale() } : {}),
        settings: {
          ...(soul ? { soul } : {}),
          ...(input.color ? { color: input.color } : {}),
          ...(input.mascotBody ? { mascotBody: input.mascotBody } : {}),
          avatarCrop: usesPhoto ? crop : "mascot",
          ...(avatarUrl ? { avatarUrl, avatarZoom: input.avatarZoom, avatarFocusX: input.avatarFocusX, avatarFocusY: input.avatarFocusY } : {}),
        },
      }),
    });
    made = { bot, warnings: [], startsOnAsk: false };
  } else {
    const answer = defaults ?? await request<BotDefaultsAnswer>("/api/bot-defaults");
    const template = startingTemplate(answer, false);
    template.profile.name = name;
    template.profile.title = title;
    template.profile.soul = soul;
    if (action.section !== undefined) template.profile.section = action.section;
    if (input.color) template.profile.color = input.color;
    if (input.mascotBody) template.profile.mascotBody = input.mascotBody;
    if (!usesPhoto) {
      template.profile.avatarUrl = null;
      template.profile.avatarCrop = "mascot";
    }
    const draft = new BotCreationDraft(template, () => {}, request);
    if (usesPhoto && input.avatarFile) {
      const previewUrl = await draft.uploadAvatar(input.avatarFile);
      draft.patch({
        avatarUrl: previewUrl,
        avatarCrop: crop,
        avatarZoom: input.avatarZoom,
        avatarFocusX: input.avatarFocusX,
        avatarFocusY: input.avatarFocusY,
      });
    }
    const startsOnAsk = draft.bot.approvalMode === "auto" && draft.bot.computer === "local";
    if (startsOnAsk) draft.patch({ approvalMode: "ask" });
    try {
      made = { ...await createConfiguredBot(draft, request), startsOnAsk };
    } finally {
      draft.dispose();
    }
  }

  announceNewBot(dispatch, made.bot, made.warnings, {
    preserveSelection: action.preserveSelection,
    showThreads,
    source: input.rolePreset ? "template" : "blank",
    role: input.rolePreset,
    paused: made.paused,
  });
  if (made.startsOnAsk) {
    dispatch({ type: "notice", notice: { kind: "note", botName: null, text: t("newBot.startsOnAsk", { name: made.bot.name }) } });
  }
  action.onCreated?.(made.bot);
  return made.bot;
}

async function createNewBot(section: string | undefined, bots: readonly Bot[], request: typeof api, name?: string) {
  if (typeof window !== "undefined" && window.ogb?.remoteClient?.active) {
    const { bot } = await request<{ bot: Bot }>("/api/bots", { method: "POST", body: JSON.stringify({ ...(section === undefined ? {} : { section }), ...(name ? { name } : {}) }) });
    return { bot, warnings: [] as string[], startsOnAsk: false };
  }
  const template = startingTemplate(await request<BotDefaultsAnswer>("/api/bot-defaults"), true);
  template.profile.name = name ?? freeName(template.profile.name!, bots);
  if (section !== undefined) template.profile.section = section;
  const draft = new BotCreationDraft(template, () => {}, request);
  const startsOnAsk = draft.bot.approvalMode === "auto" && draft.bot.computer === "local";
  if (startsOnAsk) draft.patch({ approvalMode: "ask" });
  try {
    return { ...await createConfiguredBot(draft, request), startsOnAsk };
  } finally {
    draft.dispose();
  }
}

export async function makeNewBot(action: Extract<Action, { type: "newBot" }>, bots: readonly Bot[], dispatch: (action: Action) => void,
  showThreads: boolean, request: typeof api = api): Promise<void> {
  void nameAsker;
  if (botCreator) {
    await botCreator({ action, bots, dispatch, showThreads, request });
    return;
  }
  let made: Awaited<ReturnType<typeof createNewBot>>;
  try {
    made = await createNewBot(action.section, bots, request);
  } catch (cause) {
    const message = t("newBot.failed", { error: cause instanceof Error ? cause.message : String(cause) });
    if (action.onError) action.onError(message);
    else dispatch({ type: "error", message });
    return;
  }
  announceNewBot(dispatch, made.bot, made.warnings, { preserveSelection: action.preserveSelection, showThreads, source: "blank" });
  if (made.startsOnAsk) dispatch({ type: "notice", notice: { kind: "note", botName: null, text: t("newBot.startsOnAsk", { name: made.bot.name }) } });
  action.onCreated?.(made.bot);
}
