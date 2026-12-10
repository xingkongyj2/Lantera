import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Crown, Pencil, Sparkles, Wand2, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { DEFAULT_BOT_NAME, myDefaultBot, useViewerEmail } from "@/lib/default-bot";
import { launchDialogShown, markLaunchDialog } from "@/lib/launch-dialogs";
import { welcomeDue, welcomeFinishedThisLaunch, type WelcomeViewer } from "@/lib/onboarding";
import { profileOnboardingDue } from "@/lib/profile-onboarding";
import { useStore, type Bot } from "@/state/store";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";
import { BotAvatar } from "./Avatar";
import { useAvatarImage } from "./avatar-editing";
import { LanteraCustomize } from "./LanteraCustomize";
import { usePrefersReducedMotion } from "./mascot-clock";

const LOOK = ["name", "color", "mascotBody", "avatarUrl", "avatarCrop", "avatarZoom", "avatarFocusX", "avatarFocusY"] as const;
export type WelcomeDraft = Pick<Bot, (typeof LOOK)[number]>;
const RECEDE_MS = 240;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

export const welcomeName = (name: string): string => name.trim().slice(0, BOT_PROFILE_LIMITS.name) || DEFAULT_BOT_NAME;

export function draftOf(bot: Bot): WelcomeDraft {
  return { name: bot.name, color: bot.color, mascotBody: bot.mascotBody ?? "cursor", avatarUrl: bot.avatarUrl ?? null,
    avatarCrop: bot.avatarCrop ?? "mascot", avatarZoom: bot.avatarZoom, avatarFocusX: bot.avatarFocusX, avatarFocusY: bot.avatarFocusY };
}

/** Saves any look/name edits and keeps the default helper pinned and visible in the sidebar. */
export function welcomePatch(bot: Bot, draft: WelcomeDraft, add = true): Partial<Bot> {
  const was = draftOf(bot);
  const now: WelcomeDraft = { ...draft, name: welcomeName(draft.name) };
  const changed = Object.fromEntries(LOOK.filter((key) => now[key] !== was[key]).map((key) => [key, now[key]]));
  return { ...changed, welcomed: true, sidebarHidden: !add, ...(add ? { pinned: true } : {}) };
}

/** Once per person and place, never over the first-run welcome or its tour. */
export function lanteraWelcomeDue(input: { bot: Pick<Bot, "welcomed" | "hidden"> | undefined; onboardingDue: boolean; welcomeOpen: boolean; tourOpen: boolean }): boolean {
  return Boolean(input.bot && !input.bot.welcomed && !input.bot.hidden && !input.onboardingDue && !input.welcomeOpen && !input.tourOpen);
}

export function useLanteraWelcomeDue(viewer: WelcomeViewer | null): { bot: Bot | undefined; due: boolean } {
  const { state } = useStore();
  const bot = myDefaultBot(state.bots, useViewerEmail());
  // The app tour runs only when Settings starts it; one never taken does not hold this back.
  const touring = state.tourOpen;
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const onboardingDue =
    !viewer ||
    welcomeDue(state.config, {
      remoteClient,
      legacyDone: false,
      hosted: viewer.hosted,
      canSave: viewer.canSave,
      cloudHome: viewer.cloudHome,
    }) ||
    profileOnboardingDue(state.config, { viewer, remoteClient, welcomeOpen: state.welcomeOpen });
  const due = Boolean(state.config) && lanteraWelcomeDue({ bot, onboardingDue, welcomeOpen: state.welcomeOpen, tourOpen: touring })
    && !welcomeFinishedThisLaunch() && launchDialogShown() !== "notices";
  return { bot, due };
}

export function LanteraWelcome({ viewer }: { viewer: WelcomeViewer | null }) {
  const { state } = useStore();
  const { bot, due: ready } = useLanteraWelcomeDue(viewer);
  const [shownFor, setShownFor] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const due = !closed && ready;
  useEffect(() => {
    if (!due || !bot) return;
    markLaunchDialog("mausbot");
    setShownFor(bot.id);
  }, [due, bot]);
  const shown = shownFor && !closed ? state.bots.find((candidate) => candidate.id === shownFor) : undefined;
  if (!shown) return null;
  return createPortal(<LanteraWelcomeCard bot={shown} onClose={() => setClosed(true)} />, document.body);
}

const LINES = [[Sparkles, "mausbotWelcome.line.helper"], [BookOpen, "mausbotWelcome.line.knows"], [Wand2, "mausbotWelcome.line.setup"], [Crown, "mausbotWelcome.line.powers"]] as const;

export function LanteraWelcomeCard({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const { dispatch } = useStore();
  const lines = LINES;
  const reduced = usePrefersReducedMotion();
  const [draft, setDraft] = useState<WelcomeDraft>(() => draftOf(bot));
  const [editing, setEditing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<HTMLSpanElement>(null);
  const pictureRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const name = welcomeName(draft.name);
  const preview: Bot = { ...bot, ...draft, name };
  const edit = (patch: Partial<WelcomeDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const image = useAvatarImage(preview, edit);
  useEffect(() => { dialogRef.current?.focus(); }, []);
  useEffect(() => { if (editing) nameRef.current?.focus(); }, [editing]);

  const recede = () => {
    const motion = reduced ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.97)" }];
    const fade = dialogRef.current?.animate(motion, { duration: reduced ? 150 : RECEDE_MS, easing: EASE, fill: "forwards" });
    overlayRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced ? 150 : RECEDE_MS, easing: "linear", fill: "forwards" });
    if (fade) { fade.onfinish = onClose; fade.oncancel = onClose; } else onClose();
  };

  const closeIntro = () => {
    if (leaving) return;
    setLeaving(true);
    dispatch({ type: "updateBot", botId: bot.id, patch: welcomePatch(bot, draft, true) });
    recede();
  };

  const drop = (event: DragEvent) => {
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    event.preventDefault();
    setEditing(true);
    void image.upload(file);
  };

  return (
    <div
      ref={overlayRef}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeIntro();
      }}
      className={cn("ui-scrim fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-6", leaving && "pointer-events-none")}
      data-mausbot-welcome=""
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mausbot-welcome-title"
        tabIndex={-1}
        style={{ outline: "none" }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          if (editing && panelRef.current?.contains(event.target as Node)) { setEditing(false); pictureRef.current?.focus(); } else closeIntro();
        }}
        className="ui-modal animate-pop-in relative my-auto w-full max-w-[460px] overflow-hidden rounded-2xl border-0 px-6 pb-6 pt-6"
      >
        <button
          type="button"
          data-mausbot-welcome-close=""
          onClick={closeIntro}
          aria-label={t("common.close")}
          title={t("common.close")}
          className="ui-icon-button absolute right-3 top-3 size-8 shrink-0 cursor-pointer rounded-full text-ink-secondary hover:bg-menu-hover hover:text-ink"
        >
          <X size={16} aria-hidden="true" />
        </button>
        <div className="flex flex-col items-center text-center">
          <button
            ref={pictureRef}
            type="button"
            aria-label={t("mausbotWelcome.customize", { name })}
            aria-expanded={editing}
            aria-controls="mausbot-welcome-panel"
            data-mausbot-welcome-picture=""
            onClick={() => setEditing(!editing)}
            onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
            onDrop={drop}
            className="group relative rounded-full p-1 transition-transform duration-200 ease-out hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
          >
            <span className="pointer-events-none absolute inset-1 rounded-full ring-0 ring-accent/35 transition-[box-shadow] duration-200 group-hover:ring-2 group-focus-visible:ring-2" aria-hidden="true" />
            <span ref={avatarRef} data-mausbot-welcome-avatar="" className="block drop-shadow-[0_10px_24px_rgba(0,0,0,0.22)]">
              <BotAvatar bot={preview} size={96} label={name} motion="arrive" />
            </span>
            <span aria-hidden="true" className="absolute bottom-2 right-2 flex size-7 items-center justify-center rounded-full border border-hairline/60 bg-panel text-ink-secondary shadow-sm transition-colors group-hover:text-ink">
              <Pencil size={13} />
            </span>
          </button>
          <h2 id="mausbot-welcome-title" className="mt-3 text-[17px] font-medium leading-6 tracking-[-0.008em] text-ink">{t("mausbotWelcome.title", { name })}</h2>
          <ul className="mt-3 space-y-1.5 text-left text-[14px] leading-snug text-ink-secondary">
            {lines.map(([Icon, key]) => (
              <li key={key} className="flex items-start gap-2.5"><Icon size={15} className="mt-0.5 shrink-0 text-ink-tertiary" aria-hidden="true" />{t(key)}</li>
            ))}
          </ul>
        </div>

        <div
          id="mausbot-welcome-panel"
          ref={panelRef}
          inert={!editing}
          aria-hidden={!editing}
          data-mausbot-welcome-panel={editing ? "open" : "closed"}
          className={cn("grid transition-[grid-template-rows,opacity] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
            editing ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="pt-4">
              <LanteraCustomize preview={preview} name={draft.name} nameRef={nameRef} image={image} onName={(next) => edit({ name: next })} onPatch={edit} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
