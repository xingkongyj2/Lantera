// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataCard, DataPage, DataSheet } from "../../../shared/data-surface";
import type { Bot } from "@/state/store";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({
  sheets: {} as Record<string, DataSheet>,
  connected: true,
  dispatch: vi.fn(),
  api: vi.fn(),
  embedLoaded: false,
  embed: vi.fn(),
}));
vi.mock("@/state/store", () => ({
  api: fixture.api,
  useStore: () => ({ state: { dataSheets: fixture.sheets, connected: fixture.connected }, dispatch: fixture.dispatch }),
}));
vi.mock("../ChatMarkdown", () => ({ ChatMarkdown: ({ text }: { text: string }) => createElement("div", { "data-testid": "markdown" }, text) }));
vi.mock("vega-embed", () => {
  fixture.embedLoaded = true;
  return { default: fixture.embed };
});
import { newChatThreadId } from "@/state/new-chat";
import { DataPanel } from "./DataPanel";

const bot = { id: "pepper", threadId: "thread-1", name: "Pepper" } as Bot;
const now = "2026-10-09T10:00:00.000Z";
const card = (id: string, extra: Partial<DataCard>): DataCard => ({
  id, threadId: bot.threadId, kind: "table", title: id, status: "ready", by: "bot", createdAt: now, updatedAt: now, sql: `select * from ${id}`, result: `q_${id}`,
  columns: [{ name: "n", type: "BIGINT" }], rowCount: 3, ...extra,
});
const sheet = (cards: DataCard[], sources: DataSheet["sources"] = []): DataSheet => ({ version: 1, botId: bot.id, cards, sources, updatedAt: now });
const page: DataPage = { columns: [{ name: "n", type: "BIGINT" }], rows: [["1"], ["2"], ["3"]], rowCount: 3, offset: 0 };

let host: HTMLDivElement;
let root: Root;
let fullscreenElement: Element | null;
const settle = async () => { for (let turn = 0; turn < 8; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const render = (requestedCard?: { id: string; requestId: number }) => flushSync(() => root.render(createElement(DataPanel, { bot, requestedCard })));
const click = (label: string) => flushSync(() => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === label)!.click());
const toggleFullscreen = (label: "Enter fullscreen" | "Exit fullscreen") => flushSync(() => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());
const selectHistory = (title: string) => {
  host.querySelector<HTMLDetailsElement>('[data-testid="data-history"]')!.open = true;
  flushSync(() => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((button) => button.textContent === title)!.click());
};
const cancelRequests = () => fixture.api.mock.calls.filter(([path]) => path.endsWith("/cancel"));
const cancelButton = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Cancel");
const viewedResult = () => fixture.dispatch.mock.calls.filter(([action]) => action.type === "dataView").at(-1)?.[0].view;

beforeEach(() => {
  setLocale("en");
  vi.clearAllMocks();
  fixture.sheets = {};
  fixture.connected = true;
  fixture.embedLoaded = false;
  fixture.embed.mockResolvedValue({ view: { resize: () => ({ runAsync: async () => undefined }) }, finalize: vi.fn() });
  fixture.api.mockReset().mockResolvedValue(page);
  fullscreenElement = null;
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreenElement });
  Object.defineProperty(HTMLElement.prototype, "requestFullscreen", { configurable: true, value: vi.fn(async () => {
    fullscreenElement = host.querySelector('[data-testid="data-panel"]');
    document.dispatchEvent(new Event("fullscreenchange"));
  }) });
  Object.defineProperty(document, "exitFullscreen", { configurable: true, value: vi.fn(async () => {
    fullscreenElement = null;
    document.dispatchEvent(new Event("fullscreenchange"));
  }) });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  flushSync(() => root.unmount());
  host.remove();
  await settle();
  vi.unstubAllGlobals();
});

describe("DataPanel", () => {
  it("shares the mounted selection with chat and clears it on unmount or missing results", async () => {
    fixture.sheets.pepper = sheet([card("old", {}), card("orders", {})]);
    render();
    await settle();
    expect(viewedResult()).toEqual({ botId: "pepper", threadId: "thread-1", cardId: "orders" });
    selectHistory("old");
    expect(viewedResult()).toEqual({ botId: "pepper", threadId: "thread-1", cardId: "old" });
    flushSync(() => root.render(createElement(DataPanel, { bot: { ...bot, threadId: "thread-2" } })));
    expect(viewedResult()).toBeNull();
    expect(host.querySelector('[data-testid="data-empty"]')).not.toBeNull();
    render({ id: "missing", requestId: 1 });
    await settle();
    expect(viewedResult()).toBeNull();
    flushSync(() => root.render(createElement(DataPanel, { bot: { ...bot, id: "other" } })));
    expect(viewedResult()).toBeNull();
    flushSync(() => root.render(null));
    expect(viewedResult()).toBeNull();
  });

  it("resets to empty on a new blank chat and isolates cards per conversation thread", async () => {
    const legacy = card("legacy", { threadId: undefined, title: "Legacy chart" });
    const threadOne = card("t1", { threadId: "thread-1", title: "Thread 1" });
    const threadTwo = card("t2", { threadId: "thread-2", title: "Thread 2" });
    fixture.sheets.pepper = sheet([legacy, threadOne, threadTwo]);

    flushSync(() => root.render(createElement(DataPanel, { bot: { ...bot, threadId: newChatThreadId(bot.id) } })));
    await settle();
    expect(host.querySelector('[data-testid="data-empty"]')).not.toBeNull();
    expect(host.querySelector("article")).toBeNull();
    expect(host.querySelector('[data-testid="data-result-toolbar"]')).toBeNull();
    expect(viewedResult()).toBeNull();

    flushSync(() => root.render(createElement(DataPanel, { bot: { ...bot, threadId: "thread-2" } })));
    await settle();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("t2");
    expect([...host.querySelectorAll('[data-testid="data-history"] [role="menuitemradio"]')].map((el) => el.textContent)).toEqual(["Latest result", "Thread 2"]);

    const legacyBot = {
      ...bot,
      threadId: "thread-legacy",
      messages: [{ id: "m1", role: "bot", kind: "activity", text: "", dataResult: { botId: bot.id, cardId: "legacy", title: "Legacy chart", kind: "table" } }],
    } as unknown as Bot;
    flushSync(() => root.render(createElement(DataPanel, { bot: legacyBot })));
    await settle();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("legacy");

    flushSync(() => root.render(createElement(DataPanel, { bot: { ...bot, threadId: "thread-fresh", messages: [] } })));
    await settle();
    expect(host.querySelector('[data-testid="data-empty"]')).not.toBeNull();
    expect(host.querySelector("article")).toBeNull();
  });

  it("refreshes a mounted cached viewer after connection recovery", async () => {
    fixture.sheets.pepper = sheet([card("one", {})]);
    render();
    const requests = () => fixture.dispatch.mock.calls.filter(([action]) => action.type === "loadDataSheet").length;
    expect(requests()).toBe(1);
    fixture.connected = false;
    render();
    expect(requests()).toBe(1);
    fixture.connected = true;
    render();
    expect(requests()).toBe(2);
  });

  it("loads the sheet once on first open and shows the conversational empty state without a SQL dock", async () => {
    render();
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "loadDataSheet", botId: "pepper" }));
    expect(host.textContent).toContain("Loading data…");
    fixture.sheets = { pepper: sheet([]) };
    render();
    await settle();
    expect(host.querySelector('[data-testid="data-empty"]')?.textContent).toBe("Ask your bot to load a file or analyze data.");
    expect(host.querySelector('[data-testid="data-query"]')).toBeNull();
    expect(host.querySelector('[data-testid="sql-editor"]')).toBeNull();
    expect(host.querySelector('[data-testid="sources-strip"]')).toBeNull();
    expect(host.querySelector('[data-testid="data-query-resize"]')).toBeNull();
    expect(fixture.dispatch.mock.calls.filter(([action]) => action.type === "loadDataSheet")).toHaveLength(1);
  });

  it("shows only the latest result, preserves history, and renders footer controls without SQL inputs", async () => {
    fixture.sheets = { pepper: sheet(
      [card("orders", { title: "Orders by month" }), card("note", { kind: "text", title: "Reading", text: "**Up** 12%", sql: undefined, result: null })],
      [{ name: "sales", kind: "csv", source: "/tmp/sales.csv", rowCount: 12345, loadedAt: now, columns: [{ name: "amount", type: "DOUBLE" }] }],
    ) };
    render();
    await settle();
    expect(host.querySelectorAll("article")).toHaveLength(1);
    expect(host.querySelector("article")?.getAttribute("aria-label")).toBe("Reading");
    expect(host.querySelector("article h3, article header")).toBeNull();
    expect(host.querySelector('[data-testid="markdown"]')?.textContent).toBe("**Up** 12%");
    expect(host.querySelector('[data-testid="data-query"]')).toBeNull();
    expect(host.querySelector('[data-testid="sources-strip"]')).toBeNull();
    expect(fixture.api).not.toHaveBeenCalled();
    selectHistory("Orders by month");
    await settle();
    const cards = host.querySelectorAll("article");
    expect([...cards].map((node) => node.getAttribute("data-card-id"))).toEqual(["orders"]);
    expect(host.querySelector('[data-testid="data-result-toolbar"] [data-testid="data-history"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="data-result-toolbar"] [aria-label="Export"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="data-result-toolbar"] [aria-label="Enter fullscreen"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="data-result-toolbar"]')!.compareDocumentPosition(host.querySelector('[data-testid="data-grid-viewport"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fixture.api).toHaveBeenCalledWith("/api/bots/pepper/data/page", expect.objectContaining({ method: "POST" }));
    expect(host.querySelector('[data-testid="data-card-table"]')?.textContent).toContain("3 rows");
    expect(fixture.embedLoaded).toBe(false);
  });

  it("draws a chart card with vega-embed loaded on demand and the reduced rows bound as \"table\"", async () => {
    const spec = { mark: "bar", encoding: { x: { field: "n", type: "quantitative" } } };
    fixture.sheets = { pepper: sheet([card("c", { kind: "chart", vegaLite: spec, reduction: { method: "group", inputRows: 1000, outputRows: 3 } })]) };
    expect(fixture.embedLoaded).toBe(false);
    render();
    await settle();
    expect(fixture.embedLoaded).toBe(true);
    expect(fixture.embed).toHaveBeenCalledTimes(1);
    const [element, bound, options] = fixture.embed.mock.calls[0]!;
    expect(element).toBeInstanceOf(HTMLElement);
    expect(bound).toMatchObject({ mark: "bar", data: { name: "table" }, width: "container", datasets: { table: [{ n: 1 }, { n: 2 }, { n: 3 }] } });
    expect(options).toMatchObject({ actions: false });
    expect(host.textContent).toContain("Charted 3 of 1,000 rows, grouped");
    click("Table");
    await settle();
    expect(host.querySelector('[data-testid="data-chart"]')).toBeNull();
    expect(host.querySelector('[role="region"]')?.getAttribute("aria-label")).toBe("Rows of c");
    expect(host.querySelectorAll("article")).toHaveLength(1);
    click("Chart");
    await settle();
    expect(fixture.embed).toHaveBeenCalledTimes(2);
  });

  it("shows a running card with Cancel, and Cancel asks the server to stop it", async () => {
    fixture.sheets = { pepper: sheet([card("slow", { status: "running", by: "bot", result: null, rowCount: undefined })]) };
    render();
    await settle();
    expect(host.textContent).toContain("Running…");
    flushSync(() => cancelButton()!.click());
    await settle();
    expect(cancelRequests().map(([path, init]) => [path, init.method, JSON.parse(init.body)])).toEqual([["/api/bots/pepper/data/cancel", "POST", { cardId: "slow" }]]);
    fixture.sheets = { pepper: sheet([card("slow", { by: "bot", sql: "select 5" })]) };
    render();
    await settle();
    expect(cancelButton()).toBeUndefined();
  });

  it("shows DuckDB's own message on a failed result", async () => {
    fixture.sheets = { pepper: sheet([card("bad", {
      status: "failed", result: null, sql: "selec 1",
      error: { code: "sql_error", message: 'Parser Error: syntax error at or near "selec"', sql: "selec 1", line: 1 },
    })]) };
    render();
    await settle();
    const error = host.querySelector('[data-testid="card-error"]')!;
    expect(error.textContent).toContain('Parser Error: syntax error at or near "selec"');
    expect(error.textContent).toContain("Line 1");
  });

  it("keeps the grid intact while entering and leaving fullscreen", async () => {
    fixture.sheets = { pepper: sheet([card("orders", {})]) };
    render();
    await settle();
    const grid = host.querySelector('[role="region"]');
    toggleFullscreen("Enter fullscreen");
    await settle();
    expect(fullscreenElement).toBe(host.querySelector('[data-testid="data-panel"]'));
    expect(host.querySelector('[role="region"]')).toBe(grid);
    toggleFullscreen("Exit fullscreen");
    await settle();
    expect(fullscreenElement).toBeNull();
    expect(host.querySelector('[role="region"]')).toBe(grid);
    toggleFullscreen("Enter fullscreen");
    await settle();
    fullscreenElement = null;
    flushSync(() => document.dispatchEvent(new Event("fullscreenchange")));
    expect(host.querySelector('button[aria-label="Enter fullscreen"]')).not.toBeNull();
  });

  it("reports fullscreen failure cleanly without unmounting the grid", async () => {
    fixture.sheets = { pepper: sheet([card("orders", {})]) };
    render();
    await settle();
    const grid = host.querySelector('[role="region"]');
    vi.mocked(HTMLElement.prototype.requestFullscreen).mockRejectedValueOnce(new Error("Unavailable"));
    toggleFullscreen("Enter fullscreen");
    await settle();
    const error = host.querySelector('[data-testid="data-panel-error"]');
    expect(host.querySelector('[role="alert"]')).toBe(error);
    expect(error?.textContent).not.toBe("");
    expect(host.querySelector('[role="region"]')).toBe(grid);
  });

  it("follows updated results but keeps an explicit History selection through broadcasts", async () => {
    const old = card("old", { createdAt: "2026-10-08T10:00:00Z", updatedAt: "2026-10-08T10:00:00Z", pinned: true });
    const newer = card("new", {});
    fixture.sheets = { pepper: sheet([old, newer]) };
    render();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("new");
    selectHistory("old");
    fixture.sheets = { pepper: { ...sheet([old, newer]), updatedAt: "2026-10-09T11:00:00Z" } };
    render();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("old");
    fixture.sheets = { pepper: sheet([old, newer, card("newest", { updatedAt: "2026-10-09T12:00:00Z" })]) };
    render();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("old");
    selectHistory("Latest result");
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("newest");
    fixture.sheets = { pepper: sheet([{ ...old, updatedAt: "2026-10-09T13:00:00Z" }, newer]) };
    render();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("old");
    expect(fixture.dispatch.mock.calls.every(([action]) => ["loadDataSheet", "dataView"].includes(action.type))).toBe(true);
  });

  it("opens an exact older result requested from chat, including repeated requests", async () => {
    fixture.sheets = { pepper: sheet([card("old", {}), card("new", {})]) };
    render({ id: "old", requestId: 1 });
    await settle();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("old");
    selectHistory("new");
    render({ id: "old", requestId: 2 });
    await settle();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("old");
  });

  it("reports an unavailable requested result without opening a different result", async () => {
    fixture.sheets = { pepper: sheet([card("latest", {})]) };
    render({ id: "removed", requestId: 1 });
    await settle();
    expect(host.querySelector("article")).toBeNull();
    expect(host.textContent).toContain("This result is no longer available.");
    selectHistory("Latest result");
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("latest");
  });

  it("refreshes cached sheets on mount and when a new chat request is missing, preserving selection", async () => {
    fixture.sheets = { pepper: sheet([card("old", {}), card("latest", {})]) };
    render();
    expect(fixture.dispatch.mock.calls.filter(([action]) => action.type === "loadDataSheet")).toHaveLength(1);
    selectHistory("old");
    fixture.sheets = { pepper: sheet([card("old", {}), card("latest", {}), card("newest", {})]) };
    render();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("old");
    expect(fixture.dispatch.mock.calls.filter(([action]) => action.type === "loadDataSheet")).toHaveLength(1);

    render({ id: "missing", requestId: 1 });
    await settle();
    expect(fixture.dispatch.mock.calls.filter(([action]) => action.type === "loadDataSheet")).toHaveLength(2);
    expect(host.querySelector("article")).toBeNull();
    fixture.sheets = { pepper: sheet([card("missing", {}), card("newest", {})]) };
    render({ id: "missing", requestId: 1 });
    await settle();
    expect(host.querySelector("article")?.getAttribute("data-card-id")).toBe("missing");
    expect(fixture.dispatch.mock.calls.filter(([action]) => action.type === "loadDataSheet")).toHaveLength(2);
  });

  it("refreshes chart rows when a result is updated without changing its spec or row count", async () => {
    const result = card("c", { kind: "chart", vegaLite: { mark: "bar" } });
    fixture.sheets = { pepper: sheet([result]) };
    render();
    await settle();
    expect(fixture.embed).toHaveBeenCalledTimes(1);
    fixture.api.mockResolvedValue({ ...page, rows: [["9"], ["8"], ["7"]] });
    fixture.sheets = { pepper: sheet([{ ...result, result: "q_updated" }]) };
    render();
    await settle();
    expect(fixture.embed).toHaveBeenCalledTimes(2);
    expect(fixture.embed.mock.calls[1]![1]).toMatchObject({ datasets: { table: [{ n: 9 }, { n: 8 }, { n: 7 }] } });
    fixture.sheets = { pepper: { ...fixture.sheets.pepper!, updatedAt: "2026-10-09T12:00:00Z" } };
    render();
    await settle();
    expect(fixture.embed).toHaveBeenCalledTimes(2);
  });
});
