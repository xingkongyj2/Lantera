import type { ServerResponse } from "node:http";
import { z } from "zod";
import { DATA_RESET_CONFIRMATION } from "../data-reset.ts";
import { clearSessionCookie, fromPairedDevice, ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

const resetBodySchema = z.object({ confirmation: z.literal(DATA_RESET_CONFIRMATION) });

export interface DataResetRouteDeps {
  sessionCookie: string;
  isBusy(): boolean;
  prepareReset(): Promise<void> | void;
  triggerRestart(): void;
}

function scheduleAfterResponse(res: ServerResponse, run: () => void): void {
  let fired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const armTimer = (delayMs: number) => {
    if (timer || fired) return;
    timer = setTimeout(fire, delayMs);
    timer.unref?.();
  };
  const fire = () => {
    if (fired) return;
    fired = true;
    if (timer) clearTimeout(timer);
    run();
  };
  res.once("close", fire);
  res.once("finish", () => armTimer(30));
  armTimer(250);
}

export function createDataResetRoutes(deps: DataResetRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (method !== "POST" || path !== "/api/data/reset") return PASS;
    if (!ownerOrAdmin(auth)) {
      return json(res, 403, { error: "Only the server owner or an admin can clear workspace data." });
    }
    if (fromPairedDevice(req, auth)) {
      return json(res, 403, { error: "Clear all data from your computer instead." });
    }
    try {
      const body = await readBody(req);
      resetBodySchema.parse(body);
    } catch (error) {
      return json(res, 400, {
        error: error instanceof z.ZodError ? "Invalid reset confirmation." : "Invalid request body.",
      });
    }
    if (deps.isBusy()) {
      return json(res, 409, { error: "Another backup or reset operation is already in progress." });
    }
    try {
      await deps.prepareReset();
    } catch (error) {
      const status = (error as { status?: number })?.status ?? 500;
      return json(res, status, { error: error instanceof Error ? error.message : String(error) });
    }
    res.setHeader("cache-control", "no-store");
    res.setHeader("connection", "close");
    res.setHeader("set-cookie", clearSessionCookie(deps.sessionCookie));
    scheduleAfterResponse(res, () => deps.triggerRestart());
    json(res, 200, { ok: true, restarting: true });
  };
}
