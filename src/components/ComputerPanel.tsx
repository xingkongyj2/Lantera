import { boatCapableEngine, cloudEngineOf } from "@/lib/remote-desktop";
import { canWorkOnCloud } from "../../shared/cloud-computer";
import { Switch } from "./SettingsPrimitives";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { CalendarClock, Check, ChevronRight, Hand, Loader2, Maximize2, Moon, Settings, X } from "lucide-react";
import { AutoPlaceIcon, BrowserWindowIcon, CloudDesktopIcon, LocalMacIcon, ScreenOffIcon } from "./PlaceIcons";
import { api, ApiError, currentTaskBot, useStore, type Bot, type ConfigStatus } from "@/state/store";
import { isNewChatThread, newChatSurface, newChatThreadId } from "@/state/new-chat";
import { setAdvancedMode, useAdvancedMode } from "@/lib/interface-mode";
import { SIMPLE_ONLY } from "@/lib/simple-only";
import { ComputerFilesPane } from "./ComputerFilesPane";
import { effectivePlace, isComputerPlace, latestBrowserActivityKey, personPin, placeLabelKey, placeOffered, resolveActiveScreenSurface } from "@/lib/place";
import { browserConversationActive } from "@/lib/room-threads";
import type { CloudBackend } from "../../shared/wire";
import { KeyRow } from "./keys/KeyRow"; import { openKeySettings } from "./keys/key-focus";
import { cn } from "@/lib/cn";
import { useCaptionChrome } from "@/components/DesktopCapabilities";
import { usePageVisible } from "@/lib/page-visible";
import { listenLiveFrames } from "@/lib/live-events";
import { CloudScreenPreview } from "./CloudScreenPreview"; import { ResetCloudComputerButton } from "./ResetCloudComputerButton"; import { CloudComputerRecoveryRow } from "./CloudComputerRecovery";
import { isActiveTurnRefusal, isRemoteScreenshotContention } from "@/lib/remote-desktop";
import { CloudBackendPicker } from "./CloudBackendPicker";
import { SimpleVpsChoices } from "./SimpleVpsChoices";
import { worksOnChoices, WorksOnGrid, worksOnHintKey, worksOnSelected } from "./WorksOnGrid";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { RoutinesSection } from "./bot-settings/RoutinesSection";
import { routineRunLabel, routineRunTone } from "@/lib/routine-display";
import { AndroidDevicePanel, useAndroidUsbDevices } from "./AndroidDevicePanel";
import { BrowserPanel, type BrowserSignIn } from "./BrowserPanel";
import { ScreenBrowserControlBanner, ScreenBrowserPreview, useScreenBrowserPreview, type ScreenBrowserControlHolder } from "./ScreenBrowserPreview";
import { usePanelPage, type PanelPage } from "@/lib/page-open";
const DataPanel = lazy(() => import("./data/DataPanel").then((module) => ({ default: module.DataPanel })));
const loadLiveDesktop = () => import("./LiveDesktop").then((module) => ({ default: module.LiveDesktop }));
const LiveDesktop = lazy(loadLiveDesktop);
import { browserAvailable, browserUnavailableReason, builtInBrowserEnabled, usbPhoneTakeoverEnabled } from "@/lib/feature-flags";
import { parseComputerHelp, transitionComputerControlLease, type ComputerControlAction } from "@/lib/computer-control";
import { openProviderDesktop, useComputerTakeover } from "./computer-takeover";
import { SignInBanner } from "./SignInRequestCard";
import { FullScreenButton } from "./FullScreenButton"; import { LocalScreenPreview } from "./LocalScreenPreview";
import { LinuxLocalControl } from "./LinuxLocalControl";
import { MacLocalControl } from "./MacLocalControl"; import { WindowsLocalControl } from "./WindowsLocalControl";
import { LocalComputerAutoWarning } from "./LocalComputerAutoWarning";
import { busyBoatView, instanceSupportsLocalComputer, localComputerDisabledReason, localComputerSelectable, pageOnRemoteServer, persistedComputerSelectionMatches, isReadyBoatState, resolveBoatPanelAction, shouldPollCloudPreview, shouldShowLocalHostControls } from "@/lib/local-computer";
import { moveBetweenTabs, PANEL_TABS, panelTabProps, scrollTabsWithWheel, TAB_PANEL_FOCUS, tabPanelProps, useAndroidTabFallback } from "./computer-panel-tabs";
import { releaseComputerPanelFocus, useComputerPanelEntry } from "@/lib/computer-panel-focus";
import { takePanelFrameShown } from "@/lib/computer-panel-frame";
import { PANEL_MIN_WIDTH, useComputerPanelResize } from "./computer-panel-resize";
import {
  computerPanelTabs,
  readComputerPanelView,
  resolveComputerPanelView,
  writeComputerPanelView,
  type ComputerPanelView,
} from "@/lib/computer-panel-view";
import { approvalModeFor } from "../../shared/approval-mode";
import { openPlaceAction, panelCloudRefusal, placeBlocked, placeFacts, placeHasIssue, placeViewFor, usePlaceSeat, worksOnSimpleLabel } from "@/lib/place-view";
import type { PlaceActionId, PlaceFacts, PlaceView } from "../../shared/place-view";
import { t } from "@/lib/i18n";
import { LocalizedPanelError, panelErrorText } from "@/lib/computer-messages";

const SECTION_TITLE = "text-[13.5px] font-semibold leading-5 tracking-[-0.01em] text-ink";
const SCREEN_CTA_CLS = "computer-screen-cta mt-2 inline-flex h-[30px] items-center gap-1 rounded-full px-3.5 text-[12px] font-medium transition-[background-color,box-shadow,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50";
const PANEL_ACTION_BTN_CLS = "computer-action-btn flex flex-auto items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-[13px] font-medium transition-[background-color,box-shadow,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50";
const PANEL_PRIMARY_BTN_CLS = "computer-action-primary flex flex-auto items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-[13px] font-medium transition-[opacity,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50";

interface VpsComputerStatus {
  configured: boolean;
  imageMatches: boolean;
  managed: boolean;
  container: "running" | "stopped" | "missing";
  ready: boolean;
  problem: string | null;
}

type Phase =
  | "checking"
  | "unconfigured"
  | "starting"
  | "busy-boat"
  | "ready"
  | "vps-unconfigured"
  | "vps-incompatible"
  | "vps-stopped"
  | "local"
  | "local-unavailable"
  | "auto-unavailable"
  | "team-boat"
  | "show-ready-boat"
  | "show-sleeping-boat"
  | "show-pending-boat"
  | "cloud-new"
  | "cloud-asleep"
  | "browser"
  | "off"
  | "error";

const computerControlSnapshotSchema = z.object({
  held: z.boolean().optional().default(false),
  helpReason: z.string().nullable().optional().default(null),
  help: z.unknown().optional().transform(parseComputerHelp),
  owned: z.boolean().optional(),
}).passthrough();

export function ComputerPanel({
  bot: profileBot,
}: {
  bot: Bot;
}) {
  const { dragProps } = useCaptionChrome();
  const { panelWidth, maxWidth, separatorRef, separatorWidth, onSeparatorKeyDown, onResizeStart, onResizeMove, onResizeEnd } = useComputerPanelResize();
  const frameShown = useRef<boolean | undefined>(undefined);
  if (frameShown.current === undefined) frameShown.current = takePanelFrameShown(profileBot.id);
  const { state, dispatch, flushBotPatches } = useStore();
  const isBlankChat = isNewChatThread(profileBot.threadId);
  const blankSurface = isBlankChat ? newChatSurface(state.newChat, profileBot.id) : undefined;
  const liveTask = isBlankChat
    ? (blankSurface ? { threadId: profileBot.threadId, surface: blankSurface } : undefined)
    : profileBot.tasks?.find((task) => task.threadId === profileBot.threadId);
  const livePlace = effectivePlace(profileBot, liveTask);
  const livePin = personPin(liveTask);
  const threadBot = currentTaskBot(profileBot);
  const connectionKey = `${profileBot.id}:${profileBot.threadId}:${livePlace}:${profileBot.cloudBackend ?? "box"}:${threadBot.modelSelection.instanceId}`;
  const [autoSurface, setAutoSurface] = useState<{ key: string; surface: Bot["computer"] } | null>(null);
  const autoSurfaceCurrent = autoSurface?.key === connectionKey;
  const surfaceReady = livePlace !== "auto" || autoSurfaceCurrent;
  const bot = { ...threadBot, computer: livePlace === "auto"
    ? autoSurfaceCurrent ? autoSurface.surface : undefined : livePlace };
  const viewerConnectionKey = `${bot.id}:${bot.threadId}:${bot.computer}:${bot.cloudBackend ?? "box"}`;
  const viewerConnection = useRef(viewerConnectionKey);
  viewerConnection.current = viewerConnectionKey;
  const desktopJoin = useRef<AbortController | null>(null);
  useEffect(() => () => desktopJoin.current?.abort(), [viewerConnectionKey]);
  
  const threadPath = useCallback((suffix: string) => (
    isBlankChat
      ? suffix === "computer"
        ? `/api/bots/${profileBot.id}/computer?draft=1`
        : `/api/bots/${profileBot.id}/${suffix}`
      : `/api/bots/${profileBot.id}/${suffix}?threadId=${encodeURIComponent(profileBot.threadId)}`
  ), [isBlankChat, profileBot.id, profileBot.threadId]);
  const canManageCloud = profileBot.computer === "cloud" && livePlace === "cloud";
  const { capabilities, ready: capabilitiesReady } = useDesktopCapabilities();
  const localAvailable = capabilities.localComputer.available;
  const isMac = capabilities.host.platform === "darwin";
  const isLinux = capabilities.host.platform === "linux";
  const providerSupportsLocal = instanceSupportsLocalComputer(state.instances, bot);
  const localSelectable = placeOffered("local", state.config) && localComputerSelectable({ capabilities, providerSupportsLocal });
  const [localAutoWarningTarget, setLocalAutoWarningTarget] = useState<string | null>(null);
  const localDisabledReason = localComputerDisabledReason({ capabilities, providerSupportsLocal });
  const placeSeat = usePlaceSeat(state.config, capabilities);
  const [phase, setPhase] = useState<Phase>("checking");
  const [persistedComputerSelection, setPersistedComputerSelection] = useState<{
    botId: string;
    computer: Bot["computer"];
    cloudBackend: CloudBackend;
    section: string;
  } | null>(null);
  const [resolvedComputerSelection, setResolvedComputerSelection] = useState<{
    botId: string;
    threadId: string;
    computer: Bot["computer"];
    cloudBackend: CloudBackend;
  } | null>(null);
  const [teamComputer, setTeamComputer] = useState<{
    id: string; name: string; botId: string; section: string;
  } | null>(null);
  const cloudBackend = bot.cloudBackend ?? "box";
  const computerSelectionPersisted = Boolean(
    persistedComputerSelection
      && persistedComputerSelection.botId === bot.id
      && persistedComputerSelection.computer === profileBot.computer
      && persistedComputerSelection.cloudBackend === cloudBackend
      && persistedComputerSelection.section === (bot.section?.trim() ?? ""),
  );
  const computerStatusCurrent = Boolean(
    resolvedComputerSelection
      && resolvedComputerSelection.botId === bot.id
      && resolvedComputerSelection.threadId === bot.threadId
      && resolvedComputerSelection.computer === bot.computer
      && resolvedComputerSelection.cloudBackend === cloudBackend,
  );
  const currentTeamComputer = computerStatusCurrent && livePlace === "auto" && cloudBackend === "box"
    && teamComputer?.botId === bot.id && teamComputer.section === (bot.section?.trim() ?? "")
    ? teamComputer : null;
  const cloudPreviewReady = computerStatusCurrent && shouldPollCloudPreview({
    computer: bot.computer,
    cloudBackend,
    phase,
    botId: bot.id,
    resolvedBotId: resolvedComputerSelection?.botId ?? null,
    resolvedComputer: resolvedComputerSelection?.computer ?? null,
    resolvedCloudBackend: resolvedComputerSelection?.cloudBackend ?? null,
  });
  const updateComputerSelection = useCallback((patch: {
    computer?: Bot["computer"] | null;
    cloudBackend?: CloudBackend;
    browser?: boolean;
    acknowledgeLocalAuto?: boolean;
  }) => {
    // Clear in the same render as the optimistic profile change; the resolving effect waits for its PATCH.
    setResolvedComputerSelection(null);
    setTeamComputer(null);
    setPhase("checking");
    dispatch({ type: "updateBot", botId: bot.id, patch });
  }, [bot.id, dispatch]);
  useEffect(() => {
    let alive = true;
    setPersistedComputerSelection(null);
    void flushBotPatches(bot.id).then((persistedBot) => {
      if (!alive) return;
      if (persistedBot && !persistedComputerSelectionMatches({
        computer: profileBot.computer,
        cloudBackend,
        persistedBot,
      })) return;
      if (persistedBot && (persistedBot.section?.trim() ?? "") !== (bot.section?.trim() ?? "")) return;
      setPersistedComputerSelection({
        botId: bot.id,
        computer: profileBot.computer,
        cloudBackend,
        section: bot.section?.trim() ?? "",
      });
    });
    return () => {
      alive = false;
    };
  }, [bot.id, profileBot.computer, bot.section, cloudBackend, flushBotPatches]);
  const [boatState, setBoatState] = useState<string | null>(null);
  const [polledFrame, setPolledFrame] = useState<{ png: string; mime: string } | null>(null);
  const [previewError, setPreviewError] = useState<Error | string | null>(null);
  const [previewRefreshing, setPreviewRefreshing] = useState(false);
  const [previewRetry, setPreviewRetry] = useState(0);
  const [vpsStatus, setVpsStatus] = useState<VpsComputerStatus | null>(null);
  const [localFrame, setLocalFrame] = useState<string | null>(null);
  const [pending, setPending] = useState<"join" | "sleep" | "provision" | "vps-replace" | null>(null);
  const [controlPending, setControlPending] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [error, setError] = useState<Error | string | null>(null);
  const errorText = panelErrorText(error);
  const advanced = useAdvancedMode();
  const [storedPanelView, setPanelView] = useState<ComputerPanelView>(() => readComputerPanelView(bot.id));
  const requestedDataResult = state.dataResultFocus?.botId === bot.id ? state.dataResultFocus : undefined;
  const [dataRequest, setDataRequest] = useState<{ id: string; requestId: number }>();
  const androidStatus = useAndroidUsbDevices(usbPhoneTakeoverEnabled(state.config));
  const androidConnected = androidStatus.devices.length > 0;
  const panelTabs = computerPanelTabs({ advanced, androidConnected });
  const panelView = resolveComputerPanelView(storedPanelView, { advanced, androidConnected });
  const panelRef = useComputerPanelEntry(profileBot.id, panelView);
  const browserAvailableHere = browserAvailable(state.config);
  const browserEnabled = builtInBrowserEnabled(state.config) && bot.browser !== false
    && (browserAvailableHere || state.config?.browserEngine?.installable === true);
  // Once its tab was opened, the Browser panel stays mounted (hidden on other tabs): its stream and the page size it
  // negotiates survive the switch, so neither surface reloads or reflows when the person moves between them.
  const [browserTabSeen, setBrowserTabSeen] = useState(false);
  useEffect(() => {
    if (panelView === "browser" && browserEnabled) setBrowserTabSeen(true);
  }, [panelView, browserEnabled]);
  const browserTabKept = browserEnabled && (browserTabSeen || panelView === "browser");
  const [retry, setRetry] = useState(0);
  const [boatKeyShown, setBoatKeyShown] = useState(false);
  // Auto is the server's decision: never guess host-vs-cloud from desktop capabilities.
  useEffect(() => {
    if (livePlace !== "auto" || !computerSelectionPersisted) return;
    const controller = new AbortController();
    setAutoSurface(null);
    void api(threadPath("computer"), { signal: controller.signal }).then((status) => {
      if (controller.signal.aborted) return;
      const surface = status.surface;
      setAutoSurface({ key: connectionKey, surface:
        surface === "cloud" || surface === "local" || surface === "browser" || surface === "off"
          ? surface : undefined });
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause : String(cause));
      setPhase("error");
    });
    return () => controller.abort();
  }, [connectionKey, livePlace, computerSelectionPersisted, threadPath, retry]);
  const selectedInstance = state.instances.find(
    (instance) => instance.instanceId === bot.modelSelection.instanceId,
  );
  const pendingSignInView = useRef<{ threadId: string; view: ComputerPanelView } | null>(null);
  const preserveBlankView = useRef(false);
  const selectPanelView = (view: ComputerPanelView) => {
    pendingSignInView.current = null;
    setPanelView(view);
    writeComputerPanelView(bot.id, view);
  };

  const previousPanelTarget = useRef<string | null>(null);
  const panelTargetKey = `${profileBot.id}:${profileBot.threadId}`;
  useEffect(() => {
    const previous = previousPanelTarget.current;
    if (previous === panelTargetKey) return;
    previousPanelTarget.current = panelTargetKey;
    const preserved = pendingSignInView.current;
    if (preserved && preserved.threadId === profileBot.threadId) {
      pendingSignInView.current = null;
      setPanelView(preserved.view);
      writeComputerPanelView(bot.id, preserved.view);
      return;
    }
    const materializedFromBlank = previous === `${profileBot.id}:${newChatThreadId(profileBot.id)}`
      && !isBlankChat
      && (preserveBlankView.current || profileBot.busy === true);
    preserveBlankView.current = false;
    if (materializedFromBlank) return;
    setDataRequest(undefined);
    setSignInRequest(undefined);
    setPageRequest(undefined);
    setBrowserTabSeen(false);
    setPanelView(previous === null ? readComputerPanelView(bot.id) : "computer");
  }, [panelTargetKey, bot.id, profileBot.id, profileBot.threadId, profileBot.busy, isBlankChat]);

  useEffect(() => {
    if (!requestedDataResult || requestedDataResult.consumed) return;
    setDataRequest(requestedDataResult);
    setPanelView("data");
    writeComputerPanelView(bot.id, "data");
    dispatch({ type: "dataResultFocusConsumed", requestId: requestedDataResult.requestId });
  }, [bot.id, dispatch, requestedDataResult]);

  const requestedSignIn = state.signInFocus?.botId === bot.id ? state.signInFocus : undefined;
  const [signInRequest, setSignInRequest] = useState<BrowserSignIn>();
  const takeControlNow = useRef<(expand?: boolean) => Promise<void>>(async () => undefined);
  // A published page's Open (usePageOpener): this bot's browser shows, with the page in a new tab.
  const [pageRequest, setPageRequest] = useState<PanelPage>();
  usePanelPage(bot.id, (page) => { selectPanelView("browser"); setPageRequest(page); });
  useEffect(() => {
    if (!requestedSignIn || requestedSignIn.consumed) return;
    const view = requestedSignIn.place === "browser" ? "browser" : "computer";
    pendingSignInView.current = requestedSignIn.threadId && requestedSignIn.threadId !== profileBot.threadId
      ? { threadId: requestedSignIn.threadId, view }
      : null;
    setPanelView(view); writeComputerPanelView(bot.id, view);
    if (view === "browser") setSignInRequest({ url: requestedSignIn.url, site: requestedSignIn.site, nonce: requestedSignIn.requestId, ...(requestedSignIn.expand ? { expand: true } : {}) });
    else if (requestedSignIn.expand) queueMicrotask(() => void takeControlNow.current(true));
    dispatch({ type: "signInFocusConsumed", requestId: requestedSignIn.requestId });
  }, [bot.id, dispatch, profileBot.threadId, requestedSignIn]);

  useEffect(() => {
    let alive = true;
    const dv = window.ogb?.desktopViewer;
    if (dv?.currentState) {
      void dv
        .currentState()
        .then((s) => {
          if (alive) setViewerOpen(s.open && s.contextId === bot.id);
        })
        .catch(() => {});
    }
    const off = dv?.onState((viewer) => {
      if (viewer.contextId === bot.id) setViewerOpen(viewer.open);
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [bot.id]);

  useAndroidTabFallback(bot.id, androidStatus, setPanelView);
  const cloudSupported = canWorkOnCloud(cloudEngineOf(selectedInstance));
  const botRoutines = state.routines
    .filter((routine) => routine.botId === bot.id)
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity));
  const cloudRoutineReady = Boolean(
    state.config?.box.configured &&
      boatCapableEngine(state.instances, bot.modelSelection.instanceId)?.snapshot.state === "available",
  );
  const activeRoutineRun = state.routineRuns.find(
    (run) => run.botId === bot.id && ["queued", "running", "waiting"].includes(run.status),
  );
  const computerStatusKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (panelView !== "computer") return;
    let alive = true;
    const statusKey = `${bot.id}|${bot.threadId}|${bot.computer ?? ""}|${bot.section ?? ""}|${Boolean(bot.autoStartVps)}|${bot.vpsAlias ?? ""}|${cloudBackend}|${retry}|${capabilitiesReady}|${localSelectable}|${isLinux}|${providerSupportsLocal}|${selectedInstance?.driverKind ?? ""}|${cloudSupported}|${state.config?.vps?.sshAlias ?? ""}|${computerSelectionPersisted}|${surfaceReady}|${canManageCloud}|${livePlace}`;
    const sameStatusTarget = computerStatusKeyRef.current === statusKey;
    computerStatusKeyRef.current = statusKey;
    if (!sameStatusTarget) {
      setResolvedComputerSelection(null);
      setTeamComputer(null);
      setPhase("checking");
      setPolledFrame(null);
      setPreviewError(null);
      setVpsStatus(null);
      setLocalFrame(null);
      setError(null);
    }
    // The selection may be optimistic: never let it choose a provider until the PATCH confirms server state.
    if (!computerSelectionPersisted || !surfaceReady) return;
    if (bot.computer === undefined) {
      setPhase("auto-unavailable");
      return;
    }

    if (bot.computer === "off") {
      setPhase("off");
      return;
    }
    if (bot.computer === "browser") {
      setPhase("browser");
      return;
    }
    if (bot.computer === "local") {
      if (!providerSupportsLocal) {
        setError(new LocalizedPanelError("computer.err.localEngine"));
      }
      setPhase(capabilitiesReady && localAvailable && providerSupportsLocal ? "local" : "local-unavailable");
      setResolvedComputerSelection({ botId: bot.id, threadId: bot.threadId, computer: bot.computer, cloudBackend });
      return;
    }
    if (bot.computer === "cloud" && !cloudSupported) {
      setPhase("error");
      return;
    }
    if (bot.computer !== "cloud" && !capabilitiesReady) return;
    if (cloudBackend === "vps") {
      api(threadPath("computer"))
        .then((rawStatus) => {
          if (!alive) return;
          const status: VpsComputerStatus = rawStatus;
          setVpsStatus(status);
          setResolvedComputerSelection({
            botId: bot.id,
            threadId: bot.threadId,
            computer: bot.computer,
            cloudBackend,
          });
          if (!status.configured) {
            setError(new LocalizedPanelError("computer.err.vpsAlias"));
            setPhase("vps-unconfigured");
            return;
          }
          if (status.ready) {
            setBoatState(status.container ?? null);
            setPhase("ready");
            return;
          }
          if (status.managed && status.container !== "missing" && !status.imageMatches) {
            setError(status.problem);
            setPhase("vps-incompatible");
            return;
          }
          if (canManageCloud) {
            setPhase("starting");
            return api(`/api/bots/${bot.id}/computer/provision`, { method: "POST" }).then((result) => {
              if (!alive) return;
              setBoatState(result.container ?? null);
              if (result.ready) {
                setResolvedComputerSelection({
                  botId: bot.id,
                  threadId: bot.threadId,
                  computer: bot.computer,
                  cloudBackend,
                });
                setPhase("ready");
              }
              else {
                setError(result.problem ?? new LocalizedPanelError("computer.err.vpsNotReady"));
                setPhase("error");
              }
            });
          }
          setBoatState(status.container ?? null);
          setError(
            bot.autoStartVps
              ? new LocalizedPanelError("computer.err.vpsAuto", status.problem, "computer.err.vpsNoContainer")
              : new LocalizedPanelError("computer.err.vpsManual", status.problem, "computer.err.vpsNoContainer"),
          );
          setPhase(status.container === "stopped" ? "vps-stopped" : "vps-unconfigured");
        })
        .catch((e) => {
          if (!alive) return;
          setError(e.message);
          setPhase("error");
        });
      return () => {
        alive = false;
      };
    }
    // Opening the panel only looks: it never creates or wakes a Boat.
    api(threadPath("computer"))
      .then((status) => {
        if (!alive) return;
        const action = resolveBoatPanelAction({
          computer: livePlace === "cloud" ? "cloud" : undefined,
          configured: Boolean(status.configured),
          boatState: typeof status.box?.state === "string" ? status.box.state : null,
          canUseCloud: cloudSupported,
          autoLocal: false,
          teamComputer: typeof status.teamComputer?.id === "string" && typeof status.teamComputer?.name === "string",
          busy: profileBot.busy,
        });
        setResolvedComputerSelection({
          botId: bot.id,
          threadId: bot.threadId,
          computer: bot.computer,
          cloudBackend,
        });
        if (!status.configured && bot.computer === "cloud" && !status.teamComputer) {
          setPhase("unconfigured");
          return;
        }
        if (action === "team-boat") {
          setTeamComputer({ id: status.teamComputer.id, name: status.teamComputer.name,
            botId: bot.id, section: bot.section?.trim() ?? "" });
          setBoatState(typeof status.box?.state === "string" ? status.box.state : status.configured ? "missing" : "unavailable");
          setError(typeof status.problem === "string" ? status.problem : null);
          setPhase("team-boat");
          return;
        }
        if (action === "attach-ready-boat" || (bot.computer === "cloud" && action === "show-ready-boat")) {
          setBoatState(typeof status.box?.state === "string" ? status.box.state : null);
          setPhase("ready");
          return;
        }
        setBoatState(typeof status.box?.state === "string" ? status.box.state : null);
        setPhase(action);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e.message);
        setPhase("error");
      });
    return () => {
      alive = false;
    };
  }, [
    bot.id,
    bot.threadId,
    bot.computer,
    bot.section,
    bot.autoStartVps, bot.vpsAlias,
    cloudBackend,
    retry,
    capabilitiesReady,
    localSelectable,
    isLinux,
    providerSupportsLocal,
    selectedInstance?.driverKind,
    cloudSupported,
    state.config?.vps?.sshAlias,
    panelView,
    computerSelectionPersisted,
    surfaceReady,
    canManageCloud,
    livePlace,
    threadPath,
  ]);

  useEffect(() => {
    if (phase !== "busy-boat") return;
    let alive = true;
    const check = () => {
      if (!profileBot.busy && livePlace === "cloud") {
        setRetry((n) => n + 1);
        return;
      }
      api(threadPath("computer"), { background: true })
        .then((status) => {
          if (!alive) return;
          const state = typeof status.box?.state === "string" ? status.box.state : null;
          setBoatState(state);
          if (isReadyBoatState(state)) setPhase("ready");
        })
        .catch(() => {});
    };
    const timer = window.setInterval(check, 5_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [phase, threadPath, profileBot.busy, livePlace]);

  const control = state.computerControl[bot.id] ?? { held: false, helpReason: null };
  const liveTarget = !computerStatusCurrent ? null
    : cloudPreviewReady && cloudBackend === "vps" ? `vps/${bot.id}` : null;
  const requestControl = useCallback(async (action: ComputerControlAction, controlLeaseId?: string) => {
    const snap = computerControlSnapshotSchema.parse(await api(threadPath("computer/control"), {
      method: "POST",
      body: JSON.stringify({ action, ...(controlLeaseId ? { controlLeaseId } : {}), ...(liveTarget ? { target: liveTarget } : {}) }),
    }));
    dispatch({
      type: "computerControl",
      botId: bot.id,
      held: snap.held === true,
      helpReason: snap.helpReason,
      help: snap.help,
    });
    return snap;
  }, [bot.id, dispatch, threadPath, liveTarget]);
  const takeover = useComputerTakeover({
    botId: bot.id, session: `${viewerConnectionKey}:${panelView}`, held: control.held, request: requestControl,
    viewerClose: liveTarget?.startsWith("vps/") ? threadPath("computer/viewer-close") : null,
  });
  const liveHere = takeover.here && Boolean(liveTarget);
  useEffect(() => { if (liveTarget) void loadLiveDesktop(); }, [liveTarget]);

  const pageVisible = usePageVisible();
  const lastLiveAt = useRef(0);
  const previewBusy = useRef(bot.busy);
  useEffect(() => { previewBusy.current = bot.busy; }, [bot.busy]);
  useEffect(() => {
    lastLiveAt.current = 0;
    if (!cloudPreviewReady) return;
    return listenLiveFrames({ screens: true,
      onFrame: (frame) => {
        if (frame.kind !== "screen" || frame.botId !== bot.id || frame.threadId !== bot.threadId) return;
        lastLiveAt.current = Date.now();
        setPolledFrame({ png: frame.png, mime: frame.mime ?? "image/png" });
        setPreviewError(null);
        setPreviewRefreshing(false);
      },
    });
  }, [cloudPreviewReady, bot.id, bot.threadId]);

  useEffect(() => {
    if (panelView !== "computer" || !cloudPreviewReady || viewerOpen || liveHere || !pageVisible || pending || controlPending) return;
    let inFlight = false;
    let lastAttemptAt = -Infinity;
    let retryDelay: number | null = null;
    let contentionSince: number | null = null;
    const controller = new AbortController();
    setPreviewError(null);
    setPreviewRefreshing(true);
    const shoot = async () => {
      if (inFlight || controller.signal.aborted) return;
      if (Date.now() - lastAttemptAt < (retryDelay ?? (previewBusy.current ? 4000 : 30_000))) return;
      if (previewBusy.current && Date.now() - lastLiveAt.current < 10_000) return;
      inFlight = true;
      retryDelay = null;
      const startedAt = Date.now();
      try {
        const { png, format } = await api(threadPath("computer/screenshot"), {
          method: "POST",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
        });
        if (!controller.signal.aborted && lastLiveAt.current <= startedAt) {
          if (typeof png !== "string" || !png.trim()) throw new LocalizedPanelError("computer.err.emptyFrame");
          setPolledFrame({ png, mime: format === "jpeg" ? "image/jpeg" : "image/png" });
          setPreviewError(null);
          setPreviewRefreshing(false);
          contentionSince = null;
        }
      } catch (e) {
        if (!controller.signal.aborted && lastLiveAt.current <= startedAt) {
          if (e instanceof ApiError && isRemoteScreenshotContention(e)) {
            retryDelay = 1000;
            contentionSince ??= Date.now();
            const prolonged = Date.now() - contentionSince >= 10_000;
            setPreviewError(prolonged ? e : null);
            setPreviewRefreshing(!prolonged);
          } else {
            contentionSince = null;
            setPreviewRefreshing(false);
            setPreviewError(e instanceof Error && e.name === "TimeoutError"
              ? new LocalizedPanelError("computer.err.frameTimeout")
              : e instanceof Error ? e : new LocalizedPanelError("computer.err.screenUnavailable"));
          }
        }
      } finally {
        inFlight = false;
        lastAttemptAt = Date.now();
      }
    };
    void shoot();
    const timer = setInterval(shoot, 1000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [panelView, cloudPreviewReady, threadPath, cloudBackend, viewerOpen, liveHere, pageVisible, pending, controlPending, previewRetry]);

  // The first capture attempt is what makes macOS show the Screen Recording prompt (no reliable pre-grant on macOS
  // 15+), so repeated empty frames mean denied.
  const [localMisses, setLocalMisses] = useState(0);
  useEffect(() => {
    if (panelView !== "computer" || phase !== "local" || !computerStatusCurrent || !window.ogb || isLinux || !pageVisible) return;
    let alive = true;
    setLocalMisses(0);
    const shoot = async () => {
      try {
        const url = await window.ogb!.screenFrame();
        if (alive && url) setLocalFrame(url);
        else if (alive) setLocalMisses((n) => n + 1);
      } catch {
        if (alive) setLocalMisses((n) => n + 1);
      }
    };
    void shoot();
    const timer = setInterval(shoot, bot.busy ? 3000 : 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [panelView, phase, computerStatusCurrent, isLinux, pageVisible, bot.busy, bot.id, bot.threadId]);

  const frameSrc = !computerStatusCurrent ? null
    : phase === "local" && !isLinux
      ? localFrame
      : cloudPreviewReady || (bot.computer === "cloud" && phase === "starting")
        ? polledFrame && `data:${polledFrame.mime};base64,${polledFrame.png}`
        : null;
  const previewOpensDesktop = Boolean(frameSrc && (liveTarget || cloudPreviewReady));

  const rawSignInHelp = control.help ?? null;
  const signInHelp = isBlankChat || (rawSignInHelp && rawSignInHelp.botId === bot.id && rawSignInHelp.threadId !== bot.threadId)
    ? null
    : rawSignInHelp;
  const signInAsker = signInHelp ? state.bots.find((candidate) => candidate.id === signInHelp.botId)?.name ?? bot.name : bot.name;
  const hasDesktopSurface = Boolean(bot.computer && isComputerPlace(bot.computer));
  const activeScreenTarget = resolveActiveScreenSurface({
    messages: bot.messages,
    browserEnabled,
    hasDesktopSurface,
    helpPlace: signInHelp?.place ?? null,
    resolvedPlace: bot.computer,
    liveDesktopHeld: liveHere,
  });
  const externalBrowserMode = state.config?.browserEngine?.mode === "external";
  // The Screen tab's preview stays attached across tab switches, so returning to it shows the frame it already had.
  const browserPreviewWanted = !externalBrowserMode && !isBlankChat && browserEnabled && !liveHere
    && (activeScreenTarget === "browser" || (!hasDesktopSurface && bot.computer !== "off"));
  const browserActivityKey = latestBrowserActivityKey(bot.messages, signInHelp?.place ?? null);
  const browserPreview = useScreenBrowserPreview({
    botId: bot.id,
    threadId: bot.threadId,
    profile: bot.browserProfile ?? null,
    active: browserPreviewWanted,
    visible: panelView === "computer",
    activityKey: browserActivityKey,
  });
  const showingLiveBrowser = browserPreviewWanted && browserPreview.visible;
  const browserHolder: ScreenBrowserControlHolder = browserPreview.controlHolder ?? (browserPreview.aiHasControl === false ? "you" : "ai");
  useEffect(() => {
    let alive = true;
    api(threadPath("computer/control"))
      .then((raw) => {
        if (!alive) return;
        const snap = computerControlSnapshotSchema.parse(raw);
        dispatch({
          type: "computerControl",
          botId: bot.id,
          held: snap.held === true,
          helpReason: snap.helpReason,
          help: snap.help,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot.id, threadPath]);

  const setNativeBrowserControl = useCallback(async (): Promise<boolean> => true, []);

  const transitionControl = useCallback(async (action: ComputerControlAction) => {
    // Security: every computer surface must gate Electron's direct browser host; the server hold is bot-wide, and a
    // shell-capable agent could otherwise bypass the server proxy while the person drives.
    return transitionComputerControlLease({
      action,
      syncNativeBrowser: panelView !== "browser",
      requestControl,
      setNativeBrowserControl,
    });
  }, [panelView, requestControl, setNativeBrowserControl]);

  const controlAction = useCallback(async (action: ComputerControlAction): Promise<boolean> => {
    setControlPending(true);
    setError(null);
    try {
      await transitionControl(action);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    } finally {
      setControlPending(false);
    }
  }, [transitionControl]);

  const bannerTakesControl = Boolean(signInHelp && signInHelp.place !== "browser" && signInHelp.place !== "local" &&
    (cloudPreviewReady || currentTeamComputer));
  const signInBanner = (take?: () => void) => signInHelp && (
    <SignInBanner
      help={signInHelp}
      askerName={signInAsker}
      takeControl={take && { onClick: take, disabled: controlPending || pending === "join", pending: pending === "join" }}
      onError={setError}
    />
  );

  const openDesktop = async () => {
    const controller = new AbortController();
    desktopJoin.current = controller;
    const ownsConnection = () => !controller.signal.aborted && viewerConnection.current === viewerConnectionKey;
    setPending("join");
    setControlPending(true);
    setError(null);
    try {
      await openProviderDesktop({
        botId: bot.id, title: t("computer.viewerTitle", { name: bot.name }), request: requestControl,
        join: (signal) => api(threadPath("computer/join"), { method: "POST", signal: AbortSignal.any([controller.signal, signal]) }),
        current: ownsConnection,
      });
    } catch (e) {
      if (ownsConnection()) setError(e instanceof Error ? e : String(e));
    } finally {
      if (desktopJoin.current === controller) {
        desktopJoin.current = null;
        setPending(null);
        setControlPending(false);
      }
    }
  };

  const takeBlocked = pending === "join";
  const takeControl = async (expand = false) => {
    if (!liveTarget) return cloudPreviewReady ? openDesktop() : undefined;
    if (takeover.here) return takeover.setExpanded(expand || takeover.expanded);
    setControlPending(true);
    setError(null);
    try {
      await takeover.take(expand);
    } catch (cause) {
      setError(cause instanceof Error ? cause : String(cause));
    } finally {
      setControlPending(false);
    }
  };
  takeControlNow.current = takeControl;
  const handBack = async () => {
    setError(null);
    void window.ogb?.desktopViewer?.close(bot.id);
    await takeover.handBack().catch((cause) => setError(cause instanceof Error ? cause : String(cause)));
  };

  const run = (kind: "sleep" | "provision") => {
    setPending(kind);
    setError(null);
    api(`/api/bots/${bot.id}/computer/${kind}`, { method: "POST" })
      .then((result) => {
        if (kind === "provision") {
          setBoatState(result.container ?? null);
          if (result.ready) {
            if (bot.computer === "cloud") {
              setResolvedComputerSelection({ botId: bot.id, threadId: bot.threadId, computer: bot.computer, cloudBackend });
            }
            setPhase("ready");
          }
          else {
            setError(result.problem ?? new LocalizedPanelError("computer.err.vpsNotReady"));
            setPhase("error");
          }
        }
        if (kind === "sleep") {
          setResolvedComputerSelection(null);
          setBoatState(cloudBackend === "vps" ? "stopped" : "archived");
          if (cloudBackend === "vps") setPhase("vps-stopped");
          else setPhase(canManageCloud ? "cloud-asleep" : "show-sleeping-boat");
        }
      })
      .catch((e) => {
        setError(e.message);
      })
      .finally(() => setPending(null));
  };

  const startCloudComputer = () => {
    setPending("provision");
    setError(null);
    setPhase("starting");
    api(`/api/bots/${bot.id}/computer/provision`, { method: "POST" })
      .then((result) => {
        setBoatState(result.state ?? null);
        setResolvedComputerSelection({ botId: bot.id, threadId: bot.threadId, computer: bot.computer, cloudBackend });
        setPhase("ready");
      })
      .catch((e) => {
        if (isActiveTurnRefusal(e)) {
          setPhase("busy-boat");
          return;
        }
        setError(e.message);
        setPhase("error");
      })
      .finally(() => setPending(null));
  };

  const replaceVpsComputer = async () => {
    if (!window.confirm(t("computer.confirm.replaceVps", { name: bot.name }))) return;
    setPending("vps-replace");
    setError(null);
    try {
      await api(`/api/bots/${bot.id}/computer/remove`, { method: "POST", body: "{}" });
      const result: VpsComputerStatus = await api(`/api/bots/${bot.id}/computer/provision`, {
        method: "POST",
        body: "{}",
      });
      setVpsStatus(result);
      setBoatState(result.container ?? null);
      if (result.ready && bot.computer === "cloud") {
        setResolvedComputerSelection({ botId: bot.id, threadId: bot.threadId, computer: bot.computer, cloudBackend });
      }
      setPhase(result.ready ? "ready" : "error");
      if (!result.ready) setError(result.problem ?? new LocalizedPanelError("computer.err.vpsReplaceNotReady"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase("error");
    } finally {
      setPending(null);
      setRetry((n) => n + 1);
    }
  };

  const openConnectionSettings = () => dispatch(openKeySettings("vps"));
  const vpsPhase = computerStatusCurrent && (phase === "vps-unconfigured" || phase === "vps-stopped" || phase === "vps-incompatible");
  const canProvisionVps = computerStatusCurrent && canManageCloud && (phase === "vps-stopped" || (phase === "vps-unconfigured" && Boolean(vpsStatus?.configured)));
  const canReplaceVps = computerStatusCurrent && canManageCloud && phase === "vps-incompatible" && Boolean(vpsStatus?.managed);

  const browserCanTurnOn = browserAvailableHere || state.config?.browserEngine?.installable === true;
  const [browserTurningOn, setBrowserTurningOn] = useState(false);
  const turnOnBrowser = async () => {
    if (browserTurningOn) return;
    setBrowserTurningOn(true);
    setError(null);
    try {
      if (!builtInBrowserEnabled(state.config)) {
        const config: ConfigStatus = await api("/api/config", {
          method: "PATCH",
          body: JSON.stringify({ features: { browser: true } }),
        });
        dispatch({ type: "configStatus", config });
      }
      if (profileBot.browser === false) dispatch({ type: "updateBot", botId: profileBot.id, patch: { browser: true } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.experimental.error"));
    } finally {
      setBrowserTurningOn(false);
    }
  };

  const turnOffBrowser = () => {
    setError(null);
    dispatch({ type: "updateBot", botId: profileBot.id, patch: { browser: false } });
  };
  const browserSwitchRow = (
    <div data-testid="browser-switch-row" className="computer-surface-card mb-3 flex shrink-0 items-center gap-3 rounded-xl px-3.5 py-2.5">
      <BrowserWindowIcon size={17} className="shrink-0 text-ink-secondary" />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-ink">{t("computer.browserSwitch.title", { name: bot.name })}</div>
        {!browserCanTurnOn && <div className="text-[12px] text-ink-secondary">{browserUnavailableReason(state.config)}</div>}
      </div>
      <Switch
        checked={browserEnabled}
        disabled={browserTurningOn || (!browserEnabled && !browserCanTurnOn)}
        aria-label={t("computer.browserSwitch.title", { name: bot.name })}
        onClick={() => (browserEnabled ? turnOffBrowser() : void turnOnBrowser())}
      />
    </div>
  );

  const busyBoat = busyBoatView(boatState, profileBot.busy === true);
  const cloudComputer: PlaceFacts["computer"] = !computerStatusCurrent || livePlace !== "cloud" || cloudBackend !== "box" ? undefined
    : phase === "starting" ? "starting"
      : phase === "busy-boat" ? (busyBoat.spinner ? "starting" : busyBoat.line === "computer.cloud.asleep" ? "asleep" : "none")
        : phase === "ready" ? "on"
          : boatState === "archived" || boatState === "stopped" ? "asleep" : undefined;
  const viewOf = (place: PlaceFacts["place"], refusal?: PlaceFacts["refusal"]): PlaceView => placeViewFor({
    ...placeFacts({
      bot, place, seat: placeSeat, config: state.config, instances: state.instances,
      local: { ready: localSelectable, reason: localDisabledReason ?? t("computer.unavailableLocal") },
      ...(place === "cloud" ? { computer: cloudComputer } : {}),
      ...(place === "auto" && currentTeamComputer ? { teamComputer: currentTeamComputer.name } : {}),
    }),
    ...(refusal ? { refusal } : {}),
  });
  const cloudRefused = bot.computer === "cloud" && cloudBackend === "box" && phase === "error" && error && !(error instanceof LocalizedPanelError)
    ? panelCloudRefusal(error, errorText ?? "", false)
    : undefined;
  const cloudView = viewOf("cloud", cloudRefused);
  const autoView = viewOf("auto");
  const localHidden = pageOnRemoteServer(capabilities);
  const placeOptions = worksOnChoices(state.config, capabilities).map(([mode, labelKey, descriptionKey, Icon]) => {
    const selected = worksOnSelected(mode, profileBot.computer, capabilities);
    const view = mode === null ? autoView : mode === "cloud" ? cloudView : viewOf(mode);
    const disabled = placeBlocked(view);
    const issue = placeHasIssue(view);
    const unavailableTitle = issue ? view.line : mode === "browser" ? t("computer.browserOnlyTitle") : undefined;
    return { mode, labelKey, descriptionKey, Icon, simpleLabel: worksOnSimpleLabel(mode ?? undefined, capabilities.host.platform), selected, disabled, unavailableTitle, view, issue };
  });
  const worksOnView = placeOptions.find(({ selected }) => selected)?.view ?? autoView;
  const selectedPlaceOption = placeOptions.find(({ selected }) => selected);
  const selectedPlaceLabel = selectedPlaceOption?.simpleLabel ?? t(placeLabelKey(profileBot.computer ?? "auto"));
  const nonAutoPlaceCount = placeOptions.filter((option) => option.mode !== null).length;
  const runPlaceAction = (id: PlaceActionId) => {
    if (id === "start" || id === "wake") return startCloudComputer();
    if (id === "try-again") return setRetry((n) => n + 1);
    if (id === "turn-on-browser") return void turnOnBrowser();
    openPlaceAction(id, { botId: profileBot.id, threadId: profileBot.threadId }, dispatch);
  };
  const panelOffers = (id: PlaceActionId | undefined): id is PlaceActionId => Boolean(id) && id !== "watch" && id !== "open-computer-panel"
    && ((id !== "start" && id !== "wake") || (canManageCloud && !profileBot.busy));
  const placeActionButton = (view: PlaceView, className = SCREEN_CTA_CLS) =>
    view.action && panelOffers(view.action.id) ? (
      <button type="button" data-testid="place-action" onClick={() => runPlaceAction(view.action!.id)} className={className}>
        {view.action.label}
      </button>
    ) : null;
  const selectPlace = (mode: (typeof placeOptions)[number]["mode"]) => {
    if ((mode === null && profileBot.computer === undefined) || mode === profileBot.computer) return;
    if (mode === "local" && approvalModeFor(profileBot) === "auto") {
      setLocalAutoWarningTarget(bot.id);
    }
    else if (mode === "browser") updateComputerSelection({ computer: mode, browser: true });
    else updateComputerSelection({ computer: mode });
  };
  const unpinToWorksOn = () => {
    if (profileBot.computer === "local" && localHidden) updateComputerSelection({ computer: null });
    dispatch({ type: "updateTask", botId: profileBot.id, threadId: profileBot.threadId, patch: { surface: null } });
  };
  const heldPin = livePin && profileBot.computer !== "off" && livePin !== profileBot.computer ? livePin : undefined;

  const isEmptyScreen = !showingLiveBrowser
    && !(liveHere && liveTarget)
    && !(cloudPreviewReady || (bot.computer === "cloud" && phase === "starting"))
    && !frameSrc;

  const screenStatus = (() => {
    if (liveHere) return { label: t("computer.inControl"), active: true };
    if (showingLiveBrowser) return { label: t("computer.badge.browser"), active: true };
    if (phase === "off") return { label: t("computer.badge.off"), active: false };
    if (currentTeamComputer) return { label: autoView.short, active: true };
    if (phase === "local") return { label: worksOnSimpleLabel("local", capabilities.host.platform), active: true };
    if (phase === "local-unavailable") return { label: worksOnSimpleLabel("local", capabilities.host.platform), active: false };
    if (!profileBot.computer) return { label: t("computer.badge.auto"), active: phase !== "error" && phase !== "auto-unavailable" };
    if (profileBot.computer === "browser") return { label: t("computer.badge.browser"), active: browserEnabled };
    if (profileBot.computer === "cloud") {
      return {
        label: cloudBackend === "vps" ? t("computer.badge.vps") : t("computer.badge.cloud"),
        active: phase === "ready" || phase === "starting" || phase === "cloud-new" || phase === "cloud-asleep"
          || phase === "show-ready-boat" || phase === "show-sleeping-boat",
      };
    }
    return { label: t("computer.badge.auto"), active: true };
  })();

  const renderEmptyScreenIcon = () => {
    if (phase === "checking" || phase === "starting" || (phase === "busy-boat" && busyBoat.spinner) || (phase === "local" && !isLinux)) {
      return <Loader2 size={22} className="animate-spin text-ink-secondary" />;
    }
    if (phase === "off") return <ScreenOffIcon size={28} className="text-ink/45" />;
    if (phase === "browser") return <BrowserWindowIcon size={28} className="text-ink/85" />;
    if (phase === "local" || phase === "local-unavailable") return <LocalMacIcon size={28} className="text-ink/85" />;
    if (phase === "auto-unavailable" || (phase === "error" && bot.computer !== "cloud")) {
      return <AutoPlaceIcon size={28} className="text-ink/75" />;
    }
    return <CloudDesktopIcon size={28} className="text-ink/85" />;
  };

  const tabClass = (active: boolean) => cn(
    "computer-tab-item flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] transition-all duration-150 motion-reduce:transition-none @max-[28rem]/paneltabs:[&>svg]:hidden @max-[22rem]/paneltabs:px-2",
    active ? "computer-tab-active font-medium text-ink" : "text-ink-secondary hover:text-ink",
  );

  const chooseTab = (view: ComputerPanelView) => {
    if (view === "browser") setError(null);
    selectPanelView(view);
  };

  const emptyState = {
    checking: t("computer.phase.checking"),
    starting: cloudBackend === "vps" ? t("computer.phase.starting") : cloudView.line,
    "busy-boat": cloudView.line,
    unconfigured: cloudView.line,
    "auto-unavailable": autoView.line,
    "team-boat": autoView.line,
    "show-ready-boat": t("computer.phase.showReadyBoat"),
    "show-sleeping-boat": t("computer.phase.showSleepingBoat"),
    "show-pending-boat": t("computer.phase.showPendingBoat"),
    "cloud-new": cloudView.line,
    "cloud-asleep": cloudView.line,
    "vps-unconfigured": t("computer.phase.vpsUnconfigured"),
    "vps-incompatible": t("computer.phase.vpsIncompatible"),
    "vps-stopped": t("computer.phase.vpsStopped"),
    "local-unavailable": localDisabledReason ?? t("computer.phase.localUnavailable"),
    browser: viewOf("browser").line,
    off: viewOf("off").line,
    error: bot.computer === "cloud" && (cloudRefused || placeBlocked(cloudView)) ? cloudView.line : t("computer.phase.error"),
  } satisfies Record<Exclude<Phase, "ready" | "local">, string>;

  return (
    <>
    <aside
      className={cn(
        !frameShown.current && "animate-panel-in",
        "relative flex h-full shrink-0 flex-col border-l border-hairline/40 bg-panel",
        "max-md:absolute max-md:inset-0 max-md:z-40 max-md:w-full!",
      )}
      ref={panelRef}
      data-computer-panel
      style={{ width: panelWidth }}
    >
      <div
        ref={separatorRef}
        role="separator"
        aria-orientation="vertical"
        aria-label={t("computer.resizeAria")}
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={maxWidth}
        aria-valuenow={separatorWidth ?? undefined}
        tabIndex={0}
        onKeyDown={onSeparatorKeyDown}
        onPointerDown={onResizeStart}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeEnd}
        onPointerCancel={onResizeEnd}
        className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize hover:bg-accent/40 focus-visible:bg-accent/60 max-md:hidden"
      />
      {/* ml-1.5 keeps the drag region clear of the resize handle: a later drag region in the DOM wins. */}
      <div {...dragProps} className="@container/paneltabs ml-1.5 py-3 pl-2.5 pr-4">
        <div className="relative flex min-h-7 items-center justify-center">
          {advanced && (
            <button
              onClick={() => {
                releaseComputerPanelFocus(panelRef.current, bot.id);
                dispatch({ type: "toggleComputer", open: false });
                dispatch({ type: "toggleSettings", open: true, section: "access" });
              }}
              className="absolute left-0 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink"
              title={t("computer.botSettings")}
            >
              <Settings size={16} />
            </button>
          )}
          <div className="computer-tab-track mx-9 flex min-w-0 touch-pan-x gap-0.5 overflow-x-auto whitespace-nowrap rounded-full p-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-tour="computer-tabs" data-testid="computer-tabs" role="tablist" aria-label={t("computer.tabsAria")} onWheel={scrollTabsWithWheel} onKeyDown={(event) => moveBetweenTabs(event, panelTabs, chooseTab)}>
            {panelTabs.map((view) => {
              const { Icon, label, tour } = PANEL_TABS[view];
              return (
                <button key={view} type="button" data-tour={tour} {...panelTabProps(view, view === panelView)} title={t(label)} onClick={() => chooseTab(view)} className={tabClass(view === panelView)}>
                  <Icon size={13} /> {t(label)}
                </button>
              );
            })}
          </div>
          <button
            data-computer-panel-close
            onClick={() => {
              releaseComputerPanelFocus(panelRef.current, bot.id);
              dispatch({ type: "toggleComputer", open: false });
            }}
            className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink"
            aria-label={t("computer.close")}
            title={t("computer.close")}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-1">
        {panelView === "routines" && (
          <div {...tabPanelProps("routines")} className={cn("col-start-1 row-start-1 min-w-0 min-h-0 overflow-y-auto px-4 pb-4", TAB_PANEL_FOCUS)}>
            <RoutinesSection key={bot.id} bot={bot} routines={botRoutines} runs={state.routineRuns} defaultRunOn={cloudRoutineReady ? "cloud" : "maus"} />
          </div>
        )}
        {browserTabKept && (
          <div {...tabPanelProps("browser")} className={cn("col-start-1 row-start-1 min-w-0 flex min-h-0 flex-col overflow-y-auto px-4 pb-4 pt-2.5", TAB_PANEL_FOCUS, panelView !== "browser" && "invisible")}>
            {browserSwitchRow}
            {signInHelp?.place === "browser" && <div className="-mt-1 mb-3">{signInBanner()}</div>}
            <BrowserPanel bot={bot} signIn={signInRequest} page={pageRequest} active={panelView === "browser"} onMaterializeNewChat={() => { preserveBlankView.current = true; }} />
            {errorText && (
              <div role="alert" className="mt-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
                {errorText}
              </div>
            )}
          </div>
        )}
        {panelView === "browser" && !browserEnabled && (
          <div {...tabPanelProps("browser")} className={cn("col-start-1 row-start-1 min-w-0 overflow-y-auto px-4 pb-5 pt-2.5", TAB_PANEL_FOCUS)} data-testid="browser-off">
            {browserSwitchRow}
            <div className="computer-screen-frame mt-2 flex flex-col items-center gap-3 rounded-xl px-6 py-8 text-center" data-screen-empty="true">
              <BrowserWindowIcon size={24} className="text-ink-secondary" />
              <div className="text-[14px] font-medium text-ink">{t("computer.browserOff.title")}</div>
              <p className="text-[12px] leading-5 text-ink-secondary">
                {browserCanTurnOn ? t("computer.browserOff.body", { name: bot.name }) : browserUnavailableReason(state.config)}
              </p>
              {errorText && (
                <div role="alert" className="w-full rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
                  {errorText}
                </div>
              )}
            </div>
          </div>
        )}
        {panelView === "data" && (
          <div {...tabPanelProps("data")} className={cn("col-start-1 row-start-1 min-w-0 flex min-h-0 flex-col overflow-hidden", TAB_PANEL_FOCUS)}>
            <Suspense fallback={<div className="flex flex-1 items-center justify-center text-[13px] text-ink-secondary" role="status">{t("data.loading")}</div>}>
              <DataPanel key={bot.id} bot={bot} requestedCard={dataRequest} />
            </Suspense>
          </div>
        )}
        {panelView === "files" && (
          <div {...tabPanelProps("files")} className={cn("col-start-1 row-start-1 min-w-0 flex min-h-0 flex-col", TAB_PANEL_FOCUS)}>
            <ComputerFilesPane bot={bot} />
          </div>
        )}
        {panelView === "android" && androidConnected && (
          <div {...tabPanelProps("android")} className={cn("col-start-1 row-start-1 min-w-0 overflow-y-auto px-4 pt-2", TAB_PANEL_FOCUS)}>
            <AndroidDevicePanel status={androidStatus} serverPhones={usbPhoneTakeoverEnabled(state.config)} />
          </div>
        )}
        <div {...tabPanelProps("computer")} className={cn("col-start-1 row-start-1 min-w-0 min-h-0 overflow-y-auto px-4 pb-5 pt-1", TAB_PANEL_FOCUS, panelView !== "computer" && "invisible")}>
            <div className="mb-2 mt-1 flex items-center justify-between gap-2 px-0.5">
              <div className={SECTION_TITLE}>{t("computer.screenOf", { name: bot.name })}</div>
              {!isEmptyScreen && (
                <div className="flex items-center gap-1.5 text-[11px] text-ink-secondary">
                  {showingLiveBrowser ? (
                    <span data-screen-active-badge="browser" className={cn("flex items-center gap-1.5 font-medium", browserHolder !== "ai" ? "text-warning" : "text-ink-secondary")}>
                      <span className={cn("size-1.5 rounded-full", browserHolder !== "ai" ? "bg-warning animate-pulse" : "bg-success")} aria-hidden="true" />
                      {browserHolder === "you"
                        ? `${t("vm.dest.browser")} · ${t("browser.control.badgeYou")}`
                        : browserHolder === "elsewhere"
                          ? `${t("vm.dest.browser")} · ${t("browser.control.elsewhere")}`
                          : t("vm.dest.browser")}
                    </span>
                  ) : (
                    <>
                      {currentTeamComputer && <span>{autoView.short}</span>}
                      {phase === "local" && <span>{t("computer.badge.local")}</span>}
                      {liveHere && <span className="flex items-center gap-1.5 font-medium text-ink"><span className="size-1.5 rounded-full bg-success" />{t("computer.inControl")}</span>}
                      {(phase === "show-ready-boat" || phase === "show-sleeping-boat" || phase === "show-pending-boat") && (
                        <span>{t("computer.badge.autoBoat")}</span>
                      )}
                      {computerStatusCurrent && bot.computer === "cloud" && cloudBackend === "vps" && (phase === "ready" || phase === "starting") && !liveHere && <span>{t("computer.badge.vps")}</span>}
                    </>
                  )}
                </div>
              )}
            </div>
          <div
            data-screen-frame
            data-screen-empty={isEmptyScreen ? "true" : undefined}
            className={cn(
              "computer-screen-frame relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-xl",
              liveHere && "ring-2 ring-ink/80",
            )}
          >
            {isEmptyScreen && (
              <span
                data-screen-status-pill
                className="computer-status-pill absolute start-3 top-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    screenStatus.active ? "bg-success" : "bg-ink-tertiary/45",
                  )}
                  aria-hidden="true"
                />
                {screenStatus.label}
              </span>
            )}
            {browserPreviewWanted && (
              <ScreenBrowserPreview
                canvasRef={browserPreview.canvasRef}
                visible={showingLiveBrowser}
                botName={bot.name}
                aiControlling={showingLiveBrowser && browserPreview.aiHasControl && (browserConversationActive(bot, state.groups, state.bots) || browserPreview.agentWorking)}
                onOpen={() => selectPanelView("browser")}
              />
            )}
            {!showingLiveBrowser && (liveHere && liveTarget ? (
              <Suspense fallback={<Loader2 size={18} className="animate-spin text-ink-secondary" />}>
                <LiveDesktop
                  target={liveTarget} threadId={bot.threadId} name={bot.name} poster={frameSrc} botId={bot.id}
                  expanded={takeover.expanded} onExpandedChange={takeover.setExpanded}
                  onHandBack={() => void handBack()} handingBack={takeover.handingBack}
                  onUnreachable={() => { takeover.leave(); setError(new LocalizedPanelError("computer.err.openDesktop")); }}
                />
              </Suspense>
            ) : cloudPreviewReady || (bot.computer === "cloud" && phase === "starting") ? (
              <CloudScreenPreview
                key={`${bot.id}:${bot.threadId}:${bot.computer}:${cloudBackend}`}
                src={frameSrc}
                name={bot.name}
                error={panelErrorText(previewError)}
                refreshing={previewRefreshing}
                retry={previewRetry}
                starting={phase === "starting"}
                opening={pending === "join"}
                disabled={controlPending}
                onOpen={() => void takeControl()}
                onRetry={(discardFrame) => {
                  lastLiveAt.current = 0;
                  if (discardFrame) setPolledFrame(null);
                  setPreviewError(null);
                  setPreviewRefreshing(true);
                  setPreviewRetry((n) => n + 1);
                }}
              />
            ) : frameSrc && previewOpensDesktop ? (
              <button
                type="button"
                onClick={() => void takeControl()}
                disabled={controlPending || pending === "join"}
                className="group relative flex h-full w-full cursor-pointer items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-wait"
                aria-label={t("computer.openLiveDesktopAria", { name: bot.name })}
                title={t("computer.openLiveDesktop")}
              >
                <img
                  src={frameSrc}
                  alt={t("computer.screenOf", { name: bot.name })}
                  className="h-full w-full object-contain transition group-hover:brightness-75 group-focus-visible:brightness-75"
                />
                <span className="pointer-events-none absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white opacity-80 shadow-sm backdrop-blur-xs transition group-hover:opacity-100 group-focus-visible:opacity-100 touch:opacity-100">
                  {pending === "join" ? <Loader2 size={12} className="animate-spin" /> : <Maximize2 size={12} />}
                  {t("computer.open")}
                </span>
              </button>
            ) : frameSrc ? (
              <img
                src={frameSrc}
                alt={t("computer.screenOf", { name: bot.name })}
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center gap-2.5 px-6 pt-3 text-center text-ink-secondary">
                {renderEmptyScreenIcon()}
                <span className="sr-only">
                  {currentTeamComputer
                    ? autoView.line
                    : cloudPreviewReady
                    ? t("computer.waitingFrame")
                    : phase === "ready"
                      ? t("computer.autoChooseCloudOpen")
                    : phase === "local"
                      ? isLinux
                        ? t("computer.linuxReady")
                        : isMac && localMisses >= 3
                        ? t("computer.needsScreenPerm")
                        : t("computer.capturingLocal")
                      : emptyState[phase]}
                </span>
                {currentTeamComputer && placeActionButton(autoView)}
                {bot.computer === "cloud" && (phase === "unconfigured" || phase === "error") && cloudView.action?.id !== "add-boat-key" && placeActionButton(cloudView)}
                <ResetCloudComputerButton botId={bot.id} botName={bot.name} onReset={() => { setError(null); setRetry((n) => n + 1); }} view={{ computer: bot.computer, cloudBackend, canManage: canManageCloud, busy: profileBot.busy === true, pending: pending !== null, phase, boatState, refusal: cloudRefused?.state }} />
                {phase === "local" && isMac && localMisses >= 3 && (
                  <button
                    onClick={() => window.ogb?.permOpenSettings?.("screen")}
                    className={SCREEN_CTA_CLS}
                  >
                    {t("computer.openSettings")}
                  </button>
                )}
                {phase === "browser" && browserEnabled && (
                  <button
                    onClick={() => selectPanelView("browser")}
                    className={SCREEN_CTA_CLS}
                  >
                    {t("computer.openBrowserTab")}
                    <ChevronRight size={13} className="opacity-65 rtl:-scale-x-100" aria-hidden="true" />
                  </button>
                )}
                {(phase === "show-ready-boat" || phase === "show-sleeping-boat" || phase === "show-pending-boat") && (
                  <button
                    type="button"
                    onClick={() => updateComputerSelection({ computer: "cloud" })}
                    className={SCREEN_CTA_CLS}
                  >
                    {phase === "show-sleeping-boat"
                      ? t("computer.chooseCloudWake")
                      : phase === "show-ready-boat"
                        ? t("computer.chooseCloudOpen")
                        : t("computer.chooseCloudManage")}
                  </button>
                )}
                {pending === null && (phase === "cloud-new" || phase === "cloud-asleep") && placeActionButton(cloudView)}
                {!advanced && vpsPhase && (
                  <>
                    <p className="text-[12px]">{t("computer.simple.needsSetup", { name: bot.name })}</p>
                    {!canProvisionVps && !canReplaceVps && <button type="button"
                      onClick={SIMPLE_ONLY ? openConnectionSettings : () => setAdvancedMode(true)}
                      className={SCREEN_CTA_CLS}
                    >
                      {t(SIMPLE_ONLY ? "computer.openVpsSettings" : "computer.simple.showAdvanced")}
                    </button>}
                  </>
                )}
                {advanced && computerStatusCurrent && (phase === "vps-unconfigured" || phase === "vps-stopped") && (
                  <button
                    onClick={openConnectionSettings}
                    className={SCREEN_CTA_CLS}
                  >
                    {t("computer.openVpsSettings")}
                  </button>
                )}
                {canProvisionVps && (
                  <button
                    onClick={() => run("provision")}
                    disabled={pending === "provision"}
                    className={SCREEN_CTA_CLS}
                  >
                    {pending === "provision" && <Loader2 size={13} className="me-1 inline animate-spin" />}
                    {phase === "vps-stopped" ? t("computer.startVps") : t("computer.prepareVps")}
                  </button>
                )}
                {canReplaceVps && (
                  <button
                    onClick={() => void replaceVpsComputer()}
                    disabled={pending === "vps-replace"}
                    className="computer-action-primary mt-2 inline-flex h-[30px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium disabled:opacity-50"
                  >
                    {pending === "vps-replace" && <Loader2 size={13} className="animate-spin" />}
                    {t("computer.replaceVps")}
                  </button>
                )}
              </div>
            ))}
          </div>

          {errorText && !cloudRefused && (
            <div className="mt-2.5 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
              {errorText}
            </div>
          )}
          {(boatKeyShown || (phase === "unconfigured" && cloudView.action?.id === "add-boat-key")) && (
            <div data-boat-key className="computer-surface-card mt-3 rounded-xl">
              <KeyRow id="box" via="computer_panel" compact className="p-3.5"
                onSaved={(configured) => { setBoatKeyShown(true); if (configured) setRetry((n) => n + 1); }}
              />
            </div>
          )}
          {advanced && phase === "vps-unconfigured" && (
            <div className="computer-surface-card mt-3 rounded-xl p-4">
              <div className="mb-3 text-[13px] text-ink-secondary">
                {t("computer.vpsAliasHint")}
              </div>
              <button
                onClick={openConnectionSettings}
                className={PANEL_ACTION_BTN_CLS}
              >
                {t("computer.openVpsSettings")}
              </button>
            </div>
          )}

          {showingLiveBrowser && browserHolder !== "ai" && (
            <ScreenBrowserControlBanner botId={bot.id} threadId={bot.threadId} botName={bot.name} holder={browserHolder} onOpenBrowser={() => selectPanelView("browser")} />
          )}
          {signInHelp && signInHelp.place !== "browser" && signInBanner(bannerTakesControl && !control.held
            ? () => cloudPreviewReady ? void takeControl() : void controlAction("take")
            : undefined)}
          {(cloudPreviewReady || currentTeamComputer) && control.held && (
            <div className="computer-surface-card mt-3 rounded-xl p-3.5">
              <div className="text-[13px] leading-relaxed text-ink">
                {t("computer.youHaveWheel")}
                {cloudPreviewReady && !liveTarget && ` ${t(advanced ? "computer.useOpenDesktop" : "computer.simple.useFullScreen")}`}
              </div>
              <button
                onClick={() => void handBack()}
                disabled={controlPending || takeover.handingBack}
                className={cn(PANEL_PRIMARY_BTN_CLS, "mt-2.5 w-full")}
              >
                <Hand size={14} />
                {t("computer.handBack")}
              </button>
            </div>
          )}
          {!advanced && cloudPreviewReady && (
            <div className="mt-3 flex flex-wrap gap-2" data-testid="computer-actions">
              {!control.held && !bannerTakesControl && (
                <button
                  type="button"
                  onClick={() => void takeControl()}
                  disabled={controlPending || takeBlocked}
                  className={PANEL_PRIMARY_BTN_CLS}
                  title={t("computer.takeControlTitle")}
                >
                  {pending === "join" ? <Loader2 size={14} className="animate-spin" /> : <Hand size={14} />}
                  {t("computer.takeControl")}
                </button>
              )}
              <FullScreenButton
                held={control.held} frame={frameSrc} name={bot.name} onTakeControl={(expand) => void takeControl(expand)}
                disabled={control.held && takeBlocked} takeDisabled={controlPending || takeBlocked} error={errorText}
              />
              {cloudPreviewReady && canManageCloud && (cloudBackend === "vps" || boatState !== "archived") && (
                <button
                  type="button"
                  onClick={() => run("sleep")}
                  disabled={pending === "sleep" || profileBot.busy}
                  className={PANEL_ACTION_BTN_CLS}
                  title={t("computer.sleepTitle")}
                >
                  {pending === "sleep" ? <Loader2 size={14} className="animate-spin" /> : <Moon size={14} />}
                  {t("vm.cloud.sleep")}
                </button>
              )}
            </div>
          )}
          {advanced && cloudPreviewReady && (
            <div className="mt-3 flex flex-wrap gap-2">
              {!control.held && !bannerTakesControl && (
                <button
                  onClick={() => void takeControl()}
                  disabled={controlPending || pending === "join"}
                  className={PANEL_PRIMARY_BTN_CLS}
                  title={t("computer.takeControlTitle")}
                >
                  {pending === "join" ? <Loader2 size={14} className="animate-spin" /> : <Hand size={14} />}
                  {t("computer.takeControl")}
                </button>
              )}
              {control.held && (
                <button
                  onClick={() => void takeControl(true)}
                  disabled={pending === "join"}
                  className={PANEL_ACTION_BTN_CLS}
                >
                  {pending === "join" ? <Loader2 size={14} className="animate-spin" /> : liveTarget ? <Maximize2 size={14} /> : <CloudDesktopIcon size={14} />}
                  {t(liveTarget ? "computer.fullScreen" : "computer.openLiveDesktop")}
                </button>
              )}
              {canManageCloud && (cloudBackend === "vps" || boatState !== "archived") && (
                <button
                  onClick={() => run("sleep")}
                  disabled={pending === "sleep" || profileBot.busy}
                  className={PANEL_ACTION_BTN_CLS}
                  title={t("computer.sleepTitle")}
                >
                  {pending === "sleep" ? <Loader2 size={14} className="animate-spin" /> : <Moon size={14} />}
                  {t("vm.cloud.sleep")}
                </button>
              )}
            </div>
          )}
          {canManageCloud && cloudBackend !== "vps" && phase !== "unconfigured" && phase !== "team-boat" && teamComputer?.botId !== bot.id && <CloudComputerRecoveryRow botId={bot.id} name={bot.name} always={advanced} />}
          {shouldShowLocalHostControls({ computer: profileBot.computer, livePlace, phase }) && <>
            <LocalScreenPreview />
            <LinuxLocalControl />
            <MacLocalControl /><WindowsLocalControl />
          </>}

          {advanced ? <>
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
                <div className={SECTION_TITLE}>{t("computer.worksOn")}</div>
                <span className="text-[11.5px] text-ink-tertiary">{selectedPlaceLabel}</span>
              </div>
              <p className="px-0.5 text-[12px] leading-5 text-ink-secondary">
                {t(worksOnHintKey(state.config, capabilities))}
              </p>
              <WorksOnGrid options={placeOptions} onSelect={selectPlace} />
              {livePin && (
                <p className="mt-2.5 px-1 text-[12px] leading-5 text-ink-secondary" data-testid="place-pinned-note">
                  {t("place.pinnedNote", { place: t(placeLabelKey(livePin)) })}
                </p>
              )}
              {placeActionButton(worksOnView, "computer-screen-cta mt-2.5 inline-flex h-[30px] items-center rounded-full px-3.5 text-[12px] font-medium")}
              {profileBot.computer === "cloud" && (
                <div className="mt-2.5">
                  <CloudBackendPicker
                    compact
                    value={cloudBackend}
                    onChange={(backend) => updateComputerSelection({ cloudBackend: backend })}
                  />
                </div>
              )}
            </div>

          <button type="button" onClick={() => selectPanelView("routines")} className="computer-surface-card computer-card-interactive mt-4 flex w-full items-start gap-3 rounded-xl p-3.5 text-start">
            <CalendarClock size={17} className="mt-0.5 shrink-0 text-ink-secondary" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium text-ink">{t("computer.tab.routines")} <span className="ms-1 text-[11px] text-ink-tertiary">{botRoutines.length}</span></span>
              <span className={cn("mt-0.5 block truncate text-[12px]", activeRoutineRun ? routineRunTone(activeRoutineRun) : "text-ink-secondary")}>{activeRoutineRun ? `${activeRoutineRun.routineName} · ${routineRunLabel(activeRoutineRun)}` : t("computer.routines.openTitle")}</span>
            </span>
            <ChevronRight size={14} className="mt-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" aria-hidden="true" />
          </button>
          </> : (
            <div className="mt-5" data-testid="where-works">
              <div className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
                <div className={SECTION_TITLE}>{t("computer.simple.whereWorks", { name: bot.name })}</div>
                <span className="text-[11.5px] text-ink-tertiary">{selectedPlaceLabel}</span>
              </div>
              <div role="group" aria-label={t("computer.destinationAria")} className="grid grid-cols-2 gap-2">
                {placeOptions.map(({ mode, descriptionKey, Icon, selected, disabled, unavailableTitle, simpleLabel, issue, view }, index) => {
                  const isAuto = mode === null;
                  const isSoloTrailing = !isAuto && nonAutoPlaceCount % 2 === 1 && index === placeOptions.length - 1;
                  const fullWidth = isAuto || isSoloTrailing;
                  const subtitle = issue ? view.short : t(descriptionKey);

                  return (
                    <button
                      key={mode ?? "auto"}
                      type="button"
                      disabled={disabled}
                      title={unavailableTitle}
                      aria-pressed={selected}
                      data-place-card
                      data-place-mode={mode ?? "auto"}
                      data-selected={selected ? "true" : undefined}
                      onClick={() => selectPlace(mode)}
                      className={cn(
                        "computer-place-card min-w-0 rounded-xl text-start transition-[background-color,box-shadow,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-app",
                        fullWidth ? "col-span-2 flex items-center gap-3 px-3.5 py-3" : "flex flex-col items-start gap-2.5 px-3.5 py-3",
                        disabled && "cursor-not-allowed opacity-50",
                      )}
                    >
                      {fullWidth ? (
                        <>
                          <span className="computer-place-icon-box flex size-9 shrink-0 items-center justify-center rounded-lg">
                            <Icon size={20} active={selected} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span data-place-label className="truncate text-[13px] font-medium leading-4">
                                {simpleLabel}
                              </span>
                              {isAuto && (
                                <span className="computer-place-tag shrink-0 rounded-full px-1.5 py-[1px] text-[10px] font-medium leading-4">
                                  {t("computer.dest.recommended")}
                                </span>
                              )}
                            </span>
                            <span data-place-desc className="computer-place-desc mt-0.5 block truncate text-[11px] leading-4">
                              {subtitle}
                            </span>
                          </span>
                          <span className="computer-place-indicator flex size-[18px] shrink-0 items-center justify-center rounded-full" aria-hidden="true">
                            {selected && <Check size={11} strokeWidth={2.7} />}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="flex w-full items-center justify-between">
                            <span className="computer-place-icon shrink-0">
                              <Icon size={19} active={selected} />
                            </span>
                            <span className="computer-place-indicator flex size-4 shrink-0 items-center justify-center rounded-full" aria-hidden="true">
                              {selected && <Check size={10} strokeWidth={2.8} />}
                            </span>
                          </span>
                          <span className="min-w-0 w-full">
                            <span data-place-label className="block truncate text-[13px] font-medium leading-4">
                              {simpleLabel}
                            </span>
                            <span data-place-desc className="computer-place-desc mt-1 block truncate text-[11px] leading-4">
                              {subtitle}
                            </span>
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
              {placeActionButton(worksOnView, "computer-screen-cta mt-2.5 inline-flex h-[30px] items-center rounded-full px-3.5 text-[12px] font-medium")}
              {heldPin && (
                <div className="mt-2 flex items-center gap-2 px-1">
                  <p className="min-w-0 flex-1 text-[12px] leading-5 text-ink-secondary" data-testid="place-pinned-note">
                    {t("place.pinnedNoteSimple", {
                      place: placeOptions.find(({ mode }) => mode === heldPin)?.simpleLabel ?? t(placeLabelKey(heldPin)),
                    })}
                  </p>
                  <button
                    type="button"
                    disabled={Boolean(bot.busy)}
                    title={bot.busy ? t("place.busy") : undefined}
                    onClick={unpinToWorksOn}
                    className="computer-screen-cta shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium leading-5 disabled:cursor-not-allowed disabled:opacity-45"
                    data-testid="place-unpin"
                  >
                    {t("place.unpinSimple", {
                      place: placeOptions.find(({ selected }) => selected)?.simpleLabel ?? t(placeLabelKey(profileBot.computer ?? "auto")),
                    })}
                  </button>
                </div>
              )}
              {vpsPhase && <SimpleVpsChoices bot={bot} backend={cloudBackend} onBackend={(backend) => updateComputerSelection({ cloudBackend: backend })}
                onAutoStart={() => dispatch({ type: "updateBot", botId: bot.id, patch: { autoStartVps: !bot.autoStartVps } })} />}
            </div>
          )}
        </div>
      </div>

    </aside>
    <LocalComputerAutoWarning
      open={localAutoWarningTarget !== null}
      onCancel={() => setLocalAutoWarningTarget(null)}
      onConfirm={() => {
        const targetBotId = localAutoWarningTarget;
        setLocalAutoWarningTarget(null);
        if (!targetBotId) return;
        if (targetBotId === bot.id) {
          setResolvedComputerSelection(null);
          setPhase("checking");
        }
        dispatch({
          type: "updateBot",
          botId: targetBotId,
          patch: { computer: "local", acknowledgeLocalAuto: true },
        });
      }}
    />
    </>
  );
}
