import { describe, expect, it } from "vitest";

import { anySidePanel, botPanelFloats, panelsMovingSidebar, type OpenSidePanels } from "./sidebar-fold";
import { SIDEBAR_AND_BOT_PANEL_FIT } from "./use-media-query";

const none: OpenSidePanels = { simple: true, remoteClient: false, bot: false, room: false, inbox: false, inboxWide: false, notifications: false, wide: false };
const minWidth = (query: string) => Number(/min-width: (\d+)px/.exec(query)![1]);

describe("Simple's bot panel and the sidebar", () => {
  it("never narrows the sidebar, at any width: the chat makes the room, and below 920 the panel floats", () => {
    expect(minWidth(SIDEBAR_AND_BOT_PANEL_FIT)).toBe(280 + 320 + 320);
    for (const width of [760, 900, 919, 920, 1039, 1040, 1100, 1279, 1280, 1600]) {
      expect(anySidePanel(panelsMovingSidebar({ ...none, bot: true }))).toBe(false);
      expect(botPanelFloats({ ...none, bot: true }, width >= minWidth(SIDEBAR_AND_BOT_PANEL_FIT))).toBe(width < 920);
    }
  });

  it("caps extra-wide resized sidebars for other panels, beside the bot panel too", () => {
    expect(anySidePanel(panelsMovingSidebar({ ...none, bot: true, inbox: true }))).toBe(true);
    expect(anySidePanel(panelsMovingSidebar({ ...none, bot: true, wide: true }))).toBe(true);
    expect(anySidePanel(panelsMovingSidebar({ ...none, room: true }))).toBe(true);
  });

  it("keeps Advanced's and a remote client's wider bot panels non-floating", () => {
    expect(anySidePanel(panelsMovingSidebar({ ...none, simple: false, bot: true }))).toBe(true);
    expect(anySidePanel(panelsMovingSidebar({ ...none, remoteClient: true, bot: true }))).toBe(true);
    expect(botPanelFloats({ ...none, simple: false, bot: true }, false)).toBe(false);
  });
});
