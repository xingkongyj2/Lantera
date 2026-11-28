import { afterEach, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import { BOT_SECTIONS, searchEmptyText, sectionMatches } from "./sections";

const found = (query: string) =>
  BOT_SECTIONS.filter((entry) => sectionMatches(entry, query.trim().toLowerCase())).map((entry) => entry.id);

describe("bot settings search", () => {
  afterEach(() => {
    setLocale("en");
  });

  it("finds Access by the headings inside it in the person's language", () => {
    setLocale("zh");
    expect(found("浏览器")).toContain("access");
    expect(found("权限")).toContain("permissions");
  });

  it("shows everything for an empty search", () => {
    expect(found("")).toHaveLength(BOT_SECTIONS.length);
  });

  it("says when nothing matches", () => {
    expect(searchEmptyText("github")).toBe("Nothing matches “github”");
  });
});
