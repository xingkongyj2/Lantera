import { describe, expect, it, vi } from "vitest";
import { EngineInstallJobs } from "./engine-install-jobs.ts";
import type { EngineInstallJob } from "../shared/engine-install-progress.ts";

describe("EngineInstallJobs", () => {
  it("tracks monotonic progress independently of callers, throttles same-phase updates, and clears on completion", async () => {
    let clock = 1_000;
    const frames: Array<Record<string, unknown>> = [];
    const settled: Array<{ id: string; op: string; outcome: string }> = [];
    const jobs = new EngineInstallJobs({
      now: () => clock,
      broadcast: (payload) => { frames.push(payload); },
      onSettled: (id, op, outcome) => { settled.push({ id, op, outcome }); },
    });

    let finish!: () => void;
    let reportFn!: Parameters<Parameters<EngineInstallJobs["start"]>[2]>[0];
    const first = jobs.start("qwen", "install", (report) => {
      reportFn = report;
      return new Promise<string>((resolve) => { finish = () => resolve("ok"); });
    });

    expect(first.started).toBe(true);
    expect(first.job).toMatchObject({ instanceId: "qwen", operation: "install", phase: "queued", percent: 0 });
    expect(jobs.isRunning("qwen")).toBe(true);

    // Concurrent start joins the same in-flight run without creating a duplicate job.
    const second = jobs.start("qwen", "install", async () => "duplicate");
    expect(second.started).toBe(false);
    expect(second.promise).toBe(first.promise);

    await Promise.resolve();

    // Phase change broadcasts immediately.
    clock += 50;
    reportFn({ phase: "downloading", percent: 20 });
    expect(jobs.get("qwen")).toMatchObject({ phase: "downloading", percent: 20 });

    // Rapid same-phase update within throttle window updates stored job without spamming broadcast.
    const countAfterPhase = frames.length;
    clock += 50;
    reportFn({ phase: "downloading", percent: 35 });
    expect(jobs.get("qwen")?.percent).toBe(35);
    expect(frames.length).toBe(countAfterPhase);

    // Percent never regresses backwards.
    clock += 300;
    reportFn({ phase: "downloading", percent: 15 });
    expect(jobs.get("qwen")?.percent).toBe(35);

    // Update past throttle interval broadcasts.
    clock += 300;
    reportFn({ phase: "downloading", percent: 62 });
    expect(frames.length).toBe(countAfterPhase + 1);
    expect((frames.at(-1) as { job: EngineInstallJob }).job.percent).toBe(62);

    clock += 100;
    finish();
    await expect(first.promise).resolves.toBe("ok");

    expect(jobs.get("qwen")).toBeUndefined();
    expect(jobs.all()).toEqual({});
    expect(jobs.isRunning("qwen")).toBe(false);
    expect(settled).toEqual([{ id: "qwen", op: "install", outcome: "succeeded" }]);
    expect(frames.at(-2)).toMatchObject({ kind: "engine.install", instanceId: "qwen", job: { percent: 100 } });
    expect(frames.at(-1)).toEqual({ kind: "engine.install", instanceId: "qwen", job: null });
  });

  it("persists a failed job until dismissed or retried, and handles uninstall jobs", async () => {
    const frames: Array<Record<string, unknown>> = [];
    const onSettled = vi.fn();
    const jobs = new EngineInstallJobs({ broadcast: (payload) => frames.push(payload), onSettled });

    const failed = jobs.start("codex", "install", async (report) => {
      report({ phase: "downloading", percent: 40 });
      throw new Error("network unreachable");
    });
    await expect(failed.promise).rejects.toThrow("network unreachable");

    expect(jobs.isRunning("codex")).toBe(false);
    expect(jobs.get("codex")).toMatchObject({
      instanceId: "codex",
      operation: "install",
      phase: "failed",
      error: "network unreachable",
    });

    expect(jobs.clearError("codex")).toBe(true);
    expect(jobs.get("codex")).toBeUndefined();
    expect(frames.at(-1)).toEqual({ kind: "engine.install", instanceId: "codex", job: null });

    const uninstall = jobs.start("codex", "uninstall", async (report) => {
      report({ phase: "uninstalling", percent: 60 });
    });
    expect(uninstall.job.operation).toBe("uninstall");
    expect(uninstall.job.phase).toBe("uninstalling");
    await uninstall.promise;
    expect(jobs.get("codex")).toBeUndefined();
    expect(onSettled).toHaveBeenCalledWith("codex", "uninstall", "succeeded");
  });
});
