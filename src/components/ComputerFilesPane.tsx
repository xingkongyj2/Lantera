import { FileText } from "lucide-react";
import { useMemo } from "react";
import { useStore, visibleMessages, type Bot } from "@/state/store";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { collectMessageFiles, fileIdentity, splitMessageAttachments, type GalleryFile } from "./AttachmentGallery";
import { AttachedFileChip, type MessageAttachmentContext } from "./AttachmentPreview";
import { FolderWorkspaceIcon } from "./PlaceIcons";
import { shortPath } from "@/lib/short-path";
import { t } from "@/lib/i18n";
import { openBotSettings } from "./bot-panel/panel-link";

const MAX_FILES = 20;

export function recentChangedFiles(bot: Bot, limit = MAX_FILES): string[] {
  const seen = new Set<string>();
  const files: string[] = [];
  const messages = visibleMessages(bot);
  for (let index = messages.length - 1; index >= 0 && files.length < limit; index -= 1) {
    const digestFiles = messages[index]!.digest?.files;
    if (!digestFiles) continue;
    for (const path of digestFiles.deleted) seen.add(path);
    for (const path of [...digestFiles.added, ...digestFiles.changed]) {
      if (seen.has(path)) continue;
      seen.add(path);
      files.push(path);
      if (files.length >= limit) break;
    }
  }
  return files;
}

interface SharedFile {
  file: GalleryFile;
  message: MessageAttachmentContext;
}

/**
 * Security: a digest records changes, not permission to read; reuse only a visible reply's existing file grant, with
 * its URL spelling and message id for the server to validate.
 */
function isWindowsLikePath(path: string | null | undefined): boolean {
  return Boolean(path && (/^[a-z]:[\\/]/i.test(path) || path.startsWith("\\\\") || path.includes("\\")));
}

function normalizedLookupKey(path: string, windows: boolean): string {
  const slashes = path.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
  return windows ? slashes.toLowerCase() : slashes;
}

export function lookupSharedFile(references: Map<string, SharedFile>, path: string): SharedFile | undefined {
  const exact = references.get(path);
  if (exact) return exact;
  const slashNorm = path.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
  return references.get(slashNorm) ?? references.get(slashNorm.toLowerCase());
}

export function sharedFileReferences(bot: Bot): Map<string, SharedFile> {
  const references = new Map<string, SharedFile>();
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const cwd = task?.cwd === undefined ? bot.cwd : task.cwd;
  const windowsCwd = isWindowsLikePath(cwd);
  const spelling = (path: string, win: boolean) => win ? path.replace(/\\/g, "/") : path;
  const prefix = typeof cwd === "string" ? `${spelling(cwd, windowsCwd).replace(/\/+$/, "")}/` : undefined;
  for (const message of [...visibleMessages(bot)].reverse()) {
    if (message.role !== "bot" || message.kind !== "text") continue;
    const attached = splitMessageAttachments(message.attachments);
    const files = [
      ...attached.files,
      ...collectMessageFiles(message.text ?? "", [...attached.images, ...attached.files.map((file) => file.path)]),
    ];
    for (const file of files) {
      const identity = file.private ? file.path : fileIdentity(file.path);
      const reference = {
        file,
        message: { threadId: bot.threadId, messageId: message.id },
      };
      // Security: only an absolute link beneath that exact folder matches; never guess by basename.
      const win = windowsCwd || isWindowsLikePath(identity);
      const path = spelling(identity, win);
      // Windows drive and UNC prefixes are case-insensitive.
      const inFolder = prefix && (win
        ? path.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
        : path.startsWith(prefix));
      const relative = inFolder ? path.slice(prefix.length) : undefined;
      const keys = [identity, ...(relative ? [relative] : [])];
      if (identity.startsWith("./") || identity.startsWith(".\\")) keys.push(identity.replace(/^(\.[\\/])+/, ""));
      if (win) {
        keys.push(normalizedLookupKey(identity, true));
        if (relative) keys.push(normalizedLookupKey(relative, true));
      }
      for (const key of keys) if (!references.has(key)) references.set(key, reference);
    }
  }
  return references;
}

function splitPath(path: string): { name: string; folder: string } {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (cut < 0) return { name: path, folder: "" };
  const rawFolder = path.slice(0, cut);
  const folder = /^[a-zA-Z]:$/.test(rawFolder) ? path.slice(0, cut + 1) : rawFolder;
  return { name: path.slice(cut + 1), folder };
}

export function ComputerFilesPane({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const home = capabilities.host.homeDir;
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const pinned = task?.cwd;
  const cwd = pinned === undefined ? bot.cwd : pinned;
  const files = recentChangedFiles(bot);
  const shared = useMemo(() => sharedFileReferences(bot), [bot.messages, bot.activeLeafId, bot.threadId, bot.tasks, bot.cwd]);
  return (
    <div className="flex-1 overflow-y-auto px-4 pb-5 pt-1" data-testid="computer-files">
      <div className="mt-1">
        <div className="mb-2 px-0.5 text-[13.5px] font-semibold leading-5 tracking-[-0.01em] text-ink">
          {t("computer.files.folder")}
        </div>
        <div className="computer-surface-card rounded-xl px-3.5 py-3">
          <div className="flex items-center gap-2.5">
            <span className="computer-place-icon-box flex size-8 shrink-0 items-center justify-center rounded-lg">
              <FolderWorkspaceIcon size={17} />
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink" title={cwd ?? undefined}>
              {cwd ? shortPath(cwd, home) : cwd === null ? t("computer.files.homeFolder") : t("computer.files.privateFolder", { name: bot.name })}
            </span>
            <button
              type="button"
              onClick={() => {
                dispatch({ type: "toggleComputer", open: false });
                openBotSettings(dispatch, "access", { page: "folder" });
              }}
              className="computer-screen-cta inline-flex h-[30px] shrink-0 items-center rounded-full px-3 text-[12px] font-medium transition-[background-color,box-shadow,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              {t(pinned === undefined ? "computer.files.changeFolder" : "computer.files.changeDefaultFolder")}
            </button>
          </div>
        </div>
      </div>

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
          <div className="text-[13.5px] font-semibold leading-5 tracking-[-0.01em] text-ink">
            {t("computer.files.recent")}
          </div>
          {files.length > 0 && <span className="text-[11.5px] tabular-nums text-ink-tertiary">{files.length}</span>}
        </div>
        {files.length === 0 ? (
          <div
            data-screen-empty="true"
            className="computer-screen-frame flex flex-col items-center justify-center gap-2.5 rounded-xl px-6 py-10 text-center"
          >
            <FolderWorkspaceIcon size={24} className="text-ink/70" />
            <p className="max-w-[244px] text-[12px] leading-[18px] text-ink-secondary">
              {t("computer.files.empty", { name: bot.name })}
            </p>
          </div>
        ) : (
          <ul className="computer-surface-card flex flex-col divide-y divide-ink/[0.05] rounded-xl p-1.5">
            {files.map((path) => {
              const { name, folder } = splitPath(path);
              const reference = lookupSharedFile(shared, path);
              return (
                <li key={path} className="min-w-0 py-1 first:pt-0.5 last:pb-0.5" title={path}>
                  {reference ? (
                    <AttachedFileChip
                      key={`${reference.message.threadId}:${reference.message.messageId}:${reference.file.path}`}
                      file={{ ...reference.file, name }}
                      message={reference.message}
                      linked={reference.file.linked}
                      className="w-full max-w-none"
                    />
                  ) : (
                    <div className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 transition-colors hover:bg-ink/[0.03]" title={t("computer.files.notSharedHint")}>
                      <FileText size={14} className="shrink-0 text-ink-secondary" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{name}</span>
                      <span className="shrink-0 text-[11px] text-ink-tertiary">{t("computer.files.notShared")}</span>
                    </div>
                  )}
                  {folder && <div className="mt-0.5 truncate px-2.5 pb-1 font-mono text-[11px] text-ink-tertiary">{shortPath(folder, home)}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
