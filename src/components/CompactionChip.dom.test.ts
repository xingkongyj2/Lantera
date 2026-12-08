// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { CompactionChip } from "./DigestChip";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

const summary: Message = {
  id: "context", role: "bot", kind: "compaction", at: 1,
  compaction: { summary: "The user wants X.", firstKeptId: "", foldedThroughId: "old", tokensBefore: 1, by: "harness" },
};
const engine: Message = { id: "engine", role: "bot", kind: "compaction", at: 1, engineCompaction: true };
const fresh: Message = { ...summary, compaction: { ...summary.compaction!, summary: "", fresh: true } };

function render(message: Message) {
  flushSync(() => root.render(createElement(CompactionChip, { message })));
}

it("hides compaction summary chips and new-chat token hints from the conversation", () => {
  for (const message of [summary, engine]) {
    render(message);
    expect(host.querySelector("[data-testid=compaction-chip]")).toBeNull();
    expect(host.querySelector("[data-testid=engine-compaction-chip]")).toBeNull();
    expect(host.querySelector("[data-testid=new-chat-hint]")).toBeNull();
    expect(host.textContent).toBe("");
  }
});

it("still renders an explicit Start fresh divider without a new-chat hint", () => {
  render(fresh);
  expect(host.querySelector("[data-testid=fresh-start-divider]")).not.toBeNull();
  expect(host.querySelector("[data-testid=new-chat-hint]")).toBeNull();
});
