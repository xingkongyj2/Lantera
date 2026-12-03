// Background shell commands on E2B Desktop sandboxes, tracked under /tmp/.lantera-bg/<pid> via boat-command.ts.
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { assertBoatNotDeleting, boatErrorMessage, isolatedRemoteCommand } from "./boat.ts";
import {
  processMayStillRun,
  readDetachedCommand,
  startDetachedCommand,
  trackedProcesses,
  trackProcess,
  untrackProcess,
  type DetachedStatusSnapshot,
} from "./boat-command.ts";
import type { CloudComputerResult } from "./cloud-computer-tools.ts";
import type { AppConfig } from "./config.ts";

const PROCESS_ID = /^bg-([1-9][0-9]{0,15})-([0-9a-f]{8})$/;
export const PROCESS_ID_PATTERN = PROCESS_ID.source;
export const STATUS_WAIT_MAX_SECONDS = 60;
export const STDOUT_TAIL_CHARS = 4_000;
export const STDERR_TAIL_CHARS = 2_000;
const POLL_MS = 2_000;
const MAX_LAST_READ_WINDOW_MS = 1_000;
export const BACKGROUND_KEEPS_AWAKE_MS = 2 * 60 * 60_000;
const AWAKE_CHECK_MS = 20_000;
const MAX_UTF8_BYTES_PER_UTF16_UNIT = 3;
const TAIL_BYTES = MAX_UTF8_BYTES_PER_UTF16_UNIT * STDOUT_TAIL_CHARS;

const CHECK_BEFORE_RERUN = "Check before starting it again, for example with exec `pgrep -af '<part of the command>'` or by looking at the files it writes";
export const EXEC_LATE = "The command did not finish within this call's time limit. It may still be running on the cloud computer, so do not run it "
  + `again blindly: a second copy can collide with the first, for example by reading its half-written files. ${CHECK_BEFORE_RERUN}. `
  + "Start a command that may run long (downloads, installs, builds, data jobs) with background: true, then follow it with exec_status.";
const START_LATE = `The cloud computer did not confirm the start in time. The command may have started. ${CHECK_BEFORE_RERUN}.`;
const STATUS_LATE = "The cloud computer did not answer in time. Nothing was changed; call exec_status again.";
const OTHER_COMPUTER = "That process_id is not from this cloud computer. Use the process_id that exec with background: true returned on this computer.";
const UNKNOWN_PROCESS = "This cloud computer has no background command with that process_id; it may have restarted since. "
  + "Look at the files the command writes to see how far it got.";
const LOST = "The cloud computer restarted or lost track of this command, so its exit code may be unknown. Look at the files it writes to see how far it got.";
const CUT = "Only the end of the output is shown. Write long output to a file and read the part you need with exec.";
const STALE = "No newer status was confirmed before the wait ended. This is the last observed status; it may have changed. Call exec_status again.";

type StatusClock = {
  now: () => number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  timeout: (ms: number) => AbortSignal;
};
const statusClock: StatusClock = {
  now: Date.now,
  sleep: (ms, signal) => delay(ms, undefined, { signal }),
  timeout: (ms) => AbortSignal.timeout(ms),
};

const text = (value: string, isError = false): CloudComputerResult => ({ ...(isError ? { isError } : {}), content: [{ type: "text", text: value }] });

const computerTag = (boxId: string) => createHash("sha256").update(boxId).digest("hex").slice(0, 8);
export const processIdOn = (boxId: string, processId: number) => `bg-${processId}-${computerTag(boxId)}`;

function processIdFrom(boxId: string, value: string): number | null {
  const match = PROCESS_ID.exec(value);
  const processId = Number(match?.[1]);
  return match && match[2] === computerTag(boxId) && Number.isSafeInteger(processId) ? processId : null;
}

function tail(value: unknown, chars: number): { text: string; cut: boolean } {
  const whole = typeof value === "string" ? value : "";
  if (whole.length <= chars) return { text: whole, cut: false };
  const kept = whole.slice(-chars);
  const first = kept.charCodeAt(0);
  return { text: first >= 0xdc00 && first <= 0xdfff ? kept.slice(1) : kept, cut: true };
}

export async function backgroundCommandRunning(cfg: AppConfig, boxId: string): Promise<boolean> {
  for (const [processId, at] of trackedProcesses(boxId)) {
    if (Date.now() - at < BACKGROUND_KEEPS_AWAKE_MS && await processMayStillRun(cfg, boxId, processId, AWAKE_CHECK_MS)) return true;
    untrackProcess(boxId, processId);
  }
  return false;
}

export async function startInBackground(cfg: AppConfig, boxId: string, command: string, signal: AbortSignal): Promise<CloudComputerResult> {
  assertBoatNotDeleting(boxId);
  const started = await startDetachedCommand(cfg, boxId, isolatedRemoteCommand(command), signal);
  if (!started.ok) {
    const refusal = boatErrorMessage(started.status, "启动后台命令", { message: started.message });
    return text(started.status >= 500 ? `${refusal} The command may have started. ${CHECK_BEFORE_RERUN}.` : refusal, true);
  }
  trackProcess(boxId, started.processId);
  return text(JSON.stringify({
    processId: processIdOn(boxId, started.processId),
    status: "running",
    next: "It keeps running after this call, but its completion will not automatically resume this turn or notify a delegator. If its result is needed for this task, use exec_status with wait_seconds in this turn until it finishes, then check its exit code and output. If you cannot finish checking in this turn, report it as unfinished with the process_id; do not start another copy blindly.",
  }));
}

function describeStatus(processId: string, snap: DetachedStatusSnapshot, observedAt?: number): CloudComputerResult {
  const stdout = tail(snap.stdout, STDOUT_TAIL_CHARS);
  const stderr = tail(snap.stderr, STDERR_TAIL_CHARS);
  const status = snap.running ? "running" : snap.status === "lost" ? "lost" : "finished";
  return text(JSON.stringify({
    processId,
    status,
    exitCode: snap.running ? null : snap.exitCode,
    stdout: stdout.text,
    stderr: stderr.text,
    ...(stdout.cut || stderr.cut || snap.stdoutTruncated || snap.stderrTruncated ? { outputCut: CUT } : {}),
    ...(status === "lost" ? { note: LOST } : {}),
    ...(observedAt === undefined ? {} : { observedAt: new Date(observedAt).toISOString(), note: STALE }),
  }));
}

function statusError(message: string, processId: string, last?: { snap: DetachedStatusSnapshot; observedAt: number }): CloudComputerResult {
  if (!last) return text(message, true);
  const stdout = tail(last.snap.stdout, STDOUT_TAIL_CHARS);
  const stderr = tail(last.snap.stderr, STDERR_TAIL_CHARS);
  return text(JSON.stringify({
    error: message,
    lastObserved: {
      processId,
      status: "running",
      observedAt: new Date(last.observedAt).toISOString(),
      stdout: stdout.text,
      stderr: stderr.text,
      ...(stdout.cut || stderr.cut || last.snap.stdoutTruncated || last.snap.stderrTruncated ? { outputCut: CUT } : {}),
      note: "This status and output were last observed at this time and may have changed.",
    },
  }), true);
}

export async function backgroundStatus(
  cfg: AppConfig,
  boxId: string,
  args: { process_id: string; wait_seconds?: number },
  signal: AbortSignal,
  clock: StatusClock = statusClock,
): Promise<CloudComputerResult> {
  const processId = processIdFrom(boxId, args.process_id);
  if (processId === null) return text(OTHER_COMPUTER, true);
  const waitMs = Math.min(args.wait_seconds ?? 0, STATUS_WAIT_MAX_SECONDS) * 1_000;
  const until = clock.now() + waitMs;
  const lastReadWindow = Math.min(MAX_LAST_READ_WINDOW_MS, waitMs / 2);
  let last: { snap: DetachedStatusSnapshot; observedAt: number } | undefined;
  let finalRead = false;
  for (;;) {
    signal.throwIfAborted();
    assertBoatNotDeleting(boxId);
    if (last && clock.now() >= until) return describeStatus(args.process_id, last.snap, last.observedAt);
    const deadline = waitMs && last ? clock.timeout(Math.max(1, until - clock.now())) : null;
    const readSignal = deadline ? AbortSignal.any([signal, deadline]) : signal;
    let res: Awaited<ReturnType<typeof readDetachedCommand>>;
    try {
      res = await readDetachedCommand(cfg, boxId, processId, TAIL_BYTES, readSignal);
      readSignal.throwIfAborted();
    } catch (error) {
      signal.throwIfAborted();
      if (deadline?.aborted) return last ? describeStatus(args.process_id, last.snap, last.observedAt) : text(STATUS_LATE, true);
      throw error;
    }
    if (!res.ok) return statusError(boatErrorMessage(res.status, "读取后台命令状态", { message: res.message }), args.process_id, last);
    if (!res.snapshot.known) return statusError(UNKNOWN_PROCESS, args.process_id, last);
    if (!res.snapshot.running) untrackProcess(boxId, processId);
    const observedAt = clock.now();
    last = { snap: res.snapshot, observedAt };
    const remaining = until - observedAt;
    if (!res.snapshot.running || remaining <= 0 || finalRead) return describeStatus(args.process_id, res.snapshot);
    const inLastWindow = remaining <= lastReadWindow;
    finalRead = inLastWindow;
    await clock.sleep(inLastWindow ? Math.max(1, Math.floor(remaining / 2)) : Math.min(POLL_MS, remaining - lastReadWindow), signal);
    signal.throwIfAborted();
    if (clock.now() >= until) return describeStatus(args.process_id, res.snapshot, observedAt);
  }
}

export function commandLateText(name: unknown, args: unknown): string | undefined {
  if (name === "exec_status") return STATUS_LATE;
  if (name !== "exec") return undefined;
  return (args as { background?: unknown }).background === true ? START_LATE : EXEC_LATE;
}
