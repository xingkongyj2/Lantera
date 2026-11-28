// Templates' wiring: the share host, its HTTP routes and the share tool's internal route, from index.ts's records.
import { userInfo } from "node:os";

import { botAvatarUrlFromStoredPath } from "../../shared/bot-avatar.ts";
import type { TemplateCard } from "../../shared/share-card.ts";
import type { WireBot, WireGroup } from "../../shared/wire.ts";
import { readAttachment } from "../attachments.ts";
import type { AppConfig } from "../config.ts";
import type { PackageImportDeps } from "../package-import.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";
import { createShareRoutes, createShareToolRoute } from "../routes/share.ts";
import { createShareHost, type ShareHostDeps } from "../share.ts";
import { createCommunityPublisher } from "../share-publish.ts";
import type { BotRecord, GroupRecord } from "../store.ts";

export interface ShareWiringDeps extends Pick<ShareHostDeps, "dataDir" | "groups" | "brief" | "botFolder" | "collectTeamSkills" | "skillFiles"> {
  bots(): readonly BotRecord[];
  routines(): readonly Routine[];
  localFolders: boolean;
  cfg(): AppConfig;
  patchMessage(threadId: string, messageId: string, patch: { text: string; template: TemplateCard }): void;
  importDeps(): Promise<PackageImportDeps>;
  publicBot(bot: BotRecord): WireBot;
  publicGroup(group: GroupRecord): WireGroup;
  broadcast(payload: Record<string, unknown>): void;
  personOf(auth: RequestAuth): string | null;
  who(auth: RequestAuth): string | undefined;
}

/** A bot's own picture as a data: URL; none for a mascot. */
function botPicture(bot: BotRecord): string | undefined {
  if (!bot.avatarUrl || bot.avatarCrop === "mascot") return undefined;
  const name = bot.avatarUrl.split("/").pop() ?? "";
  if (botAvatarUrlFromStoredPath(name) !== bot.avatarUrl) return undefined;
  const stored = readAttachment(name);
  return stored ? `data:${stored.mime};base64,${stored.bytes.toString("base64")}` : undefined;
}

/** This computer's user name; none where the system has no entry for the process's user. */
function systemUserName(): string | undefined {
  try {
    return userInfo().username;
  } catch {
    return undefined;
  }
}

export function createShareWiring(deps: ShareWiringDeps) {
  const profileName = () => deps.cfg().profile?.name?.trim() || undefined;
  const host = createShareHost({
    dataDir: deps.dataDir, bots: deps.bots, groups: deps.groups, routines: deps.routines, brief: deps.brief, botFolder: deps.botFolder,
    collectTeamSkills: deps.collectTeamSkills, skillFiles: deps.skillFiles, picture: botPicture,
    publisher: createCommunityPublisher(),
    personNames: () => [systemUserName(), profileName()], suggestedCredit: profileName,
    patch: (threadId, messageId, text, template) => deps.patchMessage(threadId, messageId, { text, template }),
  });
  const view = { publicBot: deps.publicBot, publicGroup: deps.publicGroup, broadcast: deps.broadcast };
  const routes = createShareRoutes({
    host, localFolders: deps.localFolders, ...view, personOf: deps.personOf, who: deps.who,
    bots: () => deps.bots(),
    routines: () => deps.routines(),
    importDeps: () => deps.importDeps(),
  });
  const tool = createShareToolRoute({ host, localFolders: deps.localFolders, ...view, bots: deps.bots, routines: deps.routines, importDeps: () => deps.importDeps() });
  return { host, routes, tool };
}
