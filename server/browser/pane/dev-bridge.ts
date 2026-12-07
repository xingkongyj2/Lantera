// Dev-only loopback bridge that lets `pnpm dev:desktop` attach Electron's native WebContentsView panes
// to a separately launched `pnpm dev:server` process using the same PanePort protocol as packaged utilityProcess.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";

import { WebSocket, WebSocketServer } from "ws";

import { writeFileAtomic } from "../../atomic.ts";
import type { PendingUpgrade } from "../../routes/upgrades.ts";
import { browserRoot } from "../chrome/profile.ts";
import type { PanePort } from "./link.ts";

export const DEV_PANE_PATH = "/api/dev/browser-pane";
export const DEV_PANE_TOKEN_HEADER = "x-lantera-dev-pane-token";
const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;

export function devPaneBridgeFile(dataDir: string): string {
  return join(browserRoot(dataDir), "dev-pane-bridge.json");
}

function isLoopbackAddress(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function tokenMatches(actual: string | string[] | undefined, expected: string): boolean {
  if (typeof actual !== "string") return false;
  const a = Buffer.from(actual, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface DevPaneBridge {
  readonly port: PanePort;
  readonly token: string;
  readonly filePath: string;
  connected(): boolean;
  /** Security: accepts only loopback, Origin-less upgrades presenting this server run's 0o600 bridge token. */
  acceptUpgrade(req: IncomingMessage, pending: PendingUpgrade): boolean;
  close(): void;
}

export function createDevPaneBridge({
  dataDir,
  port: serverPort,
  onConnectionChange,
  log = () => {},
}: {
  dataDir: string;
  port: number;
  onConnectionChange?: (connected: boolean) => void;
  log?: (line: string) => void;
}): DevPaneBridge {
  const token = randomBytes(32).toString("hex");
  const filePath = devPaneBridgeFile(dataDir);
  mkdirSync(browserRoot(dataDir), { recursive: true, mode: 0o700 });
  writeFileAtomic(filePath, JSON.stringify({ pid: process.pid, port: serverPort, token }, null, 2), { mode: 0o600 });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });
  const listeners = new Set<(event: { data?: unknown }) => void>();
  let activeSocket: WebSocket | null = null;
  let closed = false;

  const port: PanePort = {
    on(event, listener) {
      if (event === "message") listeners.add(listener);
    },
    postMessage(message) {
      if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) return;
      try {
        activeSocket.send(JSON.stringify(message));
      } catch (error) {
        log(`dev pane bridge send failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  };

  return {
    port,
    token,
    filePath,
    connected() {
      return !closed && activeSocket !== null && activeSocket.readyState === WebSocket.OPEN;
    },
    acceptUpgrade(req, pending) {
      if (closed) return false;
      if (!isLoopbackAddress(req.socket.remoteAddress)) return false;
      // Reject browser-originated WebSocket handshakes; only the Electron main process connects here.
      if (req.headers.origin !== undefined) return false;
      if (!tokenMatches(req.headers[DEV_PANE_TOKEN_HEADER], token)) return false;

      pending.release();
      wss.handleUpgrade(req, pending.socket, pending.head, (ws) => {
        if (closed) {
          ws.close();
          return;
        }
        const previous = activeSocket;
        activeSocket = ws;
        if (previous && previous !== ws) {
          try { previous.close(); } catch {}
        }
        ws.on("message", (raw) => {
          if (activeSocket !== ws) return;
          try {
            const text = typeof raw === "string" ? raw : Buffer.isBuffer(raw) ? raw.toString("utf8") : Buffer.concat(raw as Buffer[]).toString("utf8");
            const data: unknown = JSON.parse(text);
            for (const listener of listeners) listener({ data });
          } catch (error) {
            log(`dev pane bridge message ignored: ${error instanceof Error ? error.message : String(error)}`);
          }
        });
        ws.on("close", () => {
          if (activeSocket !== ws) return;
          activeSocket = null;
          onConnectionChange?.(false);
        });
        ws.on("error", () => {
          try { ws.close(); } catch {}
        });
        onConnectionChange?.(true);
      });
      return true;
    },
    close() {
      if (closed) return;
      closed = true;
      const socket = activeSocket;
      activeSocket = null;
      if (socket) {
        try { socket.close(); } catch {}
      }
      try { wss.close(); } catch {}
      try {
        const raw = JSON.parse(readFileSync(filePath, "utf8")) as { token?: unknown };
        if (raw.token === token) rmSync(filePath, { force: true });
      } catch {}
    },
  };
}
