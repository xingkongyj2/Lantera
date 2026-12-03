export { DESKTOP_PORTS } from "./desktop-ports.mjs";
/** The app's language on this computer, one pick for every page its window shows; main draws its menus, tray, dialogs and
 * notifications in it too. */
export interface DesktopLanguageBridge {
  /** A locale code, "" to follow the system, or null until one is picked on this computer. */
  choice(): string | null;
  set(language: string): Promise<boolean>;
  /** A pick made on another page of this desktop. */
  onChange(listener: (language: string) => void): () => void;
  /** The language this page shows, so menus, tray and dialogs never read in another one beside it. Older desktop apps lack it. */
  shown?(language: string): void;
}
export interface DesktopPrefs {
  language(): string | null;
  /** False for anything that is not a locale code or "". */
  setLanguage(language: unknown): boolean;
  /** Active skin id persisted by the renderer, or null before first paint. */
  skin(): string | null;
  /** False for anything that is not a known skin id. */
  setSkin(skin: unknown): boolean;
  /** False until the person hides the window's rail of places. */
  railHidden(): boolean;
  setRailHidden(hidden: boolean): void;
  /** True until the person turns the window's frame off. */
  windowFrame(): boolean;
  setWindowFrame(on: boolean): void;
}
/** The window's frame, this desktop's choice, as Settings reads and changes it. */
export interface WindowFrameState {
  on: boolean;
  /** The choice changes this window only when the app starts again (Windows). */
  restart: boolean;
}
type Files = Pick<typeof import("node:fs"), "readFileSync" | "writeFileSync" | "renameSync" | "rmSync">;
export declare function jsonFile(file: string, files?: Files): { read(): unknown; write(value: unknown): void };
export declare function createDesktopPrefs(options: { read(): unknown; write(value: unknown): void }): DesktopPrefs;
export declare function createDesktopText(app: { getPath(name: "userData"): string; isReady(): boolean; getLocale(): string }, prefs?: DesktopPrefs): {
  prefs: DesktopPrefs;
  language(): string;
  t(key: string, params?: Record<string, string | number>): string;
  set(code: string | null): boolean;
  intlTag(): string;
  listFormat(names: string[]): string;
};
export declare function relabelDesktop(options: {
  menu(): void;
  trays: ({ relabel(): void } | null | undefined)[];
  window: { isDestroyed(): boolean; setTitle(title: string): void } | null;
  title(): string;
  badge(): void;
}): void;
export declare function registerDesktopPrefs(options: {
  /** Used instead of making a store from read/write. */
  prefs?: DesktopPrefs;
  ipcMain: { handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown): void; on(channel: string, listener: (event: { returnValue?: unknown }) => void): void };
  read?(): unknown;
  write?(value: unknown): void;
  page(event: unknown): "local" | "server" | null;
  languageChanged?(language: string, sender: unknown): void;
  /** The pick changed: main redraws its own words in it ("" for the system's). */
  onLanguage?(language: string): void;
  /** A page of the window shows `language`: with nothing picked, main draws its own words in that one too. */
  onShown?(language: string, sender: unknown): void;
  /** The window's frame: `made()`, the frame the window was made with (null before it is); `restarts`, a change waits for
   * the app to start again; `changed()`, the pages hear it. */
  frame?: { made(): boolean | null; restarts: boolean; changed(): void } | null;
  systemName?(): Promise<string | null>;
}): void;
