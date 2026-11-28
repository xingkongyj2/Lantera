export type PlaceColor = "blue" | "teal" | "purple" | "orange" | "red" | "yellow";
export type PlaceSwatch = "blue" | "green" | "amber" | "rose" | "violet" | "slate";
export declare const PLACE_SWATCH_COLORS: Readonly<Record<PlaceSwatch, PlaceColor | null>>;
export declare const PLACE_SWATCHES: readonly PlaceSwatch[];
export declare function swatchColor(value: unknown): PlaceColor | null;

/** The colour of the place a page shows. */
export interface PlaceLook {
  name: string;
  color: PlaceColor | null;
  /** The swatch it is offered as; null for none (or a colour no swatch has). */
  swatch: PlaceSwatch | null;
  change: "local";
}
export type PlaceColorOutcome = "saved" | "refused" | "unsupported" | "failed";
export declare function swatchOf(color: unknown): PlaceSwatch | null;
export declare function placeLook(entry: any): PlaceLook | null;
export declare function railPaint(look: PlaceLook | null, color: unknown): { swatch: PlaceSwatch | null } | null;
export declare function pageLook(look: PlaceLook | null): PlaceLook | null;
export declare function installPlaceLook(deps: {
  ipcMain: { handle(channel: string, handler: (...args: any[]) => unknown): void };
  guard: (handler: (...args: any[]) => unknown) => (...args: any[]) => unknown;
  place: () => any;
  save: (id: string, color: PlaceColor | null) => void;
  rail?: { owns(event: unknown): boolean; places(): Array<{ id: string; paint?: unknown }>; saved(id: string): any };
  t?: (key: string, params?: Record<string, string | number>) => string;
}): { look(): PlaceLook | null };
