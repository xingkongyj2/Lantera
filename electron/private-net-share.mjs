// Shares this computer's server with the person's other computers over 节点小宝 (JDXB): either listening directly on
// the 节点小宝 virtual/subnet private IP, or advertising a 节点小宝 HTTPS tunnel origin that forwards to loopback.
import { parseJdxbAddress } from "./private-network.mjs";

const OFF = Object.freeze({ on: false, origin: null, https: false, problem: null });

/**
 * `check(savedAddress)` is `checkJdxb`. `apply` takes the saved `jdxb` route, `attach` each new server process; a
 * server process forgets its share when it exits. `recheck` follows a policy change.
 */
export function createPrivateNetShare({ check, allowed = () => true, answerMs = 5_000, log = () => {} }) {
  let server = null;
  let quitting = false;
  let lastAllowed;
  let wanted = null;
  let shown = OFF;
  let answered = () => {};
  let queue = Promise.resolve();

  const enqueue = (work) => {
    const next = queue.then(work, work);
    queue = next.then(() => {}, () => {});
    return next;
  };

  function tell(share) {
    if (!server) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), answerMs);
      timer.unref?.();
      answered = (reply) => { clearTimeout(timer); answered = () => {}; resolve(reply); };
      server.told ||= share !== null;
      try {
        server.proc.postMessage({ type: "openmausbot:private-net-share", share });
      } catch {
        answered(null);
      }
    });
  }

  async function reconcile() {
    const route = wanted;
    lastAllowed = allowed();
    if (quitting) return shown;
    if (!server || !route?.on || route.computers !== true || !lastAllowed) {
      if (server?.told) await tell(null);
      shown = OFF;
      return shown;
    }
    const saved = route.address ?? route.name ?? null;
    const status = await check(saved);
    const ready = status.state === "ready";
    const resolved = ready ? status.address : saved;
    const parsed = parseJdxbAddress(resolved);
    if (!parsed) {
      if (server.told) await tell(null);
      shown = { on: true, origin: null, https: false, problem: status.state };
      return shown;
    }
    if (quitting) return shown;
    const payload = parsed.kind === "https"
      ? { name: parsed.host, served: parsed.origin }
      : { name: parsed.host, addresses: [parsed.host] };
    const reply = await tell(payload);
    const reached = reply?.origin ?? null;
    if (!reached) log(`private-net: could not listen on ${parsed.address} (${reply?.error ?? status.state})`);
    shown = {
      on: true,
      origin: reached,
      https: parsed.kind === "https" && Boolean(reached),
      problem: reached ? null : ready ? "not-listening" : status.state,
    };
    return shown;
  }

  return {
    apply(route) {
      wanted = route ?? null;
      return enqueue(reconcile);
    },
    attach(proc, port, route) {
      server = { proc, port, told: false };
      wanted = route ?? null;
      return enqueue(reconcile);
    },
    recheck() {
      return allowed() === lastAllowed ? Promise.resolve(shown) : enqueue(reconcile);
    },
    receive(message) {
      if (message?.type !== "openmausbot:private-net-share-state") return false;
      answered(message);
      if (shown.on) {
        shown = {
          ...shown,
          origin: message.origin ?? null,
          problem: message.origin ? null : shown.problem ?? "not-listening",
        };
      }
      return true;
    },
    state: () => shown,
    async stop() {
      wanted = null;
      quitting = true;
    },
  };
}
