// Covers the gap before a member turn registers its room activity: woken waiters must claim in the same synchronous
// step, so concurrent room threads stay within the bot's parallel thread limit without stepping on each other.

export type RoomMemberReleaseListener = (botId: string) => void;

export class RoomMemberLock {
  private readonly holders = new Map<string, Set<string>>();
  private readonly listeners = new Set<RoomMemberReleaseListener>();

  holder(botId: string): string | undefined {
    const set = this.holders.get(botId);
    return set ? set.values().next().value : undefined;
  }

  threadsOf(botId: string): ReadonlySet<string> {
    return this.holders.get(botId) ?? new Set<string>();
  }

  heldElsewhere(botId: string, threadId: string): boolean {
    const set = this.holders.get(botId);
    if (!set) return false;
    for (const holder of set) {
      if (holder !== threadId) return true;
    }
    return false;
  }

  claim(botId: string, threadId: string, maxConcurrent = 1): boolean {
    const set = this.holders.get(botId);
    if (set?.has(threadId)) return true;
    if ((set?.size ?? 0) >= Math.max(1, maxConcurrent)) return false;
    if (set) set.add(threadId);
    else this.holders.set(botId, new Set([threadId]));
    return true;
  }

  release(botId: string, threadId: string): boolean {
    const set = this.holders.get(botId);
    if (!set?.delete(threadId)) return false;
    if (set.size === 0) this.holders.delete(botId);
    this.notify(botId);
    return true;
  }

  releaseThread(threadId: string): string[] {
    const released: string[] = [];
    for (const [botId, set] of this.holders) {
      if (set.delete(threadId)) {
        if (set.size === 0) this.holders.delete(botId);
        released.push(botId);
      }
    }
    for (const botId of released) this.notify(botId);
    return released;
  }

  onRelease(listener: RoomMemberReleaseListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(botId: string): void {
    // A snapshot: a woken waiter may unsubscribe, or a new one subscribe, during this loop.
    // oxlint-disable-next-line unicorn/no-useless-spread
    for (const listener of [...this.listeners]) {
      try {
        listener(botId);
      } catch {
      }
    }
  }
}
