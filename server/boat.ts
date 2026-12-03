// Cloud desktop lifecycle, command execution, screenshots and human takeover backed by the unified E2B Desktop protocol
// (Alibaba Cloud Agent Sandbox Express, PPIO Sandbox, and custom E2B-compatible endpoints).
import { createHash } from "node:crypto";

import {
  clearE2bCaches,
  connectE2bDesktop,
  createE2bSandbox,
  E2B_SANDBOX_ID,
  ensureE2bDesktopStreamUrl,
  executeE2bShell,
  getE2bSandbox,
  keepAliveE2bSandbox,
  killE2bSandbox,
  listE2bSandboxes,
  pauseOrKillE2bSandbox,
  readE2bFileBase64,
  rememberE2bSandboxName,
  resolveE2bConnection,
  takeE2bScreenshot,
  verifyE2bToken,
  type E2bConnectionConfig,
  type E2bSandboxRecord,
} from "./e2b-desktop.ts";
import {
  resolveCloudSandboxEndpoint,
  type CloudSandboxConfigInput,
  type CloudSandboxProvider,
} from "../shared/cloud-sandbox.ts";
import { DATA_DIR, type AppConfig } from "./config.ts";
import { loadEnvironmentId } from "./environment.ts";
import { COMMAND_WALL, runToEnd, type CommandOutcome } from "./boat-command.ts";
import { boatHealth, DEAD_COMPUTER } from "./boat-health.ts";
import { CLOUD_COMPUTER_NO_ANSWER } from "../shared/cloud-computer-recovery.ts";
import { cloudLimitFromBody, type CloudLimit } from "../shared/place-view.ts";
import {
  adoptResolvedBoat,
  beginBoatCreate,
  boatCreateRecoverySnapshot,
  discardBoatCreate,
  rememberCreatedBoat,
  resolveBoatCreate,
  retireDeletedBoatCreate,
  type BoatCreateRequest,
} from "./boat-create-idempotency.ts";
import {
  BOAT_DELETING,
  BOAT_DELETION_FINISHED,
  boatDeletionSnapshot,
  getBoatDeletion,
  hasPendingBoatDeletionForBot,
  markBoatDeletionBlocked,
  prepareBoatDeletion,
  retireBoatDeletion,
  type BoatDeletionRecord,
} from "./boat-delete-journal.ts";

export interface ServiceCredential { token: string; api: string; included: boolean }

export const BOAT_API_DEFAULT = resolveCloudSandboxEndpoint().apiUrl;
export const boatProviderApi = (env: NodeJS.ProcessEnv = process.env, box?: CloudSandboxConfigInput): string =>
  resolveCloudSandboxEndpoint(box, env).apiUrl;

const shellQuote = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;

export const MAX_REMOTE_COMMAND_LENGTH = 4_000;

/** Runs an owner-supplied console command without provider or server credentials in its environment. */
export function isolatedRemoteCommand(command: string): string {
  return [
    "exec env -i",
    'HOME="$HOME"',
    'USER="${USER:-$(id -un)}"',
    'LOGNAME="${LOGNAME:-${USER:-$(id -un)}}"',
    'PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"',
    'DISPLAY="${DISPLAY:-:0}"',
    'XAUTHORITY="${XAUTHORITY:-$HOME/.Xauthority}"',
    'XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"',
    'DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}"',
    "/bin/bash -c",
    shellQuote(command),
  ].join(" ");
}

const READY = new Set(["idle", "ready", "running"]);
export const SLEEPING_BOAT_STATES = new Set(["archived", "archiving"]);
const TERMINAL = new Set(["error", "cancelled"]);
const BOAT_DELETE_POLL_DELAYS_MS = [0, 250, 500, 1_000, 2_000] as const;
const LEGACY_MANAGED_BOAT_NAME = /^ogb-[a-z0-9]{1,8}-[a-f0-9]{6}$/;
const SCOPED_MANAGED_BOAT_NAME = /^ogb-[a-f0-9]{12}-[a-z0-9]{1,8}-[a-f0-9]{6}$/;
export const SET_ASIDE_BOAT_NAME = /^ogb-[a-f0-9]{12}-[a-z0-9]{1,8}-[a-f0-9]{6}-set-aside-\d{4}-\d{2}-\d{2}$/;
const BOAT_ID = E2B_SANDBOX_ID;
const BOAT_STATES = new Set([
  "init", "provisioning", "provisioned", "cloning", "ready", "idle", "running", "archiving", "archived", "error", "cancelled", "removing",
]);

let scopedBoatPrefixCache: string | null = null;

function scopedBoatPrefix(): string {
  if (scopedBoatPrefixCache) return scopedBoatPrefixCache;
  const scope = createHash("sha256")
    .update(loadEnvironmentId(DATA_DIR))
    .digest("hex")
    .slice(0, 12);
  scopedBoatPrefixCache = `ogb-${scope}-`;
  return scopedBoatPrefixCache;
}

export interface ManagedBoatOwner {
  botId: string;
  name: string;
  inUse: boolean;
}

export interface ManagedBoatInventoryInstance {
  boxId: string;
  name: string;
  state: string;
  ownerBotId: string | null;
  ownerName: string | null;
  orphaned: boolean;
  inUse: boolean;
}

export interface ManagedBoatInventory {
  configured: boolean;
  available: boolean;
  problem: string | null;
  credentialRejected?: boolean;
  instances: ManagedBoatInventoryInstance[];
}

export interface BoatIdentityInspection {
  available: boolean;
  identity: { boxId: string; name: string; state: string } | null;
  problem: string | null;
}

export type BoatTurnLifecycleAction = "attach" | "provision" | "wake";

export function boatTurnLifecycleAction(state: string | null): BoatTurnLifecycleAction {
  if (state && READY.has(state)) return "attach";
  return state && !TERMINAL.has(state) ? "wake" : "provision";
}

export type ManagedBoatMutationClaim = (
  instance: ManagedBoatInventoryInstance,
) => (() => void) | void;

function snapshotBoatConfig(cfg: AppConfig): AppConfig {
  return {
    box: cfg.box
      ? {
        token: cfg.box.token,
        ...(cfg.box.provider ? { provider: cfg.box.provider } : {}),
        ...(cfg.box.region !== undefined ? { region: cfg.box.region } : {}),
        ...(cfg.box.domain !== undefined ? { domain: cfg.box.domain } : {}),
        ...(cfg.box.template !== undefined ? { template: cfg.box.template } : {}),
      }
      : undefined,
  };
}

export function boatConnection(cfg: AppConfig): E2bConnectionConfig | null {
  const token = cfg.box?.token?.trim();
  if (!token) return null;
  return resolveE2bConnection(token, cfg.box);
}

function finishRecordedBoatDeletion(boxId: string): void {
  retireDeletedBoatCreate(boxId);
  forgetBoatId(boxId);
  retireBoatDeletion(boxId);
}

type BoatDeletionReconciliation = "confirmed" | "pending" | "blocked" | "kept";

async function reconcileRecordedBoatDeletion(
  cfg: AppConfig,
  initial: BoatDeletionRecord,
): Promise<BoatDeletionReconciliation> {
  const inspected = await inspectBoatIdentity(cfg, initial.boxId);
  if (!inspected.available) return initial.phase === "blocked" ? "blocked" : "pending";
  if (!inspected.identity) {
    finishRecordedBoatDeletion(initial.boxId);
    return "confirmed";
  }
  return initial.phase === "blocked" ? "blocked" : "pending";
}

export async function verifyBoatDeletionCredential(cfg: AppConfig): Promise<void> {
  cfg = snapshotBoatConfig(cfg);
  for (const initial of boatDeletionSnapshot()) {
    const inspected = await inspectBoatIdentity(cfg, initial.boxId);
    if (inspected.available && (!inspected.identity || inspected.identity.name === initial.name)) {
      if (!inspected.identity) finishRecordedBoatDeletion(initial.boxId);
      continue;
    }
    if (!inspected.available) {
      throw Object.assign(
        new Error(`${inspected.problem ?? "无法校验正在删除的云端桌面"}。请使用创建它的云端桌面账号重试`),
        { status: 503 },
      );
    }
    throw Object.assign(
      new Error("该云端桌面 API Key 无法访问正在清理中的云端桌面"),
      { status: 409 },
    );
  }
}

let deletionInFlight: Promise<unknown> = Promise.resolve();
const oneDeleteAtATime = <T>(send: () => Promise<T>): Promise<T> => {
  const run = deletionInFlight.then(send);
  deletionInFlight = run.catch(() => undefined);
  return run;
};

export async function requestRecordedBoatDeletion(
  cfg: AppConfig,
  identity: { boxId: string; name: string; ownerBotId: string | null },
  _pollDelaysMs: readonly number[] = BOAT_DELETE_POLL_DELAYS_MS,
): Promise<BoatDeletionReconciliation> {
  const conn = boatConnection(cfg);
  if (!conn) throw Object.assign(new Error("未配置云端桌面 API 密钥"), { status: 409 });
  prepareBoatDeletion(identity);
  let removed: Awaited<ReturnType<typeof killE2bSandbox>>;
  try {
    removed = await oneDeleteAtATime(() => killE2bSandbox(conn, identity.boxId));
  } catch (error) {
    throw Object.assign(
      new Error("无法确认云端桌面是否已删除，请稍后重试删除"),
      { status: 503, cause: error },
    );
  }
  if (!removed.ok) {
    markBoatDeletionBlocked(identity.boxId);
    throw Object.assign(new Error(boatErrorMessage(removed.status, "删除云端桌面", { message: removed.message })), { status: removed.status });
  }
  finishRecordedBoatDeletion(identity.boxId);
  return "confirmed";
}

function boatBotNameParts(botId: string): { prefix: string; hash: string } {
  const prefix = botId.slice(0, 8).toLowerCase().replace(/[^a-z0-9]/g, "") || "bot";
  const hash = createHash("sha256").update(botId).digest("hex").slice(0, 6);
  return { prefix, hash };
}

function legacyBoatNameFor(botId: string): string {
  const { prefix, hash } = boatBotNameParts(botId);
  return `ogb-${prefix}-${hash}`;
}

export async function boatNameFor(botId: string) {
  const { prefix, hash } = boatBotNameParts(botId);
  return `${scopedBoatPrefix()}${prefix}-${hash}`;
}

export async function boatNameMatchesBot(botId: string, name: string): Promise<boolean> {
  return name === await boatNameFor(botId) || name === legacyBoatNameFor(botId);
}

export async function runCommand(
  cfg: AppConfig,
  boxId: string,
  command: string,
  { timeoutMs = 120_000, signal, probe = false }: { timeoutMs?: number; signal?: AbortSignal; probe?: boolean } = {},
): Promise<CommandOutcome> {
  assertBoatNotDeleting(boxId);
  if (!probe && timeoutMs > COMMAND_WALL.syncSafeMs) return runToEnd(cfg, boxId, command, { timeoutMs, signal });
  const conn = boatConnection(cfg);
  if (!conn) return { ok: false, exitCode: null, stdout: "", stderr: "未配置云端桌面 API 密钥" };
  const suspect = () => { if (!probe && !signal?.aborted) boatHealth.suspect(boxId, () => probeBoat(cfg, boxId)); };
  const out = await executeE2bShell(conn, boxId, command, { timeoutMs, signal })
    .catch((error: unknown) => { suspect(); throw error; });
  if (out.unanswered) suspect();
  else if (!probe && out.exitCode !== null) boatHealth.answered(boxId);
  return out;
}

export const probeBoat = (cfg: AppConfig, boxId: string): Promise<boolean | null> =>
  runCommand(cfg, boxId, "true", { timeoutMs: DEAD_COMPUTER.probeTimeoutMs, probe: true })
    .then((out) => (out.ok ? true : out.unanswered ? false : null), () => false);

async function mintDesktopUrl(cfg: AppConfig, boxId: string) {
  assertBoatNotDeleting(boxId);
  const conn = boatConnection(cfg);
  if (!conn) return null;
  void keepAliveE2bSandbox(conn, boxId);
  return ensureE2bDesktopStreamUrl(conn, boxId);
}

async function waitReady(cfg: AppConfig, boxId: string, budgetMs = 90_000): Promise<E2bSandboxRecord | null> {
  assertBoatNotDeleting(boxId);
  const conn = boatConnection(cfg);
  if (!conn) return null;
  const deadline = Date.now() + budgetMs;
  let resumeFailure: Error | null = null;
  while (Date.now() < deadline) {
    assertBoatNotDeleting(boxId);
    const inspected = await getE2bSandbox(conn, boxId);
    if (!inspected.ok) {
      if (inspected.authRejected) throw boatRefusal(inspected.status, "唤醒云端桌面", { message: inspected.message });
    } else {
      const sandbox = inspected.sandbox;
      if (!sandbox) return null;
      if (READY.has(sandbox.state)) return sandbox;
      if (TERMINAL.has(sandbox.state)) return null;
      if (sandbox.state === "archived") {
        try {
          await connectE2bDesktop(conn, boxId);
          return { ...sandbox, state: "running", rawStatus: "running", desktopAvailable: true };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const status = typeof (error as { statusCode?: unknown })?.statusCode === "number"
            ? (error as { statusCode: number }).statusCode
            : 500;
          const refusal = boatRefusal(status, "唤醒云端桌面", { message });
          if (status < 500 && status !== 409) throw refusal;
          resumeFailure = refusal;
        }
      }
    }
    await new Promise((r) => setTimeout(r, Math.min(2500, Math.max(0, deadline - Date.now()))));
  }
  if (resumeFailure) throw resumeFailure;
  return null;
}

const boatIdCache = new Map<string, string>();
const deadBoats = new Map<string, { boxId: string; name: string }>();
export type DeadBoatHandler = (cfg: AppConfig, owner: string, dead: { boxId: string; name: string }) => Promise<never>;
let deadBoatHandler: DeadBoatHandler | null = null;
export const onDeadBoat = (handler: DeadBoatHandler | null) => { deadBoatHandler = handler; };
export const deadBoatOf = (owner: string) => deadBoats.get(owner) ?? null;
export const boatIdOf = (owner: string) => boatIdCache.get(owner) ?? null;
export const boatOwnerOf = (boxId: string) => [...boatIdCache].find(([, id]) => id === boxId)?.[0] ?? null;

function boatInventoryProblem(status: number, body: any, authRejected = false): string {
  if (authRejected || status === 401 || status === 403) {
    return "云端桌面服务拒绝了当前 API 密钥，请在「设置 → AI → 其他服务」检查服务商、地域或更新密钥";
  }
  if (status === 429) return "云端桌面请求过于频繁，请稍等片刻后刷新";
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  return message ? `无法读取云端桌面列表：${message}` : `无法读取云端桌面列表（${status}）`;
}

function safeBoatState(value: unknown): string {
  if (typeof value !== "string") return "unknown";
  const state = value.toLowerCase();
  return BOAT_STATES.has(state) ? state : "unknown";
}

export async function listManagedBoats(
  cfg: AppConfig,
  owners: ManagedBoatOwner[],
  options: { adoptLegacy?: boolean } = {},
): Promise<ManagedBoatInventory> {
  cfg = snapshotBoatConfig(cfg);
  const conn = boatConnection(cfg);
  if (!conn) {
    return { configured: false, available: false, problem: null, instances: [] };
  }

  const listed = await listE2bSandboxes(conn);
  if (!listed.ok) {
    return {
      configured: true,
      available: false,
      problem: listed.unreachable ? listed.message : boatInventoryProblem(listed.status, { message: listed.message }, listed.authRejected),
      credentialRejected: listed.authRejected,
      instances: [],
    };
  }

  const namedOwners = await Promise.all(owners.map(async (owner) => ({
    currentName: await boatNameFor(owner.botId),
    legacyName: legacyBoatNameFor(owner.botId),
    owner,
  })));
  const invalidInventory = (problem: string): ManagedBoatInventory => ({
    configured: true,
    available: false,
    problem,
    instances: [],
  });

  let candidates: Array<{ id: string; name: string; state: string }> = listed.sandboxes.map((sandbox) => ({
    id: sandbox.id,
    name: sandbox.name,
    state: sandbox.state,
  }));

  if (options.adoptLegacy !== false) {
    let recoveries: ReturnType<typeof boatCreateRecoverySnapshot>;
    try {
      recoveries = boatCreateRecoverySnapshot();
    } catch {
      return invalidInventory("无法读取本地云端桌面创建记录");
    }
    const listedIds = new Set(candidates.map((candidate) => candidate.id));
    for (const recovery of recoveries) {
      if (!recovery.boxId || listedIds.has(recovery.boxId)) continue;
      const inspected = await inspectBoatIdentity(cfg, recovery.boxId);
      if (!inspected.available) {
        return invalidInventory(inspected.problem ?? "无法校验已记录的云端桌面");
      }
      if (!inspected.identity) {
        retireDeletedBoatCreate(recovery.boxId);
        continue;
      }
      candidates.push({
        id: inspected.identity.boxId,
        name: inspected.identity.name,
        state: inspected.identity.state,
      });
    }

    let deletions: BoatDeletionRecord[];
    try {
      deletions = boatDeletionSnapshot();
    } catch {
      return invalidInventory("无法读取本地云端桌面删除记录");
    }
    for (const deletion of deletions) {
      const state = await reconcileRecordedBoatDeletion(cfg, deletion);
      if (state === "confirmed") {
        candidates = candidates.filter((candidate) => candidate.id !== deletion.boxId);
        continue;
      }
      const existing = candidates.find((candidate) => candidate.id === deletion.boxId);
      if (existing) existing.state = "removing";
      else candidates.push({ id: deletion.boxId, name: deletion.name, state: "removing" });
    }
  }

  const ownerByCurrentName = new Map(namedOwners.map(({ currentName, owner }) => [currentName, owner] as const));
  const ownerByLegacyName = new Map(namedOwners.map(({ legacyName, owner }) => [legacyName, owner] as const));
  const instances: ManagedBoatInventoryInstance[] = [];
  const seenBoatIds = new Set<string>();
  const scopedPrefix = scopedBoatPrefix();

  for (const candidate of candidates) {
    const boxId = candidate.id;
    const name = candidate.name;
    let owner: ManagedBoatOwner | null = null;
    let legacyOwner = false;
    if (SCOPED_MANAGED_BOAT_NAME.test(name) || SET_ASIDE_BOAT_NAME.test(name)) {
      if (!name.startsWith(scopedPrefix) || name === `${scopedPrefix}browser-${boatBotNameParts("browser").hash}`) continue;
      owner = ownerByCurrentName.get(name) ?? null;
    } else if (LEGACY_MANAGED_BOAT_NAME.test(name)) {
      owner = ownerByLegacyName.get(name) ?? null;
      if (!owner) continue;
      legacyOwner = true;
    } else {
      continue;
    }
    if (!BOAT_ID.test(boxId) || seenBoatIds.has(boxId)) continue;
    if (legacyOwner && owner && options.adoptLegacy !== false) {
      try { adoptResolvedBoat(owner.botId, boxId); } catch {}
    }
    seenBoatIds.add(boxId);
    instances.push({
      boxId,
      name,
      state: safeBoatState(candidate.state),
      ownerBotId: owner?.botId ?? null,
      ownerName: owner?.name ?? null,
      orphaned: owner === null,
      inUse: owner?.inUse ?? false,
    });
  }
  instances.sort((a, b) => {
    if (a.orphaned !== b.orphaned) return a.orphaned ? 1 : -1;
    return (a.ownerName ?? a.name).localeCompare(b.ownerName ?? b.name);
  });
  return { configured: true, available: true, problem: null, instances };
}

export async function inspectBoatIdentity(cfg: AppConfig, boxId: string): Promise<BoatIdentityInspection> {
  cfg = snapshotBoatConfig(cfg);
  if (!BOAT_ID.test(boxId)) {
    return { available: false, identity: null, problem: "云端桌面会话 ID 格式无效" };
  }
  const conn = boatConnection(cfg);
  if (!conn) return { available: false, identity: null, problem: "未配置云端桌面 API 密钥" };
  const inspected = await getE2bSandbox(conn, boxId);
  if (!inspected.ok) {
    return { available: false, identity: null, problem: boatInventoryProblem(inspected.status, { message: inspected.message }, inspected.authRejected) };
  }
  if (!inspected.sandbox) return { available: true, identity: null, problem: null };
  return {
    available: true,
    identity: {
      boxId: inspected.sandbox.id,
      name: inspected.sandbox.name || boxId,
      state: safeBoatState(inspected.sandbox.state),
    },
    problem: null,
  };
}

export function inventoryFailure(inventory: ManagedBoatInventory): Error & { status: number } {
  const error = new Error(
    inventory.configured
      ? (inventory.problem ?? "云端桌面列表暂不可用")
      : "尚未配置云端桌面 API 密钥，请在设置中添加后使用",
  ) as Error & { status: number };
  error.status = inventory.configured ? 503 : 409;
  return error;
}

const deletionFenceError = (): Error & { status: number } => Object.assign(
  new Error("该云端桌面正在删除中，请稍候完成后再试"),
  { status: 409, code: BOAT_DELETING },
);

export function assertBoatNotDeleting(boxId: string): void { if (getBoatDeletion(boxId)) throw deletionFenceError(); }

function assertBotBoatNotDeleting(botId: string): void { if (hasPendingBoatDeletionForBot(botId)) throw deletionFenceError(); }

async function revalidateManagedBoat(
  cfg: AppConfig,
  owners: ManagedBoatOwner[],
  boxId: string,
): Promise<ManagedBoatInventoryInstance> {
  if (!BOAT_ID.test(boxId)) throw Object.assign(new Error("无效的云端桌面 ID"), { status: 400 });
  const inventory = await listManagedBoats(cfg, owners);
  if (!inventory.available) throw inventoryFailure(inventory);
  const instance = inventory.instances.find((candidate) => candidate.boxId === boxId);
  if (!instance) throw Object.assign(new Error("该云端桌面已不存在"), { status: 404 });
  return instance;
}

export async function stopBoatSession(cfg: AppConfig, boxId: string): Promise<{ ok: boolean; status: number }> {
  assertBoatNotDeleting(boxId);
  const conn = boatConnection(cfg);
  if (!conn) return { ok: false, status: 409 };
  const result = await pauseOrKillE2bSandbox(conn, boxId);
  if (result.ok) {
    if (result.action === "killed") forgetBoatId(boxId);
    return { ok: true, status: 200 };
  }
  return { ok: false, status: result.status };
}

export async function renameBoatSession(_cfg: AppConfig, boxId: string, name: string): Promise<boolean> {
  // E2B sandbox metadata is immutable after creation; record the set-aside name locally so recovery retires the ID.
  rememberE2bSandboxName(boxId, name);
  return true;
}

export async function probeBoatService(cfg: AppConfig): Promise<boolean> {
  const conn = boatConnection(cfg);
  if (!conn) return false;
  const listed = await listE2bSandboxes(conn, { maxPages: 1, pageSize: 1 });
  return listed.ok;
}

export function forgetBoatId(boxId: string): void {
  clearE2bCaches(boxId);
  for (const [botId, cachedId] of boatIdCache) {
    if (cachedId === boxId) boatIdCache.delete(botId);
  }
}

export async function sleepManagedBoat(
  cfg: AppConfig,
  owners: ManagedBoatOwner[],
  boxId: string,
  claim?: ManagedBoatMutationClaim,
) {
  cfg = snapshotBoatConfig(cfg);
  assertBoatNotDeleting(boxId);
  const instance = await revalidateManagedBoat(cfg, owners, boxId);
  if (instance.inUse) throw Object.assign(new Error("该云端桌面正在执行任务，请先停止机器人后再休眠"), { status: 409 });
  if (!SLEEPING_BOAT_STATES.has(instance.state) && !READY.has(instance.state)) {
    throw Object.assign(new Error(`当前状态（${instance.state}）无法休眠`), { status: 409 });
  }
  const release = claim?.(instance);
  try {
    if (!SLEEPING_BOAT_STATES.has(instance.state)) {
      const stopped = await stopBoatSession(cfg, instance.boxId);
      if (!stopped.ok) throw Object.assign(new Error("休眠云端桌面失败"), { status: stopped.status });
    }
    return { ok: true };
  } finally {
    release?.();
  }
}

export async function deleteManagedBoat(
  cfg: AppConfig,
  owners: ManagedBoatOwner[],
  boxId: string,
  confirmName: string,
  claim?: ManagedBoatMutationClaim,
  options: { pollDelaysMs?: readonly number[] } = {},
) {
  cfg = snapshotBoatConfig(cfg);
  const remembered = getBoatDeletion(boxId);
  if (remembered) {
    const reconciled = await reconcileRecordedBoatDeletion(cfg, remembered);
    if (reconciled === "confirmed") return { ok: true };
  }
  const instance = await revalidateManagedBoat(cfg, owners, boxId);
  if (instance.inUse) throw Object.assign(new Error("该云端桌面正在执行任务，请先停止机器人后再删除"), { status: 409 });
  if (confirmName !== instance.name) {
    throw Object.assign(new Error("云端桌面名称确认不匹配，请刷新后重试"), { status: 409 });
  }
  const release = claim?.(instance);
  try {
    const confirmation = await requestRecordedBoatDeletion(cfg, {
      boxId: instance.boxId,
      name: instance.name,
      ownerBotId: instance.ownerBotId,
    }, options.pollDelaysMs);
    if (confirmation === "pending") {
      forgetBoatId(instance.boxId);
      return { ok: true, pending: true as const };
    }
    return { ok: true };
  } finally {
    release?.();
  }
}

export async function findBoat(cfg: AppConfig, botId: string): Promise<E2bSandboxRecord | null> {
  cfg = snapshotBoatConfig(cfg);
  assertBotBoatNotDeleting(botId);
  const conn = boatConnection(cfg);
  if (!conn) return null;
  const cachedId = boatIdCache.get(botId);
  if (cachedId) {
    const direct = await getE2bSandbox(conn, cachedId).catch(() => null);
    if (direct?.ok && direct.sandbox && !TERMINAL.has(direct.sandbox.state)) return direct.sandbox;
    boatIdCache.delete(botId);
  }
  const name = await boatNameFor(botId);
  const legacyName = legacyBoatNameFor(botId);
  const listed = await listE2bSandboxes(conn, { metadata: { app: "lantera", name } });
  if (!listed.ok) {
    throw Object.assign(new Error(listed.message), { status: 503, transient: listed.unreachable === true });
  }
  const expected = listed.sandboxes.filter((candidate) => candidate.name === name || candidate.name === legacyName);
  const found = expected.find((candidate) => candidate.name === name && !TERMINAL.has(candidate.state))
    ?? expected.find((candidate) => candidate.name === legacyName && !TERMINAL.has(candidate.state))
    ?? null;
  const dead = found ? undefined : expected.find((candidate) => candidate.state === "error");
  if (dead) deadBoats.set(botId, { boxId: dead.id, name: dead.name });
  else deadBoats.delete(botId);
  if (found) {
    if (found.name === legacyName) adoptResolvedBoat(botId, found.id);
    boatIdCache.set(botId, found.id);
  }
  return found;
}

export async function readyBoat(cfg: AppConfig, botId: string, budgetMs = 60_000) {
  cfg = snapshotBoatConfig(cfg);
  const boat = await findBoat(cfg, botId);
  if (!boat) return null;
  if (READY.has(boat.state)) return boat;
  return waitReady(cfg, boat.id, budgetMs);
}

export const boatAccount = (cfg: AppConfig): ServiceCredential | null => {
  const conn = boatConnection(cfg);
  return conn ? { token: conn.token, api: conn.apiUrl, included: false } : null;
};

export const boatConfigured = (cfg: AppConfig) => Boolean(boatConnection(cfg));

export const describeBoatAccount = (cfg: AppConfig): {
  configured: boolean;
  included?: true;
  provider: CloudSandboxProvider;
  region: string;
  domain: string;
  template: string;
} => {
  const endpoint = resolveCloudSandboxEndpoint(cfg.box, process.env);
  const account = boatAccount(cfg);
  return {
    configured: Boolean(account),
    ...(account?.included ? { included: true as const } : {}),
    provider: endpoint.provider,
    region: endpoint.region,
    domain: endpoint.domain,
    template: endpoint.explicitTemplate ? endpoint.template : "",
  };
};

export async function verifyToken(
  token: string,
  config?: CloudSandboxConfigInput,
): Promise<{ ok: true } | { ok: false; message: string; rejected?: true }> {
  return verifyE2bToken(token, config);
}

export function boatErrorMessage(status: number, what: string, body?: any, _included = false): string {
  const theirs = typeof body?.message === "string" ? body.message.trim() : "";
  if (status === 402) {
    return theirs || "云端桌面账户余额或额度不足，请在服务商控制台充值后重试";
  }
  if (status === 401 || status === 403) {
    return "云端桌面服务拒绝了该 API 密钥，请在设置中检查服务商、地域或更新密钥";
  }
  if (status === 429) {
    return theirs || "云端桌面请求达到频率上限，请稍后重试";
  }
  return theirs ? `${what}失败：${theirs}` : `${what}失败（${status}）`;
}

export function boatRefusal(status: number, what: string, body?: any, _included = false): Error & { boatStatus: number; boatCode?: string; boatLimit?: CloudLimit } {
  const code = body?.error?.code ?? body?.code;
  const boatCode = typeof code === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : undefined;
  const boatLimit = cloudLimitFromBody(body);
  return Object.assign(new Error(boatErrorMessage(status, what, body, _included)), {
    boatStatus: status,
    ...(boatCode ? { boatCode } : {}),
    ...(boatLimit ? { boatLimit } : {}),
  });
}

async function finishPriorDeletionBeforeProvision(cfg: AppConfig, botId: string): Promise<void> {
  const remembered = boatDeletionSnapshot().filter((record) => record.ownerBotId === botId);
  if (!remembered.length) return;
  for (const deletion of remembered) {
    const state = await reconcileRecordedBoatDeletion(cfg, deletion);
    if (state !== "confirmed") {
      const current = getBoatDeletion(deletion.boxId);
      if (current) {
        const next = await requestRecordedBoatDeletion(cfg, {
          boxId: current.boxId,
          name: current.name,
          ownerBotId: current.ownerBotId,
        });
        if (next !== "confirmed") throw deletionFenceError();
      } else {
        throw deletionFenceError();
      }
    }
  }
  throw Object.assign(
    new Error("上一个云端桌面已完成清理，请重试以创建新的云端桌面"),
    { status: 409, code: BOAT_DELETION_FINISHED },
  );
}

export async function boatStatus(cfg: AppConfig, botId: string) {
  cfg = snapshotBoatConfig(cfg);
  if (!boatConfigured(cfg)) return { configured: false, box: null };
  const boat = await findBoat(cfg, botId);
  return {
    configured: true,
    box: boat ? { boxId: boat.id, state: boat.state, desktopAvailable: boat.desktopAvailable } : null,
  };
}

export async function provisionBoat(cfg: AppConfig, botId: string, _botName: string) {
  cfg = snapshotBoatConfig(cfg);
  const conn = boatConnection(cfg);
  if (!conn) {
    throw new Error("尚未配置云端桌面 API 密钥，请在设置或「屏幕」面板中填写密钥");
  }
  await finishPriorDeletionBeforeProvision(cfg, botId);
  const vmName = await boatNameFor(botId);
  let sandbox = await findBoat(cfg, botId);
  let created = false;
  let createRequest: BoatCreateRequest | null = null;
  try {
    if (!sandbox) {
      const dead = deadBoats.get(botId);
      if (dead && deadBoatHandler) await deadBoatHandler(cfg, botId, dead);
      assertBotBoatNotDeleting(botId);
      const attempt = beginBoatCreate(botId, JSON.stringify({ provider: conn.provider, domain: conn.domain, name: vmName }));
      createRequest = attempt.request;
      const createdRes = await createE2bSandbox(conn, { name: vmName, botId });
      if (!createdRes.ok) {
        discardBoatCreate(createRequest);
        const status = createdRes.authRejected ? 401 : createdRes.quotaOrBilling ? 402 : createdRes.rateLimited ? 429 : createdRes.status;
        throw boatRefusal(status, "创建云端桌面", { message: createdRes.message });
      }
      sandbox = createdRes.sandbox;
      createRequest = rememberCreatedBoat(createRequest, sandbox.id);
      createRequest = resolveBoatCreate(createRequest);
      boatIdCache.set(botId, sandbox.id);
      created = true;
    }
    const ready = READY.has(sandbox.state) ? sandbox : await waitReady(cfg, sandbox.id);
    if (!ready) throw new Error("云端桌面未能在 90 秒内就绪，请稍后重试");

    const joinUrl = ready.resourceUrl || await mintDesktopUrl(cfg, ready.id);
    if (!joinUrl) throw new Error("无法获取云端桌面的实时 noVNC 连接地址");
    return { boxId: ready.id, machineName: vmName, reused: !created, state: ready.state, joinUrl };
  } catch (error) {
    if (!created || !sandbox?.id) throw error;
    await requestRecordedBoatDeletion(cfg, { boxId: sandbox.id, name: vmName, ownerBotId: botId }).catch(() => undefined);
    boatIdCache.delete(botId);
    throw error;
  }
}

export async function joinBoat(cfg: AppConfig, botId: string) {
  cfg = snapshotBoatConfig(cfg);
  const boat = await findBoat(cfg, botId);
  if (!boat) throw new Error("尚未创建云端桌面，请先启动");
  const ready = READY.has(boat.state) ? boat : await waitReady(cfg, boat.id);
  if (!ready) throw new Error("云端桌面未能在超时前就绪，请重试");
  boatHealth.personUsed(boat.id);
  return { joinUrl: await mintDesktopUrl(cfg, boat.id), state: ready.state ?? null };
}

export async function joinReadyBoat(cfg: AppConfig, botId: string) {
  cfg = snapshotBoatConfig(cfg);
  const boat = await findBoat(cfg, botId);
  if (!boat) throw Object.assign(new Error("尚未创建云端桌面，请先启动"), { status: 409 });
  if (!READY.has(boat.state)) {
    throw Object.assign(new Error("云端桌面正在启动或已休眠，请先停止机器人后再唤醒"), { status: 409 });
  }
  boatHealth.personUsed(boat.id);
  return { joinUrl: await mintDesktopUrl(cfg, boat.id), state: boat.state ?? null };
}

export async function sleepBoat(cfg: AppConfig, botId: string) {
  cfg = snapshotBoatConfig(cfg);
  const boat = await findBoat(cfg, botId);
  if (!boat) throw new Error("该机器人当前没有运行中的云端桌面");
  const stopped = await stopBoatSession(cfg, boat.id);
  if (!stopped.ok) throw Object.assign(new Error("休眠云端桌面失败"), { status: stopped.status });
  return { ok: true };
}

export async function execOnBoat(cfg: AppConfig, botId: string, command: string) {
  cfg = snapshotBoatConfig(cfg);
  if (command.length > MAX_REMOTE_COMMAND_LENGTH) {
    throw new RangeError(`command is too long (maximum ${MAX_REMOTE_COMMAND_LENGTH} characters)`);
  }
  const boat = await findBoat(cfg, botId);
  if (!boat) throw new Error("该机器人尚未创建云端桌面");
  const ready = READY.has(boat.state) ? boat : await waitReady(cfg, boat.id, 60_000);
  if (!ready) throw new Error("云端桌面未能就绪");
  const out = await runCommand(cfg, boat.id, isolatedRemoteCommand(command));
  return { exitCode: out.exitCode, stdout: out.stdout.slice(-4000), stderr: out.stderr.slice(-2000) };
}

const PANEL_PATH = "/tmp/ogb-panel.jpg";
export const PANEL_FRAME_WIDTH = 1920;
export const PANEL_FRAME_QUALITY = 85;
const PANEL_FRAME_FFMPEG_Q = 3;

export function panelShotCommand({ width = PANEL_FRAME_WIDTH, quality = PANEL_FRAME_QUALITY, framePath = PANEL_PATH, nativeSize = false } = {}): string {
  return [
    "export DISPLAY=${DISPLAY:-:0}",
    `f=${shellQuote(framePath)}`,
    'rm -f "$f"',
    'w=$(xdotool getdisplaygeometry 2>/dev/null | cut -d" " -f1)',
    'case "$w" in ""|*[!0-9]*) w=0;; esac',
    `scrot -o -p -q ${quality} "$f" 2>/dev/null || import -window root -quality ${quality} "$f" 2>/dev/null || ffmpeg -y -f x11grab -draw_mouse 1 -i "$DISPLAY" -frames:v 1 -q:v ${PANEL_FRAME_FFMPEG_Q} "$f" >/dev/null 2>&1`,
    ...(nativeSize ? [] : [`if [ "$w" -gt ${width} ] 2>/dev/null && command -v convert >/dev/null 2>&1; then convert "$f" -resize ${width}x -quality ${quality} "$f" 2>/dev/null || true; fi`]),
    'test -s "$f" && echo captured',
  ].join("; ");
}

export async function readFileBase64(cfg: AppConfig, boxId: string, path: string, _signal?: AbortSignal): Promise<string | null> {
  const conn = boatConnection(cfg);
  if (!conn) return null;
  return readE2bFileBase64(conn, boxId, path);
}

export async function screenshotBoat(cfg: AppConfig, botId: string, knownBoatId?: string, options?: { signal?: AbortSignal; nativeSize?: boolean }) {
  cfg = snapshotBoatConfig(cfg);
  const conn = boatConnection(cfg);
  if (!conn) throw new Error("尚未配置云端桌面 API 密钥");
  let boxId = knownBoatId;
  if (!boxId) {
    const boat = await findBoat(cfg, botId);
    if (!boat) throw new Error("该机器人尚未创建云端桌面");
    if (!READY.has(boat.state)) throw new Error(`云端桌面当前状态为 ${boat.state}`);
    boxId = boat.id;
  }
  try {
    return await takeE2bScreenshot(conn, boxId, { signal: options?.signal, nativeSize: options?.nativeSize });
  } catch (error) {
    options?.signal?.throwIfAborted();
    const message = error instanceof Error ? error.message : String(error);
    if (/unreachable|timeout|ECONNRESET|ETIMEDOUT/i.test(message)) throw new Error(CLOUD_COMPUTER_NO_ANSWER);
    throw error;
  }
}
