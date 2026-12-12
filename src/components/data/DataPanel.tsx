import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, History, Loader2, Maximize2, Minimize2, Pin } from "lucide-react";
import { DATA_ROUTES } from "../../../shared/data-surface";
import { isNewChatThread } from "@/state/new-chat";
import { api, useStore, type Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useColorScheme } from "@/lib/color-scheme";
import { useCaptionChrome, useDesktopCapabilities, useWindowFullScreen } from "../DesktopCapabilities";
import { DataWorkspaceIcon } from "../PlaceIcons";
import { WindowCaptionButtons } from "../WindowCaptionButtons";
import { DataCard } from "./DataCard";
import { DataResultToolbar } from "./DataGrid";
import { cardsLatestFirst } from "./data-format";

const reason = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
// Electron collects -webkit-app-region from layout boxes and ignores z-index, so fullscreen must opt out explicitly.
const noDragStyle = { WebkitAppRegion: "no-drag" } as CSSProperties;

export function DataPanel({ bot, requestedCard }: { bot: Bot; requestedCard?: { id: string; requestId: number } }) {
  return <BotDataPanel key={`${bot.id}:${bot.threadId}`} bot={bot} requestedCard={requestedCard} />;
}

function BotDataPanel({ bot, requestedCard }: { bot: Bot; requestedCard?: { id: string; requestId: number } }) {
  const { state, dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const { dragProps } = useCaptionChrome();
  const windowFullScreen = useWindowFullScreen(capabilities.windowFullScreen);
  const macInset = capabilities.windowChrome === "mac-inset" && !windowFullScreen;
  const winInset = capabilities.windowChrome === "win-caption";
  const topChromeInset = macInset || winInset;
  const blankChat = isNewChatThread(bot.threadId);
  const sheet = state.dataSheets[bot.id];
  const theme = useColorScheme();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ cardId: string } | null>(() => !blankChat && requestedCard ? { cardId: requestedCard.id } : null);
  const [fullscreen, setFullscreen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const requested = useRef<string | null | undefined>(undefined);
  const previousConnection = useRef(state.connected);
  const requestKey = requestedCard ? JSON.stringify([requestedCard.id, requestedCard.requestId]) : null;
  useEffect(() => {
    if (!blankChat && requestedCard) setSelection({ cardId: requestedCard.id });
  }, [blankChat, requestedCard?.id, requestedCard?.requestId]);
  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const openMenu = panel.current?.querySelector("details[open]");
      if (openMenu) {
        openMenu.removeAttribute("open");
        event.preventDefault();
        return;
      }
      event.preventDefault();
      setFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fullscreen]);
  const toggleFullscreen = () => setFullscreen((current) => !current);

  useEffect(() => {
    if (blankChat) return;
    const reconnected = previousConnection.current === false && state.connected === true;
    previousConnection.current = state.connected;
    const refresh = reconnected || requested.current === undefined || (requested.current !== requestKey && requestedCard && !sheet?.cards.some((card) => card.id === requestedCard.id));
    requested.current = requestKey;
    if (!refresh) return;
    setLoadError(null);
    dispatch({ type: "loadDataSheet", botId: bot.id, onError: setLoadError });
  }, [blankChat, bot.id, sheet, dispatch, requestKey, requestedCard?.id, state.connected]);

  const allCards = useMemo(() => cardsLatestFirst(sheet?.cards ?? []), [sheet?.cards]);
  const threadCardIds = useMemo(() => {
    const ids = new Set<string>();
    for (const message of bot.messages ?? []) {
      if (message.dataResult && message.dataResult.botId === bot.id) ids.add(message.dataResult.cardId);
    }
    return ids;
  }, [bot.id, bot.messages]);
  const cards = useMemo(() => {
    if (blankChat) return [];
    return allCards.filter((candidate) => (
      candidate.threadId !== undefined
        ? candidate.threadId === bot.threadId
        : threadCardIds.has(candidate.id)
    ));
  }, [allCards, blankChat, bot.threadId, threadCardIds]);
  const selectedCard = !blankChat && selection ? allCards.find((card) => card.id === selection.cardId) ?? null : null;
  const card = blankChat ? null : selection ? selectedCard : cards[0] ?? null;
  const target = card && card.sql !== undefined && card.kind !== "text" ? card : null;
  const cardRef = useRef(card);
  cardRef.current = card;
  const unavailable = !blankChat && Boolean(sheet && selection && !selectedCard);

  const cancel = () => {
    const current = cardRef.current;
    if (!current) return;
    setActionError(null);
    api(DATA_ROUTES.cancel(bot.id), { method: "POST", body: JSON.stringify({ cardId: current.id }) }).catch((cause) => setActionError(reason(cause)));
  };

  useEffect(() => () => { dispatch({ type: "dataView", view: null }); }, [bot.id, bot.threadId, dispatch]);
  useEffect(() => {
    setActionError(null);
    dispatch({ type: "dataView", view: target ? { botId: bot.id, threadId: bot.threadId, cardId: target.id } : null });
  }, [bot.id, bot.threadId, target?.id, dispatch]);

  const select = (next: typeof selection) => {
    setSelection(next);
  };
  const empty = blankChat || Boolean(sheet && cards.length === 0 && !selection);
  const control = "inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-ink/[0.06] active:bg-ink/[0.08] hover:text-ink";
  const menuItem = "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink";
  const controls = <>
        <details className="relative" name="data-toolbar-menu" data-testid="data-history">
          <summary role="button" className={`${control} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-label={t("data.history")} title={t("data.history")}>
            <History size={14} aria-hidden="true" /><span className="hidden @min-[520px]/data:inline">{t("data.history")}</span><ChevronDown size={11} className="opacity-65" aria-hidden="true" />
          </summary>
          <div className="menu-surface absolute right-0 top-full z-30 mt-1.5 flex max-h-[min(20rem,calc(100cqh-5rem))] w-72 max-w-[70vw] flex-col overflow-y-auto rounded-xl p-1.5" role="menu" aria-label={t("data.history")}>
            <button type="button" role="menuitemradio" aria-checked={selection === null} className={`${menuItem} ${selection === null ? "bg-ink/[0.05] font-medium text-ink" : ""}`} onClick={(event) => { select(null); event.currentTarget.closest("details")?.removeAttribute("open"); }}>{t("data.latest")}</button>
            {cards.map((candidate) => {
              const selected = selection !== null && card?.id === candidate.id;
              return (
                <button key={candidate.id} type="button" role="menuitemradio" aria-checked={selected} className={`${menuItem} ${selected ? "bg-ink/[0.05] font-medium text-ink" : ""}`}
                  onClick={(event) => { select({ cardId: candidate.id }); event.currentTarget.closest("details")?.removeAttribute("open"); }}>
                  <span className="min-w-0 flex-1 truncate">{candidate.title}</span>
                  {candidate.pinned && <Pin size={12} aria-label={t("data.card.pin")} />}
                  {candidate.status === "running" && <Loader2 size={12} className="animate-spin" aria-label={t("data.card.running")} />}
                </button>
              );
            })}
          </div>
        </details>
        <button type="button" style={fullscreen ? noDragStyle : undefined} className={fullscreen ? control : "inline-flex size-7 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-ink/[0.06] active:bg-ink/[0.08] hover:text-ink"} aria-label={t(fullscreen ? "desktopViewer.exitFullscreen" : "desktopViewer.fullscreen")} title={t(fullscreen ? "desktopViewer.exitFullscreen" : "desktopViewer.fullscreen")} onClick={toggleFullscreen}>
          {fullscreen ? <><Minimize2 size={14} aria-hidden="true" /><span className="hidden @min-[520px]/data:inline">{t("desktopViewer.exitFullscreen")}</span></> : <Maximize2 size={14} aria-hidden="true" />}
        </button>
  </>;

  return (
    <div ref={panel} data-fullscreen={fullscreen ? "true" : undefined} style={fullscreen ? noDragStyle : undefined} className={cn("@container/data flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden text-ink", fullscreen ? cn("fixed inset-0 z-[65] bg-panel", !topChromeInset && "pt-3") : "bg-transparent")} data-testid="data-panel">
      {fullscreen && topChromeInset && (
        <div {...dragProps} className="relative h-[38px] shrink-0">
          <WindowCaptionButtons visible={winInset} tall />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden [container-type:size]" data-testid="data-result">
        {!card && !empty && sheet && <DataResultToolbar controls={controls} />}
        {!blankChat && !sheet && !loadError && (
          <p className="flex items-center justify-center gap-2 py-10 text-[13px] text-ink-secondary" role="status">
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("data.loading")}
          </p>
        )}
        {loadError && <p role="alert" className="mx-4 mt-1 mb-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">{t("data.loadFailed", { reason: loadError })}</p>}
        {actionError && <p role="alert" className="mx-4 mt-1 mb-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger" data-testid="data-panel-error">{actionError}</p>}
        {unavailable && <p role="status" className="px-4 py-8 text-center text-[13px] text-ink-secondary">{t("data.resultUnavailable")}</p>}
        {empty && (
          <div className="flex flex-1 flex-col px-4 pt-1 pb-3" data-testid="data-empty">
            <div
              data-screen-empty="true"
              className="computer-screen-frame flex flex-1 flex-col items-center justify-center gap-2.5 rounded-xl px-6 py-10 text-center"
            >
              <DataWorkspaceIcon size={24} className="text-ink/75" />
              <p className="max-w-[244px] text-[12px] leading-[18px] text-ink-secondary">{t("data.empty")}</p>
            </div>
          </div>
        )}
        {card && <DataCard key={card.id} bot={bot} card={card} theme={theme} controls={controls} onCancel={cancel} />}
      </div>
    </div>
  );
}
