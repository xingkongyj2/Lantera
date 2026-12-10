// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { rememberPanelFrameShown, takePanelFrameShown } from "./computer-panel-frame";

describe("the computer panel's frame hand-off", () => {
  it("is taken once, by the panel that replaces the frame", () => {
    rememberPanelFrameShown("scout");
    expect(takePanelFrameShown("scout")).toBe(true);
    expect(takePanelFrameShown("scout")).toBe(false);
  });

  it("belongs to the bot whose frame was shown", () => {
    rememberPanelFrameShown("scout");
    expect(takePanelFrameShown("other")).toBe(false);
    expect(takePanelFrameShown("scout")).toBe(true);
  });
});
