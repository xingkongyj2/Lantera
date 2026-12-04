import { checkJdxb } from "./jdxb-check.mjs";
import { parseJdxbAddress } from "./private-network.mjs";
import { phoneLinkShouldSleep, ROUTES } from "./companion-settings.mjs";

/** A sidecar started for a pairing code gets this long before an empty one goes back to sleep. */
export const PHONE_LINK_SLEEP_GRACE_MS = 3 * 60_000;
const SLEEP_CHECK_MS = 60_000;

/**
 * The phone link's ways in, as the person turns them on and off: each switch is its own choice, 节点小宝 checks run
 * only on Turn on, Save address, or Check again, and a sidecar with nothing paired and no code open goes back to sleep.
 */
export function createPhoneLinkRoutes({
  rememberRoute,
  routeOn,
  jdxbRoute = () => null,
  dismissNotice,
  state,
  running,
  wake,
  sleep,
  changed = () => {},
  check = (savedAddress) => checkJdxb({ savedAddress }),
  shareChanged = async () => {},
  now = Date.now,
  setTimer = setInterval,
  log = () => {},
}) {
  let activeSince = 0;
  let timer = null;

  const savedAddress = () => jdxbRoute()?.address ?? null;

  async function withProblem(problem, result = null) {
    return {
      ...(await state()),
      jdxbProblem: problem,
      ...(result?.candidates ? { jdxbCandidates: result.candidates } : {}),
      ...(result?.lanCandidates ? { jdxbLanCandidates: result.lanCandidates } : {}),
    };
  }

  async function setJdxb(on, explicitAddress) {
    if (!on) {
      await rememberRoute("jdxb", false);
      await shareChanged();
      return state();
    }
    const candidate = explicitAddress !== undefined ? explicitAddress : savedAddress();
    const result = await check(candidate);
    if (result.state !== "ready") return withProblem(result.state, result);
    await rememberRoute("jdxb", true, { address: result.address, forShare: false });
    await shareChanged();
    await wake();
    return state();
  }

  /**
   * Saves a manually entered 节点小宝 virtual IP (e.g. `10.20.30.2`) or HTTPS tunnel origin (`https://xxx.iepose.cn`),
   * or clears it when empty and falls back to automatic virtual-interface detection.
   */
  async function setJdxbAddress(rawAddress, { shareComputers = true } = {}) {
    const trimmed = typeof rawAddress === "string" ? rawAddress.trim() : "";
    if (!trimmed) {
      const result = await check(null);
      if (result.state !== "ready") {
        await rememberRoute("jdxb", false);
        await shareChanged();
        return withProblem(result.state, result);
      }
      await rememberRoute("jdxb", true, { address: result.address, computers: shareComputers ? true : jdxbRoute()?.computers === true });
      await shareChanged();
      await wake();
      return state();
    }
    const parsed = parseJdxbAddress(trimmed);
    if (!parsed) return withProblem("invalid-address");
    const result = await check(parsed.address);
    if (result.state !== "ready") return withProblem(result.state, result);
    const current = jdxbRoute();
    await rememberRoute("jdxb", true, {
      address: result.address,
      computers: shareComputers ? true : current?.computers === true,
      forShare: current?.on ? current.forShare === true : shareComputers,
    });
    await shareChanged();
    await wake();
    return state();
  }

  /**
   * Whether the person's other computers may open this one over 节点小宝. Turning the share on turns an off route on,
   * marked as the share's, and turning the share off turns a route so marked off again unless a phone is paired.
   */
  async function setJdxbComputers(on) {
    if (on && !routeOn("jdxb")) {
      const result = await check(savedAddress());
      if (result.state !== "ready") return withProblem(result.state, result);
      await rememberRoute("jdxb", true, { address: result.address, computers: true, forShare: true });
    } else if (on) {
      await rememberRoute("jdxb", true, { computers: true });
    } else if (!routeOn("jdxb")) {
      return state();
    } else if (jdxbRoute()?.forShare === true && !((await state().catch(() => null))?.devices?.length > 0)) {
      await rememberRoute("jdxb", false);
    } else {
      await rememberRoute("jdxb", true, { computers: false });
    }
    await shareChanged();
    return state();
  }

  const api = {
    setJdxb,
    setJdxbAddress,
    setJdxbComputers,
    /** Check again: checks 节点小宝 and refreshes this computer's detected/saved address without opening the app. */
    async checkJdxb() {
      const result = await check(savedAddress());
      if (result.state !== "ready") return withProblem(result.state, result);
      const current = jdxbRoute();
      await rememberRoute("jdxb", true, {
        address: result.address,
        computers: current?.on ? current.computers === true : true,
        forShare: current?.on ? current.forShare === true : true,
      });
      await shareChanged();
      await wake();
      return state();
    },
    async setRoute(route, on) {
      if (!ROUTES.includes(route)) return state();
      if (route === "jdxb") return setJdxb(on === true);
      await rememberRoute(route, on === true);
      await changed(route, on === true);
      if (on === true) await wake();
      return state();
    },
    async dismissNotice(route) {
      dismissNotice(route);
      return state();
    },
    touched() {
      activeSince = now();
    },
    async sleepIfIdle() {
      if (!running() || now() - activeSince < PHONE_LINK_SLEEP_GRACE_MS) return false;
      if (!phoneLinkShouldSleep(await state().catch(() => null))) return false;
      log("phone link: nothing paired and no code open; sleeping");
      await sleep();
      return true;
    },
    install(ipcMain, localOnly) {
      const handle = (channel, run) => ipcMain.handle(channel, localOnly(channel, run));
      handle("companion:refresh-jdxb", () => api.checkJdxb());
      handle("companion:jdxb", (_event, on, address) => api.setJdxb(on === true, typeof address === "string" ? address : undefined));
      handle("companion:jdxb-address", (_event, address) => api.setJdxbAddress(typeof address === "string" ? address : ""));
      handle("companion:jdxb-computers", (_event, on) => api.setJdxbComputers(on === true));
      handle("companion:route", (_event, route, on) => api.setRoute(String(route), on === true));
      handle("companion:notice-dismiss", (_event, route) => api.dismissNotice(String(route)));
    },
    start() {
      timer ??= setTimer(() => void api.sleepIfIdle(), SLEEP_CHECK_MS);
      timer.unref?.();
    },
  };
  return api;
}
