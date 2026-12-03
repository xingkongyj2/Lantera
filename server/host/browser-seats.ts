// Each conversation gets its own isolated tabs within the bot's shared browser session (cookies/sign-ins stay shared),
// so different conversations never wait on each other; overlapping generations of the same conversation still serialize.
import { settledWithin } from "../auto-vm-claims.ts";
import type { ComputerHolder } from "../computer-wait.ts";
import { serverLine } from "../server-lines.ts";
import type { TurnOwner, TurnResources } from "../turn-resources.ts";

/** Longer than a model usually thinks between two browser calls. A holder quiet for this long, while another turn
 * waits for the same browser seat, gives it up; its next call is refused once, so nothing lands on a changed page. */
export const BROWSER_IDLE_HANDOVER_MS = 60_000;
const POLL_MS = 250;

export const browserResource = (session: string, threadId?: string | null) =>
  threadId ? `browser:${session}:thread:${threadId}` : `browser:${session}`;

export const browserSessionPrefix = (session: string) => `browser:${session}:thread:`;

export function isBrowserSessionHeld(
  resources: Pick<TurnResources, "free"> & Partial<Pick<TurnResources, "hasPrefix">>,
  session: string,
): boolean {
  return !resources.free(browserResource(session)) || (resources.hasPrefix?.(browserSessionPrefix(session)) ?? false);
}

export function browserSessionHolders(
  resources: Pick<TurnResources, "holder"> & Partial<Pick<TurnResources, "holdersWithPrefix">>,
  session: string,
): TurnOwner[] {
  const exact = resources.holder(browserResource(session));
  const scoped = resources.holdersWithPrefix?.(browserSessionPrefix(session)) ?? [];
  return exact ? [exact, ...scoped] : scoped;
}

export const browserBusyText = (waitMs: number) =>
  "Another conversation of this bot is using this browser. This call was NOT performed. This turn gets the browser as soon as it is free: "
  + `to keep waiting, make a browser call again (each waits up to ${Math.round(waitMs / 1000)} seconds). Do not end your turn over this, and carry on with anything that does not need the browser.`;
export const BROWSER_WAITED =
  "This browser is free now, but this call had to wait for it, so it was NOT performed. Call again: the next call goes through at once. "
  + "Another conversation had the browser, so look at the page before you act on it.";
export const BROWSER_HANDED_OVER =
  "Another conversation used this browser while this turn was not using it, so this call was NOT performed and the page may have changed. "
  + "Open the page you need again, take a fresh snapshot, then continue.";

export interface BrowserSeatDeps {
  resources: Pick<TurnResources, "blocker" | "owns" | "releaseOne" | "startWaiting" | "stopWaiting">;
  claim(owner: TurnOwner, resource: string): boolean;
  active(owner: TurnOwner): boolean;
  /** A bot call, or a person's hands, in this browser right now. */
  working(session: string): boolean;
  holderOf(owner: TurnOwner): { holder?: ComputerHolder; threadRef?: { botId: string; threadId: string; title: string } };
  row(threadId: string, name: string, threadRef?: { botId: string; threadId: string; title: string }): void;
  language(threadId: string): string | undefined;
  /** Why the watchdog does not read a long wait as a stall. */
  waitStarted(threadId: string, resource: string, position: number, holder?: ComputerHolder): void;
  waitEnded(threadId: string, resource: string, outcome: "acquired" | "stopped", waitedMs: number, holder?: ComputerHolder): void;
  callWaitMs: number;
  actWithinMs: number;
  idleHandoverMs?: number;
  pollMs?: number;
  now?: () => number;
}

export function createBrowserSeats(deps: BrowserSeatDeps) {
  const now = deps.now ?? Date.now, idleMs = deps.idleHandoverMs ?? BROWSER_IDLE_HANDOVER_MS, pollMs = deps.pollMs ?? POLL_MS;
  const waits = new Map<string, Promise<void>>();
  const lastUse = new Map<string, { generation: string; at: number }>();
  const handedOver = new Map<string, TurnOwner>();

  const handOverIfQuiet = (resource: string, session: string, waiter: TurnOwner) => {
    const holder = deps.resources.blocker(resource, waiter);
    if (!holder) return;
    const seen = lastUse.get(resource);
    if (seen?.generation !== holder.generation) { lastUse.set(resource, { generation: holder.generation, at: now() }); return; }
    if (now() - seen.at < idleMs || deps.working(session)) return;
    deps.resources.releaseOne(resource, holder);
    for (const [generation, owner] of handedOver) if (!deps.active(owner)) handedOver.delete(generation);
    handedOver.set(holder.generation, holder);
  };

  const wait = (owner: TurnOwner, resource: string, session: string): Promise<void> => {
    const running = waits.get(owner.generation);
    if (running) return running;
    const work = (async () => {
      const position = deps.resources.startWaiting(resource, owner);
      const blocker = deps.resources.blocker(resource, owner);
      const { holder, threadRef } = blocker ? deps.holderOf(blocker) : { holder: undefined, threadRef: undefined };
      const language = deps.language(owner.threadId);
      deps.row(owner.threadId, holder?.task
        ? serverLine(language, "server.browser.waitingTask", { name: holder.name, task: holder.task })
        : serverLine(language, "server.browser.waiting"), threadRef);
      deps.waitStarted(owner.threadId, resource, position, holder);
      const since = now();
      let acquired = false;
      try {
        while (deps.active(owner)) {
          handOverIfQuiet(resource, session, owner);
          if (deps.claim(owner, resource)) { acquired = true; break; }
          await new Promise<void>((resolve) => { setTimeout(resolve, pollMs).unref?.(); });
        }
      } finally {
        deps.resources.stopWaiting(resource, owner);
        waits.delete(owner.generation);
        deps.row(owner.threadId, serverLine(language, acquired ? "server.browser.free" : "server.browser.stoppedWaiting"));
        deps.waitEnded(owner.threadId, resource, acquired ? "acquired" : "stopped", now() - since, holder);
      }
    })();
    waits.set(owner.generation, work);
    return work;
  };

  return {
    /** Null when this call may go ahead; otherwise what the engine reads instead of the call's result. */
    async take(owner: TurnOwner, session: string, signal?: AbortSignal): Promise<string | null> {
      const resource = browserResource(session, owner.threadId), askedAt = now();
      if (!deps.claim(owner, resource)) {
        await settledWithin(wait(owner, resource, session), deps.callWaitMs, signal);
        if (!deps.resources.owns(resource, owner)) return browserBusyText(deps.callWaitMs);
      }
      lastUse.set(resource, { generation: owner.generation, at: now() });
      if (handedOver.delete(owner.generation)) return BROWSER_HANDED_OVER;
      return now() - askedAt > deps.actWithinMs ? BROWSER_WAITED : null;
    },
    /** The call just answered: the quiet time a holder is allowed starts now. */
    used(owner: TurnOwner, session: string): void {
      lastUse.set(browserResource(session, owner.threadId), { generation: owner.generation, at: now() });
    },
  };
}
