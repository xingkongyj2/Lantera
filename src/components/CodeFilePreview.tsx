// Security: Shiki's output is generator-escaped; nothing else reaches the DOM as HTML.
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, FolderOpen, LoaderCircle, RotateCcw, WrapText, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { countLines, formatLineCount, getLanguageDisplayName } from "@/lib/code-block";
import { useCopyFeedback } from "@/lib/copy-text";
import { responseHostPath, updateFilePreviewHostPath } from "@/lib/file-preview";
import { t } from "@/lib/i18n";
import { codeLanguageForFile } from "@/lib/readable-files";
import { canRevealHostPath, revealBridge, revealHostPath, revealProblemText } from "@/lib/reveal-host-path";
import { getCachedHighlight, HIGHLIGHT_MAX_CHARS, highlightCode } from "@/lib/shiki-highlight";
import { PREVIEW_MAX_BYTES } from "../../shared/upload-limits";
import { requestMessageFile, useLocalFileSave, type MessageAttachmentContext } from "./AttachmentPreview";
import { previewHeight } from "./HtmlFilePreview";
import { OutsideWorkspacePreview, canOpenOutsideWorkspace, refusedAsOutsideWorkspace } from "./OutsideWorkspacePreview";
import { revealOriginalLabel } from "./RevealOriginalMenu";
import { readTableResponse } from "./TableFilePreview";

export default function CodeFileContent({
  path,
  shownPath = path,
  name,
  message,
  fill = false,
}: {
  path: string;
  shownPath?: string;
  name: string;
  message: MessageAttachmentContext;
  fill?: boolean;
}) {
  const fileKey = `${message.threadId}:${message.messageId}:${path}`;
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<string | null>(null);
  const [hostPath, setHostPath] = useState<string | null>(null);
  const [error, setError] = useState<"size" | "load" | "encoding" | "outside" | { reason: string } | null>(null);
  const [canOpenOutside, setCanOpenOutside] = useState(false);
  const [allowOutsideFor, setAllowOutsideFor] = useState<string | null>(null);
  const allowOutside = allowOutsideFor === fileKey;
  const [wrapLines, setWrapLines] = useState(false);
  const [revealProblem, setRevealProblem] = useState("");
  const save = useLocalFileSave(path, name, message);

  const lang = useMemo(() => codeLanguageForFile(name) ?? codeLanguageForFile(shownPath) ?? "", [name, shownPath]);
  const displaySource = useMemo(() => (source === null ? null : source.replace(/\r?\n$/, "")), [source]);
  const highlightable = displaySource !== null && lang !== "" && displaySource.length <= HIGHLIGHT_MAX_CHARS;
  const [html, setHtml] = useState<string | null>(null);
  const markup = useMemo(() => (html ? { __html: html } : null), [html]);
  const { state: copied, copy } = useCopyFeedback(source ?? "");

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    setCanOpenOutside(false);
    setSource(null);
    setHtml(null);
    setHostPath(null);
    setRevealProblem("");
    void (async () => {
      let answered = false;
      try {
        const response = await requestMessageFile(
          path,
          message,
          controller.signal,
          allowOutside ? { allowOutsideWorkspace: true } : undefined,
        );
        answered = true;
        const resolved = responseHostPath(response);
        if (resolved && !controller.signal.aborted) {
          setHostPath(resolved);
          updateFilePreviewHostPath(message, path, resolved);
        }
        const text = await readTableResponse(response, controller.signal, PREVIEW_MAX_BYTES, "windows-1252");
        if (!controller.signal.aborted) setSource(text);
      } catch (reason) {
        if (controller.signal.aborted) return;
        if (refusedAsOutsideWorkspace(reason)) {
          setCanOpenOutside(canOpenOutsideWorkspace(reason));
          setError("outside");
        } else if (!answered && reason instanceof Error && !(reason instanceof TypeError)) {
          setError({ reason: reason.message });
        } else {
          setError(reason instanceof Error && (reason.message === "size" || reason.message === "encoding") ? reason.message : "load");
        }
      }
    })();
    return () => controller.abort();
  }, [path, message.threadId, message.messageId, attempt, allowOutside]);

  useEffect(() => {
    if (!highlightable || displaySource === null) {
      setHtml(null);
      return;
    }
    const cached = getCachedHighlight(lang, displaySource);
    if (cached) {
      setHtml(cached);
      return;
    }
    let alive = true;
    highlightCode(displaySource, lang)
      .then((out) => {
        if (alive) setHtml(out);
      })
      .catch(() => {
        if (alive) setHtml(null);
      });
    return () => {
      alive = false;
    };
  }, [displaySource, lang, highlightable]);

  const revealTarget = hostPath ?? (canRevealHostPath(shownPath) ? shownPath : null);
  const canReveal = !fill && Boolean(revealBridge()) && Boolean(revealTarget);
  const revealLabel = revealOriginalLabel(typeof window === "undefined" ? undefined : window.ogb?.platform);

  const recovery = (
    <>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-hairline px-3 py-2 hover:bg-raised"
          disabled={save.state === "saving"}
          onClick={() => void save.save(allowOutside ? { allowOutsideWorkspace: true } : undefined)}
        >
          <Download size={14} className="shrink-0" />
          <span className="min-w-0 break-all">{t("attach.saveAria", { name })}</span>
        </button>
        <button
          type="button"
          className="rounded-lg border border-hairline px-3 py-2 hover:bg-raised"
          onClick={() => setAttempt(attempt + 1)}
        >
          {t("chat.retry")}
        </button>
      </div>
      {save.state === "failed" && <p role="alert" className="mt-2 text-[12px] text-danger">{save.reason}</p>}
    </>
  );

  if (error === "outside") {
    return (
      <OutsideWorkspacePreview
        filePath={shownPath}
        onOpenOutside={canOpenOutside ? () => setAllowOutsideFor(fileKey) : undefined}
      />
    );
  }
  if (error) {
    return (
      <div className="p-8 text-center text-sm">
        <p role="alert" className="text-ink-secondary">
          {typeof error === "object"
            ? t("markdown.refused", { reason: error.reason })
            : t(error === "size" ? "attach.fileTooLarge" : error === "encoding" ? "markdown.notText" : "markdown.loadFailed")}
        </p>
        {recovery}
      </div>
    );
  }
  if (source === null) {
    return (
      <div className="p-12 text-center text-sm text-ink-secondary">
        <span role="status" className="inline-flex items-center gap-2">
          <LoaderCircle size={16} className="animate-spin" />
          {t("markdown.loading")}
        </span>
        {recovery}
      </div>
    );
  }

  const lineCount = countLines(displaySource ?? "");
  const displayLanguage = lang ? getLanguageDisplayName(lang) : null;

  return (
    <div className={cn("flex flex-col gap-2", fill && "min-h-0 flex-1")}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[12px] text-ink-tertiary">
          {displayLanguage && (
            <span className="truncate rounded-md bg-ink/[0.05] px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary">
              {displayLanguage}
            </span>
          )}
          <span className="shrink-0 tabular-nums">{formatLineCount(lineCount)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className="table-action"
            aria-pressed={wrapLines}
            aria-label={t(wrapLines ? "code.unwrapLong" : "code.wrapLong")}
            title={t(wrapLines ? "code.unwrapLong" : "code.wrapLong")}
            onClick={() => setWrapLines((wrap) => !wrap)}
          >
            <WrapText size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="table-action"
            aria-label={copied === "copied" ? t("code.copiedTitle") : copied === "failed" ? t("common.copyFailed") : t("code.copyTitle")}
            title={copied === "copied" ? t("code.copiedTitle") : copied === "failed" ? t("common.copyFailed") : t("code.copyTitle")}
            onClick={copy}
          >
            {copied === "failed" ? (
              <X size={14} className="text-danger" aria-hidden="true" />
            ) : copied === "copied" ? (
              <Check size={14} className="text-success" aria-hidden="true" />
            ) : (
              <Copy size={14} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="table-action"
            aria-label={t("html.reload")}
            title={t("html.reload")}
            onClick={() => setAttempt(attempt + 1)}
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
          {canReveal && revealTarget && (
            <button
              type="button"
              className="table-action"
              aria-label={revealLabel}
              title={revealLabel}
              onClick={async () => {
                setRevealProblem("");
                const problem = revealProblemText(await revealHostPath(revealTarget));
                if (problem) setRevealProblem(problem);
              }}
            >
              <FolderOpen size={14} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="table-action"
            aria-label={t("attach.saveAria", { name })}
            title={t("attach.saveAria", { name })}
            disabled={save.state === "saving"}
            onClick={() => void save.save(allowOutside ? { allowOutsideWorkspace: true } : undefined)}
          >
            <Download size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      {revealProblem && <p role="alert" className="text-end text-[12px] text-danger">{revealProblem}</p>}
      {save.state === "failed" && <p role="alert" className="text-end text-[12px] text-danger">{save.reason}</p>}
      <div
        dir="ltr"
        data-code-file
        className={cn(
          "code-preview overflow-auto rounded-lg border border-hairline/40 bg-inset px-3 py-3 text-[13px] leading-[21px] text-ink",
          previewHeight(fill),
          wrapLines && "[&_pre]:!whitespace-pre-wrap [&_pre]:!break-words [&_code]:!whitespace-pre-wrap [&_code]:!break-words",
        )}
      >
        {markup ? (
          <div dangerouslySetInnerHTML={markup} />
        ) : (
          <pre
            className={cn(
              "m-0 font-mono text-[13px] leading-[21px] text-ink",
              wrapLines ? "whitespace-pre-wrap break-words" : "whitespace-pre",
            )}
          >
            {displaySource}
          </pre>
        )}
      </div>
    </div>
  );
}
