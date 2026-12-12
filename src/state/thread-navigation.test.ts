import { describe, expect, it, vi } from "vitest";
import { markedThread, openBotRow, openRoomThread } from "./thread-navigation";

type Task = { threadId: string; activity?: string; unread?: boolean; busy?: boolean; routineRunId?: string; archivedAt?: number; createdAt?: number; updatedAt?: number };
const chief = (tasks: Task[], threadId = "main", mainThreadId = "main") => ({ id: "cos", threadId, mainThreadId, tasks: [{ threadId: "main", createdAt: 1 }, ...tasks] });
const opened = (bot: Parameters<typeof openBotRow>[1], threadsShown: boolean, groups: Parameters<typeof openBotRow>[3] = []) => {
  const dispatch = vi.fn();
  openBotRow(dispatch, bot, threadsShown, groups);
  return dispatch.mock.calls.map(([action]) => action);
};

describe("what a bot's row or tile is marked for", () => {
  it("is what waits on the person first, then an unread reply, then work under way", () => {
    const working = { threadId: "work", busy: true }, unread = { threadId: "reply", unread: true }, waiting = { threadId: "ask", activity: "waiting-on-you" };
    expect(markedThread(chief([working]), false)).toBe("work");
    expect(markedThread(chief([working, unread]), false)).toBe("reply");
    expect(markedThread(chief([working, unread, waiting]), false)).toBe("ask");
  });

  it("is the newest of equals, unless the thread the row calls its own is one of them", () => {
    const older = { threadId: "older", unread: true, updatedAt: 5 }, newer = { threadId: "newer", unread: true, updatedAt: 9 };
    expect(markedThread(chief([older, newer]), false)).toBe("newer");
    expect(markedThread({ ...chief([older, newer]), tasks: [{ threadId: "main", unread: true, createdAt: 1 }, older, newer] }, false)).toBe("main");
  });

  it("is never a routine's run, nor an archived thread unless it waits on the person, as the row's own dot reads them", () => {
    expect(markedThread(chief([{ threadId: "run", busy: true, routineRunId: "r" }]), false)).toBeNull();
    expect(markedThread(chief([{ threadId: "put-away", unread: true, archivedAt: 1 }]), false)).toBeNull();
    expect(markedThread(chief([{ threadId: "put-away", activity: "waiting-on-you", archivedAt: 0 }]), false)).toBe("put-away");
  });

  it("is nothing on a quiet bot", () => {
    expect(markedThread(chief([{ threadId: "quiet" }]), false)).toBeNull();
    expect(markedThread({ id: "x", threadId: "t" } as unknown as ReturnType<typeof chief>, false)).toBeNull();
  });
});

describe("a click on a bot's row or tile", () => {
  const work = { threadId: "work", unread: true };

  it("reopens the conversation the bot was left on, not the first one it ever had", () => {
    expect(opened(chief([{ threadId: "side" }], "side"), false)).toEqual([{ type: "select", id: "cos" }]);
    expect(opened(chief([{ threadId: "side" }], "side"), true)).toEqual([{ type: "select", id: "cos" }]);
  });

  it("lands on the thread the dot is about, by the switch alone so the thread left behind stays unread", () => {
    expect(opened(chief([work]), false)).toEqual([{ type: "switchTask", botId: "cos", threadId: "work" }]);
  });

  it("selects first while threads are shown, as every thread opener does there", () => {
    expect(opened(chief([work]), true)).toEqual([{ type: "select", id: "cos" }, { type: "switchTask", botId: "cos", threadId: "work" }]);
  });

  it("lands on a thread a teammate's work is running in, and stays there when clicked again", () => {
    const running = { threadId: "work", busy: true };
    expect(opened(chief([running]), false)).toEqual([{ type: "switchTask", botId: "cos", threadId: "work" }]);
    expect(opened(chief([running], "work"), false)).toEqual([{ type: "select", id: "cos" }]);
  });

  it("opens the bot as ever when nothing is marked, or when the thread on screen is what is marked", () => {
    expect(opened(chief([{ threadId: "quiet" }]), false)).toEqual([{ type: "select", id: "cos" }]);
    expect(opened({ ...chief([work]), tasks: [{ threadId: "main", unread: true, createdAt: 1 }, { threadId: "work" }] }, false)).toEqual([{ type: "select", id: "cos" }]);
  });

  it("keeps a conversation of its own ahead of the room the bot speaks in", () => {
    const room = {
      id: "room",
      threadId: "room-later",
      busyBotId: "cos",
      tasks: [{ threadId: "room-now", busyBotId: "cos", createdAt: 2 }, { threadId: "room-later", createdAt: 1 }],
    };
    expect(opened(chief([{ threadId: "quiet" }]), false, [room])).toEqual([{ type: "select", id: "cos" }]);
  });

  it("lands on the room thread the bot speaks in only when it has no conversation of its own", () => {
    const room = {
      id: "room",
      threadId: "room-later",
      busyBotId: "cos",
      tasks: [{ threadId: "room-now", busyBotId: "cos", createdAt: 2 }, { threadId: "room-later", createdAt: 1 }],
    };
    expect(opened({ id: "cos", threadId: "main", mainThreadId: "main" }, false, [room])).toEqual([
      { type: "select", id: "room" },
      { type: "switchGroupTask", groupId: "room", threadId: "room-now" },
    ]);
  });

  it("counts no routine run or archived thread as a conversation of its own", () => {
    const room = { id: "room", threadId: "room-now", busyBotId: "cos", tasks: [{ threadId: "room-now", busyBotId: "cos", createdAt: 2 }] };
    expect(opened({ id: "cos", threadId: "main", mainThreadId: "main", tasks: [{ threadId: "run", routineRunId: "r" }, { threadId: "put-away", archivedAt: 1 }] }, false, [room])).toEqual([
      { type: "select", id: "room" },
      { type: "switchGroupTask", groupId: "room", threadId: "room-now" },
    ]);
  });

  it("keeps the bot's own marked thread ahead of a room's work, and stays off a room another bot speaks in", () => {
    const room = {
      id: "room",
      threadId: "room-now",
      busyBotId: "cos",
      tasks: [{ threadId: "room-now", busyBotId: "cos", createdAt: 2 }],
    };
    expect(opened(chief([{ threadId: "reply", unread: true }]), false, [room])).toEqual([{ type: "switchTask", botId: "cos", threadId: "reply" }]);
    expect(opened(chief([{ threadId: "quiet" }]), false, [{ ...room, busyBotId: "other", tasks: [{ threadId: "room-now", busyBotId: "other", createdAt: 2 }] }]))
      .toEqual([{ type: "select", id: "cos" }]);
  });
});

describe("a hand-off's chip for work in a room", () => {
  const room = { id: "room", threadId: "room-now", tasks: [{ threadId: "room-now" }, { threadId: "room-older" }] };
  const clicked = (comm: { groupId: string; threadId?: string }) => {
    const dispatch = vi.fn();
    openRoomThread(dispatch, comm, [room]);
    return dispatch.mock.calls.map(([action]) => action);
  };

  it("lands on the thread it names, not whichever the room is on", () => {
    expect(clicked({ groupId: "room", threadId: "room-older" })).toEqual([{ type: "select", id: "room" }, { type: "switchGroupTask", groupId: "room", threadId: "room-older" }]);
  });

  it("opens the room when it names no thread, or one the room no longer has", () => {
    expect(clicked({ groupId: "room" })).toEqual([{ type: "select", id: "room" }]);
    expect(clicked({ groupId: "room", threadId: "deleted" })).toEqual([{ type: "select", id: "room" }]);
  });
});
