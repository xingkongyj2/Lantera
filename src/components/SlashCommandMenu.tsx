import type { RefObject } from "react";
import { Archive, GitFork, GraduationCap, Layers, SlidersHorizontal, Sparkles, Target, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { ComposerSlashCommand } from "@/lib/composer-commands";
import type { MenuMotion } from "./MenuMotion";

function CommandIcon({ command }: { command: ComposerSlashCommand }) {
  if (command.kind === "skill") return <Sparkles size={16} aria-hidden="true" />;
  switch (command.id) {
    case "goal":
      return <Target size={16} aria-hidden="true" />;
    case "learn":
      return <GraduationCap size={16} aria-hidden="true" />;
    case "setup":
      return <SlidersHorizontal size={16} aria-hidden="true" />;
    case "burst":
      return <Layers size={16} aria-hidden="true" />;
    case "fork":
      return <GitFork size={16} aria-hidden="true" />;
    case "archive":
      return <Archive size={16} aria-hidden="true" />;
    case "delete":
      return <Trash2 size={16} aria-hidden="true" />;
  }
}

/** The composer's / list: room commands like /goal, then the bot's skills. */
export function SlashCommandMenu({ listRef, motion, commands, highlight, onPick, onHighlight }: {
  listRef: RefObject<HTMLDivElement | null>;
  motion: MenuMotion;
  commands: ComposerSlashCommand[];
  highlight: number;
  onPick: (command: ComposerSlashCommand) => void;
  onHighlight: (index: number) => void;
}) {
  if (!motion.shown) return null;
  return (
    <div
      ref={listRef}
      role="listbox"
      aria-label={t("composer.commands.aria")}
      className={cn(
        "menu-surface absolute bottom-full start-0 z-20 mb-2 max-h-80 w-[340px] max-w-full overflow-x-hidden overflow-y-auto overscroll-contain p-1.5",
        motion.className,
      )}
      {...motion.exitProps}
    >
      <div className="flex flex-col gap-0.5">
        {commands.map((command, index) => {
          const prev = index > 0 ? commands[index - 1] : undefined;
          const showHeading = index === 0 || prev?.kind !== command.kind;
          const active = index === highlight;
          const destructive = command.kind === "command" && command.id === "delete";
          return (
            <div key={`${command.kind}:${command.id}`} className="contents">
              {showHeading && (
                <div className={cn(
                  "px-2.5 pb-1 text-[12px] font-medium leading-4 text-ink-tertiary",
                  index === 0 ? "pt-1" : "mt-1 pt-1.5",
                )}>
                  {t(command.kind === "skill" ? "botSettings.simple.skills" : "composer.commands.title")}
                </div>
              )}
              <button
                data-command-index={index}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onPick(command)}
                onMouseEnter={() => onHighlight(index)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors duration-[120ms] motion-reduce:transition-none",
                  active ? "bg-ink/[0.06]" : "hover:bg-ink/[0.04]",
                )}
              >
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center",
                    destructive
                      ? active ? "text-danger" : "text-danger/80"
                      : active ? "text-ink" : "text-ink-tertiary",
                  )}
                  aria-hidden="true"
                >
                  <CommandIcon command={command} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn(
                    "block truncate text-[13px] font-medium leading-[18px]",
                    destructive ? "text-danger" : "text-ink",
                  )}>
                    {command.label}
                  </span>
                  <span className="block truncate text-[12px] leading-4 text-ink-tertiary">
                    {command.description}
                  </span>
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
