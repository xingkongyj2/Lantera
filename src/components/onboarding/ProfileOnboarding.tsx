import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { ArrowRight, Camera, ChevronDown, Loader2, RefreshCw } from "lucide-react";

import { usePrefersReducedMotion } from "@/components/mascot-clock";
import { profilePhotoFileProblem, profilePhotoSizeProblem } from "@/components/ProfileSettings";
import { LanteraMark, LanteraWordmark } from "@/components/SidebarSimpleTop";
import { cn } from "@/lib/cn";
import { imageAttachmentFromFile } from "@/lib/composer-attachments";
import { t } from "@/lib/i18n";
import { showWelcome, welcomeDue, type WelcomeViewer } from "@/lib/onboarding";
import {
  createTimestampOrbAvatar,
  cropPhotoToAvatarFile,
  renderTimestampOrbFile,
  type TimestampOrbAvatar,
} from "@/lib/profile-avatar-presets";
import { isProfileComplete, profileOnboardingDue } from "@/lib/profile-onboarding";
import { useActiveLocale } from "@/lib/use-active-locale";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { botAvatarUrlFromStoredPath } from "../../../shared/bot-avatar";

type PhotoDraft = {
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  zoom: number;
};

type AvatarSource =
  | { kind: "orb"; orb: TimestampOrbAvatar }
  | { kind: "existing"; url: string; ambient: TimestampOrbAvatar }
  | { kind: "photo"; draft: PhotoDraft; ambient: TimestampOrbAvatar };

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EXIT_MS = 220;

function trapTab(event: ReactKeyboardEvent<HTMLElement>, root: HTMLElement | null): void {
  if (event.key !== "Tab" || !root) return;
  const focusable = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
  if (!focusable.length) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

async function readPhotoDimensions(file: File): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        } else {
          reject(new Error("invalid-image"));
        }
      };
      img.onerror = () => reject(new Error("invalid-image"));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function initialAvatarSource(avatarUrl: string | undefined): AvatarSource {
  const orb = createTimestampOrbAvatar(Date.now());
  const trimmed = avatarUrl?.trim() ?? "";
  return trimmed ? { kind: "existing", url: trimmed, ambient: orb } : { kind: "orb", orb };
}

export function ProfileOnboarding({ onComplete }: { onComplete: () => void }) {
  useActiveLocale();
  const { state, dispatch } = useStore();
  const reduced = usePrefersReducedMotion();
  const initialProfile = state.config?.profile;

  const [name, setName] = useState(() => initialProfile?.name?.trim() ?? "");
  const [email, setEmail] = useState(() => initialProfile?.email?.trim() ?? "");
  const [aboutMe, setAboutMe] = useState(() => initialProfile?.aboutMe?.trim() ?? "");
  const [moreOpen, setMoreOpen] = useState(() => Boolean(initialProfile?.email?.trim() || initialProfile?.aboutMe?.trim()));
  const [avatar, setAvatar] = useState<AvatarSource>(() => initialAvatarSource(initialProfile?.avatarUrl));
  const [spinCount, setSpinCount] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);

  const morePanelId = useId();
  const zoomId = useId();

  useEffect(() => showWelcome(), []);

  useEffect(() => {
    nameInputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(
    () => () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    },
    [],
  );

  const ambientOrb = avatar.kind === "orb" ? avatar.orb : avatar.ambient;

  const rerollOrb = useCallback(() => {
    setError(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setSpinCount((count) => count + 1);
    setAvatar((current) => {
      const prevTs = current.kind === "orb" ? current.orb.timestamp : current.ambient.timestamp;
      // Guarantee a distinct seed even on rapid consecutive clicks within the same millisecond.
      const nextTs = Math.max(Date.now(), prevTs + 137);
      return { kind: "orb", orb: createTimestampOrbAvatar(nextTs) };
    });
  }, []);

  const setPhotoDraft = useCallback((next: PhotoDraft) => {
    if (previewUrlRef.current && previewUrlRef.current !== next.previewUrl) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = next.previewUrl;
    setAvatar((current) => ({
      kind: "photo",
      draft: next,
      ambient: current.kind === "orb" ? current.orb : current.ambient,
    }));
  }, []);

  const handlePickFile = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      setError(null);
      const fileProblem = profilePhotoFileProblem(file);
      if (fileProblem) {
        setError(t(fileProblem));
        return;
      }
      void readPhotoDimensions(file).then(
        ({ width, height }) => {
          const sizeProblem = profilePhotoSizeProblem(width, height);
          if (sizeProblem) {
            setError(t(sizeProblem));
            return;
          }
          setPhotoDraft({ file, previewUrl: URL.createObjectURL(file), width, height, zoom: 1 });
        },
        () => setError(t("settings.profile.avatar.invalidType")),
      );
    },
    [setPhotoDraft],
  );

  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && !saving && !leaving;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      let avatarUrl: string;
      if (avatar.kind === "existing") {
        avatarUrl = avatar.url;
      } else {
        const avatarFile =
          avatar.kind === "photo"
            ? await cropPhotoToAvatarFile(avatar.draft.file, avatar.draft.zoom)
            : await renderTimestampOrbFile(avatar.orb);
        const uploaded = await imageAttachmentFromFile(avatarFile);
        const storedUrl = uploaded ? botAvatarUrlFromStoredPath(uploaded.path) : null;
        if (!storedUrl) throw new Error("avatar-upload-failed");
        avatarUrl = storedUrl;
      }

      const nextProfile = {
        name: trimmedName,
        avatarUrl,
        email: email.trim().toLowerCase(),
        aboutMe: aboutMe.trim(),
      };
      const updated = await api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ profile: nextProfile }),
        timeoutMs: 15_000,
      });
      dispatch({ type: "configStatus", config: updated });
      dispatch({ type: "profileSaved", profile: updated.profile ?? nextProfile });
      setLeaving(true);
      if (reduced || !rootRef.current) {
        onComplete();
      } else {
        rootRef.current.animate(
          [
            { opacity: 1, transform: "scale(1)" },
            { opacity: 0, transform: "scale(0.985)" },
          ],
          { duration: EXIT_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
        );
        setTimeout(onComplete, EXIT_MS);
      }
    } catch {
      setError(t("profileOnboarding.saveError"));
      setSaving(false);
    }
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) handlePickFile(file);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      return;
    }
    trapTab(event, rootRef.current);
  };

  const stageStyle = {
    "--orb-core": ambientOrb.palette.core,
    "--orb-mid": ambientOrb.palette.mid,
    "--orb-rim": ambientOrb.palette.rim,
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("profileOnboarding.title")}
      tabIndex={-1}
      data-profile-onboarding=""
      style={stageStyle}
      onKeyDown={handleKeyDown}
      className={cn(
        "onboarding-stage fixed inset-0 z-50 overflow-y-auto outline-none",
        leaving && "pointer-events-none",
      )}
    >
      {/* Veiled drifting atmospheric backdrop */}
      <div aria-hidden="true" data-profile-onboarding-backdrop="" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="onboarding-ribbon onboarding-ribbon-a" />
        <div className="onboarding-ribbon onboarding-ribbon-b" />
        <div className="onboarding-ribbon onboarding-ribbon-c" />
        <div className="onboarding-fluted-veil absolute inset-0" />
        <div className="home-wallpaper-grain absolute inset-0" />
      </div>

      <div className="relative mx-auto flex min-h-full w-full max-w-[460px] flex-col items-center justify-center px-5 pb-10 pt-[max(52px,6vh)]">
        {/* Large sculptural brand lockup */}
        <div
          data-profile-onboarding-brand=""
          className="mb-8 flex select-none items-center justify-center gap-3.5"
        >
          <LanteraMark className="size-[42px]" />
          <LanteraWordmark className="h-[34px]" />
        </div>

        {/* Minimal frosted card */}
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="onboarding-card animate-pop-in w-full max-w-[384px] rounded-[28px] px-7 pb-7 pt-9"
        >
          {/* Timestamp-generated glass orb avatar with quiet icon actions */}
          <div className="flex flex-col items-center">
            <div className="relative">
              <button
                type="button"
                data-profile-avatar-stage=""
                aria-label={t("profileOnboarding.uploadAria")}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(event) => {
                  if (event.dataTransfer.types.includes("Files")) {
                    event.preventDefault();
                    setDragActive(true);
                  }
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={cn(
                  "onboarding-orb-halo group relative flex size-[112px] items-center justify-center overflow-hidden rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus",
                  dragActive && "scale-[1.03] ring-2 ring-ink ring-offset-2 ring-offset-composer",
                )}
              >
                {avatar.kind === "photo" ? (
                  <img
                    src={avatar.draft.previewUrl}
                    alt=""
                    className="size-full object-cover"
                    style={{ transform: `scale(${avatar.draft.zoom})` }}
                  />
                ) : avatar.kind === "existing" ? (
                  <img src={avatar.url} alt="" className="size-full object-cover" />
                ) : (
                  <img
                    src={avatar.orb.previewUrl}
                    alt=""
                    data-profile-orb-seed={avatar.orb.timestamp}
                    className="size-full object-cover"
                  />
                )}
              </button>

              <button
                type="button"
                data-profile-orb-reroll=""
                aria-label={t("profileOnboarding.rerollOrb")}
                title={t("profileOnboarding.rerollOrb")}
                onClick={rerollOrb}
                className="absolute -bottom-0.5 -start-1 flex size-8 items-center justify-center rounded-full bg-composer text-ink-secondary shadow-(--shadow-float) ring-[0.5px] ring-ink/[0.1] transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <RefreshCw
                  size={14}
                  aria-hidden="true"
                  className="transition-transform duration-300 motion-reduce:transition-none"
                  style={reduced ? undefined : { transform: `rotate(${spinCount * 180}deg)` }}
                />
              </button>

              <button
                type="button"
                data-profile-avatar-upload=""
                aria-label={t("profileOnboarding.uploadAria")}
                title={t("profileOnboarding.uploadAria")}
                onClick={() => fileInputRef.current?.click()}
                className="absolute -bottom-0.5 -end-1 flex size-8 items-center justify-center rounded-full bg-composer text-ink-secondary shadow-(--shadow-float) ring-[0.5px] ring-ink/[0.1] transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <Camera size={14} aria-hidden="true" />
              </button>
            </div>

            {avatar.kind === "photo" && (
              <div className="mt-4 flex w-full max-w-[200px] items-center gap-2.5">
                <input
                  id={zoomId}
                  type="range"
                  aria-label={t("profileOnboarding.zoomLabel")}
                  min="1"
                  max="2.5"
                  step="0.05"
                  value={avatar.draft.zoom}
                  onChange={(event) => setPhotoDraft({ ...avatar.draft, zoom: Number(event.target.value) })}
                  className="w-full accent-ink"
                />
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.currentTarget.value = "";
                handlePickFile(file);
              }}
            />
          </div>

          {/* Primary name input */}
          <div className="mt-7">
            <input
              ref={nameInputRef}
              dir="auto"
              type="text"
              autoComplete="name"
              maxLength={80}
              aria-label={t("profileOnboarding.nameLabel")}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              placeholder={t("profileOnboarding.namePlaceholder")}
              className="h-11 w-full rounded-2xl bg-panel/75 px-4 text-center text-[15px] font-medium leading-5 text-ink ring-[0.5px] ring-ink/[0.08] transition-[background-color,box-shadow] placeholder:font-normal placeholder:text-ink-tertiary hover:bg-panel focus:bg-composer focus:shadow-(--shadow-float) focus:outline-none focus:ring-1 focus:ring-ink/25"
            />
          </div>

          {/* Quiet optional disclosure for email & bio */}
          <div className="mt-3 flex flex-col items-center">
            <button
              type="button"
              data-profile-more-toggle=""
              aria-expanded={moreOpen}
              aria-controls={morePanelId}
              onClick={() => setMoreOpen((open) => !open)}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] leading-4 text-ink-tertiary transition-colors hover:text-ink-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <span>{t("profileOnboarding.moreOptional")}</span>
              <ChevronDown
                size={12}
                aria-hidden="true"
                className={cn("transition-transform duration-200 motion-reduce:transition-none", moreOpen && "rotate-180")}
              />
            </button>

            <div
              id={morePanelId}
              hidden={!moreOpen}
              className="mt-3 w-full space-y-2.5"
            >
              <input
                dir="ltr"
                type="email"
                autoComplete="email"
                maxLength={120}
                aria-label={t("profileOnboarding.emailLabel")}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder={t("profileOnboarding.emailPlaceholder")}
                className="h-9 w-full rounded-xl bg-panel/70 px-3.5 text-[13px] leading-[18px] text-ink ring-[0.5px] ring-ink/[0.07] transition-[background-color,box-shadow] placeholder:text-ink-tertiary hover:bg-panel focus:bg-composer focus:shadow-(--shadow-float) focus:outline-none focus:ring-1 focus:ring-ink/25"
              />
              <textarea
                dir="auto"
                rows={2}
                maxLength={24_000}
                aria-label={t("profileOnboarding.aboutLabel")}
                value={aboutMe}
                onChange={(event) => setAboutMe(event.target.value)}
                placeholder={t("profileOnboarding.aboutPlaceholder")}
                className="w-full resize-none rounded-xl bg-panel/70 px-3.5 py-2 text-[13px] leading-[18px] text-ink ring-[0.5px] ring-ink/[0.07] transition-[background-color,box-shadow] placeholder:text-ink-tertiary hover:bg-panel focus:bg-composer focus:shadow-(--shadow-float) focus:outline-none focus:ring-1 focus:ring-ink/25"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-3 text-center text-[12px] leading-4 text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            data-profile-onboarding-submit=""
            disabled={!canSubmit}
            className="ui-button ui-button-lg ui-button-pill ui-button-primary mt-6 h-11 w-full justify-center gap-1.5"
          >
            {saving ? (
              <>
                <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>{t("profileOnboarding.saving")}</span>
              </>
            ) : (
              <>
                <span>{t("profileOnboarding.submit")}</span>
                <ArrowRight size={15} className="rtl:-scale-x-100" aria-hidden="true" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

/**
 * Evaluates profile completeness at app startup (after WelcomeGate settles):
 * - If name or avatar is missing on launch, latches the onboarding gate open until completed.
 * - If already complete on launch, stays closed for this session so mid-session Settings edits never hijack the screen;
 *   leaving the profile incomplete will prompt again on the next launch.
 */
export function ProfileOnboardingGate({ viewer }: { viewer: WelcomeViewer | null }) {
  const { state } = useStore();
  const [gateState, setGateState] = useState<"pending" | "required" | "done">("pending");
  const remoteClient = window.ogb?.remoteClient?.active === true;

  const waitingForWelcome = Boolean(
    viewer &&
      state.config &&
      (state.welcomeOpen ||
        welcomeDue(state.config, {
          remoteClient,
          legacyDone: false,
          hosted: viewer.hosted,
          canSave: viewer.canSave,
          cloudHome: viewer.cloudHome,
        })),
  );

  const dueNow = profileOnboardingDue(state.config, {
    viewer,
    remoteClient,
    welcomeOpen: state.welcomeOpen,
  });

  useEffect(() => {
    if (!viewer || !state.config || waitingForWelcome) return;
    if (gateState === "pending") {
      setGateState(dueNow ? "required" : "done");
    } else if (gateState === "required" && isProfileComplete(state.config.profile)) {
      setGateState("done");
    }
  }, [viewer, state.config, waitingForWelcome, dueNow, gateState]);

  const active = gateState === "required" || (gateState === "pending" && dueNow);
  if (!active) return null;

  return <ProfileOnboarding onComplete={() => setGateState("done")} />;
}
