// The proactive main agent, wired from ordinary routines: the checks a routine runs before any AI turn, the
// read-and-draft fence its runs work inside, the brief its results become, and the proactive bot's default "Keep an eye
// on my day" routine, created once with no button on a personal install or a personal Cloud that can reach connected
// apps, and never on a team's. The brief is there only while that routine is on.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { NeedsYouItem } from "../../shared/today.ts";
import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import type { Notification } from "../../shared/notification.ts";
import type { RequestAuth } from "../request-auth.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { AppConfig } from "../config.ts";
import type { ConnectedReads, ReadApp, ReadSession } from "./check-types.ts";
import type { DecisionRow } from "../decision-log.ts";
import type { ProviderAdapter } from "../contracts.ts";
import { createReadAndDraft, type ReadAndDraftDeps } from "../read-and-draft.ts";
import type { Routine, RoutineChecks, RoutineManager, RoutineRun } from "../routines.ts";
import type { BotRecord, Store } from "../store.ts";
import { deciderEnabled, type Decider } from "../decider/index.ts";
import type { Extractor } from "../extractor/index.ts";
import { createBrief, type BriefDeps, type MorningDeps } from "./brief.ts";
import { createHelperSuggestion } from "./helper-suggestion.ts";
import { createInboxTriage } from "./inbox-triage.ts";
import { mainChief, proactiveOwner } from "./proactive-owner.ts";
import { createRoutineChecks } from "./routine-checks.ts";

export { WATCH_INSTRUCTIONS, WATCH_NAME } from "./default-watch.ts";
export const WATCH_FILE = "watch.json";
const FENCED_ENGINES = new Set(["claudeAgent"]);
const ACTIVE = new Set(["queued", "running", "waiting"]);
const MAX_HANDED = 50;
const watchSchema = z.object({
  version: z.literal(1),
  routineId: z.string().max(512).optional(),
  createdAt: z.number().finite().nonnegative().optional(),
  handed: z.record(z.string().max(512), z.string().max(512)).optional(),
});
type WatchRecord = Omit<z.infer<typeof watchSchema>, "version">;
const isWatch = (routine: Routine): boolean => routine.target === "bot" && routine.deliver === "brief" && Boolean(routine.checks?.length);

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;

const NO_READ_SESSION: ReadSession = {
  events: async () => [],
  emails: async () => ({ emails: [], more: false }),
  message: async () => null,
  thread: async () => [],
  address: async () => "",
};

const NO_READS: ConnectedReads = {
  connected: async () => null,
  session: () => NO_READ_SESSION,
};

export interface ProactiveDeps {
  store: Store;
  cfg: AppConfig;
  registry: { get(instanceId: string): { driverKind: string; adapter: ProviderAdapter } | null | undefined };
  dataDir: string;
  routines(): RoutineManager | null;
  mainThread: BriefDeps["mainThread"];
  threadBusy: BriefDeps["threadBusy"];
  notify(notification: Notification | null): void;
  engineName(instanceId: string): string;
  needsYou(): NeedsYouItem[];
  hostTimeZone(): string | undefined;
  decide(row: Omit<DecisionRow, "at">): void;
  stale(event: RequestOpened): boolean;
  release(threadId: string): void;
  owned(routine: Routine): void;
  helpers?: { decider: Pick<Decider, "choose">; extractor: Pick<Extractor, "extract"> };
  ideas?: BriefDeps["ideas"];
  look?: ReadAndDraftDeps["look"];
  morning?: MorningDeps;
}

export function createProactive(deps: ProactiveDeps) {
  const { store, cfg } = deps;
  const reads = NO_READS;
  function mayRead(_botId: string, _app: ReadApp): boolean {
    return false;
  }
  const fenced = (botId: string): boolean => {
    const bot = store.bot(botId);
    return Boolean(bot && FENCED_ENGINES.has(deps.registry.get(bot.modelSelection.instanceId)?.driverKind ?? ""));
  };
  const runs = (): RoutineRun[] => [...(deps.routines()?.listRuns() ?? [])].reverse();
  const owner = () => proactiveOwner(store);
  const watching = (): boolean => {
    const bot = owner();
    return Boolean(bot && deps.routines()?.listRoutines().some((routine) => routine.botId === bot.id && routine.deliver === "brief" && routine.enabled));
  };

  const brief = createBrief({
    store, dataDir: deps.dataDir, hosted: false, watching, mainThread: deps.mainThread, threadBusy: deps.threadBusy, runs,
    needsYou: deps.needsYou, engineName: deps.engineName, hostTimeZone: deps.hostTimeZone, language: () => cfg.language,
    notify: (bot, threadId, detail) => deps.notify(briefNotification(bot, threadId, detail)),
    session: () => null,
    address: () => checks.address(),
    failRun: (runId, why) => deps.routines()?.rejectResult(runId, why),
    keep: (key) => checks.commit(key),
    items: (key) => checks.items(key),
    ...(deps.ideas ? { ideas: deps.ideas } : {}),
    ...(deps.morning ? { morning: deps.morning } : {}),
  });
  const inbox = deps.helpers ? createInboxTriage({ ...deps.helpers, config: () => cfg }) : undefined;
  const suggestion = createHelperSuggestion({
    store, dataDir: deps.dataDir, cloud: false, owner, mainThread: deps.mainThread, threadBusy: deps.threadBusy,
    settled: () => deciderEnabled(cfg) || cfg.decider?.enabled === false || cfg.decider?.provider === "off",
  });
  const checks = createRoutineChecks({
    dataDir: deps.dataDir, reads, mayRead, fenced, runs, timeZone: brief.timeZone, dismissedFrom: brief.dismissedFrom,
    report: async (found) => {
      await brief.report(found);
      if (found.gmail) suggestion.consider({ gmailConnected: found.gmail.connected, ...(found.gmail.address ? { inbox: found.gmail.address } : {}) });
    },
    ...(inbox ? { inbox } : {}),
  });
  const routineChecks: RoutineChecks = {
    check: (routine, context) => (routine.deliver === "brief" && routine.botId !== owner()?.id ? Promise.resolve({}) : checks.check(routine, context)),
    release: checks.release,
    settled: (run) => {
      checks.settled(run);
      if (run.deliver === "brief" && run.status === "failed") void brief.refresh();
    },
  };
  const fence = createReadAndDraft({
    runFor: (threadId) => deps.routines()?.runForThread(threadId) ?? null,
    adapter: (instanceId) => deps.registry.get(instanceId)?.adapter,
    stale: deps.stale, decide: deps.decide, release: deps.release,
    mayDraft: checks.mayDraft, drafted: checks.drafted,
    ...(deps.look ? { look: deps.look } : {}),
  });

  const watchFile = join(deps.dataDir, WATCH_FILE);
  let record: WatchRecord | undefined;
  const watchRecord = (): WatchRecord => {
    if (!record) {
      try {
        const parsed = watchSchema.safeParse(JSON.parse(readFileSync(watchFile, "utf8")));
        record = parsed.success ? { ...parsed.data } : {};
      } catch {
        record = {};
      }
    }
    return record;
  };
  const remember = (next: WatchRecord): void => {
    record = next;
    try {
      writeFileAtomic(watchFile, `${JSON.stringify({ version: 1, ...next })}\n`, { mode: 0o600 });
    } catch (error) {
      console.warn(`watch: could not save ${watchFile}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** The watch the main Chief holds becomes the proactive bot's, once: the same routine, so its switch, the instructions
   * the person edited, its checks' cursors and seen ids and its daily cap stay as they are. Never while one of its runs
   * is queued or working. A briefing routine newly on the bot, handed over or arrived with it, is the one: every other is
   * paused, never deleted, and the brief moves to the bot's chat. A restart between the steps finishes them. */
  function handOver(manager: RoutineManager, bot: BotRecord): void {
    const kept = watchRecord();
    const handed = { ...kept.handed };
    const watches = manager.listRoutines().filter(isWatch);
    const chief = mainChief(store);
    const before = chief && chief.id !== bot.id ? watches.filter((routine) => routine.botId === chief.id && handed[routine.id] !== bot.id) : [];
    const runs = before.length ? manager.listRuns() : [];
    if (before.some((routine) => runs.some((run) => run.routineId === routine.id && ACTIVE.has(run.status)))) return;
    const placed = watches.filter((routine) => routine.botId === bot.id && handed[routine.id] !== bot.id).sort((a, b) => a.updatedAt - b.updatedAt);
    for (const routine of before) {
      const moved = manager.update(routine.id, { botId: bot.id });
      if (moved) placed.push(moved);
    }
    const watch = placed.at(-1);
    if (!watch) return;
    for (const other of manager.listRoutines()) if (isWatch(other) && other.id !== watch.id && other.enabled) manager.update(other.id, { enabled: false });
    brief.moveTo(bot.id);
    for (const routine of placed) handed[routine.id] = bot.id;
    remember({ ...kept, handed: Object.fromEntries(Object.entries(handed).slice(-MAX_HANDED)) });
  }

  function ensureWatch(): Routine | null {
    const manager = deps.routines();
    const bot = owner();
    if (!manager || !bot) return null;
    try {
      handOver(manager, bot);
    } catch (error) {
      console.warn(`watch: not handed over yet: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
    return null;
  }

  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    checks: routineChecks, fence, brief,
    briefOn: watching,
    dreamer: (): string | undefined => (watching() ? owner()?.id : undefined),
    suggestionNotNow: (threadId: string, messageId: string, auth: RequestAuth) => {
      const address = checks.address();
      return suggestion.notNow(threadId, messageId, auth, address ? [address] : []);
    },
    ensureWatch,
    runSettled: (run: RoutineRun, turnId: string | undefined): void => void brief.consume(run, turnId).catch((error: unknown) => console.warn("brief: a run's answer was not kept", error)),
    start(): void {
      if (timer) return;
      timer = setInterval(() => {
        brief.tick();
        try { ensureWatch(); } catch (error) { console.warn("watch: not made yet", error); }
      }, 60_000);
      timer.unref?.();
    },
    stop(): void {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

function briefNotification(bot: BotRecord, threadId: string, detail: string): Notification | null {
  if (bot.notifications === false) return null;
  return { kind: "brief", botId: bot.id, botName: bot.name, threadId, title: bot.name, body: detail.slice(0, 200), ...(bot.avatarUrl ? { avatarUrl: bot.avatarUrl } : {}) };
}

export type Proactive = ReturnType<typeof createProactive>;
