import nativeText from "./native-text.cjs";
import environments from "./environments.cjs";
import { placeLook, railPaint } from "./place-look.mjs";

export const RAIL_MIN_PLACES = 2;
/** A circle for a workspace of this computer's own (a profile, clean-workspace.mjs), by the profile's id. */
export const PROFILE_PLACE = "profile:";

function circle(entry, { activeId, waiting }) {
  const color = environments.ENTRY_COLORS.includes(entry.color) ? entry.color : null;
  const paint = railPaint(placeLook(entry), color);
  return {
    id: entry.id,
    name: entry.name,
    color,
    kind: "server",
    opens: true,
    ...(paint ? { paint } : {}),
    ...(entry.id === activeId ? { active: true } : {}),
    ...(waiting(entry.id) ? { attention: true } : {}),
    removable: true,
    forget: true,
    renames: true,
  };
}

/**
 * The circles in the rail: This computer, any local profiles beside it, and saved self-hosted servers.
 * Fewer than RAIL_MIN_PLACES places in all returns an empty list so no rail is drawn.
 */
export function railPlaces({ saved, waiting = () => false, profiles = [], computerSettling = null }) {
  const remote = saved.environments
    .filter(entry => entry.kind !== "local" && entry.origin)
    .map(entry => circle(entry, { activeId: saved.activeId, waiting }));
  const computer = environments.savedPlace(saved, environments.LOCAL_ID);
  const color = computer.color ?? null;
  const own = profiles.map(profile => ({
    id: `${PROFILE_PLACE}${profile.id}`,
    name: profile.name || computer.name,
    color: profile.color ?? null,
    kind: "computer",
    profile: profile.id,
    ...(profile.name ? { named: true } : {}),
    opens: true,
    paint: { swatch: profile.swatch ?? null },
    ...(profile.active ? { active: true } : {}),
    ...(typeof profile.settling === "string" ? { settling: profile.settling } : {}),
  }));
  const profileShown = own.some(place => place.active);
  const all = [
    {
      id: computer.id,
      name: computer.name,
      color,
      kind: "computer",
      opens: true,
      paint: railPaint(placeLook(computer), color),
      ...(saved.activeId === environments.LOCAL_ID && !profileShown ? { active: true } : {}),
      ...(waiting(computer.id) ? { attention: true } : {}),
      ...(typeof computerSettling === "string" ? { settling: computerSettling } : {}),
    },
    ...own,
    ...remote,
  ];
  return all.length < RAIL_MIN_PLACES ? [] : all;
}

const plain = value => (typeof value === "string" ? value : "");
const CHOICES = Object.freeze(["link", "address"]);

/**
 * Security: the list of places goes only to the rail's own page (`lists`); other pages learn only whether the rail
 * stands beside them (`beside`).
 */
export function installWorkspaceRail({
  ipcMain,
  guard,
  trusted,
  lists = trusted,
  beside = () => false,
  places,
  open,
  add,
  targets,
  forget = null,
  rename = null,
  openProfile = null,
  local = null,
  ask = (_id, run) => run(() => false),
  switching = () => null,
  t = nativeText.englishText.t,
}) {
  let sent = "";
  const allowed = (channel, handler) => guard((event, ...args) => {
    if (!trusted(event)) throw new Error(`${channel} is only available in this app's window`);
    return handler(event, ...args);
  });
  const handle = (channel, handler) => ipcMain.handle(channel, allowed(channel, handler));
  const listed = (channel, handler) => ipcMain.handle(channel, guard((event, ...args) => {
    if (!lists(event)) throw new Error(`${channel} is only available in this app's window`);
    return handler(event, ...args);
  }));
  const choices = () => ({ ...add.choices(), local: local?.creatable() === true });

  ipcMain.handle("workspaces:places", guard((event) => (
    lists(event)
      ? { places: places(), add: choices(), ...(switching() ? { switching: switching() } : {}) }
      : { places: [], add: { link: false, address: false }, ...(beside() ? { beside: true } : {}) }
  )));

  const opening = (place, stale) => {
    if (!place.profile) {
      local?.cancel();
      return open(place.id, stale);
    }
    if (!openProfile) throw new Error(t("native.places.noLongerHere"));
    return openProfile(place.profile, stale);
  };

  listed("workspaces:open", (_event, id) => {
    const place = places().find(entry => entry.id === plain(id) && entry.opens);
    if (!place) throw new Error(t("native.places.noLongerHere"));
    return ask(place.id, stale => opening(place, stale));
  });

  listed("workspaces:remove", async (_event, id) => {
    const place = places().find(entry => entry.id === plain(id) && entry.removable && entry.forget);
    if (!place) throw new Error(t("native.places.noLongerHere"));
    return { outcome: forget ? ((await forget(place.id)) === false ? "failed" : "removed") : "unsupported" };
  });

  listed("workspaces:rename", (_event, id, name) => {
    const place = places().find(entry => entry.id === plain(id) && entry.renames);
    if (!place) throw new Error(t("native.places.noLongerHere"));
    if (!rename) return { outcome: "unsupported" };
    try { return { outcome: rename(place.id, plain(name)) ? "saved" : "name" }; } catch { return { outcome: "failed" }; }
  });

  handle("workspaces:local-new", (_event, name, color) => {
    if (!local?.creatable()) throw new Error(t("native.places.cannotAdd"));
    const made = local.create({ name: plain(name), color: plain(color) || null });
    if (made.outcome === "made" && openProfile) void Promise.resolve().then(() => openProfile(made.id)).catch(() => {});
    return made;
  });

  const profileListed = id => {
    const place = places().find(entry => entry.id === plain(id) && entry.profile);
    if (!place || !local) throw new Error(t("native.places.noLongerHere"));
    return place.profile;
  };
  listed("workspaces:local-edit", (_event, id, changes) => {
    const profile = profileListed(id);
    if (changes && typeof changes.name === "string") return local.rename(profile, changes.name);
    if (changes && Object.hasOwn(changes, "color")) return local.recolor(profile, changes.color === null ? null : plain(changes.color));
    throw new Error(t("native.places.noLongerHere"));
  });
  listed("workspaces:local-remove", (_event, id) => local.remove(profileListed(id)));

  handle("workspaces:add", (_event, choice, link, code) => {
    if (!CHOICES.includes(choice) || !add.choices()[choice]) throw new Error(t("native.places.cannotAdd"));
    const pasted = choice === "link" ? plain(link).trim().slice(0, 4096) : "";
    return pasted ? add.run(choice, pasted, typeof code === "string" ? code.trim().slice(0, 256) : null) : add.run(choice);
  });
  handle("workspaces:probe", (_event, address, code) => {
    if (!add.choices().link || !add.probe) throw new Error(t("native.places.cannotAdd"));
    return add.probe(plain(address).trim().slice(0, 4096), plain(code).trim().slice(0, 256));
  });

  return {
    changed() {
      const key = JSON.stringify([places(), choices(), beside(), switching()]);
      if (key === sent) return;
      sent = key;
      for (const target of targets()) if (target && !target.isDestroyed()) target.send("workspaces:changed");
    },
  };
}
