import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

let home: string | undefined;

async function freshStore() {
  home = mkdtempSync(join(tmpdir(), "omb-archived-unread-"));
  vi.resetModules();
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  const { Store } = await import("./store.ts");
  return { store: new Store(() => ({ instanceId: "claude", model: "m" })) };
}

afterEach(async () => {
  if (!home) return;
  const { closeMessageDb } = await import("./message-db.ts");
  closeMessageDb();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
  home = undefined;
});

describe("archived threads and bot.unread", () => {
  it("excludes archived threads from bot.unread across patches and reloads, and restores it when unarchived", async () => {
    const { store } = await freshStore();
    const bot = store.createBot();
    const open = bot.threadId;
    const hidden = store.createTask(bot.id, "Hidden unread", false)!;

    store.patchTask(bot.id, hidden.threadId, { unread: true });
    expect(store.bot(bot.id)!.unread).toBe(true);

    store.patchTask(bot.id, hidden.threadId, { archivedAt: 1_000 });
    expect(store.bot(bot.id)!.unread).toBe(false);
    expect(store.taskByThread(bot.id, hidden.threadId)!.unread).toBe(true);

    const { Store } = await import("./store.ts");
    const reloaded = new Store(() => ({ instanceId: "claude", model: "m" }));
    expect(reloaded.bot(bot.id)!.unread).toBe(false);

    reloaded.patchTask(bot.id, hidden.threadId, { archivedAt: undefined });
    expect(reloaded.bot(bot.id)!.unread).toBe(true);
    expect(reloaded.bot(bot.id)!.threadId).toBe(open);
  });
});
