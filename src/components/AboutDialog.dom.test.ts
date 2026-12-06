// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { AboutDialog } from "./AboutDialog";
import { Layer, useIsTopLayer } from "./Layer";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("zh");
  vi.stubGlobal("ogb", { platform: "darwin", app: { version: "0.1.184", ownPage: true } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("AboutDialog portal and layering", () => {
  it("portals outside clipped containers via Layer with ui-scrim and ui-modal", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();

    const onClose = vi.fn();
    flushSync(() => {
      root.render(
        createElement("div", { "data-clipped-pane": "" }, createElement(AboutDialog, { open: true, onClose })),
      );
    });

    const clipped = host.querySelector("[data-clipped-pane]")!;
    expect(clipped.children.length).toBe(0);

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="about-dialog-title"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.className).toContain("ui-modal");
    expect(dialog!.parentElement!.className).toContain("ui-scrim");

    const closeBtn = dialog!.querySelectorAll("button")[dialog!.querySelectorAll("button").length - 1]!;
    expect(document.activeElement).toBe(closeBtn);
    expect(closeBtn.className).toContain("ui-button");

    flushSync(() => {
      root.render(createElement("div", { "data-clipped-pane": "" }, createElement(AboutDialog, { open: false, onClose })));
    });
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("handles Escape as the top modal layer without dismissing an underlying Settings Layer", () => {
    const settingsEscaped = vi.fn();
    const aboutClosed = vi.fn();

    function SettingsStub({ showAbout }: { showAbout: boolean }) {
      const isTop = useIsTopLayer();
      return createElement(
        "div",
        {
          onKeyDown: (event: KeyboardEvent) => {
            if (isTop() && event.key === "Escape") settingsEscaped();
          },
        },
        createElement(AboutDialog, { open: showAbout, onClose: aboutClosed }),
      );
    }

    flushSync(() => {
      root.render(createElement(Layer, { modal: true, children: createElement(SettingsStub, { showAbout: true }) }));
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(aboutClosed).toHaveBeenCalledTimes(1);
    expect(settingsEscaped).not.toHaveBeenCalled();
  });
});
