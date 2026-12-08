// Security: no href at all, since an <a href="file://…"> reaches setWindowOpenHandler on a middle or modifier click,
// which calls shell.openExternal without main's containment check.
import { isValidElement, useState, type ReactNode } from "react";
import { Check, Download, FileCode2, FileText, FolderOpen, LoaderCircle, RotateCcw, Table2 } from "lucide-react";

import { t } from "@/lib/i18n";
import { isLikelyFolderPath, pathBasename, shouldCompactPathLabel } from "@/lib/readable-files";
import { canRevealHostPath, revealHostPath, revealProblemText } from "@/lib/reveal-host-path";
import {
  MessageFolderFiles,
  OutsideWorkspaceFile,
  saveFailureText,
  useLocalFileSave,
  type MessageAttachmentContext,
} from "./AttachmentPreview";
import { useHtmlPreview } from "./HtmlFilePreview";
import { messageFileCanOpenOutside, useMessageFileOutsideWorkspace } from "./outside-workspace-probe";
import { openLinkedFolder, useRevealOriginalMenu } from "./RevealOriginalMenu";

function extractPlainText(node: ReactNode): string | null {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) {
    const parts = node.map(extractPlainText);
    return parts.every((part) => part !== null) ? parts.join("") : null;
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractPlainText(node.props.children);
  }
  return null;
}

function isPlainCodeWrapper(node: ReactNode): boolean {
  if (!isValidElement<{ children?: ReactNode }>(node)) return false;
  return node.type === "code" || (typeof node.type === "function" && node.type.name === "code");
}

/** Inline local file or folder link in a chat message: renders as a compact pill with a clean name,
 * click-to-preview for readable files (code, markdown, html, tables, text), direct folder open,
 * and a quick action to open the file's location in Finder/folder (or save on web/remote). */
export function ChatLocalFileLink({
  filePath,
  shownPath,
  shownName,
  name,
  source,
  children,
  message,
}: {
  filePath: string;
  shownPath: string;
  shownName: string;
  name?: string;
  source?: string;
  children?: ReactNode;
  message?: MessageAttachmentContext;
}) {
  const save = useLocalFileSave(filePath, name, message);
  const revealMenu = useRevealOriginalMenu();
  const fileOutsideWorkspace = useMessageFileOutsideWorkspace(filePath, message);
  const ogb = typeof window === "undefined" ? undefined : window.ogb;
  const revealHere = Boolean(ogb?.revealInFolder) && !ogb?.remoteClient?.active;
  const openFolderHere = Boolean(ogb?.openFolder) && !ogb?.remoteClient?.active;
  const isFolder = isLikelyFolderPath(shownPath);
  const folderOpensDirectly = isFolder && openFolderHere && canRevealHostPath(shownPath);
  const probedCanOpenOutside = fileOutsideWorkspace === true && messageFileCanOpenOutside(filePath, message);
  // A code/text file outside the chat's folder keeps Show in folder unless the server allows single-file open.
  const canPreviewTextOrCode =
    !isFolder
    && (fileOutsideWorkspace === false || probedCanOpenOutside || !(revealHere && canRevealHostPath(filePath)));
  const preview = useHtmlPreview(filePath, shownName, message, shownPath, canPreviewTextOrCode, !isFolder);
  const revealOnClick = !folderOpensDirectly && fileOutsideWorkspace === true && canRevealHostPath(shownPath) && revealHere;
  const [revealProblem, setRevealProblem] = useState("");

  if (!message) {
    return <span title={t("chat.file.legacy")} className="break-words text-ink-secondary">{children}</span>;
  }

  // Only the desktop app probes; elsewhere the hook stays null and the link must stay usable.
  const probing = !isFolder && revealHere && canRevealHostPath(filePath) && fileOutsideWorkspace === null;
  const rawLabel = extractPlainText(children);
  const cleanName = shownName || pathBasename(shownPath);
  const compactLabel = shouldCompactPathLabel(rawLabel, shownPath);
  const visibleContent: ReactNode = compactLabel
    ? cleanName
    : isPlainCodeWrapper(children) && rawLabel
      ? rawLabel
      : children;

  const revealLocation = async () => {
    setRevealProblem("");
    const result = await revealHostPath(shownPath);
    const problem = revealProblemText(result);
    if (problem) setRevealProblem(problem);
  };

  const pathAction = async (event: { currentTarget: HTMLElement }) => {
    if (folderOpensDirectly) {
      setRevealProblem("");
      if (await openLinkedFolder(shownPath)) return;
      if (canRevealHostPath(shownPath) && revealHere) {
        await revealLocation();
        return;
      }
      void save.save();
      return;
    }
    if (preview.opens) {
      preview.show(event);
      return;
    }
    if (revealOnClick) {
      await revealLocation();
      return;
    }
    void save.save();
  };

  const label = save.state === "saving"
    ? t("common.saving")
    : save.state === "saved"
      ? t("common.saved")
      : save.state === "failed" && (!revealOnClick || save.canOpenOutside)
        ? t("chat.retry")
        : null;

  const pathTitle = folderOpensDirectly
    ? t("attach.openFolder")
    : preview.opens
      ? preview.label
      : revealOnClick
        ? t("attach.showInFolder")
        : t("chat.file.saveCopy");

  const showTrailingReveal = revealHere && canRevealHostPath(shownPath) && !revealOnClick && !folderOpensDirectly;
  const showTrailingSave = !showTrailingReveal && preview.opens;
  const revealFileAria = t(ogb?.platform === "darwin" ? "attach.revealFileFinderAria" : "attach.revealFileAria", { name: cleanName });
  const saveAria = save.retryable ? t("attach.retrySaveAria", { name: cleanName }) : t("attach.saveAria", { name: cleanName });

  const leadingIcon = probing ? (
    <LoaderCircle size={12} className="chat-file-chip-icon animate-spin" aria-hidden="true" />
  ) : folderOpensDirectly || isFolder || revealOnClick ? (
    <FolderOpen size={12.5} className="chat-file-chip-icon" aria-hidden="true" />
  ) : !preview.opens && save.state === "saving" ? (
    <LoaderCircle size={12} className="chat-file-chip-icon animate-spin" aria-hidden="true" />
  ) : !preview.opens && save.state === "saved" ? (
    <Check size={12} className="shrink-0 text-success" aria-hidden="true" />
  ) : !preview.opens && save.state === "failed" && save.retryable ? (
    <RotateCcw size={12} className="shrink-0 text-danger" aria-hidden="true" />
  ) : preview.kind === "code" ? (
    <FileCode2 size={12.5} className="chat-file-chip-icon" aria-hidden="true" />
  ) : preview.kind === "table" ? (
    <Table2 size={12.5} className="chat-file-chip-icon" aria-hidden="true" />
  ) : (
    <FileText size={12.5} className="chat-file-chip-icon" aria-hidden="true" />
  );

  return (
    <span dir="ltr" className="inline [unicode-bidi:isolate]" {...revealMenu.targetProps(source)}>
      {revealMenu.menu}
      <span className="chat-file-chip" data-file-chip>
        <button
          type="button"
          onClick={(event) => void pathAction(event)}
          disabled={!preview.opens && !folderOpensDirectly && (save.state === "saving" || probing)}
          title={pathTitle}
          aria-label={preview.kind === "table" ? preview.label : undefined}
          className="chat-file-chip-main"
        >
          {leadingIcon}
          <span className="chat-file-chip-name">{visibleContent}</span>
          {!preview.opens && !folderOpensDirectly && !revealOnClick && !probing && save.state === "idle" && (
            <Download size={11.5} className="chat-file-chip-icon" aria-hidden="true" />
          )}
        </button>
        {showTrailingReveal && (
          <>
            <span className="chat-file-chip-divider" aria-hidden="true" />
            <button
              type="button"
              onClick={() => void revealLocation()}
              title={revealFileAria}
              aria-label={revealFileAria}
              className="chat-file-chip-action"
            >
              <FolderOpen size={12} aria-hidden="true" />
            </button>
          </>
        )}
        {showTrailingSave && (
          <>
            <span className="chat-file-chip-divider" aria-hidden="true" />
            <button
              type="button"
              onClick={() => void save.save()}
              disabled={save.state === "saving"}
              title={saveAria}
              aria-label={saveAria}
              className="chat-file-chip-action"
            >
              {save.state === "saving" ? (
                <LoaderCircle size={12} className="animate-spin" aria-hidden="true" />
              ) : save.state === "saved" ? (
                <Check size={12} className="text-success" aria-hidden="true" />
              ) : save.retryable ? (
                <RotateCcw size={12} className="text-danger" aria-hidden="true" />
              ) : (
                <Download size={12} aria-hidden="true" />
              )}
            </button>
          </>
        )}
      </span>
      {revealProblem && <span role="alert" className="ms-1.5 text-[12px] text-danger">{revealProblem}</span>}
      {label && (
        <span
          role={save.state === "failed" ? "alert" : "status"}
          title={save.state === "saved" ? save.savedTo : undefined}
          className={`ms-1.5 inline-flex items-center gap-1 text-[12px] ${save.state === "saved" ? "text-success" : save.state === "failed" ? "text-danger" : "text-ink-secondary"}`}
        >
          {save.state === "failed" ? saveFailureText(save) : label}
          {save.state === "failed" && save.retryable && preview.opens && !showTrailingSave && (
            <button
              type="button"
              onClick={() => void save.save()}
              title={saveAria}
              aria-label={saveAria}
              className="inline-flex items-center text-danger hover:underline"
            >
              <RotateCcw size={12} aria-hidden="true" />
            </button>
          )}
        </span>
      )}
      {save.state === "failed" && save.outsideWorkspace && (!revealOnClick || save.canOpenOutside) && (
        <span className="ms-1.5 inline-flex flex-wrap items-center gap-x-1.5 text-[12px]">
          <OutsideWorkspaceFile
            filePath={shownPath}
            onOpenOutside={save.canOpenOutside ? () => void save.save({ allowOutsideWorkspace: true }) : undefined}
            openOutsideLabel={t("attach.saveOutsideFile")}
          />
        </span>
      )}
      {save.folder && <MessageFolderFiles folderPath={filePath} listing={save.folder} message={message} />}
      {preview.dialog}
    </span>
  );
}
