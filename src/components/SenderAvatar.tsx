import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Crown, Folder, MessageSquare, Settings, Sparkles, User, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { normalizeState } from "@/lib/mascot";
import { useShowThreads } from "@/lib/thread-preferences";
import { openBot, type Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { popoverClosesOnKey } from "@/hooks/use-popover-dismiss";
import { BotAvatar, InitialsAvatar } from "./Avatar";
import { botModel } from "./BotModelBadge";
import { InstanceProviderMark } from "./ProviderIcons";
import { profileInitials, profileLabel } from "./SidebarProfileMenu";

const CARD_GAP = 8;
const VIEWPORT_EDGE = 8;

export type SenderTarget =
  | {
      kind: "bot";
      bot?: Bot;
      botId?: string;
      name: string;
      color: Bot["color"];
    }
  | {
      kind: "user";
      name?: string;
      email?: string;
      avatarUrl?: string;
      aboutMe?: string;
      isSelf?: boolean;
    };

type AnchorBox = { left: number; top: number; right: number; bottom: number; width: number; height: number };

interface ActiveSenderCard {
  ownerId: string;
  target: SenderTarget;
  anchorEl: HTMLButtonElement;
  lastRect: AnchorBox;
}

let activeSenderCard: ActiveSenderCard | null = null;
let senderHostCount = 0;
const senderCardListeners = new Set<() => void>();
const senderHostListeners = new Set<() => void>();

function notifySenderCard() {
  for (const listener of senderCardListeners) listener();
}

function notifySenderHost() {
  for (const listener of senderHostListeners) listener();
}

function subscribeSenderCard(listener: () => void) {
  senderCardListeners.add(listener);
  return () => { senderCardListeners.delete(listener); };
}

function subscribeSenderHost(listener: () => void) {
  senderHostListeners.add(listener);
  return () => { senderHostListeners.delete(listener); };
}

function snapshotRect(rect: DOMRect | AnchorBox): AnchorBox {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
}

function toggleHostedSenderCard(ownerId: string, target: SenderTarget, anchorEl: HTMLButtonElement) {
  if (activeSenderCard?.ownerId === ownerId) {
    activeSenderCard = null;
  } else {
    activeSenderCard = { ownerId, target, anchorEl, lastRect: snapshotRect(anchorEl.getBoundingClientRect()) };
  }
  notifySenderCard();
}

export function closeSenderDetailsCard() {
  if (activeSenderCard === null) return;
  activeSenderCard = null;
  notifySenderCard();
}

function isAnchorInView(anchor: HTMLElement, rect: DOMRect): boolean {
  if (rect.width === 0 && rect.height === 0) return false;
  if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
    return false;
  }
  let parent = anchor.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const overflowY = getComputedStyle(parent).overflowY;
    if (/(auto|scroll|clip|hidden)/.test(overflowY)) {
      const bounds = parent.getBoundingClientRect();
      if (bounds.height > 0 && (rect.bottom <= bounds.top || rect.top >= bounds.bottom)) return false;
    }
    parent = parent.parentElement;
  }
  return true;
}

export function placeSenderCard(
  anchor: AnchorBox,
  card: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } {
  const maxLeft = Math.max(VIEWPORT_EDGE, view.width - card.width - VIEWPORT_EDGE);
  const onRightHalf = anchor.left + anchor.width / 2 > view.width / 2;
  const alignedLeft = onRightHalf ? anchor.right - card.width : anchor.left;
  const left = Math.min(maxLeft, Math.max(VIEWPORT_EDGE, alignedLeft));

  const below = anchor.bottom + CARD_GAP;
  if (below + card.height <= view.height - VIEWPORT_EDGE) {
    return { left, top: below };
  }
  const above = anchor.top - CARD_GAP - card.height;
  if (above >= VIEWPORT_EDGE) {
    return { left, top: above };
  }
  const maxTop = Math.max(VIEWPORT_EDGE, view.height - card.height - VIEWPORT_EDGE);
  return { left, top: Math.min(maxTop, Math.max(VIEWPORT_EDGE, below)) };
}

function targetDisplayName(target: SenderTarget): string {
  return target.kind === "bot" ? (target.bot?.name ?? target.name) : profileLabel(target);
}

function BotDetailsBody({
  target,
  onClose,
}: {
  target: Extract<SenderTarget, { kind: "bot" }>;
  onClose: () => void;
}) {
  const dispatch = useStoreDispatch();
  const showThreads = useShowThreads();
  const botId = target.bot?.id ?? target.botId;
  const { liveBot, instances, activeView, selectedId } = useStoreSelector(
    (s) => ({
      liveBot: botId ? s.bots.find((candidate) => candidate.id === botId) : undefined,
      instances: s.instances,
      activeView: s.activeView,
      selectedId: s.selectedId,
    }),
    sameFields,
  );
  const bot = liveBot ?? target.bot;
  const isAvailable = Boolean(liveBot && !liveBot.hidden);
  const inOwnChat = Boolean(isAvailable && liveBot && activeView === "chat" && selectedId === liveBot.id);
  const name = bot?.name ?? target.name;
  const title = bot?.title?.trim() ?? "";
  const description = bot?.description?.trim() ?? "";
  const cwd = bot?.cwd?.trim() ?? "";
  const soul = bot?.soul?.trim() ?? "";
  const modelInfo = bot ? botModel(bot, instances) : null;
  const effort = bot?.modelSelection?.effort;
  const hasMetadata = Boolean(modelInfo || cwd || soul);

  const openChat = () => {
    if (!liveBot) return;
    openBot(dispatch, liveBot, showThreads);
    onClose();
  };

  const openProfile = () => {
    if (!liveBot) return;
    dispatch({ type: "toggleSettings", open: true, botId: liveBot.id, preserveSelection: true });
    onClose();
  };

  return (
    <>
      <div className="flex items-start gap-3 pe-6">
        <div className="relative shrink-0">
          <BotAvatar
            bot={bot ?? { name, color: target.color }}
            state={normalizeState(bot?.mascotExpression) ?? "happy"}
            size={48}
            motion="none"
            motionKey={0}
            animated={false}
          />
          {bot?.chiefOfStaff && (
            <span
              title={t("chat.chiefOfStaff")}
              className="absolute -bottom-0.5 -end-0.5 flex size-[18px] items-center justify-center rounded-full bg-accent text-accent-ink ring-2 ring-menu"
            >
              <Crown size={10} aria-hidden="true" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 dir="auto" className="truncate text-[15px] font-semibold leading-5 text-ink">
              {name}
            </h3>
            {isAvailable ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 rounded-full", liveBot?.busy ? "bg-success" : "bg-ink/30")}
                />
                {t(liveBot?.busy ? "sender.status.working" : "sender.status.idle")}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-medium text-ink-tertiary">
                {t("sender.status.unavailable")}
              </span>
            )}
          </div>
          {title && (
            <div dir="auto" className="mt-0.5 line-clamp-2 text-[13px] leading-[18px] text-ink-secondary">
              {title}
            </div>
          )}
        </div>
      </div>

      {description && (
        <p dir="auto" className="mt-3 line-clamp-3 text-[13px] leading-[19px] text-ink-secondary">
          {description}
        </p>
      )}

      {hasMetadata && (
        <div className="mt-3 flex flex-col gap-2 rounded-xl bg-inset/65 px-3 py-2.5 text-[12px]">
          {modelInfo && (
            <div className="flex items-center gap-2 text-ink">
              <span className="flex size-4 shrink-0 items-center justify-center">
                <InstanceProviderMark instance={modelInfo.instance} size={13} subtle />
              </span>
              <span className="shrink-0 text-ink-tertiary">{t("sender.field.model")}</span>
              <span className="min-w-0 flex-1 truncate font-medium text-ink" title={modelInfo.label}>
                {modelInfo.label}
                {effort ? ` · ${effort}` : ""}
              </span>
            </div>
          )}
          {cwd && (
            <div className="flex items-center gap-2 text-ink-secondary" title={cwd}>
              <Folder size={13} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
              <span className="shrink-0 text-ink-tertiary">{t("sender.field.folder")}</span>
              <span dir="ltr" className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">
                {cwd}
              </span>
            </div>
          )}
          {soul && (
            <div className="flex items-start gap-2 text-ink-secondary">
              <Sparkles size={13} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-tertiary" />
              <div className="min-w-0 flex-1">
                <span className="sr-only">{t("sender.field.instructions")}: </span>
                <p dir="auto" className="line-clamp-3 leading-[18px] text-ink-secondary">
                  {soul}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {!isAvailable && !description && !hasMetadata && (
        <p className="mt-3 text-[12px] leading-[18px] text-ink-tertiary">
          {t("sender.noBotBioHint")}
        </p>
      )}

      {isAvailable && (
        <div className="mt-3.5 flex items-center gap-2">
          {!inOwnChat && (
            <button
              type="button"
              onClick={openChat}
              className="ui-button ui-button-md ui-button-primary flex-1 rounded-full"
            >
              <MessageSquare size={13} aria-hidden="true" />
              <span>{t("sender.action.chat")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={openProfile}
            className={cn(
              "ui-button ui-button-md rounded-full",
              inOwnChat ? "ui-button-primary flex-1" : "shrink-0",
            )}
          >
            <Settings size={13} aria-hidden="true" />
            <span>{t("sender.action.botSettings")}</span>
          </button>
        </div>
      )}
    </>
  );
}

function UserDetailsBody({
  target,
  onClose,
}: {
  target: Extract<SenderTarget, { kind: "user" }>;
  onClose: () => void;
}) {
  const dispatch = useStoreDispatch();
  const stored = useStoreSelector((s) => s.config?.profile);
  const profile = target.isSelf
    ? {
        name: stored?.name ?? target.name,
        email: stored?.email ?? target.email,
        avatarUrl: stored?.avatarUrl ?? target.avatarUrl,
        aboutMe: stored?.aboutMe ?? target.aboutMe,
      }
    : target;

  const displayName = profileLabel(profile);
  const email = profile.email?.trim() ?? "";
  const aboutMe = profile.aboutMe?.trim() ?? "";
  const initials = profileInitials(profile);

  const openEditor = () => {
    onClose();
    dispatch({ type: "toggleAppSettings", open: true, section: "bots" });
  };

  return (
    <>
      <div className="flex items-start gap-3 pe-6">
        <InitialsAvatar
          initials={initials}
          avatarUrl={profile.avatarUrl}
          size={48}
          fontSize={18}
          fallback={initials === "?" ? <User size={22} aria-hidden="true" /> : undefined}
          className="bg-ink/[0.08] text-ink-secondary ring-[0.5px] ring-ink/[0.08]"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 dir="auto" className="truncate text-[15px] font-semibold leading-5 text-ink">
              {displayName}
            </h3>
            <span className="inline-flex items-center rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
              {t(target.isSelf ? "sender.youBadge" : "sender.memberBadge")}
            </span>
          </div>
          {email && (
            <div dir="ltr" className="mt-0.5 truncate text-[12px] leading-[18px] text-ink-secondary">
              {email}
            </div>
          )}
        </div>
      </div>

      {aboutMe ? (
        <div className="mt-3 rounded-xl bg-inset/65 px-3 py-2.5 text-[12px] leading-[18px] text-ink-secondary">
          <p dir="auto" className="line-clamp-4 whitespace-pre-wrap">{aboutMe}</p>
        </div>
      ) : target.isSelf ? (
        <p className="mt-3 text-[12px] leading-[18px] text-ink-tertiary">
          {t("sender.noBioHint")}
        </p>
      ) : null}

      {target.isSelf && (
        <div className="mt-3.5 flex items-center">
          <button
            type="button"
            onClick={openEditor}
            className="ui-button ui-button-md ui-button-primary w-full rounded-full"
          >
            {t("sender.action.editProfile")}
          </button>
        </div>
      )}
    </>
  );
}

function SenderDetailsPopover({
  target,
  anchorEl,
  initialRect,
  cardId,
  onClose,
}: {
  target: SenderTarget;
  anchorEl: HTMLButtonElement | null;
  initialRect?: AnchorBox;
  cardId: string;
  onClose: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const lastRectRef = useRef<AnchorBox | null>(initialRect ?? null);

  const reposition = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    let box = lastRectRef.current;
    if (anchorEl && anchorEl.isConnected) {
      const liveRect = anchorEl.getBoundingClientRect();
      if (liveRect.width > 0 || liveRect.height > 0 || !box) {
        box = snapshotRect(liveRect);
        lastRectRef.current = box;
        if (activeSenderCard && activeSenderCard.ownerId === cardId) {
          activeSenderCard.lastRect = box;
        }
      }
    }
    if (!box) return;
    const spot = placeSenderCard(
      box,
      { width: card.offsetWidth, height: card.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    card.style.left = `${spot.left}px`;
    card.style.top = `${spot.top}px`;
    card.style.visibility = "visible";
  }, [anchorEl, cardId]);

  useLayoutEffect(() => {
    reposition();
    window.addEventListener("resize", reposition);
    return () => window.removeEventListener("resize", reposition);
  }, [reposition]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!popoverClosesOnKey(event)) return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
      if (anchorEl?.isConnected) anchorEl.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (cardRef.current?.contains(node)) return;
      if (anchorEl?.isConnected && anchorEl.contains(node)) return;
      closeRef.current();
    };
    const onScroll = (event: Event) => {
      const node = event.target;
      if (node instanceof Node && cardRef.current?.contains(node)) return;
      // Streaming auto-scroll fires capture scroll events; follow the anchor while visible and keep open if it remounts.
      if (!anchorEl || !anchorEl.isConnected) return;
      const rect = anchorEl.getBoundingClientRect();
      if (!isAnchorInView(anchorEl, rect)) {
        closeRef.current();
        return;
      }
      reposition();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [anchorEl, reposition]);

  const title = targetDisplayName(target);
  return createPortal(
    <div
      ref={cardRef}
      id={cardId}
      role="dialog"
      aria-label={t("sender.openDetailsAria", { name: title })}
      data-sender-details-card=""
      style={{ visibility: "hidden", left: 0, top: 0 }}
      className="popover-surface fixed z-50 w-[min(21rem,calc(100vw-1rem))] rounded-[18px] border border-hairline/40 p-4 text-ink shadow-xl outline-none"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={t("common.close")}
        className="absolute end-2.5 top-2.5 flex size-7 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
      >
        <X size={14} aria-hidden="true" />
      </button>
      {target.kind === "bot" ? (
        <BotDetailsBody target={target} onClose={onClose} />
      ) : (
        <UserDetailsBody target={target} onClose={onClose} />
      )}
    </div>,
    document.body,
  );
}

/** Root host so an opened sender card survives TurnPresence unmount or live-to-saved message replacement. */
export function SenderDetailsHost() {
  useLayoutEffect(() => {
    senderHostCount += 1;
    notifySenderHost();
    return () => {
      senderHostCount = Math.max(0, senderHostCount - 1);
      if (senderHostCount === 0) activeSenderCard = null;
      notifySenderHost();
    };
  }, []);
  const active = useSyncExternalStore(subscribeSenderCard, () => activeSenderCard, () => null);
  if (!active || typeof document === "undefined" || !document.body) return null;
  return (
    <SenderDetailsPopover
      key={active.ownerId}
      target={active.target}
      anchorEl={active.anchorEl}
      initialRect={active.lastRect}
      cardId={active.ownerId}
      onClose={closeSenderDetailsCard}
    />
  );
}

export const SenderAvatarButton = memo(function SenderAvatarButton({
  target,
  size = 28,
  readable = false,
  className,
  avatar: customAvatar,
  trailing,
}: {
  target: SenderTarget;
  size?: number;
  readable?: boolean;
  className?: string;
  avatar?: ReactNode;
  trailing?: ReactNode;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const cardId = useId();
  const hosted = useSyncExternalStore(subscribeSenderHost, () => senderHostCount > 0, () => false);
  const hostedOpen = useSyncExternalStore(subscribeSenderCard, () => activeSenderCard?.ownerId === cardId, () => false);
  const open = hosted ? hostedOpen : localOpen;
  const close = useCallback(() => {
    if (hosted) closeSenderDetailsCard();
    else setLocalOpen(false);
  }, [hosted]);
  const name = targetDisplayName(target);
  const ariaLabel = t("sender.openDetailsAria", { name });

  const avatar = customAvatar ?? (target.kind === "bot" ? (
    <BotAvatar
      bot={target.bot ?? { name: target.name, color: target.color }}
      state={normalizeState(target.bot?.mascotExpression) ?? "happy"}
      size={size}
      motion="none"
      motionKey={0}
      animated={false}
      readable={readable}
    />
  ) : (() => {
    const initials = profileInitials(target);
    return (
      <InitialsAvatar
        initials={initials}
        avatarUrl={target.avatarUrl}
        size={size}
        fallback={initials === "?" ? <User size={Math.round(size * 0.5)} aria-hidden="true" /> : undefined}
        className="bg-ink/[0.08] text-ink-secondary ring-[0.5px] ring-ink/[0.08]"
      />
    );
  })());

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        data-sender-avatar={target.kind}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        aria-label={ariaLabel}
        title={name}
        onClick={() => {
          if (hosted && anchorRef.current) toggleHostedSenderCard(cardId, target, anchorRef.current);
          else setLocalOpen((current) => !current);
        }}
        className={cn(
          trailing
            ? "inline-flex cursor-pointer items-center gap-2 rounded-full py-0.5 pe-2 ps-0.5 transition-colors hover:bg-ink/[0.05] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            : "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-[1.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none",
          className,
        )}
      >
        {avatar}
        {trailing}
      </button>
      {!hosted && open && typeof document !== "undefined" && document.body && (
        <SenderDetailsPopover
          target={target}
          anchorEl={anchorRef.current}
          cardId={cardId}
          onClose={close}
        />
      )}
    </>
  );
});
