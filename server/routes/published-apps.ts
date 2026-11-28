import { z } from "zod";
import { isNetlifySiteUrl, type PublishedAppsList } from "../../shared/published-apps.ts";
import type { PublishedApps } from "../host/published-apps.ts";
import { checkFraming, type Framing } from "../web-panel-framing.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface PublishedAppsRouteDeps {
  apps: PublishedApps;
  framing?: (url: string, origin: string) => Promise<Framing>;
}

const deleteBody = z.object({ id: z.string().min(1).max(300) }).strict();

export function createPublishedAppsRoutes(deps: PublishedAppsRouteDeps): RouteHandler {
  const framing = deps.framing ?? checkFraming;
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    if (path === "/api/published-apps" && method === "GET") {
      const [apps, included] = await Promise.all([deps.apps.list(), deps.apps.allowance()]);
      return json(res, 200, { apps, ...(included ? { included } : {}) } satisfies PublishedAppsList);
    }
    if (path === "/api/published-apps/framing" && method === "GET") {
      const page = url.searchParams.get("url"), origin = url.searchParams.get("origin");
      if (!page || !origin) return json(res, 400, { error: "url and origin are required." });
      if (!isNetlifySiteUrl(page) && !await deps.apps.lists(page)) return json(res, 404, { error: "No such published app." });
      return json(res, 200, { framing: await framing(page, origin) });
    }
    if (path === "/api/published-apps/delete" && method === "POST") {
      const body = deleteBody.safeParse(await readBody(req, 4_096));
      if (!body.success) return json(res, 400, { error: "Delete takes id, the published app to delete." });
      const answer = await deps.apps.remove(auth, body.data.id);
      return json(res, answer.status, answer.body);
    }
    return PASS;
  };
}
