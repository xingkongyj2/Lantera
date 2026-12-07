// Dev-only Electron main client that attaches browserPanes to an external `pnpm dev:server` process
// over the loopback-only authenticated WebSocket bridge.
import fs from "node:fs";
import path from "node:path";
import WebSocket from "ws";

export const DEV_PANE_PATH = "/api/dev/browser-pane";
export const DEV_PANE_TOKEN_HEADER = "x-lantera-dev-pane-token";
const RECONNECT_MS = 1_500;
const INITIAL_WAIT_MS = 1_500;
const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;

function readBridgeInfo(filePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const port = Number(parsed.port);
    const token = typeof parsed.token === "string" ? parsed.token.trim() : "";
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) return null;
    return { port, token };
  } catch {
    return null;
  }
}

export function createDevPaneBridgeClient({
  dataDir,
  browserPanes,
  createSocket = (url, options) => new WebSocket(url, options),
  reconnectMs = RECONNECT_MS,
  initialWaitMs = INITIAL_WAIT_MS,
  log = () => {},
}) {
  const filePath = path.join(dataDir, "browser", "dev-pane-bridge.json");
  let stopped = false;
  let socket = null;
  let currentProc = null;
  let timer = null;
  let settledInitial = false;
  let resolveInitial = () => {};

  const finishInitial = () => {
    if (settledInitial) return;
    settledInitial = true;
    resolveInitial();
  };

  const scheduleReconnect = () => {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      connect();
    }, reconnectMs);
    timer.unref?.();
  };

  const connect = () => {
    if (stopped || socket) return;
    const info = readBridgeInfo(filePath);
    if (!info) {
      scheduleReconnect();
      return;
    }
    let ws;
    try {
      ws = createSocket(`ws://127.0.0.1:${info.port}${DEV_PANE_PATH}`, {
        headers: { [DEV_PANE_TOKEN_HEADER]: info.token },
        maxPayload: MAX_PAYLOAD_BYTES,
      });
    } catch (error) {
      log(`dev pane bridge connect failed: ${error?.message ?? error}`);
      scheduleReconnect();
      return;
    }
    socket = ws;
    const proc = {
      postMessage(message) {
        if (ws.readyState !== WebSocket.OPEN) return;
        try {
          ws.send(JSON.stringify(message));
        } catch (error) {
          log(`dev pane bridge send failed: ${error?.message ?? error}`);
        }
      },
    };

    ws.on("open", () => {
      if (stopped || socket !== ws) {
        try { ws.close(); } catch {}
        return;
      }
      currentProc = proc;
      browserPanes.attach(proc);
      finishInitial();
    });

    ws.on("message", (raw) => {
      if (stopped || currentProc !== proc) return;
      try {
        const text = typeof raw === "string" ? raw : Buffer.isBuffer(raw) ? raw.toString("utf8") : Buffer.concat(raw).toString("utf8");
        browserPanes.receive(proc, JSON.parse(text));
      } catch (error) {
        log(`dev pane bridge message ignored: ${error?.message ?? error}`);
      }
    });

    const onDisconnect = () => {
      if (socket !== ws) return;
      socket = null;
      if (currentProc === proc) {
        currentProc = null;
        browserPanes.attach(null);
      }
      scheduleReconnect();
    };

    ws.on("close", onDisconnect);
    ws.on("error", () => {
      try { ws.close(); } catch {}
    });
  };

  return {
    start() {
      const first = new Promise((resolve) => {
        resolveInitial = resolve;
      });
      const guard = setTimeout(finishInitial, initialWaitMs);
      guard.unref?.();
      connect();
      return first.finally(() => clearTimeout(guard));
    },
    stop() {
      stopped = true;
      finishInitial();
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const active = socket;
      socket = null;
      if (currentProc) {
        currentProc = null;
        browserPanes.attach(null);
      }
      if (active) {
        try { active.close(); } catch {}
      }
    },
  };
}
