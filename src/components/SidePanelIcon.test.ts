import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SidePanelIcon } from "./SidePanelIcon";

describe("SidePanelIcon", () => {
  it("renders a closed inset panel by default", () => {
    const markup = renderToStaticMarkup(createElement(SidePanelIcon));
    expect(markup).toContain('data-side-panel-icon="closed"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('width="18"');
    expect(markup).toContain("rtl:-scale-x-100");
    expect(markup).toContain('fill-opacity="0.16"');
  });

  it("fills the inset panel when open", () => {
    const markup = renderToStaticMarkup(createElement(SidePanelIcon, { size: 16, open: true }));
    expect(markup).toContain('data-side-panel-icon="open"');
    expect(markup).toContain('width="16"');
    expect(markup).toContain('fill-opacity="1"');
  });
});
