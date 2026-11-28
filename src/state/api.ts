import { noteRefusedRequest } from "../lib/session-ended";
import { forgetSharedSession } from "../lib/session-reuse";
import { serverErrorText } from "../lib/server-error";
import { serverFetch } from "../lib/relay-server";

export class ApiError extends Error {
  readonly status: number;
  readonly body?: Record<string, unknown>;
  constructor(message: string, status: number, body?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

type ApiInit = RequestInit & { timeoutMs?: number; background?: boolean };

export async function api<T = any>(path: string, init?: ApiInit): Promise<T> {
  const { timeoutMs, signal, background: _background, headers, ...rest } = init ?? {};
  const sent = new Headers(headers ?? { "content-type": "application/json" });
  const writes = (rest.method ?? "GET").toUpperCase() !== "GET";
  if (writes) forgetSharedSession();
  const res = await serverFetch(path, {
    ...rest,
    headers: sent,
    signal: timeoutMs === undefined
      ? signal
      : signal
        ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
  }).finally(() => { if (writes) forgetSharedSession(); });
  if (res.status === 401 || res.status === 403) forgetSharedSession();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = body?.error;
    const message = typeof error === "string" ? error : typeof error?.message === "string" ? error.message : `${res.status} ${res.statusText}`;
    const refused = new ApiError(serverErrorText(body, message), res.status, body);
    if (res.status === 401 || res.status === 403) noteRefusedRequest();
    throw refused;
  }
  return body;
}

export function snapshotArrays<T>(answer: T, ...keys: (keyof T)[]): T {
  for (const key of keys) if (!Array.isArray(answer[key])) throw new Error(`Invalid snapshot: ${String(key)} is not a list`);
  return answer;
}

const RETRY_REQUEST_MS = [2_000, 5_000, 15_000, 30_000];

export function retryRequest(wanted: () => boolean, attempt: () => Promise<unknown>): void {
  const run = (tries: number) => {
    attempt().catch(() => {
      if (wanted()) setTimeout(() => run(tries + 1), RETRY_REQUEST_MS[Math.min(tries, RETRY_REQUEST_MS.length - 1)]);
    });
  };
  run(0);
}
