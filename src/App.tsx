import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Menu } from "lucide-react";
import { openBot, StoreProvider, useStore, type AppState } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useStoreRef } from "@/state/store-ref";
import { nextShortcutBot, shortcutBots, shownBotIds } from "@/lib/sidebar-shortcut-order";
import { useShowThreads } from "@/lib/thread-preferences";
import { useWelcomeViewer } from "@/lib/welcome-viewer";
import { NewBotCreateHost } from "@/components/NewBotCreateModal";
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
import { shownThread } from "@/state/shown-thread";
import { closeInbox, inboxVersion, useInboxLoader, useInboxPanel, useInboxReady, useInboxSupport, useInboxView } from "@/state/inbox";
import { waitingCount } from "@/components/inbox/inbox-view";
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

/** Side-effect-only host: renders null so streaming state deltas never re-render the visible Shell tree. */
const ShellEffects = memo(function ShellEffects({
  sidebarInline,
  remoteClient,
  advanced,
  chiefStep,
  viewerEmail,
  inboxFullPage,
  inboxReading,
}: {
  sidebarInline: boolean;
  remoteClient: boolean;
  advanced: boolean;
  chiefStep: boolean;
  viewerEmail: string | null | undefined;
  inboxFullPage: boolean;
  inboxReading: string | null;
}) {
  const { state, dispatch } = useStore();
  useAiSwitchKeeper({ bots: state.bots, dispatch });
  useRememberedSidePanel(state, dispatch, { enabled: sidebarInline, inspector: !remoteClient });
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
  useNavigationHistoryTracker({
    state,
    inboxFullPage,
    inboxReading,
    dispatch,
  });
  return null;
});

const ShellTopBar = memo(function ShellTopBar({
  botId,
  groupId,
  activeView,
  inboxOpen,
  roomPanelOpen,
  notifications,
}: {
  botId: string | undefined;
  groupId: string | undefined;
  activeView: AppState["activeView"];
  inboxOpen: boolean;
  roomPanelOpen: boolean;
  notifications: boolean;
}) {
  const { bot, newChat, group } = useStoreSelector((s) => ({
    bot: botId ? s.bots.find((b) => b.id === botId) : undefined,
    newChat: s.newChat,
    group: groupId ? s.groups.find((g) => g.id === groupId) : undefined,
  }), sameFields);
  const chatBot = useMemo(() => bot && newChatBot(bot, newChat), [bot, newChat]);
  const shownBot = useMemo(() => {
    const active = chatBot ?? bot;
    return active ? shownThread(active).bot : undefined;
  }, [chatBot, bot]);
  return (
    <AppTopBar
      bot={shownBot}
      group={group}
      activeView={activeView}
      inboxOpen={inboxOpen}
      roomPanelOpen={roomPanelOpen}
      notifications={notifications}
    />
  );
});

const SelectedBotView = memo(function SelectedBotView({ botId, topBar }: { botId: string; topBar: boolean }) {
  const { bot, newChat } = useStoreSelector((s) => ({
    bot: s.bots.find((b) => b.id === botId),
    newChat: s.newChat,
  }), sameFields);
  const chatBot = useMemo(() => bot && newChatBot(bot, newChat), [bot, newChat]);
  if (!bot) return null;
  const shown = shownThread(chatBot ?? bot);
  return <HandoffExchangeHost bot={shown.bot}><ChatView bot={shown.bot} switchPending={shown.pending} topBar={topBar} /></HandoffExchangeHost>;
});

const SelectedGroupView = memo(function SelectedGroupView({ groupId, roomFeed, feedThreadFull, topBar }: { groupId: string; roomFeed: boolean; feedThreadFull: boolean; topBar: boolean }) {
  const group = useStoreSelector((s) => s.groups.find((g) => g.id === groupId));
  if (!group) return null;
  if (roomFeed) return feedThreadFull ? <ForkPanel full /> : <RoomFeedView key={group.id} group={group} topBar={topBar} />;
  return <GroupView key={group.id} group={group} topBar={topBar} />;
});

const SelectedBotSettings = memo(function SelectedBotSettings({
  botId,
  remoteClient,
  remoteOverlay,
  dialogOverlay,
}: {
  botId: string;
  remoteClient: boolean;
  remoteOverlay: boolean;
  dialogOverlay: boolean;
}) {
  const bot = useStoreSelector((s) => s.bots.find((b) => b.id === botId));
  if (!bot) return null;
  return remoteClient
    ? <RemoteAgentSettingsPanel bot={bot} overlay={remoteOverlay} />
    : <BotSettingsDialog key={`settings:${bot.id}`} bot={bot} overlay={dialogOverlay} />;
});

const SelectedComputerView = memo(function SelectedComputerView({ botId, remoteClient }: { botId: string; remoteClient: boolean }) {
  const { bot, newChat } = useStoreSelector((s) => ({
    bot: s.bots.find((b) => b.id === botId),
    newChat: s.newChat,
  }), sameFields);
  const chatBot = useMemo(() => bot && newChatBot(bot, newChat), [bot, newChat]);
  if (!bot) return null;
  const active = chatBot ?? bot;
  return remoteClient
    ? <RemoteDesktopPanel key={`computer:${bot.id}`} bot={active} />
    : <ComputerPanel key={`computer:${bot.id}`} bot={active} />;
});

const SelectedRoomPanel = memo(function SelectedRoomPanel({ groupId, overlay }: { groupId: string; overlay: boolean }) {
  const group = useStoreSelector((s) => s.groups.find((g) => g.id === groupId));
  if (!group) return null;
  return <RoomPanel key={`room:${group.id}`} group={group} overlay={overlay} />;
});

const SelectedInspectorView = memo(function SelectedInspectorView({ botId }: { botId: string }) {
  const { bot, newChat } = useStoreSelector((s) => ({
    bot: s.bots.find((b) => b.id === botId),
    newChat: s.newChat,
  }), sameFields);
  const chatBot = useMemo(() => bot && newChatBot(bot, newChat), [bot, newChat]);
  if (!bot) return null;
  const active = chatBot ?? bot;
  return <InspectorPanel key={active.threadId} bot={active} />;
});

const SelectedActivityView = memo(function SelectedActivityView({ botId }: { botId: string }) {
  const { bot, newChat } = useStoreSelector((s) => ({
    bot: s.bots.find((b) => b.id === botId),
    newChat: s.newChat,
  }), sameFields);
  const chatBot = useMemo(() => bot && newChatBot(bot, newChat), [bot, newChat]);
  if (!bot) return null;
  return <ActivityPanel key={`activity:${bot.id}`} bot={chatBot ?? bot} />;
});

function Shell() {
  const dispatch = useStoreDispatch();
  const storeRef = useStoreRef();
  const advanced = useAdvancedMode();
  const chiefStep = useChiefStepOpen();
  const viewerEmail = useViewerEmail();
  const remoteClient = window.ogb?.remoteClient?.active === true;

  const shell = useStoreSelector((s) => {
    const group = s.groups.find((g) => g.id === s.selectedId);
    const bot = group || chiefStep ? undefined : (s.bots.find((b) => b.id === s.selectedId) ?? s.bots[0]);
    const settingsBot = s.settingsBotId
      ? s.bots.find((b) => b.id === s.settingsBotId && !b.hidden)
      : bot;
    const activeBotThreadId = bot ? (s.newChat?.botId === bot.id ? `new:${bot.id}:${s.newChat.session}` : bot.threadId) : undefined;
    let unreadCount = 0;
    for (const b of s.bots) if (!b.hidden) unreadCount += botUnreadCount(b);
    for (const g of s.groups) if (g.unread) unreadCount += 1;
    return {
      connected: s.connected,
      hydrated: s.hydrated === true,
      configLoaded: Boolean(s.config),
      notice: s.notice,
      activeView: s.activeView,
      selectedId: s.selectedId,
      newChatBotId: s.newChat?.botId,
      webPanelId: s.webPanelId,
      routinesFocusView: s.routinesFocus.view,
      routinesFocusBotId: s.routinesFocus.botId,
      forkPanel: s.forkPanel,
      settingsOpen: s.settingsOpen,
      computerOpen: s.computerOpen,
      inspectorOpen: s.inspectorOpen,
      activityOpen: s.activityOpen,
      notificationsOpen: s.notificationsOpen,
      notificationsPinned: s.notificationsPinned,
      appSettingsOpen: s.appSettingsOpen,
      mcpServersOpen: s.mcpServersOpen,
      shortcutsOpen: s.shortcutsOpen,
      signInRequestId: s.signInFocus && !s.signInFocus.consumed ? s.signInFocus.requestId : null,
      configLanguage: s.config?.language,
      unreadCount,
      inboxVer: s.hydrated ? (inboxVersion(s.bots) ?? "") : null,
      noEngines: noEnginesDue(s),
      groupId: group?.id,
      groupDm: group?.dm,
      groupThreadId: group?.threadId,
      botId: bot?.id,
      botThreadId: activeBotThreadId,
      settingsBotId: settingsBot?.id,
    };
  }, sameFields);

  useInboxLoader(shell.inboxVer);
  const inboxReady = useInboxReady();
  const inboxSupport = useInboxSupport();
  const inboxPanel = useInboxPanel();
  const inboxShown = inboxPanel.open && inboxReady;
  const showThreads = useShowThreads();
  const { capabilities } = useDesktopCapabilities();
  const captionChrome = useCaptionChrome();
  const twoSidePanelsFit = useMediaQuery(TWO_SIDE_PANELS_FIT, true);
  const sidebarAndPanelFit = useMediaQuery(SIDEBAR_AND_PANEL_FIT, true);
  const sidebarAndBotPanelFit = useMediaQuery(SIDEBAR_AND_BOT_PANEL_FIT, true);
  const sidebarInline = useMediaQuery(SIDEBAR_INLINE, false);
  useEffect(() => {
    if (!sidebarInline && shell.forkPanel) dispatch({ type: "closeForkPanel" });
  }, [sidebarInline, shell.forkPanel, dispatch]);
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
  usePageLanguage(effectiveLanguage(useLanguageChoice(), shell.configLanguage), true);
  const activeLocaleTag = useActiveLocale();
  useEffect(() => {
    if (brandStatus().source === "default") document.title = productName();
  }, [activeLocaleTag]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const previousViewRef = useRef(shell.activeView);
  const calendarOriginRef = useRef<"chat" | "team-map" | "web-panel">("chat");
  const loading = loadingLine({ connected: shell.connected, hydrated: shell.hydrated && shell.configLoaded, developer: import.meta.env.DEV });
  const { open: drawerOpen, show: openDrawer, hide: hideDrawer, noteAction: noteDrawerAction, back: drawerBack, backSteps: drawerBackSteps } = useBotListDrawer({
    selectedId: shell.selectedId,
    botThread: shell.botThreadId,
    groupThread: shell.groupThreadId,
    view: shell.activeView,
    mcpServersOpen: shell.mcpServersOpen,
    settingsOpen: shell.settingsOpen,
  });
  const closeDrawer = useCallback(() => { hideDrawer(); menuButtonRef.current?.focus(); }, [hideDrawer]);
  const notificationFeed = useNotificationFeed() && !remoteClient;
  const skillBurger = useFeature("skillBurger");
  const groupStub = useMemo(
    () => (shell.groupId ? { id: shell.groupId, dm: shell.groupDm } : undefined),
    [shell.groupId, shell.groupDm],
  );
  const roomFeed = useRoomFeed(groupStub);
  const feedThreadFull = useFeedThreadFull(
    shell.groupId && roomFeed && sidebarInline && shell.forkPanel?.kind === "group" && shell.forkPanel.ownerId === shell.groupId
      ? shell.forkPanel.threadId
      : null,
  );
  const roomPanelOpen = useRoomPanelShown({ group: groupStub, state: shell, simple: !remoteClient });
  const phoneLayout = useMediaQuery(PHONE_LAYOUT, false);
  const calendarFocus = shell.activeView === "routines" && shell.routinesFocusView === "calendar";
  const framed = windowFramed(capabilities);
  const unifiedTopBar = !phoneLayout && !calendarFocus && !remoteClient;
  const inboxFullPage = unifiedTopBar && inboxPanel.open && inboxSupport !== "no";
  const appPreview = useAppPreview();
  const filePreview = useFilePreview();
  const preview = shell.activeView === "chat" && (appPreview !== null || filePreview !== null);
  const sidePanels: OpenSidePanels = {
    simple: !advanced, remoteClient, bot: !inboxFullPage && Boolean(shell.settingsBotId) && shell.settingsOpen, room: !inboxFullPage && roomPanelOpen, inbox: inboxShown && !inboxFullPage, inboxWide: inboxPanel.wide === true,
    notifications: notificationFeed && shell.notificationsOpen,
    wide: (!inboxFullPage && Boolean(shell.botId) && (shell.computerOpen || shell.inspectorOpen || shell.activityOpen)) || Boolean(shell.forkPanel) || (!inboxFullPage && preview),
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
      shell.settingsOpen ||
      shell.computerOpen ||
      shell.inspectorOpen ||
      shell.activityOpen ||
      shell.forkPanel ||
      roomPanelOpen ||
      (notificationFeed && shell.notificationsOpen && !shell.notificationsPinned)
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
  const backPlace = { calendar: calendarFocus, drawerOpen, panelOpen, preview, mcpOpen: shell.mcpServersOpen, drawerSteps: drawerBackSteps };
  usePhoneBack(phoneLayout, phoneBackSteps(backPlace), () => {
    const step = phoneBackStep(backPlace);
    if (step === "calendar") return dispatch({ type: "showRoutines", view: "list", botId: shell.routinesFocusBotId });
    if (step === "mcp") dispatch({ type: "toggleMcpServers", open: false });
    if (step !== "panels") return drawerBack();
    closeRightPanels();
  });
  const sidebarBesidePanel = anySidePanel(panelsMovingSidebar(sidePanels)) && !sidebarAndPanelFit;
  const notificationTray = notificationFeed && !calendarFocus;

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
          openBot(dispatch, target);
        }
      } else if (step !== null) {
        const next = nextShortcutBot(bots, current.selectedId, step);
        if (next) {
          e.preventDefault();
          openBot(dispatch, next);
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
  const inboxView = useInboxView();
  const effectiveUnreadCount = Math.max(shell.unreadCount, waitingCount(inboxView));
  useEffect(() => {
    if (window.ogb?.setUnreadCount) window.ogb.setUnreadCount(effectiveUnreadCount);
    else showBrowserUnread(effectiveUnreadCount);
  }, [effectiveUnreadCount]);

  useEffect(() => preloadScreens(), []);

  useEffect(() => {
    if (shell.activeView === "routines" && previousViewRef.current !== "routines") {
      calendarOriginRef.current = previousViewRef.current === "team-map" || previousViewRef.current === "web-panel" ? previousViewRef.current : "chat";
    }
    previousViewRef.current = shell.activeView;
  }, [shell.activeView]);

  const closeCalendar = useCallback(() => {
    if (calendarOriginRef.current === "team-map") {
      dispatch({ type: "showTeamMap" });
      return;
    }
    if (calendarOriginRef.current === "web-panel" && shell.webPanelId) {
      dispatch({ type: "showWebPanel", id: shell.webPanelId });
      return;
    }
    dispatch({ type: "select", id: shell.selectedId });
  }, [dispatch, shell.selectedId, shell.webPanelId]);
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

  const navKey = `${shell.activeView}:${shell.selectedId ?? ""}:${shell.newChatBotId ?? ""}:${shell.botThreadId ?? ""}:${shell.groupThreadId ?? ""}`;
  const inboxNavKeyRef = useRef<string | null>(null);
  const handledSignInRef = useRef<number | null>(null);
  useEffect(() => {
    if (shell.signInRequestId !== null && handledSignInRef.current !== shell.signInRequestId) {
      handledSignInRef.current = shell.signInRequestId;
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
  }, [inboxFullPage, inboxPanel.open, navKey, shell.signInRequestId]);

  const activeThreadId = shell.groupThreadId ?? shell.botThreadId;

  const loadingMain = (
    <main data-app-loading={loading.text} className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-app text-ink-secondary">
      {!unifiedTopBar && !framed && capabilities.windowChrome !== "win-caption" && <WindowDragStrip />}
      <div className="w-full max-w-md"><ChatNotice notice={shell.notice} /></div>
      {loading.busy && <TuanziLoader size="md" />}
      <div className="text-[14px]">{t(loading.text)}</div>
      {loading.command && (
        <div className="text-[12px]">
        {t("app.loading.startServer")} <code className="rounded bg-raised px-1.5 py-0.5">pnpm dev:server</code>
        </div>
      )}
    </main>
  );

  return (
    <div data-look="app" data-app-shell={unifiedTopBar ? "unified" : undefined} className={cn("relative flex h-full flex-col", framed && "bg-frame")} onClickCapture={drawerOpen ? noteDrawerAction : undefined} onKeyDownCapture={drawerOpen ? noteDrawerAction : undefined}>
      <ShellEffects
        sidebarInline={sidebarInline}
        remoteClient={remoteClient}
        advanced={advanced}
        chiefStep={chiefStep}
        viewerEmail={viewerEmail}
        inboxFullPage={inboxFullPage}
        inboxReading={inboxPanel.reading}
      />
      <PlaceTint />
      {unifiedTopBar ? (
        <ShellTopBar
          botId={shell.botId}
          groupId={shell.groupId}
          activeView={shell.activeView}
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
      <LiveConnectionStrip connected={shell.connected} hydrated={shell.hydrated} />
      {!shell.configLoaded ? loadingMain : inboxFullPage ? (
        <InboxPanel fullPage />
      ) : shell.activeView === "team-map" ? (
        <TeamMapPage />
      ) : shell.activeView === "web-panel" ? (
        <WebPanelPage />
      ) : shell.activeView === "skill-burgers" && skillBurger ? (
        <SkillBurgersPage />
      ) : shell.activeView === "published-apps" ? (
        <PublishedAppsPage />
      ) : shell.activeView === "routines" ? (
        <TriggersPage onBack={closeCalendar} onOpenRoom={openCalendarRoom} />
      ) : chiefStep ? (
        <EmptyChatShell />
      ) : shell.groupId ? (
        <SelectedGroupView groupId={shell.groupId} roomFeed={roomFeed} feedThreadFull={feedThreadFull} topBar={unifiedTopBar} />
      ) : shell.botId ? (
        <SelectedBotView botId={shell.botId} topBar={unifiedTopBar} />
      ) : shell.noEngines ? (
        <NoEngines />
      ) : loadingMain}
      {!inboxFullPage && shell.settingsOpen && shell.settingsBotId && (
        <SelectedBotSettings
          botId={shell.settingsBotId}
          remoteClient={remoteClient}
          remoteOverlay={shell.computerOpen && !twoSidePanelsFit}
          dialogOverlay={((shell.inspectorOpen || shell.computerOpen || (notificationFeed && shell.notificationsOpen)) && !twoSidePanelsFit) || botPanelFloats(sidePanels, sidebarAndBotPanelFit)}
        />
      )}
      {!inboxFullPage && shell.computerOpen && shell.botId && (
        <SelectedComputerView botId={shell.botId} remoteClient={remoteClient} />
      )}
      {!inboxFullPage && appPreview !== null && <AppPreviewPanel />}
      {!inboxFullPage && filePreview !== null && <FilePreviewPanel threadId={activeThreadId} />}
      {!inboxFullPage && shell.forkPanel && sidebarInline && !feedThreadFull && <ForkPanel />}
      {!inboxFullPage && !shell.forkPanel && !shell.settingsOpen && roomPanelOpen && shell.groupId && (
        <SelectedRoomPanel groupId={shell.groupId} overlay={notificationFeed && shell.notificationsOpen && !twoSidePanelsFit} />
      )}
      {!inboxFullPage && !remoteClient && !shell.forkPanel && shell.inspectorOpen && shell.botId && (
        <SelectedInspectorView botId={shell.botId} />
      )}
      {!inboxFullPage && !remoteClient && shell.activityOpen && shell.botId && (
        <SelectedActivityView botId={shell.botId} />
      )}
      {!inboxFullPage && inboxShown && <InboxPanel />}
      {notificationTray && shell.notificationsOpen && <NotificationsPanel />}
      {notificationTray && !framed && <NotificationRail />}
      </div>
      </div>
      {shell.appSettingsOpen && <SettingsModal />}
      {shell.mcpServersOpen && <McpServersModal />}
      {shell.shortcutsOpen && (
        <KeyboardShortcutsModal
          open={shell.shortcutsOpen}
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

const OnboardingHosts = memo(function OnboardingHosts({ viewer }: { viewer: WelcomeViewer | null }) {
  const advanced = useAdvancedMode();
  const viewerEmail = useViewerEmail();
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const flags = useStoreSelector((s) => {
    const profileDue = profileOnboardingDue(s.config, {
      viewer,
      remoteClient,
      welcomeOpen: s.welcomeOpen,
    });
    const welcomeNeeded = s.welcomeOpen || Boolean(
      viewer && !profileDue && welcomeDue(s.config, {
        remoteClient,
        legacyDone: false,
        hosted: viewer.hosted,
        canSave: viewer.canSave,
        cloudHome: viewer.cloudHome,
      }),
    );
    const defaultBot = myDefaultBot(s.bots, viewerEmail);
    const lanteraWelcomeNeeded = Boolean(defaultBot && !defaultBot.welcomed && !defaultBot.hidden);
    const tourNeeded = Boolean(s.tourOpen);
    const firstChatNeeded = Boolean(advanced && !remoteClient && s.config?.onboarding?.completedAt && !spotlightsQuiet(viewer));
    return { profileDue, welcomeNeeded, lanteraWelcomeNeeded, tourNeeded, firstChatNeeded };
  }, sameFields);

  return (
    <>
      {flags.welcomeNeeded && <WelcomeGate viewer={viewer} blocked={flags.profileDue} />}
      {flags.profileDue && <ProfileOnboardingGate viewer={viewer} />}
      {flags.lanteraWelcomeNeeded && <LanteraWelcome viewer={viewer} />}
      {flags.tourNeeded && <GuidedTour />}
      {flags.firstChatNeeded && <FirstConversationTour quiet={spotlightsQuiet(viewer)} />}
    </>
  );
});

function Application() {
  const viewer: WelcomeViewer | null = useWelcomeViewer();
  return (
    <StoreProvider>
      <ThreadRefsProvider>
        <Shell />
      </ThreadRefsProvider>
      <OnboardingHosts viewer={viewer} />
      <NewBotCreateHost />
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
