import { describe, expect, it } from "vitest";
import { computeRimFrame } from "./ParticleWave";

function sampleNear(samples: Array<{ along: number; depth: number }>, target: number): number {
  let closest = samples[0]!;
  for (const sample of samples) {
    if (Math.abs(sample.along - target) < Math.abs(closest.along - target)) closest = sample;
  }
  return closest.depth;
}

describe("computeRimFrame", () => {
  it("fades each of the four corners completely to zero at times and brings them back smoothly", () => {
    const width = 1280;
    const height = 800;
    const seed = 4231.7;
    const cornerCleared = [false, false, false, false];
    const cornerActive = [false, false, false, false];
    let framesWithClearedCorner = 0;
    let totalFrames = 0;

    for (let t = 0; t < 40; t += 0.25) {
      totalFrames++;
      const frame = computeRimFrame(width, height, t, seed);
      let anyCleared = false;

      for (let corner = 0; corner < 4; corner++) {
        const presence = frame.cornerPresence[corner]!;
        const startSide = frame.sides[corner]!;
        const prevSideIndex = (corner + 3) % 4;
        const prevSide = frame.sides[prevSideIndex]!;
        const prevLength = prevSideIndex % 2 === 0 ? width : height;
        const startDepth = sampleNear(startSide, 0);
        const endDepth = sampleNear(prevSide, prevLength);

        if (presence === 0) {
          cornerCleared[corner] = true;
          anyCleared = true;
          expect(startDepth).toBe(0);
          expect(endDepth).toBe(0);
        }
        if (presence > 0.35 && startDepth > 0 && endDepth > 0) {
          cornerActive[corner] = true;
        }
      }

      if (anyCleared) framesWithClearedCorner++;
    }

    expect(cornerCleared).toEqual([true, true, true, true]);
    expect(cornerActive).toEqual([true, true, true, true]);
    expect(framesWithClearedCorner / totalFrames).toBeGreaterThan(0.7);
  });
});
