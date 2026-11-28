// The owner's paired phones as bot tools, wired once by server/index.ts: the registry and the jobs a phone polls, which
// sends came from a phone, whose turn may reach the phones, what a turn mounts and is told, and the /api/phones routes.
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import type { PhoneBot, PhonePlace } from "../phones/access.ts";
import { createPhoneHost } from "../phones/host.ts";
import { PhoneJobs } from "../phones/jobs.ts";
import { desktopPhonesOffered } from "../phones/owner.ts";
import { PhoneRegistry } from "../phones/registry.ts";
import { createPhoneSends } from "../phones/sends.ts";
import type { LoopbackTrust, RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";
import { createPhoneRoutes, PHONE_ACCESS_CHANGED, phoneKey } from "../routes/phones.ts";
import type { SessionRegistry } from "../sessions.ts";
import type { BotRecord, Store } from "../store.ts";
import type { PromptPart } from "../system-prompt.ts";

type Turn = { botId: string; threadId: string; generation: string };

const DESKTOP_OWNER = "owner";

export type TurnOwnerRefusal = "shared" | "service" | "memory-changed" | "memory-changed-here";

export interface PhonesDeps {
  dataDir: string;
  loopbackTrust: LoopbackTrust;
  store: Pick<Store, "appendMessage" | "bot" | "groupByThread" | "messagesFor">;
  sessions: Pick<SessionRegistry, "list" | "isLive" | "onSessionRevoked">;
  ownerOrAdmin(auth: RequestAuth): boolean;
  request(threadId: string): { messageId?: string; automation?: unknown; origin?: { kind: string } } | undefined;
  nudge(frame: { kind: "device.job"; phone: string; id: string }): void;
  mint(botId: string, turn: { threadId: string; generation: string }): string;
  harnessUrl: string;
  active(turn: Turn): boolean;
}

export type Phones = ReturnType<typeof createPhones>;

export function createPhones(deps: PhonesDeps) {
  const { store } = deps;
  const registry = new PhoneRegistry(join(deps.dataDir, "phones.json"));
  const sends = createPhoneSends();
  const jobs = new PhoneJobs((phone, id) => deps.nudge({ kind: "device.job", phone, id }));
  const unsubscribe = deps.sessions.onSessionRevoked((id) => {
    const key = `session:${id}`;
    try { registry.remove(key); } catch {}
    jobs.drop(key, PHONE_ACCESS_CHANGED);
  });
  const desktopPhones = () => desktopPhonesOffered({ sharedMembership: false, loopbackTrust: deps.loopbackTrust });
  const owner = () => (desktopPhones() ? DESKTOP_OWNER : null);

  function ownerOf(auth: RequestAuth): string | null {
    return desktopPhones() && deps.ownerOrAdmin(auth) ? DESKTOP_OWNER : null;
  }

  function turnOwner(turn: Turn): string | null {
    return turnOwnerRefusal(turn) === null ? DESKTOP_OWNER : null;
  }

  function turnOwnerRefusal(_turn: Turn): TurnOwnerRefusal | null {
    if (!desktopPhones()) return "service";
    return null;
  }

  const fromPhone = (auth: RequestAuth): boolean => {
    const key = phoneKey(auth);
    return key !== null && registry.get(key) !== undefined;
  };

  const host = createPhoneHost({
    registry, jobs, dataDir: deps.dataDir, bot: (id) => store.bot(id), turnOwner,
    inRoom: (threadId) => Boolean(store.groupByThread(threadId)),
    appendMessage: (threadId, message) => { store.appendMessage(threadId, message as Parameters<typeof store.appendMessage>[1]); },
    active: deps.active,
  });

  return {
    routineAuthors: null,
    fromPhone,
    noteSend: (sendId: string) => sends.note(sendId),
    sendIdFor(auth: RequestAuth): string {
      const sendId = randomUUID().replaceAll("-", "");
      if (fromPhone(auth)) sends.note(sendId);
      return sendId;
    },
    turnOwner,
    turnOwnerRefusal,
    place(threadId: string, personAsked: boolean): PhonePlace {
      const request = deps.request(threadId);
      const line = request?.messageId ? store.messagesFor(threadId).find((message) => message.id === request.messageId) : undefined;
      if (sends.has(line?.sendId)) return "phone";
      return personAsked && !request?.automation && request?.origin?.kind === "user" ? "computer" : "unattended";
    },
    integration(bot: BotRecord, turn: { threadId: string; generation: string }) {
      return host.integration(bot, turnOwner({ botId: bot.id, ...turn }), () => deps.mint(bot.id, turn), deps.harnessUrl);
    },
    promptParts(bot: PhoneBot, input: { mounted: boolean; offered: boolean; turn: Turn; place: PhonePlace }): PromptPart[] {
      if (input.mounted) return host.parts(bot, turnOwner(input.turn), input.place);
      return [{ id: "device", label: "Phone", text: input.offered ? host.withheld(bot, owner()) : "" }];
    },
    previewParts(bot: PhoneBot, offered: boolean): PromptPart[] {
      const phoneOwner = owner();
      return offered && host.mounts(bot, phoneOwner) ? host.parts(bot, phoneOwner, "computer") : [];
    },
    handle: host.handle,
    toolListing: host.toolListing,
    routes: createPhoneRoutes({ registry, jobs, owner: ownerOf, isAdmin: deps.ownerOrAdmin, live: (auth) => auth.kind !== "session" || deps.sessions.isLive(auth.session.id) }),
    paired: (): number => registry.list(null, () => false).length,
    adoptRoutines() {},
    routineEdited(_auth: RequestAuth, _routine: Routine, _ownersAgain: boolean) {},
    close: () => { unsubscribe(); jobs.close(); },
  };
}
