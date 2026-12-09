import type { BotCreateResponse, WireBot } from "../../shared/wire.ts";
import { freshLook } from "../bot-look.ts";
import { validateBotCwd } from "../bot-cwd.ts";
import { parseBotProfilePatch } from "../bot-profile.ts";
import type { AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { MAX_MCP_SERVERS, mcpServerNameError } from "../mcp-registry.ts";
import { journalMemoryWrite } from "../memory-journal.ts";
import { resolveBotCreationDefaults } from "../new-bot-defaults.ts";
import { PRESET_UNAVAILABLE_MESSAGE, applyPresetToBot, presetOffered, type OrgInstallStatus, type PresetStore } from "../presets.ts";
import { adminOnlyBotSetting, type RequestAuth } from "../request-auth.ts";
import type { RoutineManager } from "../routines.ts";
import { installOrgSkill, installSkill, parseSkillMd, setSkillEnabled } from "../skills.ts";
import type { BotRecord, Store } from "../store.ts";
import { writeMemoryFile, writeMemoryTopic } from "../workspace.ts";
import { refusalBody, userError } from "../user-errors.ts";
import type { ServerErrorBody } from "../../shared/server-text.ts";
import { botLimitRefusal } from "../bot-limit.ts";
import { PASS, type RouteHandler } from "./table.ts";

export type ModelSelectionCheck = { ok: true; selection: ModelSelection } | ({ ok: false; status: number } & ServerErrorBody);

export type InitialGreetingMode = "static" | "defer" | "auto";

export interface InitialGreetingOutcome {
  started: boolean;
  fallback?: boolean;
  reason?: string;
}

export interface BotCreateRouteDeps {
  store: Store;
  cfg: AppConfig;
  presetStore: Pick<PresetStore, "resolve">;
  orgInstallStatuses(): ReadonlyMap<string, OrgInstallStatus>;
  hostedWorkspace: boolean;
  hostedFullAccessRefusal: string;
  desktopManaged: boolean;
  newBotComputer?(selection: ModelSelection): "local" | undefined;
  maxWorkspaceBots: number;
  routines(): RoutineManager | null;
  storedAvatarExists(avatarUrl: string): boolean;
  defaultSelection(): Promise<ModelSelection>;
  checkedModelSelection(raw: unknown, current?: { selection: ModelSelection; busy: boolean }, requireAvailableModel?: boolean): ModelSelectionCheck;
  wireBot(bot: BotRecord): WireBot;
  personaliseSetupCard?(bot: BotRecord): void;
  startInitialGreeting?(bot: BotRecord, auth: RequestAuth, language?: string): Promise<InitialGreetingOutcome>;
  chiefChanged?(changed: readonly BotRecord[]): void;
}

const OWN_ID = /^[\w-]{8,128}$/;

export function keptBotIds(body: Record<string, unknown>, store: Pick<Store, "bot" | "botByThread" | "groupByThread"> & { bots: ReadonlyArray<Pick<BotRecord, "id">> }): { id?: string; threadId?: string } | { error: string } {
  const { id, threadId } = body;
  if (id === undefined && threadId === undefined) return {};
  if (typeof id !== "string" || !OWN_ID.test(id) || (threadId !== undefined && (typeof threadId !== "string" || !OWN_ID.test(threadId)))) {
    return { error: "id and threadId must be ids of letters, digits, - and _ (8 to 128)" };
  }
  if (store.bot(id) || store.botByThread(id) || store.groupByThread(id)) return { error: "a bot with this id already exists here" };
  const folded = id.toLowerCase();
  if (store.bots.some(bot => bot.id.toLowerCase() === folded)) return { error: "a bot with this id already exists here" };
  if (threadId !== undefined && (threadId === id || store.bot(threadId) || store.botByThread(threadId) || store.groupByThread(threadId))) {
    return { error: "this conversation id is already used here" };
  }
  return { id, ...(threadId === undefined ? {} : { threadId }) };
}

function askedSettings(body: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, threadId: _threadId, useDefaults: _useDefaults, initialGreeting: _initialGreeting, language: _language, settings, ...asked } = body;
  return { ...(settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {}), ...asked };
}

export function createBotCreateRoutes(deps: BotCreateRouteDeps): RouteHandler {
  const {
    store, cfg, presetStore, orgInstallStatuses,
    hostedWorkspace: HOSTED_WORKSPACE, hostedFullAccessRefusal: HOSTED_FULL_ACCESS_REFUSAL, desktopManaged: DESKTOP_MANAGED,
    maxWorkspaceBots: MAX_WORKSPACE_BOTS,
    storedAvatarExists, defaultSelection, checkedModelSelection, wireBot,
  } = deps;
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const routines = deps.routines();
    if (method === "POST" && path === "/api/bots") {
      let body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json(res, 400, { error: "bot must be a JSON object" });
      }
      if (req.headers["x-lantera-companion"] === "1") {
        const field = adminOnlyBotSetting(askedSettings(body));
        if (field) {
          return json(res, 403, { error: `forbidden: a paired device may say who a new bot is and how it looks, not "${field}"; set that on the host computer` });
        }
      }
      if (auth.kind === "session" && !auth.scopes.includes("admin")) {
        return json(res, 403, { error: "forbidden: this session lacks the admin scope" });
      }
      const kept = keptBotIds(body, store);
      if ("error" in kept) return json(res, kept.error.includes("already") ? 409 : 400, { error: kept.error });
      const { id: _id, threadId: _threadId, ...rest } = body;
      body = rest;
      const initialGreeting = body.initialGreeting;
      if (initialGreeting !== undefined && initialGreeting !== "static" && initialGreeting !== "defer" && initialGreeting !== "auto") {
        return json(res, 400, { error: 'initialGreeting must be "static", "defer", or "auto"' });
      }
      const deferSeed = initialGreeting === "defer" || initialGreeting === "auto";
      const template = resolveBotCreationDefaults(cfg.newBotDefaults, body);
      const settings = template.profile;
      if (body.preset !== undefined && (typeof body.preset !== "string" || !/^[\w-]{1,64}$/.test(body.preset))) {
        return json(res, 400, { error: "preset must be a preset id from New bot" });
      }
      const resolvedPreset = typeof body.preset === "string" ? presetStore.resolve(body.preset) : null;
      const preset = resolvedPreset && presetOffered(resolvedPreset.row, orgInstallStatuses()) ? resolvedPreset : null;
      if (body.preset !== undefined && !preset) return json(res, 404, { error: PRESET_UNAVAILABLE_MESSAGE });
      body = { ...body, ...settings, name: settings.name };
      if (settings.approvalMode === "custom") {
        return json(res, 403, { error: "Custom approval requires the desktop permission flow. Use the bot creation dialog or choose another level for API creation." });
      }
      if (settings.approvalMode === "full" && HOSTED_WORKSPACE) return json(res, 403, { error: HOSTED_FULL_ACCESS_REFUSAL });
      if (settings.computer === "local" && settings.approvalMode === "auto" && body.acknowledgeLocalAuto !== true) {
        return json(res, 400, { error: "Auto mode on this computer requires confirming the warning first (acknowledgeLocalAuto)" });
      }
      if (settings.avatarUrl && !storedAvatarExists(settings.avatarUrl)) {
        return json(res, 400, { error: "avatarUrl must reference an existing stored image" });
      }
      if (settings.browserProfile && settings.browserProfile !== "guest" && !(cfg.browserProfiles ?? []).some(profile => profile.id === settings.browserProfile)) {
        return json(res, 400, { error: "browserProfile must name an existing browser profile" });
      }
      if (settings.mcpServers?.some(name => mcpServerNameError(name) !== null) || (settings.mcpServers?.length ?? 0) > MAX_MCP_SERVERS) {
        return json(res, 400, { error: "Invalid MCP server selection" });
      }
      if (settings.managedSections?.length) {
        if (!settings.chiefOfStaff || settings.managedSections.some(name => name !== "" && !store.sections.includes(name))) {
          return json(res, 400, userError("serverError.department.chiefOnlyExtra"));
        }
        if (body.acknowledgePeerScope !== true) return json(res, 400, userError("serverError.department.confirmExtra"));
        if (auth.kind === "loopback" && !DESKTOP_MANAGED && store.bots.some(bot => bot.busy)) {
          return json(res, 409, { error: "Stop running bots before granting access to another department" });
        }
      }
      const checkedCwd = validateBotCwd(settings.cwd ?? null);
      if (!checkedCwd.ok) return json(res, 400, { error: checkedCwd.error });
      if (body.requireAvailableModel !== undefined && typeof body.requireAvailableModel !== "boolean") {
        return json(res, 400, { error: "requireAvailableModel must be true or false" });
      }
      if (body.requireAvailableModel === true && body.modelSelection === undefined) {
        return json(res, 400, { error: "requireAvailableModel requires modelSelection" });
      }
      const profileInput = Object.fromEntries(
        ["name", "title", "description"]
          .filter((key) => body[key] !== undefined)
          .map((key) => [key, body[key]]),
      );
      const profile = parseBotProfilePatch(profileInput, true);
      if (!profile.ok) return json(res, 400, { error: profile.error });
      let section: string | undefined;
      if (body.section !== undefined && body.section !== null) {
        if (typeof body.section !== "string") return json(res, 400, { error: "section must be a string" });
        section = body.section.trim() || undefined;
        if (section && section.length > 60) {
          return json(res, 400, { error: "section must be at most 60 characters" });
        }
      }
      let selection: ModelSelection;
      if (body.modelSelection === undefined) {
        selection = await defaultSelection();
      } else {
        const checked = checkedModelSelection(body.modelSelection, undefined, body.requireAvailableModel === true);
        if (!checked.ok) return json(res, checked.status, refusalBody(checked));
        selection = checked.selection;
      }
      if (store.bots.length >= MAX_WORKSPACE_BOTS) {
        return json(res, 409, { error: botLimitRefusal(MAX_WORKSPACE_BOTS) });
      }
      if (kept.id && "error" in keptBotIds(kept, store)) return json(res, 409, { error: "a bot with this id already exists here" });
      const look = kept.id || settings.color || settings.mascotBody ? undefined : freshLook(store.bots);
      const bot = store.createBot({ ...profile.patch, soul: settings.soul, section, modelSelection: selection,
        toolScope: settings.toolScope ?? undefined, color: settings.color ?? look?.color, mascotBody: settings.mascotBody ?? look?.mascotBody }, { ...(kept.id ? { ...kept, seedMessages: false } : deferSeed ? { seedMessages: false } : {}), settle: (made) => {
        const { chiefOfStaff: _chief, managedSections: _managed, toolScope: _toolScope, ...ordinary } = settings;
        store.patchBot(made.id, {
          ...ordinary, name: made.name, section, modelSelection: made.modelSelection,
          mascotExpression: ordinary.mascotExpression ?? undefined,
          avatarUrl: ordinary.avatarUrl || undefined,
          computer: ordinary.computer ?? (ordinary.computer === undefined && ordinary.approvalMode !== "auto" ? deps.newBotComputer?.(selection) : undefined), cwd: checkedCwd.cwd ?? undefined,
          mcpServers: ordinary.mcpServers ?? undefined,
          browserProfile: ordinary.browserProfile || undefined,
          autoApprove: ordinary.approvalMode === "auto",
        } as Partial<BotRecord>);
      } });
      const createdRoutines: Array<{ id: string; enabled: boolean }> = [];
      try {
        const presetSkills = new Set(preset?.preset.skills ?? []);
        const presetNotes = new Set(Object.keys(preset?.preset.seed?.memory ?? {}));
        for (const [file, text] of Object.entries(template.memory)) {
          if (presetNotes.has(file)) continue;
          journalMemoryWrite(bot.id, file, text, { actor: "person", via: "api" });
        }
        if (preset) {
          applyPresetToBot(bot.id, preset, {
            store,
            skills: { install: installSkill, setEnabled: setSkillEnabled, installOrg: installOrgSkill },
            memory: { writeIndex: writeMemoryFile, writeTopic: writeMemoryTopic },
          });
        }
        for (const skill of template.skills) {
          if (presetSkills.has(skill.name)) continue;
          const parsed = parseSkillMd(skill.text);
          if ("error" in parsed || parsed.name !== skill.name) throw Object.assign(new Error("Skill name does not match its contents"), { status: 400 });
          const installed = installSkill(bot.id, skill.source, [{ path: "SKILL.md", content: skill.text }]);
          if ("error" in installed) throw Object.assign(new Error(installed.error), { status: 422 });
          if (skill.enabled) {
            const enabled = setSkillEnabled(bot.id, skill.name, true);
            if ("error" in enabled) throw Object.assign(new Error(enabled.error), { status: 422 });
          }
        }
        for (const routine of template.routines) {
          const created = routines!.create({ ...routine, botId: bot.id, enabled: false });
          createdRoutines.push({ id: created.id, enabled: routine.enabled !== false });
        }
      } catch (error) {
        for (const routine of createdRoutines) routines!.remove(routine.id);
        store.deleteBot(bot.id);
        throw error;
      }
      const warnings: string[] = [];
      if (settings.chiefOfStaff) {
        try {
          store.patchBot(bot.id, { managedSections: settings.managedSections ?? [] });
          deps.chiefChanged?.(store.setChiefOfStaff(bot.id) ?? []);
        } catch {
          warnings.push("Bot created; review its Chief of Staff setting before delegating work.");
        }
      }
      for (const routine of createdRoutines) if (routine.enabled) {
        try { routines!.update(routine.id, { enabled: true }); }
        catch { warnings.push(`Bot created; routine ${routine.id} could not be activated.`); }
      }
      const requestedLanguage = typeof body.language === "string" && body.language.trim() ? body.language.trim() : undefined;
      if (initialGreeting === "auto" && deps.startInitialGreeting) {
        await deps.startInitialGreeting(bot, auth, requestedLanguage);
      } else if (initialGreeting !== "defer") {
        deps.personaliseSetupCard?.(bot);
      }
      const latest = store.bot(bot.id) ?? bot;
      return json(res, 201, {
        ...(warnings.length ? { warnings } : {}),
        bot: {
          ...wireBot(latest),
          messages: store.messagesFor(latest.threadId),
          activeLeafId: store.activeLeaf(latest.threadId),
        },
      } satisfies BotCreateResponse<ReturnType<typeof store.messagesFor>[number]>);
    }
    const greetMatch = method === "POST" ? path.match(/^\/api\/bots\/([\w-]+)\/greet$/) : null;
    if (greetMatch) {
      if (auth.kind === "session" && !auth.scopes.includes("admin")) {
        return json(res, 403, { error: "forbidden: this session lacks the admin scope" });
      }
      const bot = store.bot(greetMatch[1]!);
      if (!bot) return json(res, 404, { error: "no such bot" });
      let requestedLanguage: string | undefined;
      try {
        const greetBody = await readBody(req);
        if (greetBody && typeof greetBody === "object" && !Array.isArray(greetBody) && typeof greetBody.language === "string" && greetBody.language.trim()) {
          requestedLanguage = greetBody.language.trim();
        }
      } catch {
        // An empty body is valid for /greet.
      }
      const outcome = deps.startInitialGreeting
        ? await deps.startInitialGreeting(bot, auth, requestedLanguage)
        : { started: false };
      const latest = store.bot(bot.id) ?? bot;
      return json(res, outcome.started ? 202 : 200, {
        ...outcome,
        bot: {
          ...wireBot(latest),
          messages: store.messagesFor(latest.threadId),
          activeLeafId: store.activeLeaf(latest.threadId),
        },
      });
    }
    return PASS;
  };
}
