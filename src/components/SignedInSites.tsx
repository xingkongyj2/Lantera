import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, LogOut } from "lucide-react";
import { api } from "@/state/store";
import { COPY_FEEDBACK_MS, copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

interface SignedInSite { site: string; cookies: number; storage: number; direct?: boolean }
interface SignedInSitesAnswer { running: boolean; sites: SignedInSite[] }
interface CookieExportAnswer { site: string | null; count: number; header: string; json: string; netscape: string }

function downloadCookiesFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Security: the server reads and clears the browser itself, running or not, and keeps the key. */
export function SignedInSites({ target, scope = {}, sharedBy, disabled = false, bare = false }: {
  target: { profile: string } | { bot: string };
  /** Which conversation's browser is meant, on a Team Cloud. */
  scope?: Readonly<Record<string, string>>;
  sharedBy: string[];
  disabled?: boolean;
  bare?: boolean;
}) {
  const [sites, setSites] = useState<SignedInSite[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copiedSite, setCopiedSite] = useState<string | null>(null);
  const [error, setError] = useState("");
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  const run = async (request: () => Promise<SignedInSitesAnswer>) => {
    setBusy(true);
    setError("");
    try { setSites((await request()).sites); }
    catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(/agent-browser is not installed/i.test(message) ? t("settings.sites.browserNotInstalled") : message || t("settings.sites.error"));
    }
    finally { setBusy(false); }
  };
  const load = () => run(() => api(`/api/browser-sites?${new URLSearchParams({ ...target, ...scope }).toString()}`));
  const signOut = (site?: string) => run(() => api("/api/browser-sites/sign-out", {
    method: "POST",
    body: JSON.stringify({ ...target, ...scope, ...(site ? { site } : {}) }),
  }));
  const fetchExport = (site?: string): Promise<CookieExportAnswer> => api("/api/browser-sites/export", {
    method: "POST",
    body: JSON.stringify({ ...target, ...scope, ...(site ? { site } : {}) }),
  });

  const copySiteCk = async (site: string) => {
    setError("");
    setExporting(true);
    try {
      const outcome = await copyText(fetchExport(site).then((answer) => answer.header));
      if (outcome === "copied") {
        setCopiedSite(site);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => {
          copyTimer.current = null;
          setCopiedSite(null);
        }, COPY_FEEDBACK_MS);
      } else if (outcome === "empty") {
        setError(t("settings.sites.exportEmpty", { site }));
      } else {
        setError(t("settings.sites.exportError"));
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("settings.sites.exportError"));
    } finally {
      setExporting(false);
    }
  };

  const downloadExport = async (site?: string) => {
    setError("");
    setExporting(true);
    try {
      const answer = await fetchExport(site);
      if (answer.count === 0) {
        setError(site ? t("settings.sites.exportEmpty", { site }) : t("settings.sites.none"));
        return;
      }
      const base = site ?? ("bot" in target ? `bot-${target.bot}` : `profile-${target.profile}`);
      const safeName = base.replace(/[^a-zA-Z0-9._-]+/g, "-");
      downloadCookiesFile(`${safeName}-cookies.json`, answer.json);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("settings.sites.exportError"));
    } finally {
      setExporting(false);
    }
  };

  const key = `${"bot" in target ? `bot:${target.bot}` : `profile:${target.profile}`}${scope.threadId ? `:${scope.threadId}` : ""}`;
  useEffect(() => {
    if (bare) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bare, key]);

  const locked = disabled || busy || exporting;
  const buttonClass = "flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-50";
  const direct = sites?.filter((entry) => entry.direct !== false) ?? [];
  const others = sites?.filter((entry) => entry.direct === false) ?? [];
  const rows = (entries: SignedInSite[], label: LocaleKey, labelOf: LocaleKey) => (
    <ul className="divide-y divide-hairline/30">
      {entries.map((entry) => {
        const copied = copiedSite === entry.site;
        const tip = entry.cookies > 0 ? `${entry.site} (${t("settings.sites.cookieCount", { count: entry.cookies })})` : entry.site;
        return (
          <li key={entry.site} className="flex min-w-0 items-center gap-1.5 py-1.5">
            <span className="min-w-0 flex-1 truncate text-[13px] text-ink" title={tip}>{entry.site}</span>
            <button
              type="button"
              disabled={locked}
              onClick={() => void copySiteCk(entry.site)}
              aria-label={t("settings.sites.copyCkOf", { site: entry.site })}
              title={t("settings.sites.copyCkOf", { site: entry.site })}
              className={buttonClass}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {t(copied ? "settings.sites.copiedCk" : "settings.sites.copyCk")}
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => void downloadExport(entry.site)}
              aria-label={t("settings.sites.exportJsonOf", { site: entry.site })}
              title={t("settings.sites.exportJsonOf", { site: entry.site })}
              className={buttonClass}
            >
              <Download size={12} />
            </button>
            <button type="button" disabled={locked} onClick={() => void signOut(entry.site)} aria-label={t(labelOf, { site: entry.site })} className={buttonClass}>
              <LogOut size={13} />{t(label)}
            </button>
          </li>
        );
      })}
    </ul>
  );
  const list = (
    <div className={bare ? "flex min-w-0 flex-col gap-2" : "mt-2 flex flex-col gap-2"} aria-busy={busy}>
      {sharedBy.length > 1 && <p className="text-[11px] leading-relaxed text-ink-secondary">{t("settings.sites.shared", { names: sharedBy.join(", ") })}</p>}
      {sites === null && !error && <p className="text-[12px] text-ink-secondary">{t("settings.sites.loading")}</p>}
      {sites !== null && direct.length === 0 && <p className="text-[12px] text-ink-secondary">{t("settings.sites.none")}</p>}
      {direct.length > 0 && rows(direct, "settings.sites.signOut", "settings.sites.signOutOf")}
      {others.length > 0 && (
        <details className="min-w-0" data-testid="third-party-sites">
          <summary className="cursor-pointer text-[12px] text-ink-secondary hover:text-ink">{t("settings.sites.others", { count: others.length })}</summary>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{t("settings.sites.othersHelp")}</p>
          {rows(others, "settings.sites.clear", "settings.sites.clearOf")}
        </details>
      )}
      {!!sites?.length && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button type="button" disabled={locked} onClick={() => void downloadExport()} className={buttonClass}>
            <Download size={13} />{t("settings.sites.exportAll")}
          </button>
          <button type="button" disabled={locked} onClick={() => void signOut()} className={buttonClass}>
            <LogOut size={13} />{t("settings.sites.signOutAll")}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </div>
  );
  if (bare) return list;
  return (
    <details className="min-w-0" onToggle={(event) => { if (event.currentTarget.open && !busy) void load(); }}>
      <summary className="cursor-pointer text-[12px] font-medium text-ink-secondary hover:text-ink">{t("settings.sites.title")}</summary>
      {list}
    </details>
  );
}
