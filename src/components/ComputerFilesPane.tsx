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
  source?: string;
}

export interface ChatFileEntry {
  key: string;
  path: string;
  name: string;
  folder: string;
  reference?: SharedFile;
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

function folderPrefixFor(cwd: string | null | undefined): { prefix?: string; windowsCwd: boolean } {
  const windowsCwd = isWindowsLikePath(cwd);
  const spelling = (path: string, win: boolean) => win ? path.replace(/\\/g, "/") : path;
  const prefix = typeof cwd === "string" ? `${spelling(cwd, windowsCwd).replace(/\/+$/, "")}/` : undefined;
  return { prefix, windowsCwd };
}

function relativeToFolder(raw: string, prefix: string | undefined, windowsCwd: boolean): string | undefined {
  if (!prefix) return undefined;
  const win = windowsCwd || isWindowsLikePath(raw);
  const path = win ? raw.replace(/\\/g, "/") : raw;
  const inFolder = win
    ? path.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
    : path.startsWith(prefix);
  return inFolder ? path.slice(prefix.length) : undefined;
}

function pathKeys(raw: string, prefix: string | undefined, windowsCwd: boolean): string[] {
  const win = windowsCwd || isWindowsLikePath(raw);
  const relative = relativeToFolder(raw, prefix, windowsCwd);
  const keys = [raw, ...(relative ? [relative] : [])];
  if (raw.startsWith("./") || raw.startsWith(".\\")) keys.push(raw.replace(/^(\.[\\/])+/, ""));
  if (win) {
    keys.push(normalizedLookupKey(raw, true));
    if (relative) keys.push(normalizedLookupKey(relative, true));
  }
  return keys;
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
  const { prefix, windowsCwd } = folderPrefixFor(cwd);
  for (const message of [...visibleMessages(bot)].reverse()) {
    if (message.role !== "bot" || message.kind !== "text") continue;
    const attached = splitMessageAttachments(message.attachments);
    const files = [
      ...attached.files,
      ...collectMessageFiles(message.text ?? "", [...attached.images, ...attached.files.map((file) => file.path)]),
    ];
    for (const file of files) {
      const identity = file.private ? file.path : fileIdentity(file.path);
      const source = file.private ? attached.originals[file.path] : undefined;
      const reference: SharedFile = {
        file,
        message: { threadId: bot.threadId, messageId: message.id },
        ...(source ? { source } : {}),
      };
      // Security: only an absolute link beneath that exact folder matches; never guess by basename.
      const keys = [
        ...pathKeys(identity, prefix, windowsCwd),
        ...(source ? pathKeys(source, prefix, windowsCwd) : []),
      ];
      for (const key of keys) if (!references.has(key)) references.set(key, reference);
    }
  }
  return references;
}

export function chatFileEntries(bot: Bot, shared: Map<string, SharedFile>, limit = MAX_FILES): ChatFileEntry[] {
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const cwd = task?.cwd === undefined ? bot.cwd : task.cwd;
  const { prefix, windowsCwd } = folderPrefixFor(cwd);
  const deleted = new Set<string>();
  const seen = new Set<string>();
  const entries: ChatFileEntry[] = [];
  const dedupeKeys = (raw: string) => {
    const win = windowsCwd || isWindowsLikePath(raw);
    const base = pathKeys(raw, prefix, windowsCwd);
    return [...base, ...base.map((key) => normalizedLookupKey(key, win))];
  };
  const markAll = (target: Set<string>, keys: readonly string[]) => {
    for (const key of keys) target.add(key);
  };
  const hasAny = (target: Set<string>, keys: readonly string[]) => keys.some((key) => target.has(key));
  const messages = visibleMessages(bot);

  for (let index = messages.length - 1; index >= 0 && entries.length < limit; index -= 1) {
    const message = messages[index]!;
    const digestFiles = message.digest?.files;
    if (digestFiles) {
      for (const path of digestFiles.deleted) {
        const keys = dedupeKeys(path);
        markAll(deleted, keys);
        markAll(seen, keys);
      }
      for (const path of [...digestFiles.added, ...digestFiles.changed]) {
        const keys = dedupeKeys(path);
        if (hasAny(seen, keys)) continue;
        const reference = lookupSharedFile(shared, path);
        markAll(seen, keys);
        if (reference) {
          seen.add(reference.file.path);
          if (reference.source) markAll(seen, dedupeKeys(reference.source));
          if (!reference.file.private) markAll(seen, dedupeKeys(fileIdentity(reference.file.path)));
        }
        const { name, folder } = splitPath(path);
        entries.push({ key: path, path, name, folder, reference });
        if (entries.length >= limit) break;
      }
      continue;
    }

    if (message.role !== "bot" || message.kind !== "text") continue;
    const attached = splitMessageAttachments(message.attachments);
    const files = [
      ...attached.files,
      ...collectMessageFiles(message.text ?? "", [...attached.images, ...attached.files.map((file) => file.path)]),
    ];
    for (const file of files) {
      if (file.private) {
        const source = attached.originals[file.path];
        const keys = [file.path, ...(source ? dedupeKeys(source) : [])];
        if (hasAny(seen, keys)) continue;
        markAll(seen, keys);
        const displaySource = source ? (relativeToFolder(source, prefix, windowsCwd) ?? source) : "";
        const folder = displaySource ? splitPath(displaySource).folder : "";
        const name = file.name || (displaySource ? splitPath(displaySource).name : splitPath(file.path).name);
        const reference = lookupSharedFile(shared, file.path) ?? {
          file,
          message: { threadId: bot.threadId, messageId: message.id },
          ...(source ? { source } : {}),
        };
        entries.push({ key: `${message.id}:${file.path}`, path: source ?? name, name, folder, reference });
      } else {
        const identity = fileIdentity(file.path);
        const keys = dedupeKeys(identity);
        if (hasAny(deleted, keys) || hasAny(seen, keys)) continue;
        markAll(seen, keys);
        const shown = file.shownPath ?? identity;
        const displayShown = relativeToFolder(shown, prefix, windowsCwd) ?? shown;
        const split = splitPath(displayShown);
        const name = split.name || file.name;
        const reference = lookupSharedFile(shared, identity) ?? {
          file,
          message: { threadId: bot.threadId, messageId: message.id },
        };
        entries.push({ key: `${message.id}:${file.path}`, path: shown, name, folder: split.folder, reference });
      }
      if (entries.length >= limit) break;
    }
  }
  return entries;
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
  const shared = useMemo(() => sharedFileReferences(bot), [bot.messages, bot.activeLeafId, bot.threadId, bot.tasks, bot.cwd]);
  const files = useMemo(() => chatFileEntries(bot, shared), [bot.messages, bot.activeLeafId, bot.threadId, bot.tasks, bot.cwd, shared]);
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
            {files.map(({ key, path, name, folder, reference }) => (
              <li key={key} className="min-w-0 py-1 first:pt-0.5 last:pb-0.5" title={path}>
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
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
