import type { BotLibrary } from "../../shared/bot-library.ts";
import { collectBotLibrary, type BotLibraryRows } from "../bot-library.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface BotLibraryRouteDeps {
  bot(id: string): { id: string; threadId: string; tasks?: ReadonlyArray<{ threadId: string }> } | null | undefined;
  rows?: BotLibraryRows;
}

const LIBRARY = /^\/api\/bots\/([\w-]+)\/library$/;

export function createBotLibraryRoutes(deps: BotLibraryRouteDeps): RouteHandler {
  return async ({ res, path, method, json }) => {
    const match = method === "GET" ? LIBRARY.exec(path) : null;
    if (!match) return PASS;
    const bot = deps.bot(match[1]!);
    if (!bot) return json(res, 404, { error: "no such bot" });
    const threadIds = [...new Set([bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)])];
    return json(res, 200, collectBotLibrary({ botId: bot.id, threadIds, ...(deps.rows ? { rows: deps.rows } : {}) }) satisfies BotLibrary);
  };
}
