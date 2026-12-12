import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { diffFolderSnapshot, mergeTurnFiles, snapshotFolder } from "./workspace-diff.ts";

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lantera-workspace-diff-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe("workspace-diff", () => {
  it("returns null when no files changed in the folder", async () => {
    const root = makeTempDir();
    writeFileSync(join(root, "existing.md"), "hello");
    const before = await snapshotFolder(root);
    expect(before).not.toBeNull();
    expect(await diffFolderSnapshot(root, before!)).toBeNull();
  });

  it("detects added, changed, and deleted files including nested non-ASCII paths", async () => {
    const root = makeTempDir();
    writeFileSync(join(root, "keep.txt"), "v1");
    writeFileSync(join(root, "remove.txt"), "bye");
    const before = await snapshotFolder(root);
    expect(before).not.toBeNull();

    mkdirSync(join(root, "模板"), { recursive: true });
    writeFileSync(join(root, "模板", "工作总结模板.md"), "# 总结\n");
    writeFileSync(join(root, "keep.txt"), "v2-updated");
    const later = new Date(Date.now() + 5_000);
    utimesSync(join(root, "keep.txt"), later, later);
    unlinkSync(join(root, "remove.txt"));

    expect(await diffFolderSnapshot(root, before!)).toEqual({
      added: ["模板/工作总结模板.md"],
      changed: ["keep.txt"],
      deleted: ["remove.txt"],
    });
  });

  it("skips skill directories, dependency caches, temp files, and symlinks", async () => {
    const root = makeTempDir();
    const outside = makeTempDir();
    writeFileSync(join(outside, "secret.md"), "outside");
    const before = await snapshotFolder(root);
    expect(before).not.toBeNull();

    mkdirSync(join(root, ".claude", "skills", "demo"), { recursive: true });
    writeFileSync(join(root, ".claude", "skills", "demo", "SKILL.md"), "skill");
    mkdirSync(join(root, "node_modules", "pkg"), { recursive: true });
    writeFileSync(join(root, "node_modules", "pkg", "index.js"), "module");
    writeFileSync(join(root, "scratch.tmp"), "tmp");
    writeFileSync(join(root, ".DS_Store"), "mac");
    symlinkSync(join(outside, "secret.md"), join(root, "linked.md"));

    expect(await diffFolderSnapshot(root, before!)).toBeNull();
  });

  it("merges exported file paths and deduplicates files inside baseCwd", () => {
    const root = makeTempDir();
    const inside = join(root, "模板", "工作总结模板.md");
    const other = join(root, "report.xlsx");
    const outside = join(tmpdir(), "outside-export.csv");

    expect(mergeTurnFiles(null, new Set([inside]))).toEqual({
      added: [inside],
      changed: [],
      deleted: [],
    });

    expect(
      mergeTurnFiles(
        { added: ["模板/工作总结模板.md"], changed: [], deleted: [] },
        new Set([inside, other, outside]),
        root,
      ),
    ).toEqual({
      added: ["模板/工作总结模板.md", "report.xlsx", outside],
      changed: [],
      deleted: [],
    });
  });
});
