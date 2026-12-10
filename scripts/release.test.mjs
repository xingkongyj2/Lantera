import { describe, expect, it } from "vitest";
import { bumpPatchVersion, parseReleaseArgs, replacePackageVersion } from "./release.mjs";

describe("release helper script", () => {
  it("bumps patch version by +0.0.1", () => {
    expect(bumpPatchVersion("0.0.3")).toBe("0.0.4");
    expect(bumpPatchVersion("0.0.9")).toBe("0.0.10");
    expect(bumpPatchVersion("1.2.99")).toBe("1.2.100");
    expect(() => bumpPatchVersion("0.0.3-beta.1")).toThrow(/Invalid semver/);
  });

  it("replaces only the version value in package.json while preserving formatting", () => {
    const raw = `{\n  "name": "lantera",\n  "version": "0.0.3",\n  "private": true\n}\n`;
    const next = replacePackageVersion(raw, "0.0.4");
    expect(next).toBe(`{\n  "name": "lantera",\n  "version": "0.0.4",\n  "private": true\n}\n`);
  });

  it("parses optional flags", () => {
    expect(parseReleaseArgs([])).toEqual({
      dryRun: false,
      watch: false,
      skipCheck: false,
      version: "",
      notes: "",
    });
    expect(parseReleaseArgs(["--dry-run", "-w", "--skip-check", "-v", "v0.1.0", "-m", "Fix startup"])).toEqual({
      dryRun: true,
      watch: true,
      skipCheck: true,
      version: "0.1.0",
      notes: "Fix startup",
    });
  });
});
