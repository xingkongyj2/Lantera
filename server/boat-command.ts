// Longer or background commands are started detached under /tmp/.lantera-bg/<pid> and polled via `executeE2bShell`.
import { setTimeout as delay } from "node:timers/promises";

import { executeE2bShell } from "./e2b-desktop.ts";
import { assertBoatNotDeleting, boatConnection, probeBoat } from "./boat.ts";
import { boatHealth } from "./boat-health.ts";
import type { AppConfig } from "./config.ts";

export const COMMAND_WALL = {
  syncSafeMs: 25_000,
  tailBytes: 262_144,
  runningTailBytes: 12_000,
  pollMs: [150, 300, 600, 1_200, 2_000],
  readTimeoutMs: 15_000,
  leftRunningMax: 5,
  leftRunningMs: 2 * 60 * 60_000,
} as const;

export interface CommandOutcome {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut?: true;
  processId?: number;
  unanswered?: true;
  busy?: true;
  providerLimit?: true;
  outputCut?: true;
  lost?: true;
}

export interface DetachedStatusSnapshot {
  known: boolean;
  running: boolean;
  status: "running" | "exited" | "lost";
  exitCode: number | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
}

export const COMMAND_LOST = "The cloud computer restarted or lost track of this command, so its exit code is unknown. Look at the files it writes to see how far it got.";

const shellQuote = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;

const started = new Map<string, Map<number, number>>();
const MAX_TRACKED_PER_COMPUTER = 20;
const leftRunning = new Map<string, Map<number, number>>();

export function trackProcess(boxId: string, processId: number): void {
  const mine = started.get(boxId) ?? new Map<number, number>();
  mine.set(processId, Date.now());
  while (mine.size > MAX_TRACKED_PER_COMPUTER) mine.delete(mine.keys().next().value!);
  started.set(boxId, mine);
}

export function untrackProcess(boxId: string, processId: number): void {
  const mine = started.get(boxId);
  mine?.delete(processId);
  if (mine?.size === 0) started.delete(boxId);
  forgetLeftRunning(boxId, processId);
}

function forgetLeftRunning(boxId: string, processId: number): void {
  const left = leftRunning.get(boxId);
  left?.delete(processId);
  if (left?.size === 0) leftRunning.delete(boxId);
}

export function noteLeftRunning(boxId: string, processId: number): void {
  const left = leftRunning.get(boxId) ?? new Map<number, number>();
  left.set(processId, Date.now());
  leftRunning.set(boxId, left);
}

export const trackedProcesses = (boxId: string): ReadonlyMap<number, number> => started.get(boxId) ?? new Map();

export async function startDetachedCommand(
  cfg: AppConfig,
  boxId: string,
  command: string,
  signal?: AbortSignal,
): Promise<{ ok: true; processId: number } | { ok: false; status: number; message: string; unanswered?: true; busy?: true }> {
  assertBoatNotDeleting(boxId);
  const conn = boatConnection(cfg);
  if (!conn) return { ok: false, status: 409, message: "未配置云端桌面 API 密钥" };
  const launch = [
    'base="/tmp/.lantera-bg"',
    'mkdir -p "$base"',
    'd=$(mktemp -d "$base/job.XXXXXX")',
    `( /bin/bash -c ${shellQuote(command)} >"$d/out" 2>"$d/err"; printf '%s' "$?" >"$d/exit" ) </dev/null >/dev/null 2>&1 &`,
    "pid=$!",
    'ln -sfn "$d" "$base/$pid"',
    'printf "LANTERA_PID=%s\\n" "$pid"',
  ].join("; ");
  const out = await executeE2bShell(conn, boxId, launch, { timeoutMs: 20_000, signal });
  if (out.unanswered) return { ok: false, status: 503, message: out.stderr || "云端桌面无响应", unanswered: true, ...(out.busy ? { busy: true as const } : {}) };
  const match = /LANTERA_PID=([1-9][0-9]*)/.exec(out.stdout);
  const processId = Number(match?.[1]);
  if (!out.ok || !Number.isSafeInteger(processId) || processId < 1) {
    return { ok: false, status: 500, message: out.stderr || "云端桌面未返回后台进程 ID" };
  }
  return { ok: true, processId };
}

export async function readDetachedCommand(
  cfg: AppConfig,
  boxId: string,
  processId: number,
  tailBytes: number,
  signal?: AbortSignal,
): Promise<{ ok: true; snapshot: DetachedStatusSnapshot } | { ok: false; status: number; message: string; unanswered?: true }> {
  assertBoatNotDeleting(boxId);
  const conn = boatConnection(cfg);
  if (!conn) return { ok: false, status: 409, message: "未配置云端桌面 API 密钥" };
  const safeBytes = Math.max(1, Math.min(Math.trunc(tailBytes), COMMAND_WALL.tailBytes));
  const script = [
    `d="/tmp/.lantera-bg/${processId}"`,
    'if [ ! -d "$d" ]; then printf \'{"known":false}\\n\'; exit 0; fi',
    'running=false',
    `if [ ! -f "$d/exit" ] && kill -0 ${processId} 2>/dev/null; then running=true; fi`,
    'code=$(cat "$d/exit" 2>/dev/null || true)',
    'case "$code" in ""|*[!0-9]*) code_json=null;; *) code_json=$code;; esac',
    `out_b64=$(tail -c ${safeBytes} "$d/out" 2>/dev/null | base64 | tr -d '\\n')`,
    `err_b64=$(tail -c ${safeBytes} "$d/err" 2>/dev/null | base64 | tr -d '\\n')`,
    'out_sz=$(wc -c < "$d/out" 2>/dev/null | tr -d " " || echo 0)',
    'err_sz=$(wc -c < "$d/err" 2>/dev/null | tr -d " " || echo 0)',
    'printf \'{"known":true,"running":%s,"exitCode":%s,"stdoutB64":"%s","stderrB64":"%s","stdoutBytes":%s,"stderrBytes":%s}\\n\' "$running" "$code_json" "$out_b64" "$err_b64" "${out_sz:-0}" "${err_sz:-0}"',
  ].join("; ");
  const out = await executeE2bShell(conn, boxId, script, { timeoutMs: COMMAND_WALL.readTimeoutMs, signal });
  if (out.unanswered) return { ok: false, status: 503, message: out.stderr || "云端桌面无响应", unanswered: true };
  if (!out.ok) return { ok: false, status: 500, message: out.stderr || "读取后台命令状态失败" };
  const line = out.stdout.trim().split("\n").pop() ?? "";
  try {
    const parsed = JSON.parse(line) as {
      known?: boolean;
      running?: boolean;
      exitCode?: number | null;
      stdoutB64?: string;
      stderrB64?: string;
      stdoutBytes?: number;
      stderrBytes?: number;
    };
    if (!parsed.known) {
      return {
        ok: true,
        snapshot: { known: false, running: false, status: "lost", exitCode: null, stdout: "", stderr: "", stdoutTruncated: false, stderrTruncated: false },
      };
    }
    const running = parsed.running === true;
    const exitCode = typeof parsed.exitCode === "number" && Number.isInteger(parsed.exitCode) ? parsed.exitCode : null;
    const status = running ? "running" : exitCode !== null ? "exited" : "lost";
    const stdout = parsed.stdoutB64 ? Buffer.from(parsed.stdoutB64, "base64").toString("utf8") : "";
    const stderr = parsed.stderrB64 ? Buffer.from(parsed.stderrB64, "base64").toString("utf8") : "";
    return {
      ok: true,
      snapshot: {
        known: true,
        running,
        status,
        exitCode,
        stdout,
        stderr,
        stdoutTruncated: Number(parsed.stdoutBytes ?? 0) > safeBytes,
        stderrTruncated: Number(parsed.stderrBytes ?? 0) > safeBytes,
      },
    };
  } catch {
    return { ok: false, status: 500, message: "云端桌面返回了无法解析的命令状态" };
  }
}

export async function processMayStillRun(cfg: AppConfig, boxId: string, processId: number, timeoutMs = 20_000): Promise<boolean> {
  try {
    const res = await readDetachedCommand(cfg, boxId, processId, 1, AbortSignal.timeout(timeoutMs));
    return !(res.ok && (!res.snapshot.known || !res.snapshot.running));
  } catch {
    return true;
  }
}

export async function commandsLeftRunning(cfg: AppConfig, boxId: string): Promise<number> {
  const seen = await Promise.all([...(leftRunning.get(boxId) ?? [])].map(async ([processId, at]) => {
    if (Date.now() - at >= COMMAND_WALL.leftRunningMs) { forgetLeftRunning(boxId, processId); return false; }
    try {
      const res = await readDetachedCommand(cfg, boxId, processId, 1, AbortSignal.timeout(5_000));
      if (res.ok && (!res.snapshot.known || !res.snapshot.running)) { forgetLeftRunning(boxId, processId); return false; }
      return res.ok && res.snapshot.running;
    } catch {
      return false;
    }
  }));
  return seen.filter(Boolean).length;
}

export async function runToEnd(
  cfg: AppConfig,
  boxId: string,
  command: string,
  { timeoutMs, signal }: { timeoutMs: number; signal?: AbortSignal },
): Promise<CommandOutcome> {
  assertBoatNotDeleting(boxId);
  const deadline = Date.now() + timeoutMs;
  const within = (ms: number) => {
    const limit = AbortSignal.timeout(Math.max(1, ms));
    return signal ? AbortSignal.any([signal, limit]) : limit;
  };
  const suspect = () => { if (!signal?.aborted) boatHealth.suspect(boxId, () => probeBoat(cfg, boxId)); };

  const startedRes = await startDetachedCommand(cfg, boxId, command, within(Math.min(timeoutMs, 25_000)))
    .catch((error: unknown) => { suspect(); throw error; });
  if (!startedRes.ok) {
    if (startedRes.unanswered) {
      suspect();
      return { ok: false, exitCode: null, stdout: "", stderr: "", unanswered: true };
    }
    return { ok: false, exitCode: null, stdout: "", stderr: startedRes.message, ...(startedRes.busy ? { busy: true as const } : {}) };
  }

  const processId = startedRes.processId;
  trackProcess(boxId, processId);
  let last: DetachedStatusSnapshot | null = null;
  for (let read = 0; ; read++) {
    const pause = COMMAND_WALL.pollMs[Math.min(read, COMMAND_WALL.pollMs.length - 1)]!;
    await delay(Math.min(pause, Math.max(0, deadline - Date.now())), undefined, { signal }).catch(() => undefined);
    if (signal?.aborted) untrackProcess(boxId, processId);
    signal?.throwIfAborted();
    if (Date.now() >= deadline) {
      return { ok: false, exitCode: null, stdout: last?.stdout ?? "", stderr: last?.stderr ?? "", timedOut: true, processId };
    }
    let readRes: Awaited<ReturnType<typeof readDetachedCommand>>;
    try {
      readRes = await readDetachedCommand(cfg, boxId, processId, COMMAND_WALL.runningTailBytes, within(Math.min(COMMAND_WALL.readTimeoutMs, deadline - Date.now())));
    } catch {
      if (signal?.aborted) untrackProcess(boxId, processId);
      signal?.throwIfAborted();
      continue;
    }
    if (!readRes.ok) continue;
    const seen = readRes.snapshot;
    if (!seen.known) {
      untrackProcess(boxId, processId);
      return { ok: false, exitCode: null, stdout: last?.stdout ?? "", stderr: COMMAND_LOST, lost: true };
    }
    last = seen;
    if (seen.running) continue;
    untrackProcess(boxId, processId);
    let finalSnap = seen;
    let whole = false;
    try {
      const full = await readDetachedCommand(cfg, boxId, processId, COMMAND_WALL.tailBytes, within(COMMAND_WALL.readTimeoutMs));
      if (full.ok && full.snapshot.known && !full.snapshot.running) {
        finalSnap = full.snapshot;
        whole = true;
      }
    } catch {
      signal?.throwIfAborted();
    }
    const exitCode = finalSnap.exitCode;
    const lost = finalSnap.status === "lost";
    if (exitCode !== null && !lost) boatHealth.answered(boxId);
    return {
      ok: exitCode === 0,
      exitCode,
      stdout: finalSnap.stdout,
      stderr: lost && !finalSnap.stderr ? COMMAND_LOST : finalSnap.stderr,
      ...(finalSnap.stdoutTruncated || finalSnap.stderrTruncated || (!whole && (finalSnap.stdout.length >= COMMAND_WALL.runningTailBytes || finalSnap.stderr.length >= COMMAND_WALL.runningTailBytes))
        ? { outputCut: true as const } : {}),
      ...(lost ? { lost: true as const } : {}),
    };
  }
}
