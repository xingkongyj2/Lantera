import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Menu } from "lucide-react";
import { openBot, StoreProvider, useStore } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { nextShortcutBot, shortcutBots, shownBotIds } from "@/lib/sidebar-shortcut-order";
import { useShowThreads } from "@/lib/thread-preferences";
import { useWelcomeViewer } from "@/lib/welcome-viewer";
import { NewBotNameHost } from "@/components/NewBotName";
import { noEnginesDue, spotlightsQuiet, welcomeDue, type WelcomeViewer } from "@/lib/onboarding";
import { profileOnboardingDue } from "@/lib/profile-onboarding";
import { ThreadRefsProvider } from "@/components/ThreadRefs";
import { parseComputerHelp } from "@/lib/computer-control";
import { viewerClosedRelease } from "@/components/computer-takeover";
import { Sidebar } from "@/components/Sidebar";
import { ChatView } from "@/components/ChatView";
import { HandoffExchangeHost } from "@/components/HandoffExchange";
import { useRoomFeed } from "@/components/room-feed/use-room-feed";
import { useFeedThreadFull } from "@/components/room-feed/feed-fit";
import { PHONE_LAYOUT, SIDEBAR_AND_BOT_PANEL_FIT, SIDEBAR_AND_PANEL_FIT, SIDEBAR_INLINE, TWO_SIDE_PANELS_FIT, useMediaQuery } from "@/lib/use-media-query";
import { anySidePanel, botPanelFloats, panelsMovingSidebar, type OpenSidePanels } from "@/lib/sidebar-fold";
import {
  ActivityPanel, AppPreviewPanel, BotSettingsDialog, ComputerPanel, EmptyChatShell, FilePreviewPanel, FirstConversationTour, ForkPanel,
  GroupView, GuidedTour, InboxPanel, InspectorPanel, KeyboardShortcutsModal, LanteraWelcome, McpServersModal, NoEngines, NotificationRail,
  NotificationsPanel, preloadScreens, ProfileOnboardingGate, PublishedAppsPage, RemoteAgentSettingsPanel, RemoteDesktopPanel, RoomFeedView,
  RoomPanel, SettingsModal, SkillBurgersPage, TeamMapPage, TriggersPage, WebPanelPage, WelcomeGate,
} from "@/components/lazy-screens";
import { useAdvancedMode } from "@/lib/interface-mode";
import { closeRoomPanel, useRoomPanelShown } from "@/lib/room-panel";
import { closeAppPreview, useAppPreview } from "@/lib/app-preview";
import { closeFilePreview, useFilePreview } from "@/lib/file-preview";
import { WorkspaceBackupRecovery } from "@/components/WorkspaceBackupRecovery";
import { AutoUpdateBanner } from "@/components/AutoUpdateBanner";
import { UpdateTransitionOverlay } from "@/components/UpdateTransitionOverlay";
import { useNotificationFeed } from "@/lib/notification-preferences";
import { CliLoginCard } from "@/components/CliLoginCard";
import { LiveConnectionStrip } from "@/components/LiveConnectionStrip";
import { SenderDetailsHost } from "@/components/SenderAvatar";
import { newChatBot } from "@/state/new-chat";
import { closeInbox, inboxVersion, useInboxLoader, useInboxPanel, useInboxReady, useInboxSupport } from "@/state/inbox";
import { PlacesRail } from "@/components/PlacesRail";
import { PlaceTint } from "@/components/PlaceTint";
import { NewLocalFromMenu } from "@/components/PlaceAddSheet";
import { DesktopCapabilitiesProvider, useCaptionChrome, useDesktopCapabilities, WindowDragStrip, windowFramed } from "@/components/DesktopCapabilities";
import { WindowCaptionButtons } from "@/components/WindowCaptionButtons";
import { WindowFrameBar } from "@/components/WindowFrameBar";
import { AppTopBar } from "@/components/AppTopBar";
import { navigateBack, navigateForward, useNavigationHistoryTracker } from "@/lib/navigation-history";
import { cn } from "@/lib/cn";
import { PublishTemplateHost } from "@/components/publish-template";
import { CommandPalette } from "@/components/CommandPalette";
import { openCreateHub } from "@/components/CreateHubModal";
import { t } from "@/lib/i18n";
import { brandStatus, productName } from "@/lib/brand";
import { useActiveLocale } from "@/lib/use-active-locale";
import { botCycleStep, isMacPlatform, shouldOpenKeyboardShortcuts } from "@/lib/keyboard-shortcuts";
import { useThreadCycleKeys } from "@/components/thread-cycle";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { botUnreadCount, showBrowserUnread } from "@/lib/bot-unread";
import { phonePairingSettingsAction, takePhonePairingRequest } from "@/lib/phone-pairing";
import { useConnectLink } from "@/lib/use-connect-link";
import { isSettingsPage } from "@/components/settings/settings-index";
import { useBotListDrawer } from "@/hooks/use-bot-list-drawer";
import { usePhoneBack } from "@/hooks/use-phone-back";
import { useRememberedSidePanel } from "@/hooks/use-remembered-side-panel";
import { closeSidePanels } from "@/lib/page-open";
import { phoneBackStep, phoneBackSteps } from "@/lib/phone-back";
import { useDesktopNotificationOpens, useExternalChatLinks } from "@/hooks/use-external-chat-links";
import { useReadShownChatOnFocus } from "@/hooks/use-read-shown-chat";
import { usePresence } from "@/hooks/use-presence";
import { useFeature } from "@/lib/use-feature";
import { ChatNotice } from "@/components/ChatErrorBanner";
import { TuanziLoader } from "@/components/tuanzi";
import { loadingLine } from "@/lib/app-loading";
import { useAiSwitchKeeper } from "@/lib/ai-switch";
import { DEFAULT_BOT_NAME, myDefaultBot, useChiefStepOpen, useViewerEmail } from "@/lib/default-bot";
import { useSessionEnded } from "@/lib/session-ended";
import { PairPage } from "./pair/PairPage";
import { serverFetch } from "@/lib/relay-server";
import { replaceUrl } from "@/lib/replace-url";

function Shell() {
  const { state, dispatch } = useStore();
  useInboxLoader(state.hydrated ? (inboxVersion(state.bots) ?? "") : null);
  const inboxReady = useInboxReady();
  const inboxSupport = useInboxSupport();
  const inboxPanel = useInboxPanel();
  const inboxShown = inboxPanel.open && inboxReady;
  useAiSwitchKeeper({ bots: state.bots, dispatch });
  const showThreads = useShowThreads();
  const { capabilities } = useDesktopCapabilities();
  const captionChrome = useCaptionChrome();
  const unreadCount =
    state.bots.filter((bot) => !bot.hidden).reduce((sum, bot) => sum + botUnreadCount(bot), 0) +
    state.groups.filter((group) => group.unread).length;
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const twoSidePanelsFit = useMediaQuery(TWO_SIDE_PANELS_FIT, true);
  const sidebarAndPanelFit = useMediaQuery(SIDEBAR_AND_PANEL_FIT, true);
  const sidebarAndBotPanelFit = useMediaQuery(SIDEBAR_AND_BOT_PANEL_FIT, true);
  const sidebarInline = useMediaQuery(SIDEBAR_INLINE, false);
  useEffect(() => {
    if (!sidebarInline && state.forkPanel) dispatch({ type: "closeForkPanel" });
  }, [sidebarInline, state.forkPanel, dispatch]);
  useRememberedSidePanel(state, dispatch, { enabled: sidebarInline, inspector: !remoteClient });
  useEffect(() => {
    if (!window.ogb?.environments) return;
    const open = (computerId?: string | null) => {
      if (computerId) {
        const target = new URL(window.location.href);
        target.searchParams.set("share-computer", computerId);
        replaceUrl(`${target.pathname}${target.search}${target.hash}`);
      }
      dispatch({ type: "toggleAppSettings", open: true, section: "desktopWorkspaces" });
    };
    const url = new URL(window.location.href);
    const requestedSettings = url.searchParams.get("desktop-settings");
    if (requestedSettings === "workspaces") {
      url.searchParams.delete("desktop-settings");
      replaceUrl(`${url.pathname}${url.search}${url.hash}`);
      open();
    }
    return window.ogb.environments.onOpenSettings?.(open);
  }, [dispatch]);
  useEffect(() => {
    const rest = takePhonePairingRequest(window.location.href);
    if (rest === null) return;
    replaceUrl(rest);
    dispatch(phonePairingSettingsAction());
  }, [dispatch]);
  const advanced = useAdvancedMode();
  const chiefStep = useChiefStepOpen();
  const viewerEmail = useViewerEmail();
  const homeLandedRef = useRef(false);
  const legacyChiefRenamedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!state.hydrated || remoteClient) return;
    if (state.bots.some((candidate) => candidate.name.trim() === DEFAULT_BOT_NAME)) return;
    const legacy =
      myDefaultBot(state.bots, viewerEmail) ??
      state.bots.find((candidate) => !candidate.hidden && candidate.chiefOfStaff);
    if (!legacy || legacy.name !== "MausBot" || legacyChiefRenamedRef.current.has(legacy.id)) return;
    legacyChiefRenamedRef.current.add(legacy.id);
    dispatch({
      type: "updateBot",
      botId: legacy.id,
      patch: {
        name: DEFAULT_BOT_NAME,
        ...(legacy.sidebarHidden ? { sidebarHidden: true } : {}),
      },
    });
  }, [state.hydrated, state.bots, remoteClient, viewerEmail, dispatch]);
  useEffect(() => {
    if (homeLandedRef.current || !state.hydrated) return;
    homeLandedRef.current = true;
    if (advanced || remoteClient || chiefStep || state.activeView !== "chat" || state.newChat) return;
    const manager =
      myDefaultBot(state.bots, viewerEmail) ??
      state.bots.find((candidate) => !candidate.hidden && candidate.chiefOfStaff) ??
      state.bots.find((candidate) => !candidate.hidden);
    if (manager) dispatch({ type: "newTask", botId: manager.id });
  }, [state.hydrated, state.activeView, state.newChat, state.bots, advanced, remoteClient, chiefStep, viewerEmail, dispatch]);
  useConnectLink(dispatch);
  useExternalChatLinks(state, dispatch);
  useDesktopNotificationOpens(state, dispatch);
  usePresence(state, dispatch);
  usePageLanguage(effectiveLanguage(useLanguageChoice(), state.config?.language), true);
  const activeLocaleTag = useActiveLocale();
  useEffect(() => {
    if (brandStatus().source === "default") document.title = productName();
  }, [activeLocaleTag]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const previousViewRef = useRef(state.activeView);
  const calendarOriginRef = useRef<"chat" | "team-map" | "web-panel">("chat");
  const loading = loadingLine({ connected: state.connected, hydrated: state.hydrated === true, developer: import.meta.env.DEV });
  const group = state.groups.find((g) => g.id === state.selectedId);
  const bot = group || chiefStep ? undefined : (state.bots.find((b) => b.id === state.selectedId) ?? state.bots[0]);
  const settingsBot = state.settingsBotId
    ? state.bots.find((b) => b.id === state.settingsBotId && !b.hidden)
    : bot;
  const chatBot = useMemo(() => bot && newChatBot(bot, state.newChat), [bot, state.newChat]);
  const { open: drawerOpen, show: openDrawer, hide: hideDrawer, noteAction: noteDrawerAction, back: drawerBack, backSteps: drawerBackSteps } = useBotListDrawer({
    selectedId: state.selectedId,
    botThread: chatBot?.threadId,
    groupThread: group?.threadId,
    view: state.activeView,
    mcpServersOpen: state.mcpServersOpen,
    settingsOpen: state.settingsOpen,
  });
  const closeDrawer = useCallback(() => { hideDrawer(); menuButtonRef.current?.focus(); }, [hideDrawer]);
  const notificationFeed = useNotificationFeed() && !remoteClient;
  const skillBurger = useFeature("skillBurger"), roomFeed = useRoomFeed(group);
  const feedThreadFull = useFeedThreadFull(group && roomFeed && sidebarInline && state.forkPanel?.kind === "group" && state.forkPanel.ownerId === group.id ? state.forkPanel.threadId : null);
  const roomPanelOpen = useRoomPanelShown({ group, state, simple: !remoteClient });
  const phoneLayout = useMediaQuery(PHONE_LAYOUT, false);
  const calendarFocus = state.activeView === "routines" && state.routinesFocus.view === "calendar";
  const framed = windowFramed(capabilities);
  const unifiedTopBar = !phoneLayout && !calendarFocus && !remoteClient;
  const inboxFullPage = unifiedTopBar && inboxPanel.open && inboxSupport !== "no";
  const appPreview = useAppPreview();
  const filePreview = useFilePreview();
  const preview = state.activeView === "chat" && (appPreview !== null || filePreview !== null);
  const sidePanels: OpenSidePanels = {
    simple: !advanced, remoteClient, bot: !inboxFullPage && Boolean(settingsBot) && state.settingsOpen, room: !inboxFullPage && roomPanelOpen, inbox: inboxShown && !inboxFullPage, inboxWide: inboxPanel.wide === true,
    notifications: notificationFeed && state.notificationsOpen,
    wide: (!inboxFullPage && Boolean(bot) && (state.computerOpen || state.inspectorOpen || state.activityOpen)) || Boolean(state.forkPanel) || (!inboxFullPage && preview),
  };
  const panelOpen = anySidePanel(sidePanels);
  const closeRightPanels = useCallback(() => {
    closeSidePanels(dispatch);
    dispatch({ type: "toggleNotifications", open: false });
    dispatch({ type: "closeForkPanel" });
    closeRoomPanel();
    closeInbox();
    closeAppPreview();
    closeFilePreview();
  }, [dispatch]);
  const rightSidePanelOpen = Boolean(
    !inboxFullPage && (
      state.settingsOpen ||
      state.computerOpen ||
      state.inspectorOpen ||
      state.activityOpen ||
      state.forkPanel ||
      roomPanelOpen ||
      (notificationFeed && state.notificationsOpen && !state.notificationsPinned)
    ),
  );
  const dockedInboxOpen = inboxShown && !inboxFullPage;
  const prevRightSidePanelRef = useRef(rightSidePanelOpen);
  const prevDockedInboxRef = useRef(dockedInboxOpen);
  useEffect(() => {
    const sideOpened = rightSidePanelOpen && !prevRightSidePanelRef.current;
    const inboxOpened = dockedInboxOpen && !prevDockedInboxRef.current;
    prevRightSidePanelRef.current = rightSidePanelOpen;
    prevDockedInboxRef.current = dockedInboxOpen;
    if (sideOpened && dockedInboxOpen) closeInbox();
    else if (inboxOpened && rightSidePanelOpen) {
      closeSidePanels(dispatch);
      dispatch({ type: "closeForkPanel" });
      closeRoomPanel();
      closeAppPreview();
      closeFilePreview();
    }
  }, [rightSidePanelOpen, dockedInboxOpen, dispatch]);
  const backPlace = { calendar: calendarFocus, drawerOpen, panelOpen, preview, mcpOpen: state.mcpServersOpen, drawerSteps: drawerBackSteps };
  usePhoneBack(phoneLayout, phoneBackSteps(backPlace), () => {
    const step = phoneBackStep(backPlace);
    if (step === "calendar") return dispatch({ type: "showRoutines", view: "list", botId: state.routinesFocus.botId });
    if (step === "mcp") dispatch({ type: "toggleMcpServers", open: false });
    if (step !== "panels") return drawerBack();
    closeRightPanels();
  });
  const sidebarBesidePanel = anySidePanel(panelsMovingSidebar(sidePanels)) && !sidebarAndPanelFit;
  const notificationTray = notificationFeed && !calendarFocus;

  const noEngines = noEnginesDue(state);

  const storeRef = useStoreRef();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const current = storeRef.state();
      if (e.defaultPrevented || e.isComposing || current.shortcutsOpen) return;
      if (shouldOpenKeyboardShortcuts(e)) {
        e.preventDefault();
        dispatch({ type: "toggleShortcuts", open: true });
        return;
      }

      if (
        unifiedTopBar && !isMacPlatform() && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat
        && (e.key === "ArrowLeft" || e.key === "ArrowRight")
        && !(e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]"))
      ) {
        e.preventDefault();
        if (e.key === "ArrowLeft") navigateBack();
        else navigateForward();
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const bots = shortcutBots(current.bots.filter((b) => !b.hidden), shownBotIds(document.querySelector("[data-sidebar-root]")));
      const step = e.shiftKey ? botCycleStep(e) : null;
      const newThreadKey = e.key.toLowerCase() === "t" && !e.shiftKey && !e.altKey;
      if ((e.key.toLowerCase() === "n" || newThreadKey) && !e.altKey) {
        e.preventDefault();
        if (e.shiftKey || newThreadKey) {
          const selected = current.bots.find((bot) => bot.id === current.selectedId && !bot.hidden);
          if (!e.repeat && selected) dispatch({ type: "newTask", botId: selected.id });
        } else if (unifiedTopBar) {
          openCreateHub();
        } else {
          dispatch({ type: "newBot" });
        }
      } else if (/^[1-9]$/.test(e.key)) {
        const target = bots[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          openBot(dispatch, target, showThreads);
        }
      } else if (step !== null) {
        const next = nextShortcutBot(bots, current.selectedId, step);
        if (next) {
          e.preventDefault();
          openBot(dispatch, next, showThreads);
        }
      } else if (unifiedTopBar && !e.shiftKey && !e.altKey && !e.repeat && (e.key === "[" || e.key === "]")) {
        e.preventDefault();
        if (e.key === "[") navigateBack();
        else navigateForward();
      } else if (e.key === "," && !e.shiftKey && !e.altKey && !e.repeat) {
        e.preventDefault();
        dispatch({ type: "toggleAppSettings", open: true });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [storeRef, showThreads, dispatch, unifiedTopBar]);

  useThreadCycleKeys();
  useReadShownChatOnFocus();
  useEffect(() => {
    if (window.ogb?.setUnreadCount) window.ogb.setUnreadCount(unreadCount);
    else showBrowserUnread(unreadCount);
  }, [unreadCount]);

  useEffect(() => preloadScreens(), []);

  useEffect(() => {
    if (state.activeView === "routines" && previousViewRef.current !== "routines") {
      calendarOriginRef.current = previousViewRef.current === "team-map" || previousViewRef.current === "web-panel" ? previousViewRef.current : "chat";
    }
    previousViewRef.current = state.activeView;
  }, [state.activeView]);

  const closeCalendar = useCallback(() => {
    if (calendarOriginRef.current === "team-map") {
      dispatch({ type: "showTeamMap" });
      return;
    }
    if (calendarOriginRef.current === "web-panel" && state.webPanelId) {
      dispatch({ type: "showWebPanel", id: state.webPanelId });
      return;
    }
    dispatch({ type: "select", id: state.selectedId });
  }, [dispatch, state.selectedId, state.webPanelId]);
  const openCalendarRoom = useCallback((id: string) => {
    dispatch({ type: "select", id });
  }, [dispatch]);

  useEffect(() => {
    return window.ogb?.onOpenAppSettings?.((section) => dispatch(section === "phone"
      ? phonePairingSettingsAction()
      : { type: "toggleAppSettings", open: true, ...(isSettingsPage(section) ? { section } : {}) }));
  }, [dispatch]);

  useEffect(() => {
    return window.ogb?.desktopViewer?.onState((viewer) => {
      if (viewer.open || !viewer.contextId) return;
      const botId = viewer.contextId, release = viewerClosedRelease(botId);
      if (release) void serverFetch(`/api/bots/${botId}/computer/control`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(release),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((snap) => {
          if (snap) dispatch({ type: "computerControl", botId, held: snap.held === true, helpReason: snap.helpReason ?? null, help: parseComputerHelp(snap.help) });
        })
        .catch(() => {});
      void serverFetch(`/api/bots/${botId}/computer/viewer-close`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).catch(() => {});
    });
  }, [dispatch]);

  const navKey = `${state.activeView}:${state.selectedId ?? ""}:${state.newChat?.botId ?? ""}:${bot?.threadId ?? ""}:${group?.threadId ?? ""}`;
  const inboxNavKeyRef = useRef<string | null>(null);
  const signInRequestId = state.signInFocus && !state.signInFocus.consumed ? state.signInFocus.requestId : null;
  const handledSignInRef = useRef<number | null>(null);
  useEffect(() => {
    if (signInRequestId !== null && handledSignInRef.current !== signInRequestId) {
      handledSignInRef.current = signInRequestId;
      if (inboxPanel.open) {
        inboxNavKeyRef.current = null;
        closeInbox();
        return;
      }
    }
    if (!inboxFullPage) {
      inboxNavKeyRef.current = null;
      return;
    }
    if (inboxNavKeyRef.current === null) {
      inboxNavKeyRef.current = navKey;
      return;
    }
    if (inboxNavKeyRef.current !== navKey) {
      inboxNavKeyRef.current = null;
      closeInbox();
    }
  }, [inboxFullPage, inboxPanel.open, navKey, signInRequestId]);

  useNavigationHistoryTracker({
    state,
    inboxFullPage,
    inboxReading: inboxPanel.reading,
    dispatch,
  });

  return (
    <div data-look="app" data-app-shell={unifiedTopBar ? "unified" : undefined} className={cn("relative flex h-full flex-col", framed && "bg-frame")} onClickCapture={drawerOpen ? noteDrawerAction : undefined} onKeyDownCapture={drawerOpen ? noteDrawerAction : undefined}>
      <PlaceTint />
      {unifiedTopBar ? (
        <AppTopBar
          bot={chatBot ?? bot}
          group={group}
          activeView={state.activeView}
          inboxOpen={inboxFullPage}
          roomPanelOpen={roomPanelOpen}
          notifications={notificationTray}
        />
      ) : (
        <WindowFrameBar notifications={notificationTray} force={capabilities.windowChrome === "win-caption" && !calendarFocus} />
      )}
      <PublishTemplateHost />
      <CliLoginCard />
      <SenderDetailsHost />
      <div className="relative z-[1] flex min-h-0 flex-1 overflow-x-clip">
      {!calendarFocus && <button
        type="button"
        ref={menuButtonRef}
        aria-label={t("app.openBotList")}
        aria-expanded={drawerOpen}
        onClick={openDrawer}
        className="absolute left-3 top-3 z-30 rounded-md p-1.5 text-ink-secondary hover:bg-raised hover:text-ink max-md:flex max-md:size-9 max-md:items-center max-md:justify-center max-md:rounded-full max-md:border max-md:border-hairline max-md:bg-card max-md:p-0 max-md:text-ink md:hidden"
      >
        <Menu size={18} className="max-md:hidden" />
        <ChevronLeft size={20} aria-hidden="true" className="hidden max-md:block" />
      </button>}
      {drawerOpen && !calendarFocus && (
        <div
          aria-hidden
          onMouseDown={(e) => e.target === e.currentTarget && hideDrawer()}
          className="absolute inset-0 z-30 bg-black/50 md:hidden"
        />
      )}
      {!calendarFocus && <PlacesRail />}
      <NewLocalFromMenu />
      <div data-window-card={framed ? "" : undefined}
        data-look={framed ? "window" : undefined} className={framed ? "relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-t-[12px] rounded-bl-[12px] bg-app" : "contents"}>
      <div className={framed ? "relative flex min-h-0 flex-1 overflow-x-clip" : "contents"}>
      {!calendarFocus && <Sidebar
        besidePanel={sidebarBesidePanel}
        open={drawerOpen}
        onClose={closeDrawer}
        topBar={unifiedTopBar}
        searchOpen={paletteOpen}
        inboxPage={inboxFullPage}
      />}
      <LiveConnectionStrip connected={state.connected} hydrated={state.hydrated === true} />
      {inboxFullPage ? (
        <InboxPanel fullPage />
      ) : state.activeView === "team-map" ? (
        <TeamMapPage />
      ) : state.activeView === "web-panel" ? (
        <WebPanelPage />
      ) : state.activeView === "skill-burgers" && skillBurger ? (
        <SkillBurgersPage />
      ) : state.activeView === "published-apps" ? (
        <PublishedAppsPage />
      ) : state.activeView === "routines" ? (
        <TriggersPage onBack={closeCalendar} onOpenRoom={openCalendarRoom} />
      ) : chiefStep ? (
        <EmptyChatShell />
      ) : group && roomFeed ? (
        feedThreadFull ? <ForkPanel full /> : <RoomFeedView key={group.id} group={group} topBar={unifiedTopBar} />
      ) : group ? (
        <GroupView key={group.id} group={group} topBar={unifiedTopBar} />
      ) : bot ? (
        <HandoffExchangeHost bot={chatBot ?? bot}><ChatView bot={chatBot ?? bot} topBar={unifiedTopBar} /></HandoffExchangeHost>
      ) : noEngines ? (
        <NoEngines />
      ) : (
        <main data-app-loading={loading.text} className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-app text-ink-secondary">
          {!unifiedTopBar && !framed && capabilities.windowChrome !== "win-caption" && <WindowDragStrip />}
          <div className="w-full max-w-md"><ChatNotice notice={state.notice} /></div>
          {loading.busy && <TuanziLoader size="md" />}
          <div className="text-[14px]">{t(loading.text)}</div>
          {loading.command && (
            <div className="text-[12px]">
            {t("app.loading.startServer")} <code className="rounded bg-raised px-1.5 py-0.5">pnpm dev:server</code>
            </div>
          )}
        </main>
      )}
      {!inboxFullPage && state.settingsOpen && settingsBot && (
        remoteClient
          ? <RemoteAgentSettingsPanel bot={settingsBot} overlay={state.computerOpen && !twoSidePanelsFit} />
          : <BotSettingsDialog key={`settings:${settingsBot.id}`} bot={settingsBot} overlay={((state.inspectorOpen || state.computerOpen || (notificationFeed && state.notificationsOpen)) && !twoSidePanelsFit) || botPanelFloats(sidePanels, sidebarAndBotPanelFit)} />
      )}
      {!inboxFullPage && state.computerOpen && bot && (
        remoteClient ? (
          <RemoteDesktopPanel key={`computer:${bot.id}`} bot={chatBot ?? bot} />
        ) : (
          <ComputerPanel
            key={`computer:${bot.id}`}
            bot={chatBot ?? bot}
          />
        )
      )}
      {!inboxFullPage && appPreview !== null && <AppPreviewPanel />}
      {!inboxFullPage && filePreview !== null && <FilePreviewPanel threadId={group?.threadId ?? chatBot?.threadId ?? bot?.threadId} />}
      {!inboxFullPage && state.forkPanel && sidebarInline && !feedThreadFull && <ForkPanel />}
      {!inboxFullPage && !state.forkPanel && !state.settingsOpen && roomPanelOpen && group && (
        <RoomPanel key={`room:${group.id}`} group={group} overlay={notificationFeed && state.notificationsOpen && !twoSidePanelsFit} />
      )}
      {!inboxFullPage && !remoteClient && !state.forkPanel && state.inspectorOpen && bot && <InspectorPanel key={(chatBot ?? bot).threadId} bot={chatBot ?? bot} />}
      {!inboxFullPage && !remoteClient && state.activityOpen && bot && <ActivityPanel key={`activity:${bot.id}`} bot={chatBot ?? bot} />}
      {!inboxFullPage && inboxShown && <InboxPanel />}
      {notificationTray && state.notificationsOpen && <NotificationsPanel />}
      {notificationTray && !framed && <NotificationRail />}
      </div>
      </div>
      {state.appSettingsOpen && <SettingsModal />}
      {state.mcpServersOpen && <McpServersModal />}
      {state.shortcutsOpen && (
        <KeyboardShortcutsModal
          open={state.shortcutsOpen}
          onClose={() => dispatch({ type: "toggleShortcuts", open: false })}
        />
      )}
      <CommandPalette onOpenChange={setPaletteOpen} />
      {!calendarFocus && <span
        aria-hidden
        data-drawer-button-no-drag
        style={captionChrome.noDragStyle}
        className="pointer-events-none absolute left-3 top-3 size-[30px] md:hidden"
      />}
      </div>
      <WindowCaptionButtons
        visible={capabilities.windowChrome === "win-caption" && Boolean(window.ogb?.windowControls)}
        tall={unifiedTopBar}
      />
    </div>
  );
}

function OnboardingHosts({ viewer }: { viewer: WelcomeViewer | null }) {
  const { state } = useStore();
  const advanced = useAdvancedMode();
  const viewerEmail = useViewerEmail();
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const profileDue = profileOnboardingDue(state.config, {
    viewer,
    remoteClient,
    welcomeOpen: state.welcomeOpen,
  });
  const welcomeNeeded = state.welcomeOpen || Boolean(
    viewer && !profileDue && welcomeDue(state.config, {
      remoteClient,
      legacyDone: false,
      hosted: viewer.hosted,
      canSave: viewer.canSave,
      cloudHome: viewer.cloudHome,
    }),
  );
  const defaultBot = myDefaultBot(state.bots, viewerEmail);
  const lanteraWelcomeNeeded = Boolean(defaultBot && !defaultBot.welcomed && !defaultBot.hidden);
  const tourNeeded = Boolean(state.tourOpen);
  const firstChatNeeded = Boolean(advanced && !remoteClient && state.config?.onboarding?.completedAt && !spotlightsQuiet(viewer));
  return (
    <>
      {welcomeNeeded && <WelcomeGate viewer={viewer} blocked={profileDue} />}
      {profileDue && <ProfileOnboardingGate viewer={viewer} />}
      {lanteraWelcomeNeeded && <LanteraWelcome viewer={viewer} />}
      {tourNeeded && <GuidedTour />}
      {firstChatNeeded && <FirstConversationTour quiet={spotlightsQuiet(viewer)} />}
    </>
  );
}

function Application() {
  const viewer: WelcomeViewer | null = useWelcomeViewer();
  return (
    <StoreProvider>
      <ThreadRefsProvider>
        <Shell />
      </ThreadRefsProvider>
      <OnboardingHosts viewer={viewer} />
      <NewBotNameHost />
      <AutoUpdateBanner />
      <UpdateTransitionOverlay />
    </StoreProvider>
  );
}

export default function App() {
  const ended = useSessionEnded();
  return (
    <DesktopCapabilitiesProvider>
      {ended
        ? <PairPage initialCode={null} reason={t("pair.sessionEnded")} />
        : <WorkspaceBackupRecovery><Application /></WorkspaceBackupRecovery>}
    </DesktopCapabilitiesProvider>
  );
}
