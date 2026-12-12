import { useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import { ChevronDown, Download, Loader2 } from "lucide-react";
import { DATA_ROUTES, type DataCard as DataCardModel, type DataColumn, type DataExportFormat, type DataExportRequest, type DataReduction } from "../../../shared/data-surface";
import { api, type Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/copy-text";
import type { ColorScheme } from "@/lib/color-scheme";
import { ChatMarkdown } from "../ChatMarkdown";
import { DataGrid, DataResultToolbar, type DataGridHandle } from "./DataGrid";
import { DataChart } from "./DataChart";
import { formatCount, markdownTable } from "./data-format";

export interface DataCardProps {
  bot: Bot;
  card: DataCardModel;
  theme: ColorScheme;
  controls?: ReactNode;
  onCancel: () => void;
}

function RunningStatus({ onCancel }: { onCancel: () => void }) {
  return <span className="flex items-center gap-2 text-[12px] text-ink-secondary" role="status">
    <Loader2 size={13} className="animate-spin" aria-hidden="true" />{t("data.card.running")}
    <button type="button" onClick={onCancel} className="computer-screen-cta rounded-full px-2.5 py-0.5 text-[11.5px] font-medium">{t("data.card.cancel")}</button>
  </span>;
}

const REDUCTION_KEYS: Record<DataReduction["method"], LocaleKey> = {
  group: "data.card.reduction.group", bins: "data.card.reduction.bins", topN: "data.card.reduction.topN",
  timeBucket: "data.card.reduction.timeBucket", m4: "data.card.reduction.m4", sample: "data.card.reduction.sample", none: "data.card.reduction.none",
};
const action = "inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-ink/[0.06] active:bg-ink/[0.08] hover:text-ink disabled:cursor-not-allowed disabled:opacity-40";
const menuItem = "rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-40";

export function useExportMenu(botId: string, target: Omit<DataExportRequest, "format">, grid: RefObject<DataGridHandle | null>) {
  const [notice, setNotice] = useState<{ kind: "status" | "alert"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const say = (kind: "status" | "alert", text: string) => {
    setNotice({ kind, text });
    setTimeout(() => setNotice((current) => current?.text === text ? null : current), kind === "status" ? 4000 : 8000);
  };
  const exportAs = async (format: DataExportFormat) => {
    setBusy(true);
    try {
      const result = await api<{ path?: string }>(DATA_ROUTES.export(botId), { method: "POST", body: JSON.stringify({ ...target, format }) });
      if (result?.path) say("status", t("data.card.exported", { path: result.path }));
    } catch (cause) {
      say("alert", t("data.card.exportFailed", { reason: cause instanceof Error ? cause.message : String(cause) }));
    } finally {
      setBusy(false);
    }
  };
  const copyMarkdown = async () => {
    const page = grid.current?.visibleRows();
    if (!page || page.rows.length === 0) return;
    const result = await copyText(markdownTable(page.columns, page.rows));
    if (result !== "empty") say(result === "copied" ? "status" : "alert", t(result === "copied" ? "data.card.copied" : "data.card.copyFailed"));
  };
  return { notice, busy, exportAs, copyMarkdown };
}

export function ExportMenu({ formats, busy, onExport, onCopyMarkdown }: { formats: DataExportFormat[]; busy: boolean; onExport: (format: DataExportFormat) => void; onCopyMarkdown?: () => void }) {
  const labels: Record<DataExportFormat, string> = {
    csv: t("data.card.exportCsv"), parquet: t("data.card.exportParquet"), xlsx: t("data.card.exportXlsx"), png: t("data.card.exportPng"), svg: "SVG",
  };
  const close = (event: ReactMouseEvent<HTMLElement>) => event.currentTarget.closest("details")?.removeAttribute("open");
  return (
    <details className="relative" name="data-toolbar-menu">
      <summary role="button" className={cn(action, "list-none cursor-pointer [&::-webkit-details-marker]:hidden")} aria-label={t("data.card.export")} title={t("data.card.export")}>
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}<span className="hidden @min-[520px]/data:inline">{t("data.card.export")}</span><ChevronDown size={11} className="opacity-65" aria-hidden="true" />
      </summary>
      <div className="menu-surface absolute right-0 top-full z-30 mt-1.5 flex max-h-[min(20rem,calc(100cqh-5rem))] w-52 flex-col overflow-y-auto rounded-xl p-1.5">
        {formats.map((format) => (
          <button key={format} type="button" className={menuItem} disabled={busy} onClick={(event) => { close(event); onExport(format); }}>{labels[format]}</button>
        ))}
        {onCopyMarkdown && <button type="button" className={menuItem} onClick={(event) => { close(event); onCopyMarkdown(); }}>{t("data.card.copyMarkdown")}</button>}
      </div>
    </details>
  );
}

export function DataCard({ bot, card, theme, controls, onCancel }: DataCardProps) {
  const grid = useRef<DataGridHandle | null>(null);
  const [view, setView] = useState<"chart" | "table">("chart");
  const target = useMemo(() => ({ cardId: card.id }), [card.id]);
  const exporter = useExportMenu(bot.id, target, grid);
  const columns: DataColumn[] = card.columns ?? [];
  const reduction = card.reduction && card.reduction.method !== "none"
    ? t("data.card.reduction", { output: formatCount(card.reduction.outputRows), input: formatCount(card.reduction.inputRows), method: t(REDUCTION_KEYS[card.reduction.method]) })
    : null;

  const status = card.status === "ready" && typeof card.rowCount === "number"
    ? <span role="status" className="truncate font-medium text-ink-secondary">{t(card.truncated ? "data.card.rowsTruncated" : "data.grid.count", { count: formatCount(card.rowCount), columns: columns.length })}</span>
    : null;

  const hasViewToggle = card.status === "ready" && card.kind === "chart" && Boolean(card.vegaLite);
  const actions = <>
    {card.status === "running" && <RunningStatus onCancel={onCancel} />}
    {hasViewToggle && (
      <div className="computer-tab-track flex items-center gap-0.5 rounded-lg p-[2px]">
        {(["chart", "table"] as const).map((mode) => (
          <button key={mode} type="button" className={cn("computer-tab-item inline-flex h-6 items-center rounded-md px-2.5 text-[12px] transition-all", view === mode ? "computer-tab-active font-medium text-ink" : "text-ink-secondary hover:text-ink")} aria-pressed={view === mode} onClick={() => setView(mode)}>{t(`data.view.${mode}`)}</button>
        ))}
      </div>
    )}
    {hasViewToggle && <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-ink/[0.08]" />}
    {card.status === "ready" && card.kind !== "text" && (
      <ExportMenu busy={exporter.busy} onExport={(format) => void exporter.exportAs(format)}
        formats={card.kind === "chart" ? ["png", "svg", "csv"] : ["csv", "parquet", "xlsx"]}
        onCopyMarkdown={card.kind === "table" || view === "table" ? () => void exporter.copyMarkdown() : undefined} />
    )}
    {exporter.notice && <span role={exporter.notice.kind} className={cn("menu-surface absolute right-0 top-full z-30 mt-1.5 max-w-full truncate rounded-xl px-3 py-1.5 text-[12px]", exporter.notice.kind === "alert" ? "text-danger" : "text-ink-secondary")} title={exporter.notice.text}>{exporter.notice.text}</span>}
    {controls}
  </>;

  const table = card.status === "ready" && card.kind !== "text" && !(card.kind === "chart" && card.vegaLite && view === "chart");
  const body = card.status === "running"
    ? <div className="computer-surface-card mx-4 mb-3 flex min-h-0 flex-1 items-center justify-center rounded-xl text-[12px] text-ink-secondary"><Loader2 size={18} className="animate-spin" aria-hidden="true" /></div>
    : card.status === "failed"
      ? <div role="alert" className="computer-surface-card mx-4 mb-3 min-h-0 flex-1 overflow-auto rounded-xl px-4 py-3 text-[12px] text-danger" data-testid="card-error">
          <div className="font-medium">{t("data.card.failed")}{card.error?.line ? ` · ${t("data.card.line", { line: card.error.line })}` : ""}</div>
          <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[12px]">{card.error?.message}</pre>
          {card.error?.hint && <p className="mt-1 text-ink-secondary">{card.error.hint}</p>}
        </div>
      : card.kind === "chart" && card.vegaLite && view === "chart"
        ? <div className="computer-surface-card mx-4 mb-3 min-h-0 flex-1 overflow-auto rounded-xl" data-testid="data-chart-viewport"><div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col p-3.5">
            <DataChart botId={bot.id} cardId={card.id} spec={card.vegaLite} rowCount={card.rowCount} theme={theme} revision={card.result ?? card.updatedAt} />
            {reduction && <p className="mt-1 shrink-0 text-[11px] text-ink-tertiary">{reduction}</p>}
          </div></div>
        : card.kind === "text"
          ? <div className="chat-md computer-surface-card mx-4 mb-3 min-h-0 flex-1 overflow-auto rounded-xl px-4 py-3 text-[13px]"><ChatMarkdown text={card.text ?? ""} /></div>
          : <DataGrid botId={bot.id} target={target} columns={columns} rowCount={card.rowCount ?? 0} name={card.title} revision={card.result ?? card.updatedAt} handle={grid} toolbarControls={actions} />;

  return <article className="flex min-h-0 min-w-0 flex-1 flex-col text-ink" data-testid={`data-card-${card.kind}`} data-card-id={card.id} aria-label={card.title}>
    {!table && <DataResultToolbar controls={actions}>{status}</DataResultToolbar>}
    {body}
  </article>;
}
