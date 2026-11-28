import { describe, expect, it } from "vitest";

import { isTuanziBody, TUANZI_BODY_IDS } from "../shared/tuanzi-bodies.ts";
import { freshLook, STARTER_COLORS } from "./bot-look.ts";

describe("a new bot's first look", () => {
  it("picks a random 小团子 character rather than a fixed shape, never using metal starter colors", () => {
    expect(STARTER_COLORS).not.toContain("silver");
    expect(STARTER_COLORS).not.toContain("chrome");
    const first = freshLook([], () => 0);
    const mid = freshLook([], () => 0.5);
    const last = freshLook([], () => 0.999);
    for (const look of [first, mid, last]) {
      expect(isTuanziBody(look.mascotBody)).toBe(true);
      expect(TUANZI_BODY_IDS).toContain(look.mascotBody);
    }
    expect(first.mascotBody).not.toBe(mid.mascotBody);
    expect(mid.mascotBody).not.toBe(last.mascotBody);
  });

  it("prefers a 小团子 character no bot here wears yet", () => {
    const worn = [
      { color: "green" as const, mascotBody: TUANZI_BODY_IDS[0] },
      { color: "blue" as const, mascotBody: TUANZI_BODY_IDS[1] },
    ];
    for (const roll of [0, 0.3, 0.6, 0.999]) {
      const picked = freshLook(worn, () => roll);
      expect([TUANZI_BODY_IDS[0], TUANZI_BODY_IDS[1]]).not.toContain(picked.mascotBody);
    }
  });
});
