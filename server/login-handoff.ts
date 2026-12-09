// "Also use on My Cloud": the desktop app's main process asks this server for one login's secrets, or a saved secret, to
// send to the person's own Cloud. The ask and the answer travel only over Electron's private utility-process port, which no page,
// bot, browser or other local process can reach (a plain Node server has no such port, so this never answers there).
// Nothing here is an HTTP answer, a log line or a chat message, and nothing is kept.
import type { LoginBots } from "../shared/logins.ts";
import type { VaultStore } from "./vault-store.ts";
import type { TotpKey } from "./totp.ts";

export const LOGIN_HANDOFF_REQUEST = "lantera:login-handoff";
export const LOGIN_HANDOFF_RESULT = "lantera:login-handoff-result";

export type LoginHandoffWhat = { kind: "login"; id: string } | { kind: "secret"; id: string } | { kind: "verify-secrets"; nonce: string };
/** For a move to the person's own Cloud: one connection's secrets, a code for that Cloud to act as this computer's
 * connected-apps account, or letting go of a sign-in that moved there (cloud-connections.ts). */
export type ConnectionHandoffWhat =
  | { kind: "connection"; id: string }
  | { kind: "composio-share"; for: string }
  | { kind: "connection-release"; id: string; digest: string }
  | { kind: "connection-fingerprints"; nonce: string };
export type ConnectionHandoffAnswer =
  | { ok: true; connection: object; digest?: string }
  | { ok: true; share: { code: string } }
  | { ok: true; release: { released: true } | { changed: true } }
  | { ok: true; secrets: Record<string, string> }
  | { ok: false; error: string };

/** A saved login as the Cloud's own POST /api/logins takes it: one sign-in address, the 2FA key as an otpauth:// address. */
export interface HandedLogin {
  site: string;
  exactHost: boolean;
  username: string;
  password: string;
  totp: string | null;
  bots: LoginBots;
}

/** A saved secret as the Cloud's own POST /api/vault/secrets takes it, under this computer's id. */
export interface HandedSecret {
  id: string;
  name: string;
  value: string;
  bots: LoginBots;
  source: "card" | "settings";
  refOnly?: true;
}

export type LoginHandoffAnswer =
  | { ok: true; login: HandedLogin }
  | { ok: true; secret: HandedSecret }
  | { ok: true; secrets: Record<string, string> }
  | { ok: false; error: string };
export type LoginHandoffResult = { type: typeof LOGIN_HANDOFF_RESULT; requestId: string } & (LoginHandoffAnswer | ConnectionHandoffAnswer);

const REQUEST_ID = /^[\w-]{8,64}$/u;
const LOGIN_ID = /^[\w-]{1,128}$/u;
const CONNECTION_ID = /^(?:mcp:[a-z][a-z0-9_-]{0,31}|key:\w{1,40}|composio|email)$/u;
const INSTALLATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const DIGEST = /^[0-9a-f]{64}$/u;

export function totpAddress(key: TotpKey): string {
  const query = new URLSearchParams({ secret: key.secret, algorithm: key.algorithm, digits: String(key.digits), period: String(key.period) });
  return `otpauth://totp/Lantera?${query}`;
}

/** What main may ask: a connection's fingerprints are asked only on its behalf, by a check of the credentials. */
type Ask = LoginHandoffWhat | Exclude<ConnectionHandoffWhat, { kind: "connection-fingerprints" }>;

function parse(raw: unknown): { requestId: string; what: Ask } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const message = raw as Record<string, unknown>;
  if (message.type !== LOGIN_HANDOFF_REQUEST || typeof message.requestId !== "string" || !REQUEST_ID.test(message.requestId)) return null;
  const what = message.what as Record<string, unknown> | null;
  if (what?.kind === "login" && typeof what.id === "string" && LOGIN_ID.test(what.id)) return { requestId: message.requestId, what: { kind: "login", id: what.id } };
  if (what?.kind === "secret" && typeof what.id === "string" && LOGIN_ID.test(what.id)) return { requestId: message.requestId, what: { kind: "secret", id: what.id } };
  if (what?.kind === "connection" && typeof what.id === "string" && CONNECTION_ID.test(what.id)) return { requestId: message.requestId, what: { kind: "connection", id: what.id } };
  if (what?.kind === "composio-share" && typeof what.for === "string" && INSTALLATION_ID.test(what.for)) return { requestId: message.requestId, what: { kind: "composio-share", for: what.for } };
  if (what?.kind === "connection-release" && typeof what.id === "string" && CONNECTION_ID.test(what.id) && typeof what.digest === "string" && DIGEST.test(what.digest)) {
    return { requestId: message.requestId, what: { kind: "connection-release", id: what.id, digest: what.digest } };
  }
  return null;
}

type HandoffStore = Pick<VaultStore, "changes" | "get" | "secret" | "listSecrets">;

export function answerLoginHandoff(store: HandoffStore, what: Exclude<LoginHandoffWhat, { kind: "verify-secrets" }>): LoginHandoffAnswer {
  if (what.kind === "secret") {
    const secret = store.secret(what.id);
    if (!secret || secret.person) return { ok: false, error: "This secret is no longer saved on this computer." };
    return { ok: true, secret: { id: secret.id, name: secret.name, value: secret.value, bots: secret.bots, source: secret.source, ...(secret.refOnly ? { refOnly: true } : {}) } };
  }
  const login = store.get(what.id);
  if (!login) return { ok: false, error: "This login is no longer saved on this computer." };
  return { ok: true, login: { site: login.hosts[0] ?? login.site, exactHost: login.exactHost, username: login.username, password: login.password,
    totp: login.totp ? totpAddress(login.totp) : null, bots: login.bots } };
}

/** True when the message was a handoff ask, answered or refused; anything else is left for the next handler. A
 * connection's ask is answered by `connections`, once its answer is ready. */
export function receiveLoginHandoff(raw: unknown, store: HandoffStore, post: (message: LoginHandoffResult) => boolean,
  connections?: (what: ConnectionHandoffWhat) => Promise<ConnectionHandoffAnswer>): boolean {
  if ((raw as { type?: unknown } | null)?.type !== LOGIN_HANDOFF_REQUEST) return false;
  const ask = parse(raw);
  if (!ask) return true;
  const { requestId, what } = ask;
  if (what.kind === "connection" || what.kind === "composio-share" || what.kind === "connection-release") {
    const refused: ConnectionHandoffAnswer = { ok: false, error: "This connection could not be read on this computer." };
    const answer = connections ? connections(what).catch((): ConnectionHandoffAnswer => refused) : Promise.resolve(refused);
    void answer.then((answered) => post({ type: LOGIN_HANDOFF_RESULT, requestId, ...answered }));
    return true;
  }
  if (what.kind === "verify-secrets") {
    post({ type: LOGIN_HANDOFF_RESULT, requestId, ok: false, error: "Cloud handoff verification is unavailable." });
    return true;
  }
  post({ type: LOGIN_HANDOFF_RESULT, requestId, ...answerLoginHandoff(store, what) });
  return true;
}
