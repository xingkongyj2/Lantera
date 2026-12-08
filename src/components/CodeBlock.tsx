// Security: Shiki's output is generator-escaped; nothing else reaches the DOM as HTML.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, MoreHorizontal, WrapText, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useNearScreen } from "@/lib/on-screen";
import {
  codeHash,
  getCachedHighlight,
  HIGHLIGHT_CACHE_MAX,
  HIGHLIGHT_CACHE_MAX_CHARS,
  HIGHLIGHT_MAX_CHARS,
  highlightCode,
} from "@/lib/shiki-highlight";
import { countLines, downloadSnippetFile, formatLineCount, getLanguageDisplayName, getSnippetFileName } from "../lib/code-block";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";

export { codeHash, HIGHLIGHT_CACHE_MAX, HIGHLIGHT_CACHE_MAX_CHARS, HIGHLIGHT_MAX_CHARS };

export interface CodeBlockProps {
  code: string;
  lang: string;
  initialWrap?: boolean;
  /** The fence is still being written: no colouring and no actions until it closes. */
  open?: boolean;
}

const PLATE_BUTTON = "inline-flex size-7 touch:size-11 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";

/** Simple mode's hover plate on a code block or diagram: Copy, and a ⋯ menu for the rest. It shows on hover, on
 * keyboard focus and always on touch screens, and stays while its menu is open. */
export function CodePlate({ copied, onCopy, copyLabel, items }: {
  copied: "idle" | "copied" | "failed";
  onCopy: () => void;
  copyLabel: string;
  items: SidebarMenuItem[];
}) {
  return (
    <div data-code-plate className="absolute end-1 top-1 z-[1] flex gap-0.5 rounded-full bg-composer p-0.5 opacity-0 ring-[0.5px] ring-ink/10 transition-opacity focus-within:opacity-100 group-hover/code:opacity-100 touch:opacity-100 has-[[aria-expanded=true]]:opacity-100">
      <button type="button" onClick={onCopy} className={PLATE_BUTTON}
        title={copied === "copied" ? t("code.copiedTitle") : copied === "failed" ? t("common.copyFailed") : copyLabel}
        aria-label={copied === "copied" ? t("code.copiedTitle") : copied === "failed" ? t("common.copyFailed") : copyLabel}>
        {copied === "failed" ? <X size={16} className="text-danger" aria-hidden="true" />
          : copied === "copied" ? <Check size={16} className="text-success" aria-hidden="true" />
            : <Copy size={16} aria-hidden="true" />}
      </button>
      {copied !== "idle" && <span role="status" className="sr-only">{copied === "failed" ? t("common.copyFailed") : t("code.copiedTitle")}</span>}
      <SidebarPopoverMenu items={items} ariaLabel={t("chat.more")} placement="above" align="end" triggerTitle={t("chat.more")}
        triggerClassName="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        renderTrigger={() => <span className={PLATE_BUTTON}><MoreHorizontal size={16} aria-hidden="true" /></span>} />
    </div>
  );
}

export function CodeBlock({ code, lang, initialWrap = false, open = false }: CodeBlockProps) {
  const simple = !useAdvancedMode();
  const frame = useRef<HTMLDivElement>(null);
  // A long chat can hold dozens of blocks: coloured ones are thousands of spans to style and lay out on every switch,
  // so a block is coloured only once it comes near the screen.
  const near = useNearScreen(frame);
  const highlightable = !open && code.length <= HIGHLIGHT_MAX_CHARS;
  const [html, setHtml] = useState<string | null>(() => highlightable && near ? getCachedHighlight(lang, code) : null);
  // React compares dangerouslySetInnerHTML by identity: a fresh object each render rebuilds the highlighted DOM.
  const markup = useMemo(() => (html ? { __html: html } : null), [html]);
  const { state: copied, copy } = useCopyFeedback(code);
  const [wrapLines, setWrapLines] = useState(initialWrap);
  useEffect(() => {
    setWrapLines(initialWrap);
  }, [initialWrap]);

  useEffect(() => {
    if (!highlightable) return setHtml(null);
    if (!near) return;
    const cached = getCachedHighlight(lang, code);
    if (cached) return setHtml(cached);
    let alive = true;
    highlightCode(code, lang || "text")
      .then((out) => {
        if (!alive) return;
        setHtml(out);
      })
      .catch(() => {
      });
    return () => {
      alive = false;
    };
  }, [code, lang, highlightable, near]);

  const download = () => {
    const filename = getSnippetFileName(lang);
    downloadSnippetFile(filename, code);
  };

  const displayLanguage = getLanguageDisplayName(lang);
  const lineCount = countLines(code);
  const body = (pad: string, plainInk: string) => markup ? (
    <div
      className={cn(`text-[13px] [&_pre]:!bg-transparent [&_pre]:m-0 ${pad}`, wrapLines
        ? "whitespace-pre-wrap break-words overflow-x-hidden [&_pre]:!whitespace-pre-wrap [&_pre]:!break-words [&_code]:!whitespace-pre-wrap [&_code]:!break-words"
        : "overflow-x-auto")}
      dangerouslySetInnerHTML={markup}
    />
  ) : (
    <pre className={cn(`text-[13px] ${pad.replaceAll("[&_pre]:", "")}`, plainInk, wrapLines ? "whitespace-pre-wrap break-words overflow-x-hidden" : "overflow-x-auto")}>
      {code}
    </pre>
  );

  if (simple) {
    return (
      <div ref={frame} dir="ltr" data-look="code-block" className="chat-code-block group/code relative my-3.5 overflow-hidden rounded-xl bg-ink/[0.04]">
        {!open && <CodePlate copied={copied} onCopy={copy} copyLabel={t("code.copyTitle")} items={[
          { key: "wrap", label: t("code.wrapLines"), icon: <WrapText size={14} aria-hidden="true" />, active: wrapLines, onSelect: () => setWrapLines((wrap) => !wrap) },
          { key: "save", label: t("code.saveAsFile"), icon: <Download size={14} aria-hidden="true" />, onSelect: download },
          { key: "about", label: t("code.caption", { language: displayLanguage, lines: formatLineCount(lineCount) }), disabled: true, separatorBefore: true, onSelect: () => {} },
        ]} />}
        {body("leading-[21px] [&_pre]:px-4 [&_pre]:py-3", "text-ink-secondary")}
      </div>
    );
  }

  return (
    <div ref={frame} dir="ltr" data-look="code-block" className="chat-code-block my-3 overflow-hidden rounded-xl bg-ink/[0.04] ring-1 ring-inset ring-ink/[0.06]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/[0.06] bg-ink/[0.025] px-3.5 py-1.5 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span title={displayLanguage} className="min-w-0 truncate rounded-md bg-ink/[0.05] px-1.5 py-0.5 text-[11px] font-medium tracking-wide text-ink-secondary select-none">
            {displayLanguage}
          </span>
          {lineCount > 0 && (
            <span className="shrink-0 whitespace-nowrap text-[11px] text-ink-tertiary select-none">
              {formatLineCount(lineCount)}
            </span>
          )}
        </div>
        <div className={cn("chat-code-actions flex shrink-0 items-center gap-1 whitespace-nowrap", open && "invisible")} inert={open || undefined}>
          <button
            type="button"
            onClick={() => setWrapLines((w) => !w)}
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition-colors ${
              wrapLines
                ? "bg-ink/[0.09] text-ink font-medium"
                : "text-ink-secondary hover:bg-ink/[0.06] hover:text-ink"
            }`}
            title={wrapLines ? t("code.unwrapLong") : t("code.wrapLong")}
            aria-label={wrapLines ? t("code.unwrapLong") : t("code.wrapLong")}
            aria-pressed={wrapLines}
          >
            <WrapText size={12} aria-hidden="true" />
            <span>{wrapLines ? t("code.unwrap") : t("code.wrap")}</span>
          </button>
          <button
            type="button"
            onClick={download}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink transition-colors"
            title={t("code.saveTitle")}
            aria-label={t("code.saveTitle")}
          >
            <Download size={12} aria-hidden="true" />
            <span>{t("code.save")}</span>
          </button>
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink transition-colors"
            title={copied === "copied" ? t("code.copiedTitle") : copied === "failed" ? t("common.copyFailed") : t("code.copyTitle")}
            aria-label={copied === "copied" ? t("code.copiedAria") : copied === "failed" ? t("common.copyFailed") : t("code.copyAria")}
          >
            {copied === "failed" ? <X size={12} className="text-danger" aria-hidden="true" />
              : copied === "copied" ? <Check size={12} className="text-success" aria-hidden="true" />
                : <Copy size={12} aria-hidden="true" />}
            <span aria-hidden="true" className="hidden max-sm:inline touch:inline">{t("code.copy")}</span>
            <span role="status" className={`max-sm:sr-only touch:sr-only ${copied === "failed" ? "text-danger font-medium" : copied === "copied" ? "text-success font-medium" : ""}`}>
              {copied === "failed" ? t("common.copyFailed") : copied === "copied" ? t("code.copied") : t("code.copy")}
            </span>
          </button>
        </div>
      </div>
      {body("leading-[21px] [&_pre]:px-4 [&_pre]:py-3", "text-ink-secondary")}
    </div>
  );
}
