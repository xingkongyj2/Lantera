import type { NotifyKind } from "../shared/notification.ts";

export const ASK_NOTIFICATIONS: ReadonlySet<NotifyKind> = new Set([
  "approval", "question", "sign-in", "secret", "routine-failed", "routine-deferred", "turn-failed", "incident",
]);

export interface AskViewer {
  person: string | null;
  admin: boolean;
}

export function createAskRouting() {
  return {
    team: false as const,
    askedPerson: (_botId: string | undefined, _threadId: string): string | null => null,
    asks: (_viewer: AskViewer, _botId: string | undefined, _threadId: string): boolean => true,
    notificationReaches: (_viewer: AskViewer, _notification: { kind?: unknown; botId?: unknown; threadId?: unknown; forPerson?: unknown }): boolean => true,
  };
}

export type AskRouting = ReturnType<typeof createAskRouting>;
