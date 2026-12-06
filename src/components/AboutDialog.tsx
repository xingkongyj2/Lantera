import { useEffect, useRef } from "react";

import {
  APP_REPOSITORY,
  DOCS_URL,
  LICENSE_URL,
  RELEASES_URL,
  appVersion,
  openExternalLink,
  platformLabel,
} from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { useOtherServerName } from "@/lib/other-server";
import { Layer, useIsTopLayer } from "./Layer";

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** The app's own version first; `server` (useOtherServerName: set only when the app's window shows another server) adds a
 * line naming it with the version its page runs. A browser, or an app too old to say, keeps the page's version on one line. */
export function aboutVersionLines({ app, bundle, platform, server }: {
  app?: { version: string } | null;
  bundle: string;
  platform: string | null;
  server: string | null;
}): string[] {
  const line = (version: string) => `${t("about.version", { version })}${platform ? ` · ${platform}` : ""}`;
  if (!app?.version) return [line(bundle)];
  return server ? [line(app.version), t("about.connectedTo", { name: server, version: bundle })] : [line(app.version)];
}

export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <Layer modal>
      <AboutDialogModal onClose={onClose} />
    </Layer>
  );
}

function AboutDialogModal({ onClose }: { onClose: () => void }) {
  const isTop = useIsTopLayer();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeAction = useRef(onClose);
  closeAction.current = onClose;
  const server = useOtherServerName(true);

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (!isTop() || event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeAction.current();
        return;
      }
      if (event.key !== "Tab") return;
      const box = dialogRef.current;
      if (!box) return;
      const controls = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((control) => control.getClientRects().length);
      if (!controls.length) return;
      event.preventDefault();
      const at = controls.indexOf(document.activeElement as HTMLElement);
      const next = at < 0 ? (event.shiftKey ? -1 : 0) : at + (event.shiftKey ? -1 : 1);
      controls.at(next % controls.length)!.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (before?.isConnected) before.focus();
    };
  }, [isTop]);

  const [version, connected] = aboutVersionLines({ app: window.ogb?.app, bundle: appVersion(), platform: platformLabel(window.ogb?.platform), server });

  return (
    <div
      className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-6"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-dialog-title"
        className="ui-modal animate-pop-in motion-reduce:animate-none w-full max-w-[360px] p-6 text-center outline-none"
      >
        <img
          src="/app-icon.svg"
          alt=""
          width={56}
          height={56}
          className="mx-auto size-14 rounded-[14px] shadow-[0_2px_10px_rgb(0_0_0/0.08),0_0_0_0.5px_rgb(0_0_0/0.06)]"
        />
        <h2 id="about-dialog-title" className="mt-3 text-[17px] font-semibold tracking-[-0.01em] text-ink">
          {productName()}
        </h2>
        <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{version}</p>
        {connected && <p className="mt-0.5 text-[13px] leading-[18px] text-ink-secondary">{connected}</p>}
        <p className="mt-3 text-balance text-[13px] leading-[20px] text-ink-secondary">
          {t("about.tagline", { app: productName() })}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[13px] leading-[18px]">
          <AboutLink href={APP_REPOSITORY} label="GitHub" />
          <AboutLink href={DOCS_URL} label={t("about.docs")} />
          <AboutLink href={RELEASES_URL} label={t("about.releases")} />
          <AboutLink href={LICENSE_URL} label={t("about.license")} />
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="ui-button ui-button-primary ui-button-lg mt-5 w-full rounded-full"
        >
          {t("common.close")}
        </button>
      </div>
    </div>
  );
}

function AboutLink({ href, label }: { href: string; label: string }) {
  return (
    <button
      type="button"
      onClick={() => void openExternalLink(href)}
      className="cursor-pointer text-accent-text hover:underline focus-visible:rounded-xs"
    >
      {label}
    </button>
  );
}
