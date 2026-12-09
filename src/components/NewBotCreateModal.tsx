import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { ImagePlus, Loader2, Shuffle, Trash2, X } from "lucide-react";

import {
  AVATAR_FOCUS_CENTER,
  AVATAR_ZOOM_MAX,
  AVATAR_ZOOM_MIN,
  clampAvatarFocus,
  clampAvatarZoom,
  type BotAvatarCrop,
} from "../../shared/bot-avatar";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";
import { tuanziBodyId, type TuanziVariantKey } from "../../shared/tuanzi-bodies";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";
import {
  createNewBotFromProfile,
  setNewBotCreator,
  type BotDefaultsAnswer,
  type NewBotCreateRequest,
} from "@/lib/new-bot";
import { imeComposing } from "@/lib/send-key";
import { utf8Bytes } from "@/lib/soul";
import type { LocaleKey } from "@/locales";
import type { Bot } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { Layer } from "./Layer";
import {
  colorForTuanziVariant,
  pickFreshTuanzi,
  pickRandomBotName,
  roleStarters,
  type RoleStarterId,
} from "./new-bot-presets";
import { TuanziMascot } from "./tuanzi";
import { MASCOT_KEYS, mascotStyle } from "./tuanzi/mascots";

const ACCEPTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
const PHOTO_CROPS = ["circle", "rounded", "square"] as const;
const PHOTO_CROP_KEYS: Record<(typeof PHOTO_CROPS)[number], LocaleKey> = {
  circle: "botPanel.avatar.circle",
  rounded: "botPanel.avatar.rounded",
  square: "botPanel.avatar.square",
};
const PORTRAIT_SIZE = 82;

const fieldInputCls =
  "w-full rounded-xl bg-ink/[0.04] px-3.5 text-[14px] text-ink outline-none ring-1 ring-inset ring-transparent transition-[background-color,box-shadow] duration-[120ms] focus:bg-composer focus:ring-ink/20 disabled:opacity-50 motion-reduce:transition-none";

type PendingCreate = {
  request: NewBotCreateRequest;
  resolve: () => void;
};

/** Global host mounted once in App: opens the creation modal whenever `dispatch({ type: "newBot" })` fires. */
export function NewBotCreateHost() {
  const [pending, setPending] = useState<PendingCreate | null>(null);

  useEffect(() => {
    setNewBotCreator(
      (request) =>
        new Promise<void>((resolve) => {
          setPending({ request, resolve });
        }),
    );
    return () => setNewBotCreator(null);
  }, []);

  if (!pending) return null;

  const finish = () => {
    const done = pending.resolve;
    setPending(null);
    done();
  };

  return <NewBotCreateModal request={pending.request} onClose={finish} />;
}

export function NewBotCreateModal({
  request,
  onClose,
}: {
  request: NewBotCreateRequest;
  onClose: () => void;
}) {
  const initialLook = useMemo(
    () => pickFreshTuanzi(request.bots.map((bot) => bot.mascotBody)),
    [request],
  );
  const existingNames = useMemo(
    () => request.bots.map((bot) => bot.name),
    [request],
  );
  const starters = useMemo(() => roleStarters(), []);

  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [soul, setSoul] = useState("");
  const [soulCustom, setSoulCustom] = useState(false);
  const [activePreset, setActivePreset] = useState<RoleStarterId | null>(null);

  const [avatarTab, setAvatarTab] = useState<"mascot" | "upload">("mascot");
  const [variant, setVariant] = useState<TuanziVariantKey>(initialLook.variant);

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [photoCrop, setPhotoCrop] = useState<Exclude<BotAvatarCrop, "mascot">>("circle");
  const [avatarZoom, setAvatarZoom] = useState(AVATAR_ZOOM_MIN);
  const [avatarFocusX, setAvatarFocusX] = useState(AVATAR_FOCUS_CENTER);
  const [avatarFocusY, setAvatarFocusY] = useState(AVATAR_FOCUS_CENTER);
  const [uploadError, setUploadError] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const defaultsRef = useRef<BotDefaultsAnswer | undefined>(undefined);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const avatarGridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; focusX: number; focusY: number; pointer: number } | null>(null);
  const savingRef = useRef(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && window.ogb?.remoteClient?.active) return;
    let cancelled = false;
    void request.request<BotDefaultsAnswer>("/api/bot-defaults")
      .then((answer) => {
        if (!cancelled) defaultsRef.current = answer;
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [request]);

  useEffect(() => () => {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
  }, [avatarPreviewUrl]);

  const safeClose = () => {
    if (savingRef.current) return;
    onClose();
  };

  useModalDialog(dialogRef, safeClose);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (avatarTab !== "mascot") return;
    const selectedTile = avatarGridRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    selectedTile?.scrollIntoView?.({ block: "nearest" });
  }, [avatarTab]);

  const usesPhoto = avatarTab === "upload" && Boolean(avatarFile && avatarPreviewUrl);
  const activeColor = colorForTuanziVariant(variant);
  const activeBodyId = tuanziBodyId(variant);
  const soulBytes = utf8Bytes(soul);
  const soulOverLimit = soulBytes > BOT_PROFILE_LIMITS.soul;
  const canSubmit = Boolean(name.trim() && title.trim() && soul.trim()) && !saving && !soulOverLimit;

  const previewBot: Bot = {
    id: "new-bot-preview",
    threadId: "new-bot-preview",
    name: name.trim() || t("newBot.setup.unnamed"),
    title: title.trim(),
    description: "",
    soul,
    color: activeColor,
    mascotBody: activeBodyId,
    avatarUrl: usesPhoto ? avatarPreviewUrl : null,
    avatarCrop: usesPhoto ? photoCrop : "mascot",
    avatarZoom,
    avatarFocusX,
    avatarFocusY,
    notifications: true,
    unread: false,
    messages: [],
    modelSelection: { instanceId: "", model: "" },
  };

  const shuffleName = () => {
    const picked = pickRandomBotName(existingNames, name);
    setName(picked);
    setError("");
    nameInputRef.current?.focus();
  };

  const handlePhotoFile = (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      setUploadError(t("newBot.avatar.invalidType"));
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setUploadError(t("newBot.avatar.tooLarge"));
      return;
    }
    setUploadError("");
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    setAvatarFile(file);
    setAvatarPreviewUrl(URL.createObjectURL(file));
    setAvatarZoom(AVATAR_ZOOM_MIN);
    setAvatarFocusX(AVATAR_FOCUS_CENTER);
    setAvatarFocusY(AVATAR_FOCUS_CENTER);
    setAvatarTab("upload");
  };

  const removePhoto = () => {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    setAvatarFile(null);
    setAvatarPreviewUrl(null);
    setUploadError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const onDropFile = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (saving) return;
    handlePhotoFile(event.dataTransfer.files?.[0]);
  };

  const onPortraitPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!usesPhoto || saving || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, focusX: avatarFocusX, focusY: avatarFocusY, pointer: event.pointerId };
  };

  const onPortraitPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || event.pointerId !== start.pointer) return;
    setAvatarFocusX(clampAvatarFocus(start.focusX - (event.clientX - start.x) / PORTRAIT_SIZE / avatarZoom));
    setAvatarFocusY(clampAvatarFocus(start.focusY - (event.clientY - start.y) / PORTRAIT_SIZE / avatarZoom));
  };

  const endPortraitDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointer === event.pointerId) dragRef.current = null;
  };

  const togglePreset = (starterId: RoleStarterId) => {
    if (activePreset === starterId) {
      setActivePreset(null);
      setTitle("");
      if (!soulCustom) setSoul("");
      return;
    }
    const picked = starters.find((item) => item.id === starterId);
    if (!picked) return;
    setActivePreset(starterId);
    setTitle(picked.title);
    if (!soulCustom) setSoul(picked.soul);
  };

  const submit = async () => {
    if (!canSubmit || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      await createNewBotFromProfile(
        {
          name,
          title,
          soul,
          color: activeColor,
          mascotBody: activeBodyId,
          avatarFile: usesPhoto ? avatarFile : null,
          avatarCrop: usesPhoto ? photoCrop : "mascot",
          avatarZoom: usesPhoto ? avatarZoom : undefined,
          avatarFocusX: usesPhoto ? avatarFocusX : undefined,
          avatarFocusY: usesPhoto ? avatarFocusY : undefined,
          rolePreset: activePreset ?? undefined,
        },
        {
          action: request.action,
          dispatch: request.dispatch,
          showThreads: request.showThreads,
          request: request.request,
          defaults: defaultsRef.current,
        },
      );
      savingRef.current = false;
      if (aliveRef.current) onClose();
    } catch (cause) {
      savingRef.current = false;
      if (aliveRef.current) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setError(t("newBot.failed", { error: message }));
        setSaving(false);
      }
    }
  };

  const onDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (imeComposing(event.nativeEvent)) {
      event.stopPropagation();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void submit();
    }
  };

  return createPortal(
    <Layer modal>
      <div
        data-new-bot-create-backdrop=""
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/28 p-4 backdrop-blur-[5px] sm:p-6 [:root[data-skin=midnight]_&]:bg-black/62"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) safeClose();
        }}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-bot-create-title"
          aria-busy={saving || undefined}
          data-new-bot-create-modal=""
          data-look="dialog"
          tabIndex={-1}
          onKeyDown={onDialogKeyDown}
          className="ui-modal animate-pop-in motion-reduce:animate-none flex max-h-[min(92dvh,680px)] w-full max-w-[708px] flex-col overflow-hidden bg-composer text-ink outline-none"
        >
          <div className="flex shrink-0 items-center justify-between gap-3 px-6 pb-3 pt-5">
            <h2
              id="new-bot-create-title"
              className="text-[17px] font-semibold leading-6 tracking-[-0.01em] text-ink"
            >
              {t("newBot.setup.title")}
            </h2>
            <button
              type="button"
              disabled={saving}
              onClick={safeClose}
              aria-label={t("common.close")}
              className="ui-icon-button flex size-8 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-40 motion-reduce:transition-none"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4">
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-[248px_minmax(0,1fr)]">
                <section
                  aria-label={t("botIdentity.avatar")}
                  className="flex flex-col rounded-[16px] bg-panel p-4"
                >
                  <div className="flex flex-col items-center pb-3.5 pt-1.5 text-center">
                    <div
                      onPointerDown={onPortraitPointerDown}
                      onPointerMove={onPortraitPointerMove}
                      onPointerUp={endPortraitDrag}
                      onPointerCancel={endPortraitDrag}
                      className={cn(
                        "flex items-center justify-center",
                        usesPhoto && "cursor-grab touch-none active:cursor-grabbing",
                      )}
                    >
                      <BotAvatar
                        bot={previewBot}
                        size={PORTRAIT_SIZE}
                        animated={!usesPhoto}
                        label={previewBot.name}
                      />
                    </div>
                    <div
                      dir="auto"
                      data-new-bot-preview-name=""
                      className={cn(
                        "mt-2.5 max-w-full truncate text-[15px] leading-5 tracking-[-0.01em]",
                        name.trim() ? "font-semibold text-ink" : "font-normal text-ink-tertiary",
                      )}
                    >
                      {name.trim() || t("newBot.setup.unnamed")}
                    </div>
                    <div
                      dir="auto"
                      data-new-bot-preview-role=""
                      className="mt-0.5 min-h-[16px] max-w-full truncate text-[12px] leading-4 text-ink-secondary"
                    >
                      {title.trim()}
                    </div>
                  </div>

                  <div
                    role="tablist"
                    aria-label={t("botIdentity.avatar")}
                    className="grid shrink-0 grid-cols-2 rounded-full bg-ink/[0.05] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={avatarTab === "mascot"}
                      data-new-bot-avatar-tab="mascot"
                      disabled={saving}
                      onClick={() => setAvatarTab("mascot")}
                      className={cn(
                        "rounded-full py-1 text-[12px] transition-colors motion-reduce:transition-none",
                        avatarTab === "mascot"
                          ? "bg-composer font-medium text-ink shadow-(--shadow-float)"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      {t("newBot.setup.avatarTabMascot")}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={avatarTab === "upload"}
                      data-new-bot-avatar-tab="upload"
                      disabled={saving}
                      onClick={() => setAvatarTab("upload")}
                      className={cn(
                        "rounded-full py-1 text-[12px] transition-colors motion-reduce:transition-none",
                        avatarTab === "upload"
                          ? "bg-composer font-medium text-ink shadow-(--shadow-float)"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      {t("newBot.setup.avatarTabUpload")}
                    </button>
                  </div>

                  {avatarTab === "mascot" ? (
                    <div
                      ref={avatarGridRef}
                      role="group"
                      aria-label={t("newBot.setup.avatarFacesAria")}
                      data-new-bot-tuanzi-grid=""
                      className="mt-3 grid max-h-[228px] grid-cols-4 gap-1 overflow-y-auto pe-1"
                    >
                      {MASCOT_KEYS.map((key) => {
                        const meta = mascotStyle(key);
                        const selected = variant === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            disabled={saving}
                            aria-pressed={selected}
                            aria-label={meta.name}
                            title={meta.name}
                            data-new-bot-tuanzi={key}
                            onClick={() => setVariant(key)}
                            className={cn(
                              "flex h-11 items-center justify-center rounded-xl transition-[transform,background-color,box-shadow] duration-[120ms] motion-reduce:transition-none",
                              selected
                                ? "bg-composer shadow-(--shadow-float) ring-[1.5px] ring-inset ring-ink"
                                : "hover:scale-105 hover:bg-ink/[0.05]",
                            )}
                          >
                            <TuanziMascot variant={key} size={30} animated={false} trackPointer={false} />
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-1 flex-col">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        className="sr-only"
                        tabIndex={-1}
                        onChange={(event) => {
                          handlePhotoFile(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />

                      {!usesPhoto ? (
                        <button
                          type="button"
                          disabled={saving}
                          data-new-bot-upload-drop=""
                          onClick={() => fileInputRef.current?.click()}
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={onDropFile}
                          className="flex min-h-[228px] flex-1 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-ink/15 bg-composer/60 px-3 py-5 text-center transition-colors hover:border-ink/30 hover:bg-composer disabled:opacity-50 motion-reduce:transition-none"
                        >
                          <ImagePlus size={18} className="text-ink-secondary" aria-hidden="true" />
                          <span className="text-[13px] font-medium text-ink">{t("newBot.setup.uploadDrop")}</span>
                          <span className="text-[11.5px] text-ink-tertiary">{t("newBot.setup.uploadTypes")}</span>
                        </button>
                      ) : (
                        <div className="flex min-h-[228px] flex-1 flex-col justify-between gap-3">
                          <div className="space-y-3">
                            <div>
                              <span className="mb-1.5 block text-[11.5px] font-medium text-ink-secondary">
                                {t("botPanel.avatar.shape")}
                              </span>
                              <div className="grid grid-cols-3 rounded-lg bg-ink/[0.05] p-0.5">
                                {PHOTO_CROPS.map((shape) => (
                                  <button
                                    key={shape}
                                    type="button"
                                    disabled={saving}
                                    aria-pressed={photoCrop === shape}
                                    onClick={() => setPhotoCrop(shape)}
                                    className={cn(
                                      "rounded-md py-1 text-[11.5px] transition-colors motion-reduce:transition-none",
                                      photoCrop === shape
                                        ? "bg-composer font-medium text-ink shadow-(--shadow-float)"
                                        : "text-ink-secondary hover:text-ink",
                                    )}
                                  >
                                    {t(PHOTO_CROP_KEYS[shape])}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div>
                              <div className="mb-1 flex items-center justify-between text-[11.5px] text-ink-secondary">
                                <span>{t("settings.profile.avatar.zoom")}</span>
                                <span className="tabular-nums text-ink-tertiary">{Math.round(avatarZoom * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min={AVATAR_ZOOM_MIN}
                                max={AVATAR_ZOOM_MAX}
                                step={0.01}
                                value={avatarZoom}
                                disabled={saving}
                                aria-label={t("botIdentity.framing.zoom")}
                                onChange={(event) => setAvatarZoom(clampAvatarZoom(Number(event.target.value)))}
                                className="w-full accent-ink"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => fileInputRef.current?.click()}
                              className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-composer text-[12px] font-medium text-ink shadow-(--shadow-float) transition-colors hover:bg-raised-hover disabled:opacity-50 motion-reduce:transition-none"
                            >
                              <ImagePlus size={13} aria-hidden="true" />
                              {t("newBot.setup.replacePhoto")}
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={removePhoto}
                              aria-label={t("newBot.setup.removePhoto")}
                              title={t("newBot.setup.removePhoto")}
                              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-50 motion-reduce:transition-none"
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}

                      {uploadError && (
                        <p role="alert" className="mt-2 text-[12px] text-danger">
                          {uploadError}
                        </p>
                      )}
                    </div>
                  )}
                </section>

                <div className="flex min-w-0 flex-col gap-4">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label htmlFor="new-bot-name-input" className="text-[12.5px] font-medium text-ink-secondary">
                        {t("newBot.setup.nameLabel")}
                        <span aria-hidden="true" className="ms-0.5 text-ink-tertiary">*</span>
                      </label>
                      <button
                        type="button"
                        disabled={saving}
                        data-new-bot-shuffle-name=""
                        onClick={shuffleName}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-ink-tertiary transition-colors hover:bg-ink/[0.05] hover:text-ink disabled:opacity-45 motion-reduce:transition-none"
                      >
                        <Shuffle size={12} aria-hidden="true" />
                        {t("newBot.setup.shuffleName")}
                      </button>
                    </div>
                    <input
                      ref={nameInputRef}
                      id="new-bot-name-input"
                      dir="auto"
                      required
                      value={name}
                      disabled={saving}
                      maxLength={BOT_PROFILE_LIMITS.name}
                      onChange={(event) => {
                        setName(event.target.value);
                        if (error) setError("");
                      }}
                      className={cn(fieldInputCls, "h-10")}
                    />
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label htmlFor="new-bot-role-input" className="text-[12.5px] font-medium text-ink-secondary">
                        {t("newBot.setup.roleLabel")}
                        <span aria-hidden="true" className="ms-0.5 text-ink-tertiary">*</span>
                      </label>
                    </div>
                    <input
                      id="new-bot-role-input"
                      dir="auto"
                      required
                      value={title}
                      disabled={saving}
                      maxLength={BOT_PROFILE_LIMITS.title}
                      onChange={(event) => {
                        setTitle(event.target.value);
                        setActivePreset(null);
                      }}
                      className={cn(fieldInputCls, "h-10")}
                    />
                    <div
                      role="group"
                      aria-label={t("newBot.setup.presetsAria")}
                      className="mt-2 flex flex-wrap gap-1.5"
                    >
                      {starters.map((starter) => {
                        const selected = activePreset === starter.id;
                        return (
                          <button
                            key={starter.id}
                            type="button"
                            disabled={saving}
                            aria-pressed={selected}
                            data-new-bot-preset={starter.id}
                            onClick={() => togglePreset(starter.id)}
                            className={cn(
                              "rounded-full px-2.5 py-1 text-[12px] leading-4 transition-colors duration-[120ms] disabled:opacity-45 motion-reduce:transition-none",
                              selected
                                ? "bg-ink font-medium text-app"
                                : "bg-ink/[0.045] text-ink-secondary hover:bg-ink/[0.08] hover:text-ink",
                            )}
                          >
                            {starter.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex min-h-0 flex-1 flex-col">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label htmlFor="new-bot-soul-input" className="text-[12.5px] font-medium text-ink-secondary">
                        {t("newBot.setup.instructionsLabel")}
                        <span aria-hidden="true" className="ms-0.5 text-ink-tertiary">*</span>
                      </label>
                      {soulOverLimit && (
                        <span className="tabular-nums text-[11.5px] font-medium text-danger">
                          {t("botIdentity.soul.bytesOver", {
                            bytes: soulBytes.toLocaleString(intlLocale()),
                            limit: BOT_PROFILE_LIMITS.soul.toLocaleString(intlLocale()),
                          })}
                        </span>
                      )}
                    </div>
                    <textarea
                      id="new-bot-soul-input"
                      dir="auto"
                      required
                      value={soul}
                      disabled={saving}
                      aria-invalid={soulOverLimit || undefined}
                      onChange={(event) => {
                        const nextSoul = event.target.value;
                        setSoul(nextSoul);
                        setSoulCustom(nextSoul.trim().length > 0);
                      }}
                      className={cn(
                        fieldInputCls,
                        "min-h-[144px] flex-1 resize-none py-2.5 text-[13.5px] leading-relaxed",
                        soulOverLimit && "ring-danger/60 focus:ring-danger",
                      )}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-6 pb-5 pt-2">
              <div className="min-w-0 flex-1">
                {error ? (
                  <p role="alert" className="truncate text-[12.5px] text-danger" title={error}>
                    {error}
                  </p>
                ) : request.action.section ? (
                  <span className="text-[12px] text-ink-tertiary">
                    {t("newBot.setup.departmentHint", { section: request.action.section })}
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={safeClose}
                  className="h-9 rounded-full px-4 text-[13px] text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-45 motion-reduce:transition-none"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  data-new-bot-submit=""
                  disabled={!canSubmit}
                  className="ui-button ui-button-primary inline-flex h-9 items-center gap-1.5 rounded-full px-5 text-[13px] font-medium"
                >
                  {saving && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                  {t(saving ? "newBot.setup.creating" : "newBot.setup.submit")}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </Layer>,
    document.body,
  );
}
