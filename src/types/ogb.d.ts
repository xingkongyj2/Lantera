// The narrow bridge the Electron preload exposes. Absent in the browser.

declare global {
  /** The package.json version, inlined by Vite's define at build time. */
  const __APP_VERSION__: string;

  type DesktopSharedFolder = import("../../electron/computer-sharing.mjs").SharedFolder;
  type DesktopComputerSharing = import("../../electron/computer-sharing.mjs").SharingState;
  type DesktopLendingActivity = import("../../electron/computer-sharing.mjs").LendingActivityEntry;
  /** Lending this computer to one server, as the switch shows it (electron/server-lending.mjs view). */
  type DesktopLendView =
    | { name: string; lendable: true; on: boolean; connected: boolean; paused: boolean; screen?: "starting" | "permissions" | "blocked" | "off" | "not-running" | "unsupported" }
    | { name: string; lendable: false; why: "team" | "cloud" | "not-owner" | "shared" | "old" | "unreachable" | "settings" };

  type DesktopCapabilities = {
    host: {
      platform: "darwin" | "linux" | "win32" | "other";
      /** The user's home folder, for showing paths as ~/… */
      homeDir?: string;
      label: string;
      session: "x11" | "wayland" | "headless" | "unknown";
      packaged: boolean;
    };
    windowChrome: "mac-inset" | "win-caption" | "native";
    /** The page draws the window's frame: false once the person turned it off. */
    windowFrame?: boolean;
    /** True while the native host window is in OS full screen (macOS hides the traffic lights there). */
    windowFullScreen?: boolean;
    screenPreview: {
      available: boolean;
      interaction: "direct" | "portal-picker" | "none";
      reasonCode?: string;
    };
    dictation: {
      available: boolean;
      engine: "apple-speech" | "windows-speech" | "fish-audio" | "none";
      onDevice: boolean;
      reasonCode?: string;
    };
    localComputer: {
      available: boolean;
      support: "supported" | "limited" | "unsupported";
      enabled: boolean;
      status: "disabled" | "checking" | "starting" | "ready" | "error" | "stopped" | "unavailable";
      reasonCode?: string;
      message?: string;
      driverPath?: string;
      driverVersion?: string;
      driverSource?: "bundled" | "environment" | "user-local" | "path" | "system-package";
      session?: "x11" | "wayland" | "headless" | "unknown";
      compositor?: "gnome-mutter" | "hyprland";
      ubuntuDesktop?: boolean;
    };
  };

  interface BrowserCookieSource {
    id: string;
    name: string;
    engine: "chromium" | "firefox" | "safari";
    profiles: Array<{ id: string; name: string }>;
  }

  type BrowserCookieImportResult =
    | { ok: true; site: string; imported: number; sessionOnly: number; skipped: Partial<Record<string, number>> }
    | { ok: false; reason: string };

  interface DesktopWorkspaceBounds {
    x: number;
    y: number;
    width: number;
    height: number;
  }

  interface BrowserSurfaceState {
    botId: string;
    open: boolean;
    url: string;
    title: string;
    loading: boolean;
    canGoBack: boolean;
    canGoForward?: boolean;
    visible: boolean;
    partition?: string | null;
    profile?: string | null;
    mode?: "compact" | "expanded" | null;
    code?: "renderer-gone" | "profile-deleted" | "evicted";
  }

  interface DesktopWorkspaceState {
    contextId: string;
    open: boolean;
    status: "opening" | "ready" | "error" | "closed";
    interactive: boolean;
    code?: "load-failed" | "renderer-gone";
  }

  /** Whether the desktop is holding this computer awake for routines. */
  interface DesktopRoutineWake {
    keepAwake: boolean;
    hold: boolean;
    reason: string;
    at: number | null;
    onBattery: boolean;
  }

  /** Use this computer as an always-on home, as main reads it now. */
  interface AlwaysOnHomeState {
    available: boolean;
    on: boolean;
    platform: string;
    openAtLogin: boolean;
    awake: "holding" | "battery" | "off";
    updates: "by-itself" | "restart" | "package" | "none";
  }

  interface DesktopRemoteClientState {
    active: boolean;
    endpoint?: string;
    serverName?: string;
    deviceId?: string;
  }

  interface Window {
    ogb?: {
      platform: NodeJS.Platform;
      softwareRendering?: boolean;
      app?: { version: string; ownPage: boolean };
      desktopNotifications?: import("../../electron/desktop-notifications.mjs").DesktopNotificationsBridge;
      desktopProfile?: { systemName(): Promise<string | null> };
      resetAllData?: () => Promise<{ ok: boolean }>;
      desktopLanguage?: import("../../electron/desktop-prefs.mjs").DesktopLanguageBridge;
      rail?: import("../../electron/chrome-rail.mjs").ChromeRailBridge;
      workspaces?: {
        state: () => Promise<{ local: boolean; name: string; origin?: string; color?: string; localPath?: string; profile?: string; profileName?: string }>;
        menu: () => Promise<void>;
        places?: () => Promise<import("../lib/places").RailState>;
        open?: (id: string) => Promise<void>;
        add?: (choice: "link" | "address", link?: string, code?: string) => Promise<import("../../electron/server-probe.mjs").ConnectOutcome | boolean | void>;
        probe?: (address: string, code?: string) => Promise<import("../../electron/server-probe.mjs").ServerProbe>;
        look?: () => Promise<import("../lib/place-look").PlaceLook | null>;
        color?: (swatch: import("../lib/place-look").PlaceSwatch | null) => Promise<{ outcome: import("../lib/place-look").PlaceColorOutcome; look: import("../lib/place-look").PlaceLook | null }>;
        recolor?: (id: string, swatch: import("../lib/place-look").PlaceSwatch | null) => Promise<{ outcome: import("../lib/place-look").PlaceColorOutcome; look: import("../lib/place-look").PlaceLook | null }>;
        rename?: (id: string, name: string) => Promise<{ outcome: "saved" | "name" | "failed" | "unsupported" }>;
        makeHome?: (id: string) => Promise<{ started: true }>;
        homeOffers?: () => Promise<string[]>;
        onChanged?: (callback: () => void) => () => void;
        local?: {
          create(name: string, color: import("../lib/place-look").PlaceSwatch | null): Promise<{ outcome: "made"; id: string } | { outcome: "name" | "taken" | "failed" }>;
          edit(id: string, changes: { name: string } | { color: import("../lib/place-look").PlaceSwatch | null }): Promise<{ outcome: "saved" | "name" | "taken" | "full" | "gone" }>;
          remove(id: string): Promise<{ outcome: "removed" | "gone" | "failed" }>;
        };
        onNewLocal?: (callback: () => void) => () => void;
      };
      environments?: {
        state: () => Promise<{
          localOrigin: string;
          remote: boolean;
          packaged: boolean;
          activeId: string;
          environments: Array<{
            id: string;
            kind?: "local" | "remote";
            name: string;
            origin?: string;
            dataDir?: string;
            missing?: boolean;
            color?: string;
          }>;
        }>;
        switch: (id: string) => Promise<{ ok: boolean; error?: string } | void>;
        addFromLink: (link: string, name?: string) => Promise<boolean | void>;
        create: (name: string, dataDir?: string) => Promise<{ ok: boolean; error?: string; state: unknown }>;
        pickDir: () => Promise<{ ok: boolean; path?: string }>;
        forget: (id: string, purge?: boolean) => Promise<{ ok: boolean; error?: string } | void>;
        onOpenSettings?: (callback: (computerId?: string | null) => void) => () => void;
        status?: () => Promise<import("../../electron/server-status.mjs").ServerStatus[]>;
        retry?: (id?: string) => Promise<void>;
        onStatus?: (callback: () => void) => () => void;
      };
      computerSharing?: {
        state(id: string): Promise<DesktopComputerSharing>;
        chooseFolder(): Promise<DesktopSharedFolder | null>;
        save(id: string, grant: Pick<DesktopComputerSharing, "folders" | "terminal" | "computer">): Promise<DesktopComputerSharing | null>;
        revoke(id: string): Promise<DesktopComputerSharing>;
        activity(id: string): Promise<DesktopLendingActivity[]>;
        servers?(): Promise<Array<{ id: string; enabled: boolean; connected: boolean; paused: boolean }>>;
        allow?(id: string): Promise<DesktopComputerSharing | null>;
        pause?(): Promise<void>;
        resume?(): Promise<void>;
      };
      lendComputer?: {
        state(id: string | null): Promise<DesktopLendView>;
        set(id: string | null, on: boolean): Promise<DesktopLendView>;
        allowScreen(id: string | null): Promise<DesktopLendView>;
        choose?(id: string | null): Promise<boolean>;
        wish?(address: string, on: boolean): Promise<boolean>;
      };
      confirm(message: string): Promise<boolean>;
      getCapabilities(): Promise<DesktopCapabilities>;
      onCapabilitiesChanged(cb: (capabilities: DesktopCapabilities) => void): () => void;
      remoteClient?: {
        active: boolean;
        state(): Promise<DesktopRemoteClientState>;
        pair(endpoint: string, code: string): Promise<DesktopRemoteClientState>;
        disconnect(): Promise<DesktopRemoteClientState>;
      };
      routines?: {
        wakeState(): Promise<DesktopRoutineWake>;
        keepAwake(enabled: boolean): Promise<DesktopRoutineWake>;
      };
      approvals?: {
        setMode(
          botId: string,
          mode: import("../../shared/approval-mode").ApprovalMode,
          options?: {
            acknowledgeLocalAuto?: boolean;
            threadId?: string;
            threadOnly?: boolean;
            allThreads?: boolean;
            refreshPermissions?: boolean;
            modelSelection?: import("../state/store").ModelSelection;
            updateBotDefault?: boolean;
          },
        ): Promise<import("../state/store").Bot>;
      };
      localControl: {
        status(): Promise<LinuxLocalControlStatus>;
        enable(): Promise<LinuxLocalControlStatus>;
        disable(): Promise<LinuxLocalControlStatus>;
        retry(): Promise<LinuxLocalControlStatus>;
      };
      beginScreenPreviewIntent(): boolean;
      screenFrame(): Promise<string | null>;
      androidDevice?: {
        status(): Promise<AndroidDeviceStatus>;
        frame(serial: string): Promise<{ serial: string; dataUrl: string }>;
        input(serial: string, payload: AndroidDeviceInput): Promise<void>;
      };
      speechStart(options?: { endpointMs?: number }): Promise<void>;
      speechStop(): Promise<void>;
      speechFinish?(): Promise<void>;
      talkShortcut?: import("../../electron/talk-shortcut.mjs").TalkShortcutBridge;
      callActive?(active: boolean): Promise<void>;
      onSpeechTranscript(
        cb: (line: { partial?: boolean; text?: string; error?: string }) => void,
      ): () => void;
      onSpeechEnd(cb: (info: { code: number | null; reason?: string; message?: string }) => void): () => void;
      getPathForFile?(file: File): string;
      permStatus(): Promise<{ mic: string; pageMic?: "allowed" | "refused" }>;
      permRequestMic(): Promise<boolean>;
      permOpenSettings(pane: "mic" | "screen" | "speech" | "accessibility"): Promise<void>;
      relaunch?(): Promise<boolean>;
      updater?: import("../../electron/auto-updater.mjs").AutoUpdaterBridge;
      openInstallTerminal?(command: string): Promise<boolean>;
      openCliTerminal?(cli: string): Promise<boolean>;
      copyText?(text: string): Promise<boolean>;
      openExternal?(url: string): Promise<boolean>;
      applySkin?(skin: string): Promise<boolean>;
      windowFrame?: {
        state(): Promise<import("../../electron/desktop-prefs.mjs").WindowFrameState>;
        set(on: boolean): Promise<import("../../electron/desktop-prefs.mjs").WindowFrameState>;
      };
      windowControls?: {
        minimize(): Promise<boolean>;
        toggleMaximize(): Promise<boolean>;
        close(): Promise<boolean>;
        state(): Promise<{ maximized: boolean }>;
        onMaximizedChanged(cb: (maximized: boolean) => void): () => void;
      };
      onPackageInstall?(cb: (url: string) => void): () => void;
      onChatLink?(cb: (link: string) => void): () => void;
      localApps?: {
        openWindow(id: string): Promise<boolean>;
        openChat(link: string): Promise<boolean>;
      };
      onOpenAppSettings?(cb: (section?: "phone" | import("../state/store").SettingsPageId) => void): () => void;
      setUnreadCount?(count: number): void;
      desktopViewer?: {
        open(url: string, title: string, contextId: string): Promise<boolean>;
        close(contextId: string): Promise<boolean>;
        currentState(): Promise<{ open: boolean; contextId: string | null }>;
        onState(cb: (state: { open: boolean; contextId: string | null }) => void): () => void;
      };
      desktopWorkspace?: {
        open(input: {
          contextId: string;
          url: string;
          title: string;
          bounds: DesktopWorkspaceBounds;
        }): Promise<DesktopWorkspaceState>;
        layout(items: Array<{
          contextId: string;
          bounds: DesktopWorkspaceBounds;
          visible: boolean;
        }>): Promise<boolean>;
        setInteractive(contextId: string | null): Promise<boolean>;
        close(contextId?: string): Promise<boolean>;
        onState(cb: (state: DesktopWorkspaceState) => void): () => void;
      };
      browserPane?: {
        show(input: {
          botId: string;
          threadId: string | null;
          profile: string | null;
          bounds: DesktopWorkspaceBounds | null;
          visible: boolean;
          zoom?: number;
          borderRadius?: number;
          captureSnapshot?: boolean;
          interactive?: boolean;
          overlay?: {
            active: boolean;
            blockInput?: boolean;
            showParticles?: boolean;
            showBanner?: boolean;
            variant?: "ai" | "user";
            title?: string;
            subtitle?: string;
            stopLabel?: string;
            stopDisabled?: boolean;
          } | null;
        }): Promise<{ shown: boolean; snapshot?: string }>;
        hold(input: { botId: string; threadId: string | null; held: boolean }): Promise<{ held: boolean }>;
        onOverlayStop?(cb: () => void): () => void;
      };
      browserCookies?: {
        sources(): Promise<BrowserCookieSource[]>;
        offer(input: { botId: string; threadId: string | null; site: string }): Promise<{ offered: boolean; reason?: string }>;
        import(input: { botId: string; threadId: string | null; site: string; source: string; profile: string }): Promise<BrowserCookieImportResult>;
      };
      pickFolder?(current?: string): Promise<string | null>;
      exportDiagnostics?(): Promise<string | null>;
      saveFile?(filePath: string): Promise<string | null>;
      openHtmlInBrowser?(source: string, name: string): Promise<unknown>;
      revealInFolder?(filePath: string): Promise<"shown" | "missing" | "invalid">;
      openFolder?(folderPath: string): Promise<"opened" | "not-folder" | "missing" | "invalid" | "failed">;
      openLogsFolder?(): Promise<{ folder: string; opened: boolean; error?: string }>;
      openAtLogin?: { state(): Promise<{ available: boolean; on: boolean }>; set(on: boolean): Promise<{ available: boolean; on: boolean }> };
      alwaysOnHome?: { state(): Promise<AlwaysOnHomeState>; set(on: boolean): Promise<AlwaysOnHomeState> };
      credentialStore?: { unreadable(): Promise<boolean>; reset(): Promise<"reset" | "cancelled" | "quitting" | "failed" | "readable"> };
      setCredential?(
        name: "anthropicApiKey" | "deepseekApiKey" | "qwenApiKey" | "openaiCompatApiKey" | "boxToken" | "ttsKey" | "fishAudioKey" | "geminiTtsKey" | "jevApiKey" | "openrouterDeciderKey" | "workersAiToken" | "customDeciderKey" | "aliyunImageApiKey" | "openaiImageApiKey" | "xaiImageApiKey" | "openrouterImageApiKey" | "customImageApiKey" | "openaiLiveKey" | "tregApiKey" | "geminiImageApiKey",
        value: string,
        options?: { everyClaudeBot?: false } & Record<string, unknown>,
      ): Promise<import("../state/config-status").ConfigStatus>;
      appInstall?: {
        install(input: { id: string; name: string; iconPng?: Uint8Array; desktopShortcut?: boolean }): Promise<
          | { ok: true; app: { id: string; name: string; path: string | null; desktop?: boolean } }
          | { ok: false; reason: "unavailable" | "invalid-id" | "taken" | "failed" }>;
        uninstall(id: string): Promise<{ ok: true; removed: boolean; left?: string[] } | { ok: false; reason: "invalid-id" }>;
        addToDesktop?(id: string): Promise<
          | { ok: true; app: { id: string; name: string; path: string | null; desktop: boolean } }
          | { ok: false; reason: "unavailable" | "invalid-id" | "not-installed" | "no-desktop" | "taken" | "failed" }>;
        removeFromDesktop?(id: string): Promise<{ ok: true; removed: boolean; left?: string[] } | { ok: false; reason: "invalid-id" }>;
        list(): Promise<{ available: boolean; apps: Array<{ id: string; name: string; path: string | null; desktop?: boolean }> }>;
        cleanup?(ids: string[]): Promise<string[]>;
      };
    };
  }
}

export interface LinuxLocalControlStatus {
  enabled: boolean;
  status: "disabled" | "checking" | "starting" | "ready" | "error" | "stopped" | "unavailable";
  reasonCode?: string;
  message?: string;
  driverPath?: string;
  driverVersion?: string;
  driverSource?: "bundled" | "environment" | "user-local" | "path" | "system-package";
  session?: "x11" | "wayland" | "headless" | "unknown";
  compositor?: "gnome-mutter" | "hyprland";
  warnings?: Array<{ label: string; status: string; message: string; detail?: string }>;
}

export type AndroidUsbDevice = {
  serial: string;
  state: string;
  connection: "usb";
  model: string;
  product?: string;
  transportId?: string;
};

export type AndroidDeviceStatus = {
  available: boolean;
  reasonCode?: "adb-unavailable" | "adb-failed";
  message?: string;
  devices: AndroidUsbDevice[];
};

export type AndroidDeviceInput =
  | { type: "tap"; x: number; y: number; width: number; height: number }
  | {
      type: "swipe";
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      durationMs: number;
      width: number;
      height: number;
    }
  | { type: "key"; key: string; width?: number; height?: number }
  | { type: "text"; text: string; width?: number; height?: number };
