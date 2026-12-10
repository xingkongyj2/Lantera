import { describe, expect, it } from "vitest";
import { busyPlaceOf, roomQueueLabel, roomSpeakerIds, roomThreadAttention, roomThreadOfSpeaker, roomThreadQueue, roomThreadSpeakerId, roomThreadWorking, roomThreadsWorkingElsewhere } from "./room-threads";
import type { Group } from "@/state/store";

type Room = Pick<Group, "threadId" | "working" | "busyBotId" | "tasks">;

describe("room thread state", () => {
  // The open thread idles while two others run: the room flag counts every thread, busyBotId only the open one's.
  const room: Room = {
    threadId: "open",
    working: true,
    busyBotId: null,
    tasks: [
      { threadId: "open", title: "Open", createdAt: 1, working: false, busyBotId: null },
      { threadId: "goal", title: "Goal", createdAt: 2, working: true, busyBotId: null },
      { threadId: "draft", title: "Draft", createdAt: 3, working: true, busyBotId: "pixel" },
    ],
  };

  it("reads each thread's own work and speaker, not the room's", () => {
    expect(roomThreadWorking(room, "open")).toBe(false);
    expect(roomThreadWorking(room, "goal")).toBe(true);
    expect(roomThreadWorking(room, "draft")).toBe(true);
    expect(roomThreadSpeakerId(room, "open")).toBeNull();
    expect(roomThreadSpeakerId(room, "draft")).toBe("pixel");
    expect(roomThreadsWorkingElsewhere(room)).toBe(2);
  });

  it("lists every member speaking anywhere in the room once, the open thread's first", () => {
    expect(roomSpeakerIds(room)).toEqual(["pixel"]);
    expect(roomSpeakerIds({
      ...room,
      busyBotId: "scout",
      tasks: [
        { threadId: "open", title: "Open", createdAt: 1, working: true, busyBotId: "scout" },
        { threadId: "draft", title: "Draft", createdAt: 3, working: true, busyBotId: "pixel" },
      ],
    })).toEqual(["scout", "pixel"]);
  });

  it("falls back to the room's own fields for a server that ran one thread at a time", () => {
    const legacy: Room = {
      threadId: "open",
      working: true,
      busyBotId: "scout",
      tasks: [
        { threadId: "open", title: "Open", createdAt: 1 },
        { threadId: "other", title: "Other", createdAt: 2 },
      ],
    };
    expect(roomThreadWorking(legacy, "open")).toBe(true);
    expect(roomThreadWorking(legacy, "other")).toBe(false);
    expect(roomThreadSpeakerId(legacy, "open")).toBe("scout");
    expect(roomThreadSpeakerId(legacy, "other")).toBeNull();
    expect(roomThreadsWorkingElsewhere(legacy)).toBe(0);
    expect(roomThreadWorking({ threadId: "dm", working: true }, "dm")).toBe(true);
  });

  it("does not inherit room-level unread onto an empty new thread when other threads track unread", () => {
    const roomWithUnreadSibling = {
      threadId: "fresh",
      unread: true,
      working: false,
      busyBotId: null,
      tasks: [
        { threadId: "fresh", title: "New task", createdAt: 2 },
        { threadId: "other", title: "Other", createdAt: 1, unread: true },
      ],
    };
    expect(roomThreadAttention(roomWithUnreadSibling, roomWithUnreadSibling.tasks[0]!, []).unread).toBe(false);
    expect(roomThreadAttention(roomWithUnreadSibling, roomWithUnreadSibling.tasks[1]!, []).unread).toBe(true);
  });
});

describe("room queue labels", () => {
  const queue = [
    { botId: "scout", threadId: "open", state: "running" as const, position: 1, of: 3 },
    { botId: "pixel", threadId: "open", state: "queued" as const, position: 2, of: 3, waitingForBotId: "scout" },
    { botId: "ada", threadId: "other", state: "queued" as const, position: 2, of: 2 },
  ];

  it("lists only the open thread's waiting members and says on whom they wait", () => {
    const waiting = roomThreadQueue({ queue }, "open");
    expect(waiting.map((entry) => entry.botId)).toEqual(["pixel"]);
    expect(roomQueueLabel(waiting[0]!, (id) => (id === "scout" ? "Scout" : undefined))).toBe("Queued · waiting for Scout (2 of 3)");
    expect(roomQueueLabel(roomThreadQueue({ queue }, "other")[0]!, () => undefined)).toBe("Queued (2 of 2)");
    expect(roomThreadQueue({}, "open")).toEqual([]);
  });

  it("says where a waiting member is busy, by a name this viewer can see, and that it starts when that finishes", () => {
    const placeOf = busyPlaceOf([{ id: "room-1", name: "Group 1" }], [{ id: "coder", tasks: [{ threadId: "own", title: "Fix login", createdAt: 1 }] }]);
    const inRoom = { botId: "coder", threadId: "open", state: "queued" as const, position: 1, of: 2, busyIn: { groupId: "room-1", threadId: "g1" } };
    expect(roomQueueLabel(inRoom, () => "Scout", placeOf)).toBe("Busy in Group 1 · queued (1 of 2), starts when it finishes");
    expect(roomQueueLabel({ ...inRoom, busyIn: { threadId: "own" } }, () => "Scout", placeOf)).toBe("Busy in Fix login · queued (1 of 2), starts when it finishes");
    // A room or thread this viewer can't see is not named.
    expect(roomQueueLabel({ ...inRoom, busyIn: { groupId: "private-room", threadId: "p" } }, () => "Scout", placeOf))
      .toBe("Busy in another conversation · queued (1 of 2), starts when it finishes");
    expect(roomQueueLabel(inRoom, () => "Scout")).toBe("Busy in another conversation · queued (1 of 2), starts when it finishes");
  });

  it("keeps who a busy-elsewhere member also waits for in this room", () => {
    const placeOf = busyPlaceOf([{ id: "room-1", name: "Group 1" }], []);
    const entry = { botId: "coder", threadId: "open", state: "queued" as const, position: 2, of: 2, waitingForBotId: "scout", busyIn: { groupId: "room-1", threadId: "g1" } };
    expect(roomQueueLabel(entry, () => "Scout", placeOf)).toBe("Busy in Group 1 · queued after Scout (2 of 2), starts when both finish");
    expect(roomQueueLabel(entry, () => "Scout")).toBe("Busy in another conversation · queued after Scout (2 of 2), starts when both finish");
    // A waited-for member this viewer can't name still keeps the wait in this room.
    expect(roomQueueLabel(entry, () => undefined, placeOf)).toBe("Busy in Group 1 · queued after a teammate (2 of 2), starts when both finish");
    expect(roomQueueLabel(entry, () => undefined)).toBe("Busy in another conversation · queued after a teammate (2 of 2), starts when both finish");
  });
});

describe("the room thread a bot speaks in", () => {
  const rooms = (speaker: string) => [
    {
      id: "salon",
      threadId: "salon-open",
      working: true,
      busyBotId: speaker,
      tasks: [
        { threadId: "salon-open", title: "Open", createdAt: 1, busyBotId: "other" },
        { threadId: "salon-work", title: "Work", createdAt: 3, busyBotId: speaker },
      ],
    },
    {
      id: "atelier",
      threadId: "atelier-open",
      working: true,
      busyBotId: speaker,
      tasks: [{ threadId: "atelier-open", title: "Open", createdAt: 5 }],
    },
  ];

  it("is the newest thread reporting the bot, then the room's own thread for a server that reports none", () => {
    expect(roomThreadOfSpeaker(rooms("coder"), "coder")?.threadId).toBe("salon-work");
    expect(roomThreadOfSpeaker([{ id: "legacy", threadId: "legacy-open", busyBotId: "coder" }], "coder")).toEqual({ groupId: "legacy", threadId: "legacy-open" });
  });

  it("is nothing for a bot no room has speaking", () => {
    expect(roomThreadOfSpeaker(rooms("coder"), "painter")).toBeNull();
    expect(roomThreadOfSpeaker([], "coder")).toBeNull();
  });

  it("ignores an archived thread even while it still names the bot", () => {
    const archived = [{ id: "salon", threadId: "salon-open", tasks: [{ threadId: "salon-work", title: "Old", createdAt: 9, busyBotId: "coder", archivedAt: 10 }] }];
    expect(roomThreadOfSpeaker(archived, "coder")).toBeNull();
  });
});
