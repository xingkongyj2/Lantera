import {
  AuthenticationError,
  CommandExitError,
  E2B,
  NotFoundError,
  RateLimitError,
  SandboxError,
  SandboxNotFoundError,
  SandboxNotRunningError,
  SandboxUnreachableError,
  TemplateNotFoundError,
  TimeoutError,
  type Sandbox as DesktopSandbox,
  type SandboxInfo,
} from "@e2b/desktop";
import {
  DEFAULT_ALIYUN_DESKTOP_TEMPLATE,
  DEFAULT_E2B_DESKTOP_TEMPLATE,
  resolveCloudSandboxEndpoint,
  type CloudSandboxConfigInput,
  type CloudSandboxProvider,
  type ResolvedCloudSandboxEndpoint,
} from "../shared/cloud-sandbox.ts";

export const E2B_SANDBOX_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$/;
export const E2B_IDLE_TIMEOUT_MS = 30 * 60 * 1_000;
const MAX_FRAME_BYTES = 8 * 1024 * 1024;
const PANEL_SHOT_PATH = "/tmp/lantera-frame.jpg";
const DEFAULT_RESOLUTION: [number, number] = [1280, 800];

export interface E2bConnectionConfig extends ResolvedCloudSandboxEndpoint {
  token: string;
}

export interface E2bSandboxRecord {
  id: string;
  name: string;
  state: string;
  rawStatus: string;
  templateId?: string;
  resourceUrl?: string;
  desktopAvailable: boolean;
}

interface CachedHandle {
  sandbox: DesktopSandbox;
  name?: string;
  streamUrl?: string;
  authKey?: string;
  updatedAt: number;
}

type E2bFactory = (opts: { apiKey: string; apiUrl: string; domain: string; requestTimeoutMs?: number }) => E2B;

let clientFactory: E2bFactory = (opts) => new E2B(opts);
const handleCache = new Map<string, CachedHandle>();
const nameCache = new Map<string, string>();
const inFlightTemplateBuilds = new Map<string, Promise<string>>();
const v1ApiUrls = new Set<string>();

export function setE2bClientFactoryForTests(factory?: E2bFactory): void {
  clientFactory = factory ?? ((opts) => new E2B(opts));
}

export function clearE2bCaches(sandboxId?: string): void {
  if (sandboxId) {
    for (const key of handleCache.keys()) {
      if (key.endsWith(`\0${sandboxId}`)) handleCache.delete(key);
    }
    nameCache.delete(sandboxId);
    return;
  }
  handleCache.clear();
  nameCache.clear();
  inFlightTemplateBuilds.clear();
  v1ApiUrls.clear();
}

export function rememberE2bSandboxName(sandboxId: string, name: string): void {
  if (!sandboxId || !name) return;
  nameCache.set(sandboxId, name);
}

export function resolveE2bConnection(
  token: string,
  config: CloudSandboxConfigInput = {},
  env: NodeJS.ProcessEnv = process.env,
): E2bConnectionConfig {
  return {
    token: token.trim(),
    ...resolveCloudSandboxEndpoint(config, env),
  };
}

function makeClient(conn: E2bConnectionConfig, requestTimeoutMs = 30_000): E2B {
  return clientFactory({
    apiKey: conn.token,
    apiUrl: conn.apiUrl,
    domain: conn.domain,
    requestTimeoutMs,
  });
}

function handleKey(conn: E2bConnectionConfig, sandboxId: string): string {
  return `${conn.apiUrl}\0${sandboxId}`;
}

export function mapE2bState(rawState: unknown): string {
  const lower = typeof rawState === "string" ? rawState.trim().toLowerCase() : "";
  switch (lower) {
    case "running":
    case "ready":
      return "running";
    case "paused":
    case "stopped":
      return "archived";
    case "pausing":
      return "archiving";
    case "starting":
    case "resuming":
    case "creating":
    case "provisioning":
      return "provisioning";
    case "killing":
    case "deleting":
      return "removing";
    case "killed":
    case "deleted":
      return "cancelled";
    default:
      return lower ? "unknown" : "running";
  }
}

export function classifyE2bError(error: unknown): {
  status: number;
  message: string;
  authRejected: boolean;
  notFound: boolean;
  rateLimited: boolean;
  quotaOrBilling: boolean;
  unanswered: boolean;
} {
  const statusFromErr = error instanceof SandboxError && typeof error.statusCode === "number"
    ? error.statusCode
    : typeof (error as { statusCode?: unknown })?.statusCode === "number"
      ? (error as { statusCode: number }).statusCode
      : typeof (error as { status?: unknown })?.status === "number"
        ? (error as { status: number }).status
        : 0;
  const message = error instanceof Error ? error.message : String(error);
  const authRejected = error instanceof AuthenticationError
    || statusFromErr === 401
    || statusFromErr === 403
    || /unauthorized|invalid api key|authentication|forbidden/i.test(message);
  const notFound = error instanceof SandboxNotFoundError
    || error instanceof NotFoundError
    || statusFromErr === 404
    || /sandbox.*not found|does not exist/i.test(message);
  const rateLimited = error instanceof RateLimitError || statusFromErr === 429 || /rate limit|too many requests/i.test(message);
  const quotaOrBilling = statusFromErr === 402
    || /quota|balance|insufficient|billing|credit|limit exceeded|overdue|arrear/i.test(message);
  const unanswered = error instanceof SandboxUnreachableError
    || error instanceof TimeoutError
    || statusFromErr === 502
    || statusFromErr === 503
    || statusFromErr === 504
    || (statusFromErr >= 520 && statusFromErr <= 529)
    || /ECONNRESET|ETIMEDOUT|ECONNREFUSED|fetch failed|network/i.test(message);
  const status = statusFromErr || (authRejected ? 401 : notFound ? 404 : rateLimited ? 429 : quotaOrBilling ? 402 : unanswered ? 503 : 500);
  return { status, message, authRejected, notFound, rateLimited, quotaOrBilling, unanswered };
}

function providerDisplayName(provider: CloudSandboxProvider): string {
  if (provider === "aliyun") return "阿里云 Agent Sandbox 极速版";
  if (provider === "ppio") return "PPIO 派欧云沙箱";
  return "E2B 云端桌面";
}

function rejectedKeyMessage(provider: CloudSandboxProvider, token: string): string {
  if (provider === "aliyun") {
    if (token.startsWith("sk_")) {
      return "该密钥以 sk_ 开头，看起来是 PPIO 派欧云密钥。请先将上方服务商切换为「PPIO 派欧云」，或改填阿里云 Agent Sandbox 极速版以 e2b_ 开头的 API Key。";
    }
    return token.startsWith("e2b_")
      ? "阿里云 Agent Sandbox 极速版拒绝了该 API Key（可能已失效、被禁用，或与当前选择的地域不一致）。请检查地域或在控制台「极速版 → API Keys」重新创建。"
      : "该内容不像阿里云 Agent Sandbox 极速版 API Key（通常以 e2b_ 开头）。请前往阿里云控制台「极速版 → API Keys」创建并复制。";
  }
  if (provider === "ppio") {
    if (token.startsWith("e2b_")) {
      return "该密钥以 e2b_ 开头，看起来是阿里云或 E2B 官方密钥。请先将上方服务商切换为「阿里云 Agent Sandbox」或「自定义 E2B」，或改填 PPIO 以 sk_ 开头的 API Key。";
    }
    return token.startsWith("sk_")
      ? "PPIO 派欧云拒绝了该 API Key（可能已失效或被禁用）。请前往 PPIO 控制台「设置 → 密钥管理」重新创建并复制。"
      : "该内容不像 PPIO 派欧云 API Key（通常以 sk_ 开头）。请前往 PPIO 控制台「设置 → 密钥管理」创建并复制。";
  }
  return "云端桌面服务拒绝了该 API Key，请检查密钥与自定义域名是否正确。";
}

export async function verifyE2bToken(
  token: string,
  config: CloudSandboxConfigInput = {},
): Promise<{ ok: true } | { ok: false; message: string; rejected?: true }> {
  const conn = resolveE2bConnection(token, config);
  if (!conn.token) return { ok: false, rejected: true, message: "请输入 API Key。" };
  const client = makeClient(conn, 20_000);
  try {
    const paginator = client.Sandbox.list({ limit: 1 });
    await paginator.nextItems();
    return { ok: true };
  } catch (error) {
    const info = classifyE2bError(error);
    if (info.authRejected) {
      return { ok: false, rejected: true, message: rejectedKeyMessage(conn.provider, conn.token) };
    }
    if (info.unanswered) {
      return {
        ok: false,
        message: `无法连接 ${providerDisplayName(conn.provider)}（${conn.domain}），请检查网络或地域设置后重试。`,
      };
    }
    return {
      ok: false,
      message: `${providerDisplayName(conn.provider)}校验失败：${info.message || `HTTP ${info.status}`}`,
    };
  }
}

function sandboxRecordFromInfo(info: SandboxInfo): E2bSandboxRecord {
  const metaName = typeof info.metadata?.name === "string" ? info.metadata.name.trim() : "";
  const name = metaName || nameCache.get(info.sandboxId) || info.name || "";
  if (name) nameCache.set(info.sandboxId, name);
  const rawStatus = String(info.state ?? "running");
  const state = mapE2bState(rawStatus);
  return {
    id: info.sandboxId,
    name,
    state,
    rawStatus,
    templateId: info.templateId,
    desktopAvailable: state === "running",
  };
}

export async function listE2bSandboxes(
  conn: E2bConnectionConfig,
  options: { metadata?: Record<string, string>; maxPages?: number; pageSize?: number } = {},
): Promise<{ ok: true; sandboxes: E2bSandboxRecord[] } | { ok: false; status: number; message: string; authRejected: boolean; unreachable?: boolean }> {
  const client = makeClient(conn, 20_000);
  const sandboxes: E2bSandboxRecord[] = [];
  const maxPages = options.maxPages ?? 10;
  const paginator = client.Sandbox.list({
    limit: options.pageSize ?? 100,
    query: {
      state: ["running", "paused"],
      ...(options.metadata ? { metadata: options.metadata } : {}),
    },
  });
  try {
    for (let page = 0; page < maxPages && paginator.hasNext; page += 1) {
      const items = await paginator.nextItems();
      for (const item of items) sandboxes.push(sandboxRecordFromInfo(item));
    }
    return { ok: true, sandboxes };
  } catch (error) {
    const info = classifyE2bError(error);
    return {
      ok: false,
      status: info.status,
      message: info.unanswered
        ? `无法连接 ${providerDisplayName(conn.provider)}，请检查网络后刷新重试。`
        : info.message || `HTTP ${info.status}`,
      authRejected: info.authRejected,
      ...(info.unanswered ? { unreachable: true } : {}),
    };
  }
}

export async function getE2bSandbox(
  conn: E2bConnectionConfig,
  sandboxId: string,
): Promise<{ ok: true; sandbox: E2bSandboxRecord | null } | { ok: false; status: number; message: string; authRejected: boolean; unreachable?: boolean }> {
  const client = makeClient(conn, 20_000);
  try {
    const info = await client.Sandbox.getInfo(sandboxId);
    const record = sandboxRecordFromInfo(info);
    if (record.state === "cancelled") return { ok: true, sandbox: null };
    return { ok: true, sandbox: record };
  } catch (error) {
    const info = classifyE2bError(error);
    if (info.notFound) {
      clearE2bCaches(sandboxId);
      return { ok: true, sandbox: null };
    }
    return {
      ok: false,
      status: info.status,
      message: info.unanswered
        ? `无法连接 ${providerDisplayName(conn.provider)} 查询云桌面状态。`
        : info.message || `HTTP ${info.status}`,
      authRejected: info.authRejected,
      ...(info.unanswered ? { unreachable: true } : {}),
    };
  }
}

async function findExistingAliyunDesktopTemplate(client: E2B, preferredName: string): Promise<string | null> {
  try {
    const detail = await client.Template.getInfo(preferredName);
    if (detail?.defaultBuild?.status === "ready" || detail?.buildStatus === "ready") {
      return detail.names?.[0] || detail.templateId || preferredName;
    }
  } catch (error) {
    if (!(error instanceof TemplateNotFoundError || error instanceof NotFoundError)) {
      const info = classifyE2bError(error);
      if (info.authRejected) throw error;
    }
  }
  try {
    const paginator = client.Template.list({ limit: 50 });
    if (paginator.hasNext) {
      const templates = await paginator.nextItems();
      const candidates = [preferredName, DEFAULT_ALIYUN_DESKTOP_TEMPLATE, DEFAULT_E2B_DESKTOP_TEMPLATE];
      for (const candidate of candidates) {
        const matched = templates.find((tpl) => {
          const ready = tpl.buildStatus === "ready";
          if (!ready) return false;
          const names = Array.isArray(tpl.names) ? tpl.names : [];
          return tpl.templateId === candidate || names.some((n) => n === candidate || n.endsWith(`/${candidate}`));
        });
        if (matched) return matched.names?.[0] || matched.templateId;
      }
    }
  } catch (error) {
    const info = classifyE2bError(error);
    if (info.authRejected) throw error;
  }
  return null;
}

export async function ensureE2bDesktopTemplate(conn: E2bConnectionConfig): Promise<string> {
  if (conn.provider !== "aliyun" || conn.explicitTemplate) return conn.template;

  const client = makeClient(conn, 60_000);
  const existing = await findExistingAliyunDesktopTemplate(client, conn.template);
  if (existing) return existing;

  const buildKey = `${conn.apiUrl}\0${conn.template}`;
  const inFlight = inFlightTemplateBuilds.get(buildKey);
  if (inFlight) return inFlight;

  const building = (async () => {
    try {
      const built = await client.Template.build(
        client.Template().fromImage(conn.desktopImage),
        conn.template,
        { cpuCount: 4, memoryMB: 8192 },
      );
      return built.alias || built.templateId || conn.template;
    } catch (error) {
      const info = classifyE2bError(error);
      throw Object.assign(
        new Error(
          `阿里云 Agent Sandbox 自动构建桌面模板「${conn.template}」失败（${info.message || `HTTP ${info.status}`}）。你也可以在控制台「极速版 → 模板市场 → Desktop」创建一个桌面模板，然后在设置中填写该模板名。`,
        ),
        { status: info.status },
      );
    } finally {
      inFlightTemplateBuilds.delete(buildKey);
    }
  })();

  inFlightTemplateBuilds.set(buildKey, building);
  return building;
}

async function ensureX11Ready(desktop: DesktopSandbox): Promise<void> {
  const check = await desktop.commands.run("xdpyinfo -display :0 >/dev/null 2>&1 && pgrep -x xfwm4 >/dev/null 2>&1 && echo ok").catch(() => null);
  if (check && check.stdout.includes("ok")) return;
  await desktop.commands.run(
    "export DISPLAY=:0; xdpyinfo -display :0 >/dev/null 2>&1 || (Xvfb :0 -ac -screen 0 1280x800x24 -retro -dpi 96 -nolisten tcp -nolisten unix >/tmp/xvfb.log 2>&1 &); " +
      "for i in 1 2 3 4 5 6 7 8 9 10; do xdpyinfo -display :0 >/dev/null 2>&1 && break; sleep 0.5; done; " +
      "pgrep -x xfce4-session >/dev/null 2>&1 || (startxfce4 >/tmp/xfce4.log 2>&1 &)",
    { timeoutMs: 25_000 },
  ).catch(() => undefined);
}

interface V1SandboxResponse {
  sandboxID?: string;
  domain?: string | null;
  envdVersion?: string;
  envdAccessToken?: string | null;
  trafficAccessToken?: string | null;
}

type DesktopSandboxCtor = new (opts: Record<string, unknown>) => DesktopSandbox & {
  _start?: (display: string, opts?: { resolution?: [number, number]; dpi?: number }) => Promise<void>;
};

function isV2CreateUnsupported(info: ReturnType<typeof classifyE2bError>): boolean {
  return info.status === 405
    || (info.status === 400 && /method not allowed|no matching operation/i.test(info.message))
    || (info.status === 404 && /no matching operation|route|not found/i.test(info.message) && !/template/i.test(info.message));
}

function isV2ConnectUnsupported(info: ReturnType<typeof classifyE2bError>): boolean {
  return info.status === 404
    || info.status === 405
    || (info.status === 400 && /method not allowed|no matching operation/i.test(info.message));
}

// e2b@2.67+ calls POST /v2/sandboxes and /v2/sandboxes/{id}/connect, whereas
// E2B v1-compatible backends (e.g. PPIO api.sandbox.ppio.cn) serve /sandboxes.
async function v1SandboxRequest(
  conn: E2bConnectionConfig,
  path: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<V1SandboxResponse> {
  const res = await fetch(`${conn.apiUrl}${path}`, {
    method: "POST",
    headers: {
      "X-API-KEY": conn.token,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const msg = typeof parsed?.message === "string"
      ? `${res.status}: ${parsed.message}`
      : text.trim() || `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) throw new AuthenticationError(msg);
    if (res.status === 404) throw new SandboxNotFoundError(msg);
    if (res.status === 429) throw new RateLimitError(msg);
    const err = new SandboxError(msg);
    err.statusCode = res.status;
    throw err;
  }
  return (parsed ?? {}) as V1SandboxResponse;
}

function instantiateDesktopSandbox(
  conn: E2bConnectionConfig,
  client: E2B,
  data: V1SandboxResponse,
  fallbackSandboxId?: string,
): DesktopSandbox & {
  _start?: (display: string, opts?: { resolution?: [number, number]; dpi?: number }) => Promise<void>;
} {
  const sandboxId = data.sandboxID || fallbackSandboxId;
  if (!sandboxId) throw new SandboxError("云端桌面服务未返回 sandboxID");
  const SandboxCtor = client.Sandbox as unknown as DesktopSandboxCtor;
  return new SandboxCtor({
    apiKey: conn.token,
    apiUrl: conn.apiUrl,
    domain: conn.domain,
    requestTimeoutMs: 60_000,
    sandboxId,
    sandboxDomain: data.domain || conn.domain,
    envdVersion: data.envdVersion || "0.2.0",
    ...(data.envdAccessToken ? { envdAccessToken: data.envdAccessToken } : {}),
    ...(data.trafficAccessToken ? { trafficAccessToken: data.trafficAccessToken } : {}),
  });
}

async function createV1DesktopSandbox(
  conn: E2bConnectionConfig,
  client: E2B,
  template: string,
  opts: { metadata: Record<string, string>; timeoutMs: number },
): Promise<DesktopSandbox> {
  const timeoutSeconds = Math.max(1, Math.ceil(opts.timeoutMs / 1_000));
  const baseBody: Record<string, unknown> = {
    templateID: template,
    timeout: timeoutSeconds,
    metadata: opts.metadata,
    envVars: { DISPLAY: ":0" },
  };
  let data: V1SandboxResponse;
  try {
    data = await v1SandboxRequest(conn, "/sandboxes", { ...baseBody, autoPause: true }, 90_000);
  } catch (error) {
    const info = classifyE2bError(error);
    if (info.status === 400 && /autoPause|enableAutoPause|snapshot|pause/i.test(info.message)) {
      data = await v1SandboxRequest(conn, "/sandboxes", baseBody, 90_000);
    } else {
      throw error;
    }
  }
  const desktop = instantiateDesktopSandbox(conn, client, data);
  try {
    if (typeof desktop._start === "function") {
      await desktop._start(":0", { resolution: DEFAULT_RESOLUTION, dpi: 96 });
    }
  } catch (error) {
    await desktop.kill().catch(() => undefined);
    throw error;
  }
  v1ApiUrls.add(conn.apiUrl);
  return desktop;
}

async function connectV1DesktopSandbox(
  conn: E2bConnectionConfig,
  client: E2B,
  sandboxId: string,
  timeoutMs: number,
): Promise<DesktopSandbox> {
  const timeoutSeconds = Math.max(1, Math.ceil(timeoutMs / 1_000));
  const data = await v1SandboxRequest(
    conn,
    `/sandboxes/${encodeURIComponent(sandboxId)}/connect`,
    { timeout: timeoutSeconds },
    60_000,
  );
  v1ApiUrls.add(conn.apiUrl);
  return instantiateDesktopSandbox(conn, client, data, sandboxId);
}

export async function connectE2bDesktop(conn: E2bConnectionConfig, sandboxId: string): Promise<DesktopSandbox> {
  const key = handleKey(conn, sandboxId);
  const cached = handleCache.get(key);
  if (cached) {
    cached.updatedAt = Date.now();
    return cached.sandbox;
  }
  const client = makeClient(conn, 60_000);
  let desktop: DesktopSandbox;
  if (v1ApiUrls.has(conn.apiUrl) && typeof client.Sandbox === "function") {
    desktop = await connectV1DesktopSandbox(conn, client, sandboxId, E2B_IDLE_TIMEOUT_MS);
  } else {
    try {
      desktop = await client.Sandbox.connect(sandboxId, { timeoutMs: E2B_IDLE_TIMEOUT_MS });
    } catch (error) {
      const info = classifyE2bError(error);
      if (isV2ConnectUnsupported(info) && typeof client.Sandbox === "function") {
        try {
          desktop = await connectV1DesktopSandbox(conn, client, sandboxId, E2B_IDLE_TIMEOUT_MS);
        } catch (v1Error) {
          const v1Info = classifyE2bError(v1Error);
          if (info.notFound && (v1Info.notFound || v1Info.status === 405 || v1Info.status === 400)) throw error;
          throw v1Error;
        }
      } else {
        throw error;
      }
    }
  }
  handleCache.set(key, {
    sandbox: desktop,
    name: nameCache.get(sandboxId),
    updatedAt: Date.now(),
  });
  return desktop;
}

export async function ensureE2bDesktopStreamUrl(conn: E2bConnectionConfig, sandboxId: string): Promise<string> {
  const desktop = await connectE2bDesktop(conn, sandboxId);
  const key = handleKey(conn, sandboxId);
  const cached = handleCache.get(key);

  if (cached?.streamUrl && cached.authKey) {
    const alive = await desktop.commands.run("pgrep -x x11vnc >/dev/null && (ss -tln 2>/dev/null || netstat -tuln 2>/dev/null) | grep -q ':6080 ' && echo ok")
      .then((res) => res.stdout.includes("ok"))
      .catch(() => false);
    if (alive) return cached.streamUrl;
  }

  await ensureX11Ready(desktop);
  await desktop.commands.run("pkill -x x11vnc 2>/dev/null || true; pkill -f novnc_proxy 2>/dev/null || true; pkill -f websockify 2>/dev/null || true", { timeoutMs: 10_000 }).catch(() => undefined);
  await desktop.stream.start({ requireAuth: true });
  const novncHandle = (desktop.stream as unknown as { novncHandle?: { disconnect?: () => Promise<void> } }).novncHandle;
  await novncHandle?.disconnect?.().catch(() => undefined);
  const authKey = desktop.stream.getAuthKey();
  const streamUrl = desktop.stream.getUrl({ authKey, autoConnect: true, resize: "scale" });
  handleCache.set(key, {
    sandbox: desktop,
    name: cached?.name ?? nameCache.get(sandboxId),
    streamUrl,
    authKey,
    updatedAt: Date.now(),
  });
  return streamUrl;
}

export async function createE2bSandbox(
  conn: E2bConnectionConfig,
  options: { name: string; botId: string; timeoutMs?: number },
): Promise<
  | { ok: true; sandbox: E2bSandboxRecord }
  | { ok: false; status: number; message: string; authRejected: boolean; quotaOrBilling: boolean; rateLimited: boolean }
> {
  try {
    const template = await ensureE2bDesktopTemplate(conn);
    const client = makeClient(conn, 90_000);
    const baseOpts = {
      metadata: { app: "lantera", name: options.name, owner: options.botId },
      timeoutMs: options.timeoutMs ?? E2B_IDLE_TIMEOUT_MS,
      resolution: DEFAULT_RESOLUTION,
      dpi: 96,
    };
    let desktop: DesktopSandbox;
    if (v1ApiUrls.has(conn.apiUrl) && typeof client.Sandbox === "function") {
      desktop = await createV1DesktopSandbox(conn, client, template, {
        metadata: baseOpts.metadata,
        timeoutMs: baseOpts.timeoutMs,
      });
    } else {
      try {
        desktop = await client.Sandbox.create(template, {
          ...baseOpts,
          lifecycle: { onTimeout: "pause", autoResume: true },
        });
      } catch (error) {
        const info = classifyE2bError(error);
        if (isV2CreateUnsupported(info) && typeof client.Sandbox === "function") {
          desktop = await createV1DesktopSandbox(conn, client, template, {
            metadata: baseOpts.metadata,
            timeoutMs: baseOpts.timeoutMs,
          });
        } else if (info.status === 400 && /lifecycle|onTimeout|autoResume|autoPause|enableAutoPause|snapshot|pause/i.test(info.message)) {
          desktop = await client.Sandbox.create(template, baseOpts);
        } else {
          throw error;
        }
      }
    }
    const sandboxId = desktop.sandboxId;
    nameCache.set(sandboxId, options.name);
    handleCache.set(handleKey(conn, sandboxId), { sandbox: desktop, name: options.name, updatedAt: Date.now() });
    const resourceUrl = await ensureE2bDesktopStreamUrl(conn, sandboxId).catch(() => undefined);
    return {
      ok: true,
      sandbox: {
        id: sandboxId,
        name: options.name,
        state: "running",
        rawStatus: "running",
        templateId: template,
        resourceUrl,
        desktopAvailable: true,
      },
    };
  } catch (error) {
    const info = classifyE2bError(error);
    return {
      ok: false,
      status: info.status,
      message: info.message || `HTTP ${info.status}`,
      authRejected: info.authRejected,
      quotaOrBilling: info.quotaOrBilling,
      rateLimited: info.rateLimited,
    };
  }
}

export async function pauseOrKillE2bSandbox(
  conn: E2bConnectionConfig,
  sandboxId: string,
): Promise<{ ok: true; action: "paused" | "killed" } | { ok: false; status: number; message: string }> {
  const client = makeClient(conn, 45_000);
  try {
    await client.Sandbox.pause(sandboxId);
    handleCache.delete(handleKey(conn, sandboxId));
    return { ok: true, action: "paused" };
  } catch (error) {
    const info = classifyE2bError(error);
    if (info.notFound) {
      clearE2bCaches(sandboxId);
      return { ok: true, action: "killed" };
    }
    if (info.status === 400 || info.status === 403 || info.status === 405 || info.status === 501) {
      const killed = await killE2bSandbox(conn, sandboxId);
      if (killed.ok) return { ok: true, action: "killed" };
      return killed;
    }
    return { ok: false, status: info.status, message: info.message || `HTTP ${info.status}` };
  }
}

export async function killE2bSandbox(
  conn: E2bConnectionConfig,
  sandboxId: string,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const client = makeClient(conn, 45_000);
  try {
    await client.Sandbox.kill(sandboxId);
    clearE2bCaches(sandboxId);
    return { ok: true };
  } catch (error) {
    const info = classifyE2bError(error);
    if (info.notFound) {
      clearE2bCaches(sandboxId);
      return { ok: true };
    }
    return { ok: false, status: info.status, message: info.message || `HTTP ${info.status}` };
  }
}

export async function keepAliveE2bSandbox(conn: E2bConnectionConfig, sandboxId: string): Promise<void> {
  const client = makeClient(conn, 15_000);
  await client.Sandbox.setTimeout(sandboxId, E2B_IDLE_TIMEOUT_MS).catch(() => undefined);
}

export async function executeE2bShell(
  conn: E2bConnectionConfig,
  sandboxId: string,
  command: string,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<{ ok: boolean; exitCode: number | null; stdout: string; stderr: string; unanswered?: true; busy?: true }> {
  const timeoutMs = Math.min(Math.max(1_000, options.timeoutMs ?? 60_000), 120_000);
  try {
    const desktop = await connectE2bDesktop(conn, sandboxId);
    const result = await desktop.commands.run(command, {
      timeoutMs,
      envs: { DISPLAY: ":0" },
    });
    return {
      ok: result.exitCode === 0,
      exitCode: result.exitCode,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
    };
  } catch (error) {
    if (error instanceof CommandExitError) {
      return {
        ok: false,
        exitCode: error.exitCode,
        stdout: error.stdout ?? "",
        stderr: error.stderr || error.message,
      };
    }
    if (error instanceof SandboxNotRunningError) {
      handleCache.delete(handleKey(conn, sandboxId));
    }
    const info = classifyE2bError(error);
    if (info.unanswered) {
      return {
        ok: false,
        exitCode: null,
        stdout: "",
        stderr: info.message,
        unanswered: true,
        ...(info.status === 503 ? { busy: true as const } : {}),
      };
    }
    return {
      ok: false,
      exitCode: 1,
      stdout: "",
      stderr: info.message,
    };
  }
}

function detectImageFormat(bytes: Uint8Array): "jpeg" | "png" {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  return "png";
}

export async function takeE2bScreenshot(
  conn: E2bConnectionConfig,
  sandboxId: string,
  options: { signal?: AbortSignal; nativeSize?: boolean } = {},
): Promise<{ png: string; format: "jpeg" | "png" }> {
  const desktop = await connectE2bDesktop(conn, sandboxId);
  try {
    const quality = options.nativeSize ? 92 : 82;
    const capture = await desktop.commands.run(
      `export DISPLAY=\${DISPLAY:-:0}; rm -f ${PANEL_SHOT_PATH}; scrot -o -p -q ${quality} ${PANEL_SHOT_PATH} 2>/dev/null && test -s ${PANEL_SHOT_PATH} && echo ok`,
      { timeoutMs: 20_000 },
    );
    if (capture.stdout.includes("ok")) {
      const bytes = await desktop.files.read(PANEL_SHOT_PATH, { format: "bytes" });
      if (bytes.byteLength > 0 && bytes.byteLength <= MAX_FRAME_BYTES) {
        return { png: Buffer.from(bytes).toString("base64"), format: detectImageFormat(bytes) };
      }
    }
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error instanceof SandboxNotRunningError) {
      handleCache.delete(handleKey(conn, sandboxId));
      throw error;
    }
  }
  const bytes = await desktop.screenshot("bytes");
  if (bytes.byteLength === 0) throw new Error("云端桌面返回了空白截屏画面");
  if (bytes.byteLength > MAX_FRAME_BYTES) throw new Error("the cloud computer's frame exceeds the 8 MB limit");
  return { png: Buffer.from(bytes).toString("base64"), format: detectImageFormat(bytes) };
}

export async function readE2bFileBytes(conn: E2bConnectionConfig, sandboxId: string, remotePath: string): Promise<Uint8Array> {
  const desktop = await connectE2bDesktop(conn, sandboxId);
  return desktop.files.read(remotePath, { format: "bytes" });
}

export async function readE2bFileBase64(conn: E2bConnectionConfig, sandboxId: string, remotePath: string): Promise<string | null> {
  try {
    const bytes = await readE2bFileBytes(conn, sandboxId, remotePath);
    if (bytes.byteLength > MAX_FRAME_BYTES) throw new Error("the cloud computer's frame exceeds the 8 MB limit");
    return Buffer.from(bytes).toString("base64");
  } catch (error) {
    if (error instanceof Error && error.message.includes("8 MB limit")) throw error;
    return null;
  }
}

export async function writeE2bFileBytes(conn: E2bConnectionConfig, sandboxId: string, remotePath: string, data: Uint8Array): Promise<void> {
  const desktop = await connectE2bDesktop(conn, sandboxId);
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  await desktop.files.write(remotePath, copy.buffer);
}

const KEY_ALIASES: Record<string, string> = {
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  shift: "shift",
  meta: "meta",
  super: "super",
  cmd: "cmd",
  command: "cmd",
  win: "win",
  windows: "win",
  return: "enter",
  enter: "enter",
  esc: "esc",
  escape: "esc",
  tab: "tab",
  space: "space",
  backspace: "backspace",
  delete: "delete",
  del: "del",
  insert: "insert",
  home: "home",
  end: "end",
  pageup: "page_up",
  page_up: "page_up",
  pagedown: "page_down",
  page_down: "page_down",
  arrowup: "up",
  up: "up",
  arrowdown: "down",
  down: "down",
  arrowleft: "left",
  left: "left",
  arrowright: "right",
  right: "right",
};

export function normalizeE2bKeys(keySpec: string | readonly string[]): string[] {
  const parts = Array.isArray(keySpec)
    ? [...keySpec]
    : String(keySpec).split("+").map((part) => part.trim()).filter(Boolean);
  return parts.map((raw) => {
    const lower = raw.toLowerCase();
    return KEY_ALIASES[lower] ?? lower;
  });
}
