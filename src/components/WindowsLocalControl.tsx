import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { PermissionShieldIcon } from "./PlaceIcons";
import { t } from "@/lib/i18n";

/** On a PC whose screen control isn't running: that bots, and the person's Cloud's bots, can't use its apps and screen,
 * why, and the one fix. */
export function WindowsLocalControl() {
  const { capabilities } = useDesktopCapabilities();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const local = capabilities.localComputer;
  if (capabilities.host.platform !== "win32" || local.reasonCode === "remote-server" || local.available) return null;

  const start = async () => {
    setPending(true);
    setError(null);
    try {
      await window.ogb?.localControl?.retry();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(false);
    }
  };

  return (
    <section data-windows-local-control={local.reasonCode ?? "unavailable"} className="computer-notice-card mt-3.5 rounded-xl p-3.5">
      <div className="flex items-start gap-3">
        <span className="computer-notice-icon flex size-8 shrink-0 items-center justify-center rounded-lg">
          <PermissionShieldIcon size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-5 text-ink">{t("computer.windows.title")}</div>
          <p className="mt-1 text-[12px] leading-[18px] text-ink-secondary">
            {t("computer.windows.body")}
            {local.reasonCode === "cua-driver-blocked" && <> {t("computer.windows.blocked")}</>}
          </p>
          {local.message && (
            <details className="mt-2 text-[11.5px] text-ink-tertiary">
              <summary className="cursor-pointer select-none transition-colors hover:text-ink-secondary">{t("computer.windows.detail")}</summary>
              <p className="mt-1.5 break-words rounded-lg bg-ink/[0.035] px-2.5 py-2 font-mono text-[11px] leading-4 text-ink-secondary">{local.message}</p>
            </details>
          )}
          {error && (
            <div role="alert" className="mt-2 flex gap-1.5 text-[12px] text-danger">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void start()}
              disabled={pending}
              className="computer-action-primary inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium transition-[opacity,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50"
            >
              {pending && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
              {t(pending ? "computer.windows.starting" : "computer.windows.start")}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
