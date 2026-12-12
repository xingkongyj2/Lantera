import { describe, expect, it } from "vitest";

import { parseDataContext } from "./data-context.ts";

const refused = (value: unknown): number | undefined => {
  try {
    parseDataContext(value);
  } catch (error) {
    return (error as { status?: number }).status;
  }
  return undefined;
};

describe("parseDataContext", () => {
  it("accepts a card id as the sheet mints them", () => {
    expect(parseDataContext(undefined)).toBeUndefined();
    expect(parseDataContext(null)).toBeUndefined();
    expect(parseDataContext({ cardId: "c_12" })).toEqual({ cardId: "c_12" });
  });

  it("refuses anything else with a 400: a table name or any foreign field", () => {
    for (const bad of [
      { cardId: "orders" }, { cardId: "c_" }, { cardId: "c_1x" }, { cardId: 1 }, {}, "c_1", [],
      { cardId: "c_1", draftSql: "select 1" }, { cardId: "c_1", botId: "pepper" },
    ]) {
      expect(refused(bad), JSON.stringify(bad).slice(0, 60)).toBe(400);
    }
  });
});
