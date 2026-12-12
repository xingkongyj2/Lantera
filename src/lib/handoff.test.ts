import { describe, expect, it } from "vitest";

import type { SignInRequestCardData } from "../../shared/wire";
import { handoffEnd, handoffResourceThread, handoffSummary, newestWaitingHandoff, PILL_ACTION, viewerPillState } from "./handoff";

const card = (fields: Partial<SignInRequestCardData> = {}): SignInRequestCardData =>
  ({ url: "", site: "", place: "browser", instruction: "Solve the check.", need: "captcha", ...fields });

describe("the viewer's one pill", () => {
  it("watches until the person is in control", () => {
    expect(viewerPillState({ inControl: false, requestPending: false })).toBe("watching");
    expect(viewerPillState({ inControl: false, requestPending: true })).toBe("watching");
    expect(PILL_ACTION.watching).toBe("take");
  });

  it("offers Stop for control the person took, and I'm done while a request waits", () => {
    expect(viewerPillState({ inControl: true, requestPending: false })).toBe("control");
    expect(PILL_ACTION.control).toBe("stop");
    expect(viewerPillState({ inControl: true, requestPending: true })).toBe("control-request");
    expect(PILL_ACTION["control-request"]).toBe("done");
  });
});

describe("how a handoff ended", () => {
  it.each([
    [{}, null],
    [{ done: true }, "done"],
    [{ cancelled: true }, "skipped"],
    [{ expired: true }, "expired"],
    [{ answeredInChat: true }, "chat"],
    [{ stopped: true }, "stopped"],
    [{ superseded: true }, "replaced"],
  ] as const)("%o is %s", (fields, end) => {
    expect(handoffEnd(card(fields))).toBe(end);
  });

  it("folds to the outcome and the step", () => {
    expect(handoffSummary("done", "Sign in to GitHub.")).toBe("Done · Sign in to GitHub.");
    expect(handoffSummary("expired", "Sign in to GitHub.")).toBe("Expired · Sign in to GitHub.");
  });
});

describe("where a room card's browser lives", () => {
  const tasks = (...rows: Array<{ threadId: string; archivedAt?: number; openedBy?: { roomLane?: boolean; threadId?: string } }>) => ({ tasks: rows });
  const lane = (threadId: string, room: string, archivedAt?: number) => ({ threadId, archivedAt, openedBy: { roomLane: true as const, threadId: room } });

  it("is the conversation the card names, while the bot still has it", () => {
    expect(handoffResourceThread(tasks(lane("lane-1", "room")), "room", card({ resourceThread: "lane-1" }))).toBe("lane-1");
    expect(handoffResourceThread(tasks({ threadId: "lane-2" }), "room", card({ resourceThread: "lane-2" }))).toBe("lane-2");
  });

  it("falls back to the lane the bot opened from this room when the card names none, or one it lost", () => {
    expect(handoffResourceThread(tasks(lane("lane-1", "room")), "room", card())).toBe("lane-1");
    expect(handoffResourceThread(tasks(lane("lane-1", "room")), "room", card({ resourceThread: "deleted" }))).toBe("lane-1");
  });

  it("is nothing for another room, an archived lane, or a bot this viewer does not have", () => {
    expect(handoffResourceThread(tasks(lane("lane-1", "other-room")), "room", card())).toBeUndefined();
    expect(handoffResourceThread(tasks(lane("lane-1", "room", 5)), "room", card())).toBeUndefined();
    expect(handoffResourceThread(undefined, "room", card({ resourceThread: "lane-1" }))).toBeUndefined();
  });
});

describe("which open request shows the live picture", () => {
  it("is the newest handoff still waiting", () => {
    const rows = [
      { id: "a", kind: "signin", signIn: card() },
      { id: "b", kind: "signin", signIn: card() },
      { id: "c", kind: "signin", signIn: card({ done: true }) },
      { id: "d", kind: "signin", signIn: { url: "https://x.example", site: "x.example", place: "browser" as const } },
      { id: "e", kind: "text" },
    ];
    expect(newestWaitingHandoff(rows)).toBe("b");
    expect(newestWaitingHandoff(rows.slice(0, 1))).toBe("a");
    expect(newestWaitingHandoff([{ id: "s", kind: "signin", signIn: card({ stopped: true }) }])).toBeNull();
  });
});
