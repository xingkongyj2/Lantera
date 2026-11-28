import nativeText from "./native-text.cjs";
import environments from "./environments.cjs";

export const PLACE_SWATCH_COLORS = Object.freeze({ blue: "blue", green: "teal", amber: "yellow", rose: "red", violet: "purple", slate: null });
export const PLACE_SWATCHES = Object.freeze(Object.keys(PLACE_SWATCH_COLORS));
export const swatchColor = (value) => (typeof value === "string" && Object.hasOwn(PLACE_SWATCH_COLORS, value) ? PLACE_SWATCH_COLORS[value] : null);

/** The swatch a saved colour is offered as (PLACE_SWATCH_COLORS the other way); null for none, or a colour no swatch has. */
export function swatchOf(color) {
  if (!environments.ENTRY_COLORS.includes(color)) return null;
  return PLACE_SWATCHES.find(swatch => PLACE_SWATCH_COLORS[swatch] === color) ?? null;
}

/** A place's colour, kept locally by this app for This computer and saved servers. Null for no place. */
export function placeLook(entry) {
  if (!entry) return null;
  const color = environments.ENTRY_COLORS.includes(entry.color) ? entry.color : null;
  const base = { name: entry.name, color, swatch: swatchOf(color) };
  if (entry.kind === "local") return { ...base, change: "local" };
  if (typeof entry.origin !== "string" || !entry.origin) return null;
  return { ...base, change: "local" };
}

/** What the rail's circle says of a look: the swatch of the colour it shows. */
export const railPaint = (look, color) => (look ? { swatch: swatchOf(color) } : null);

export function pageLook(look) {
  return look ? { ...look } : null;
}

/**
 * The page's own place's colour (`workspaces:look`) and its change (`workspaces:color`, a swatch or null for none),
 * each behind main's window guard. `place()`: the place on screen (This computer included). `save(id, color)`: this
 * app's own record of that place. `rail`: the window's own rail, which changes the colour of any place it lists with a
 * colour to show (`workspaces:recolor`, its circle's id and a swatch).
 */
export function installPlaceLook({ ipcMain, guard, place, save, rail = null, t = nativeText.englishText.t }) {
  const look = () => placeLook(place());
  const recolor = async (entry, now, swatch) => {
    if (!(swatch === null || PLACE_SWATCHES.includes(swatch))) throw new Error(t("native.places.chooseColor"));
    const current = now();
    if (!current) throw new Error(t("native.places.noColor"));
    if (entry) save(entry.id, swatchColor(swatch));
    return { outcome: "saved", look: pageLook(now()) };
  };
  ipcMain.handle("workspaces:look", guard(() => pageLook(look())));
  ipcMain.handle("workspaces:color", guard((_event, swatch) => recolor(place(), look, swatch)));
  if (rail) ipcMain.handle("workspaces:recolor", (event, id, swatch) => {
    if (!rail.owns(event)) throw new Error("workspaces:recolor is only available to the window's rail");
    if (!rail.places().some(listed => listed.id === id && listed.paint)) return Promise.reject(new Error(t("native.places.noLongerHere")));
    const entry = rail.saved(id);
    return recolor(entry, () => placeLook(rail.saved(id) ?? entry), swatch);
  });
  return { look };
}
