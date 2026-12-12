import { launchRecord } from "./launch-record-main.mjs";
import { app, BrowserWindow, Tray, WebContentsView, clipboard, desktopCapturer, dialog, ipcMain, Menu, nativeImage, Notification, net, powerMonitor, powerSaveBlocker, safeStorage, screen, session, shell, systemPreferences, utilityProcess, nativeTheme } from "electron";
import { createBrowserPanes, fromAppWindow } from "./browser-pane-main.mjs";
import { BROWSER_OVERLAY_PATH, createBrowserPaneOverlay } from "./browser-pane-overlay.mjs";
import { createRequire } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildErrorPage, desktopViewerErrorPage, showBootFailure } from "./error-pages.mjs";
import { startCua, stopCua, registerCuaIpc, requestComputerUse, setCuaStateListener, grantLocalComputer } from "./cua.mjs";
import { createAndroidDeviceController } from "./android-device.mjs";
import { openBlankTerminal, openCliTerminal } from "./terminal-launch.mjs";
import { disableWaylandColorManager, linuxDisablesGpu, SOFTWARE_RENDERING_ARG } from "./linux-gpu.mjs";
import { contextMenuTemplate, createMediaDownloads } from "./context-menu.mjs";
import { installAlwaysOnHome } from "./always-on-home.mjs";
import {
  appendDesktopCrashRecord,
  buildDiagnosticsReport,
  diagnosticsFileName,
  formatDesktopCrashRecord,
  installDesktopCrashListeners,
  readSafeLogTail,
} from "./diagnostics.mjs";
import { migrateWorkspaceConfigFile, workspaceCredentialEnv } from "./workspace-credentials.mjs";
import { evictStartupCacheOnce } from "./startup-cache-eviction.mjs";
import { activateExistingWindow, releaseSingleInstanceLock } from "./single-instance.mjs";
import { createAutoUpdater, DEFAULT_UPDATE_FEED_URL } from "./auto-updater.mjs";
import { bootFailureMessage, listeningSignal, pollServerIdentity, SERVER_BOOT_TIMEOUT_MS, SERVER_LISTENING_GRACE_MS } from "./server-boot-probe.mjs";
import { createServerSupervisor } from "./server-supervisor.mjs";
import { serverChildLaunch } from "./server-child-launch.mjs";
import { packageUrlFromCommandLine, packageUrlFromDeepLink } from "./package-link.mjs";
import { chatLinkFrom, chatLinkFromCommandLine } from "./chat-link.mjs";
import { installDesktopNotifications } from "./desktop-notifications.mjs";
import { windowBackground, windowChromeOptions } from "./window-chrome.mjs";
import { createAllWindowsClosedQuit, installMainWindowClose } from "./window-all-closed.mjs";
import { createStartupScreen } from "./startup-screen.mjs";
import { createSystemTray } from "./system-tray.mjs";
import { applyWindowIcon, loadDesktopIcon, resolveUnpackedResource } from "./win-icon.mjs";
import { createLendingIndicator } from "./lending-indicator.mjs";
import { createLendingDialogs } from "./lending-dialogs.mjs";
import { createActivityWindow } from "./lending-activity-window.mjs";
import { missingPermissions } from "./lent-screen-failures.mjs";
import { createScreenControl } from "./screen-control.mjs";
import { createAskPrompt } from "./ask-prompt.mjs";
import { collisionFreeDownloadPath, defaultSaveName, openFolder, openHtmlCopy, openLogsFolder, revealDownloadWhenDone, revealInFolder, withSavableFile } from "./save-file.mjs";
import { desktopViewerPermissionAllowed } from "./desktop-viewer-permissions.mjs";
import { appPermissionHandlers, externalLinkUrl } from "./app-permissions.mjs";
import { appFrameNavigationAllowed } from "./app-frame-guard.mjs";
import { writeClipboardText } from "./clipboard-write.mjs";
import { createSecureCredentialState } from "./secure-credential-state.mjs";
import {
  createPhoneSecretSaveCoordinator,
  createPhoneSecretIdentity,
  decodePhoneSecretSaveRequest,
  phoneSecretPrivateKeyMessage,
  readPhoneSecretIdentity,
  withPhoneSecretIdentity,
} from "./phone-secret-identity.mjs";
import {
  desktopCompanionAccess,
  desktopCompanionRendererArguments,
  pairDesktopCompanion,
  startDesktopCompanionRelay,
  withDesktopCompanionAccess,
  withoutDesktopCompanionAccess,
} from "./desktop-companion-client.mjs";
import { DEFAULT_SKIN, isKnownSkin, skinIsLight } from "./skin-overlay.cjs";
import { installCredentialStoreIpc, readSecureCredentials } from "./secure-credentials.mjs";
import capabilitiesModule from "./capabilities.cjs";
import environmentsModule from "./environments.cjs";
import { pairingPageUrl, vouchForPlainHttpServers } from "./server-address.mjs";
import { createServerConnect } from "./server-probe.mjs";
import { createPrivateNetShare } from "./private-net-share.mjs";
import { checkJdxb } from "./jdxb-check.mjs";
import { jdxbInterfaceAddresses, onPrivateNetwork } from "./private-network.mjs";
import { checkServer, createServerStatus, installServerStatus } from "./server-status.mjs";
import { createAppWindowSizes, installLocalAppWindows, isLocalAppWindow } from "./local-app-windows.mjs";
import { createDesktopAppInstaller, installAppInstall } from "./app-install/ipc.mjs";
import { createAppLaunches } from "./app-launches.mjs";
import localOriginModule from "./local-origin.cjs";
import { buildApplicationMenu } from "./menu.mjs";
import { createComputerSharing, isHomeFolder, validateSharedFolders } from "./computer-sharing.mjs";
import { isSystemDrive } from "./shared-drives.mjs";
import { installServerLending } from "./server-lending.mjs";
import { ownEnvironmentIds } from "./lent-mcp.mjs";
import { createHostScreenLease } from "./host-screen-lease.mjs";
import { acquireDataDirLease, warmHostIdentity } from "./data-dir-lease.mjs";
import { reviveAfterFailedSwitch, switchLocalEnvironment } from "./environment-switch.mjs";
import { dotIcons, unreadBadgeIcon } from "./color-dot.mjs";
import { createDesktopText, DESKTOP_PORTS, registerDesktopPrefs, relabelDesktop } from "./desktop-prefs.mjs";
import { createOpenAtLogin, installOpenAtLogin } from "./open-at-login.mjs";
import { cleanWorkspaceDir, createCleanWorkspace, profilesDir } from "./clean-workspace.mjs";
import { createLocalProfiles, createProfileRegistry } from "./local-profiles.mjs";
import { createPlaceSwitch } from "./place-switch.mjs";
import { serverOpens } from "./saved-server.mjs";
import { askForMicrophone, openPrivacySettings } from "./privacy-settings.mjs";
import { createPlaceInboxWatch } from "./place-inbox-watch.mjs";
import { installPlaceLook } from "./place-look.mjs";
import { CHROME_RAIL_PATH, createChromeRail } from "./chrome-rail.mjs";
import { openComputerSettings } from "./open-computer-settings.mjs";
import { installWorkspaceRail, railPlaces } from "./workspace-rail.mjs";
import { createWindowStateFile } from "./window-state-file.mjs";
import { createSystemProxyCache } from "./system-proxy.mjs";
import { createBootHeadStart } from "./boot-head-start.mjs";
import { createEnvironmentsFile, ENVIRONMENTS_SAVE_FAILED } from "./environments-file.mjs";
import { clearDesktopSessions, resetAllDesktopData, waitForResetServerReady } from "./data-reset.mjs";
import { installServerSessions, reportOwnListeners } from "./server-session.mjs";
import {
  companionBrowserControlAccess,
  companionCloudDesktopAccess,
  companionDeviceRoutes,
  companionEnabledAtRest,
  companionPairing,
  companionPairingRenew,
  companionRevoke,
  companionRouteOn,
  companionRunning,
  companionSettings,
  companionStartsAtLaunch,
  companionState,
  dismissCompanionNotice,
  rememberCompanionKeepAwake,
  rememberCompanionRoute,
  setCompanionLifecycleListener,
  setCompanionProviderKeySaver,
  startCompanion,
  stopCompanion,
} from "./companion.mjs";
import { autoStartCompanion } from "./companion-autostart.mjs";
import { createPhoneLinkRoutes } from "./phone-link-routes.mjs";
import { reachableForKeepAwake } from "./keep-awake.mjs";
import { createRoutineWakeHold, rememberRoutineWake, routineWakeSettings } from "./routine-wake.mjs";
import { CREDENTIAL_PATCH, credentialSaveError, serveCredentialSaves } from "./credential-patch.mjs";

const { desktopCapabilities, nativeDesktopActions } = capabilitiesModule;
const nativeActions = nativeDesktopActions(process.platform);
const require = createRequire(import.meta.url);
const { createDisplayMediaGuard, invokeDisplayMediaCallback, selectCaptureSource } = require("./screen-preview.cjs");
const { STAGE_PREFIX: APPIMAGE_CUA_STAGE_PREFIX } = require("./cua-linux-bundle.cjs");
const { desktopViewerUrl, sameDesktopViewerOrigin } = require("./desktop-viewer.cjs");
const { createDesktopWorkspaceManager } = require("./desktop-workspace.cjs");
const { createTrustedApprovalModeCoordinator } = require("./approval-trusted-mode.cjs");
const { DESKTOP_MUTATION_HEADER, desktopServerHeaders } = require("./desktop-server-auth.cjs");
const { MIN_BOUNDS, normalizeUnreadCount, resolveWindowState } = require("./window-state.cjs");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// vite binds IPv4; a bare "localhost" can resolve to ::1.
const DEV_URL = process.env.ELECTRON_START_URL ?? "http://127.0.0.1:5199";
let SERVER_PORT = 8799;
function unpackedResource(relPath) {
  return resolveUnpackedResource(__dirname, relPath);
}
const APP_ICON_PNG = path.join(__dirname, "resources/app-icon.png");
const APP_ICON = process.platform === "win32"
  ? (fs.existsSync(unpackedResource("resources/app-icon.ico")) ? unpackedResource("resources/app-icon.ico") : APP_ICON_PNG)
  : APP_ICON_PNG;
const TRAY_ICON = process.platform === "win32"
  ? (fs.existsSync(unpackedResource("resources/tray-icon.ico")) ? unpackedResource("resources/tray-icon.ico") : APP_ICON)
  : APP_ICON;
const TRAY_BADGE_ICON = process.platform === "win32" && fs.existsSync(unpackedResource("resources/tray-icon-badge.ico"))
  ? unpackedResource("resources/tray-icon-badge.ico")
  : null;

let cachedWindowIcon = null;
function resolvedWindowIcon() {
  if (cachedWindowIcon) return cachedWindowIcon;
  const loaded = loadDesktopIcon({
    nativeImage,
    primaryPath: APP_ICON,
    fallbackPath: APP_ICON_PNG,
    log: slog,
  });
  if (loaded && typeof loaded !== "string") cachedWindowIcon = loaded;
  return loaded ?? APP_ICON;
}

let startupScreen = null;
let desktopTray = null;
let linuxTray = null;
let desktopViewerWindow = null;
let desktopViewerOwner = null;
let desktopViewerContextId = null;
let desktopWorkspaceManager = null;
let desktopWorkspaceOwner = null;

function appWindows() {
  return BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed() && !isLocalAppWindow(win) && !browserPanes.ownsWindow(win));
}

let pendingPackageInstallUrl = packageUrlFromCommandLine(process.argv);
let pendingChatLink = chatLinkFromCommandLine(process.argv);
const appLaunches = createAppLaunches();
appLaunches.fromArgs(process.argv);
let mainWindow = null;
let mainWindowCloseControl = null;
let pendingSkinSyncShow = null;

function savedSkinPrefersDark() {
  return !skinIsLight((desktopPrefs ?? nativeText.prefs).skin() ?? DEFAULT_SKIN);
}

function syncNativeTheme(skin) {
  try {
    nativeTheme.themeSource = skinIsLight(skin) ? "light" : "dark";
  } catch {}
}

let devPaneBridge = null;
const browserPaneOverlay = createBrowserPaneOverlay({
  createView: (options) => new WebContentsView(options),
  preload: path.join(__dirname, "browser-overlay-preload.cjs"),
  url: () => (serverReady ? `${rendererOrigin()}${BROWSER_OVERLAY_PATH}` : null),
  log: (line) => slog(line),
});

const browserPanes = createBrowserPanes({
  createView: (options) => new WebContentsView(options),
  createPopup: (options) => new BrowserWindow({ icon: resolvedWindowIcon(), backgroundColor: windowBackground(savedSkinPrefersDark()), ...options }),
  createParking: () => new BrowserWindow({ show: false, width: 1280, height: 800, skipTaskbar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } }),
  keepsRunning: () => process.platform === "darwin" || hiddenStart || alwaysOnHome.on(),
  quitting: () => desktopShutdownStarted,
  fromPartition: (name) => session.fromPartition(name),
  cookieDir: path.join(desktopDataDir(), "browser", "pane-cookies"),
  owner: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
  chromeVersion: process.versions.chrome,
  overlay: browserPaneOverlay,
  backgroundColor: () => (skinIsLight((desktopPrefs ?? nativeText.prefs).skin() ?? DEFAULT_SKIN) ? "#faf9f7" : "#18181b"),
  log: (line) => slog(line),
});

const serverUnavailableWindows = new WeakSet();
let unreadCount = 0;
let unreadOverlayIcon;

const windowStateFile = createWindowStateFile({
  file: () => path.join(app.getPath("userData"), "window-state.json"),
  log: (message) => slog(message),
});

function applyUnreadBadge(win = mainWindow, { notify = false } = {}) {
  const count = normalizeUnreadCount(unreadCount);
  const label = count > 0
    ? nativeT(count === 1 ? "native.badge.one" : "native.badge.many", { count })
    : nativeT("native.badge.none");
  desktopTray?.setUnread?.(count, label);
  if (process.platform === "win32") {
    if (!win || win.isDestroyed()) return;
    if (unreadOverlayIcon === undefined) unreadOverlayIcon = unreadBadgeIcon(nativeImage);
    win.setOverlayIcon(count > 0 ? unreadOverlayIcon : null, label);
    if (count === 0) {
      try { win.flashFrame(false); } catch {}
    } else if (notify && !win.isFocused()) {
      try { win.flashFrame(true); } catch {}
    }
    return;
  }
  if (process.platform === "darwin" || process.platform === "linux") app.setBadgeCount(count);
  if (process.platform === "darwin" && notify && count > 0 && (!win || win.isDestroyed() || !win.isFocused())) {
    try { app.dock?.bounce("informational"); } catch {}
  }
}

// GNOME groups the window with its desktop entry only when both identities match; set before ready.
const linuxSoftwareRendering = process.platform === "linux" && (linuxDisablesGpu() || app.commandLine.hasSwitch("disable-gpu"));
if (linuxSoftwareRendering) app.disableHardwareAcceleration();
if (process.platform === "linux") {
  app.setDesktopName("com.lantera.app.desktop");
  disableWaylandColorManager(app.commandLine);
}

if (!app.requestSingleInstanceLock()) {
  console.log("[desktop] Lantera is already running — focusing that window");
  process.exit(0);
}

function sendToPage(win, channel, value) {
  if (!win || win.isDestroyed() || win.webContents.isLoadingMainFrame()) return false;
  let shown = null;
  try { shown = new URL(win.webContents.getURL()).origin; } catch {}
  if (shown !== rendererOrigin()) {
    if (activeRemote(environmentsState)) void workspaceMenuAction(() => switchEnvironment(LOCAL_ID));
    return false;
  }
  win.webContents.send(channel, value);
  return true;
}

function deliverPackageInstall(win = mainWindow) {
  if (pendingPackageInstallUrl && sendToPage(win, "package:install", pendingPackageInstallUrl)) pendingPackageInstallUrl = null;
}

function deliverChatLink(win = mainWindow) {
  if (pendingChatLink && sendToPage(win, "chat:open", pendingChatLink)) pendingChatLink = null;
}

let openWindowForLink = null;

/** macOS open-url does not fire activate, so a link that finds no window opens one. */
function revealForLink() {
  if (desktopTray?.show()) return;
  const appWindow = !startupScreen && mainWindow && !mainWindow.isDestroyed() ? [mainWindow] : appWindows();
  if (activateExistingWindow(appWindow)) return;
  openWindowForLink?.();
}

function queuePackageInstall(rawLink) {
  const packageUrl = packageUrlFromDeepLink(rawLink);
  if (!packageUrl) return false;
  pendingPackageInstallUrl = packageUrl;
  revealForLink();
  deliverPackageInstall();
  return true;
}

function queueChatLink(rawLink) {
  const link = chatLinkFrom(rawLink);
  if (!link) return false;
  pendingChatLink = link;
  revealForLink();
  deliverChatLink();
  return true;
}

app.on("open-url", (event, url) => {
  if (!queuePackageInstall(url) && !appLaunches.fromUrl(url) && !queueChatLink(url)) return;
  event.preventDefault();
});

app.on("second-instance", (_event, commandLine) => {
  if (appLaunches.fromArgs(commandLine)) return;
  const packageUrl = packageUrlFromCommandLine(commandLine);
  if (packageUrl) pendingPackageInstallUrl = packageUrl;
  const chatLink = chatLinkFromCommandLine(commandLine);
  if (chatLink) pendingChatLink = chatLink;
  revealForLink();
  deliverPackageInstall();
  deliverChatLink();
});

let serverProc = null;
let serverReady = !app.isPackaged;
let secureCredentials = {};
let secureCredentialState = null;
let desktopDataDirLease = null;
let runningDataDir = null;
let localSwitchInFlight = false;
let desktopPrefs = null;
let windowFrameMade = null;

const utilityServerExits = new WeakMap();
const systemProxy = createSystemProxyCache();
const bootHeadStart = createBootHeadStart({
  credentials: () => launchRecord.span("keychain", () => loadSecureCredentials()),
  proxy: () => systemProxy.refresh(),
  hostIdentity: () => warmHostIdentity(),
});
launchRecord.mark("mainImported");

const UTILITY_SERVER_STOP_TIMEOUT_MS = 9_500;
const trustedApprovalMode = createTrustedApprovalModeCoordinator({ randomId: randomUUID, t: (...args) => nativeT(...args) });
const desktopMutationToken = randomBytes(32).toString("base64url");
const desktopLaunchId = randomUUID();
const companionMutationToken = randomBytes(32).toString("base64url");
launchRecord.setLaunchId(desktopLaunchId);

const serverSupervisor = createServerSupervisor({
  restart: () => startServerOn(SERVER_PORT),
  stop: stopUtilityServer,
  keepTrying: () => alwaysOnHome.on(),
  onReady(proc) {
    serverProc = proc;
    serverReady = true;
    serverStartConflictOnly = false;
    slog(`server ready pid=${proc.pid} port=${SERVER_PORT}`);
    launchRecord.serverReady();
    browserPaneOverlay.warm();
    railChanged();
    void systemProxy.refresh();
    reportOwnListeners(proc);
    routineWake.start();
    for (const win of appWindows()) {
      if (!serverUnavailableWindows.has(win) || activeRemote(environmentsState)) continue;
      void win.loadURL(`http://127.0.0.1:${SERVER_PORT}`).then(() => {
        serverUnavailableWindows.delete(win);
      }).catch((error) => {
        slog(`recovered server window failed to load: ${error?.message ?? error}`);
      });
    }
  },
  onUnavailable() {
    serverReady = false;
    serverProc = null;
    routineWake.stop();
  },
  onExhausted() {
    slog("server recovery paused after repeated failures; quit and reopen to retry");
    dialog.showErrorBox(
      nativeT("native.dialog.serverStopped.title"),
      nativeT("native.dialog.serverStopped.body", { log: path.join(LOG_DIR, "server.log") }),
    );
  },
  log: slog,
});

function desktopDataDir() {
  return process.env.LANTERA_DATA_DIR || process.env.OMB_DATA_DIR || path.join(app.getPath("home"), ".lantera");
}

function legacyDesktopDataDirs() {
  const home = app.getPath("home");
  return [path.join(home, ".opengrokbot")];
}

async function stopUtilityServer(proc, timeoutMs = UTILITY_SERVER_STOP_TIMEOUT_MS) {
  if (!proc) return true;
  const exited = utilityServerExits.get(proc);
  if (!exited) return false;
  try {
    proc.kill();
  } catch {
  }
  let timer;
  return Promise.race([
    exited.then(() => true),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

let phoneSecretIdentity = null;
let desktopRemoteAccess = null;
let desktopCompanionRelay = null;

const CREDENTIALS_FILE = path.join(app.getPath("userData"), "credentials.bin");
const nativeText = createDesktopText(app);
const nativeT = nativeText.t;
let credentialStoreUnavailable = false;

async function loadSecureCredentials() {
  const result = await readSecureCredentials({
    exists: () => fs.existsSync(CREDENTIALS_FILE),
    isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
    readFile: () => fs.readFileSync(CREDENTIALS_FILE),
    decrypt: (buffer) => safeStorage.decryptStringAsync(buffer),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  credentialStoreUnavailable = result.status === "unavailable";
  if (credentialStoreUnavailable) {
    slog(`credential store unreadable after retries (${result.error}); saved keys are not loaded this launch`);
  }
  return result.credentials;
}

async function saveSecureCredentials(credentials) {
  if (credentialStoreUnavailable) {
    throw new Error("The operating-system credential store could not be read this launch");
  }
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error("The operating-system credential store is unavailable");
  }
  fs.mkdirSync(path.dirname(CREDENTIALS_FILE), { recursive: true });
  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(credentials));
  const temporary = `${CREDENTIALS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, encrypted, { mode: 0o600 });
  fs.renameSync(temporary, CREDENTIALS_FILE);
}

async function secureWorkspaceConfig() {
  secureCredentials = await migrateWorkspaceConfigFile({
    configPath: path.join(desktopDataDir(), "config.json"),
    credentials: secureCredentials,
    save: saveSecureCredentials,
    log: slog,
  });
}

const LOG_DIR = app.getPath("logs");
const DESKTOP_CRASH_LOG = path.join(LOG_DIR, "desktop-crashes.log");
const DESKTOP_CRASH_LOG_MAX_BYTES = 512 * 1024;
let logStream = null;
let desktopShutdownStarted = false;

/** Second wall after preload's reduced bridge: computer-controlling IPC answers only the local server's UI.
 * Declared before any handler registration (temporal dead zone). */
const { isLocalSender: senderIsLocal, localOnly, localOnlySync, setLocalOrigin } = localOriginModule;

let companionPowerBlocker = null;

function syncCompanionKeepAwake(companionEnabled, keepAwake) {
  const shouldBlock = companionEnabled && keepAwake;
  if (shouldBlock && companionPowerBlocker === null) {
    companionPowerBlocker = powerSaveBlocker.start("prevent-app-suspension");
  } else if (!shouldBlock && companionPowerBlocker !== null) {
    if (powerSaveBlocker.isStarted(companionPowerBlocker)) powerSaveBlocker.stop(companionPowerBlocker);
    companionPowerBlocker = null;
  }
}

const routineWake = createRoutineWakeHold({
  fetchStatus: () => (serverReady
    ? fetch(`http://127.0.0.1:${SERVER_PORT}/api/routines/wake`, { signal: AbortSignal.timeout(5_000), redirect: "error", credentials: "omit" })
      .then((response) => (response.ok ? response.json() : null))
    : Promise.resolve(null)),
  isOnBattery: () => {
    try {
      return powerMonitor.isOnBatteryPower();
    } catch {
      return false;
    }
  },
  blocker: powerSaveBlocker,
  settings: () => routineWakeSettings(app.getPath("userData")),
  log: (line) => slog(line),
});

function slog(line) {
  try {
    if (!logStream) {
      fs.mkdirSync(LOG_DIR, { recursive: true });
      logStream = fs.createWriteStream(path.join(LOG_DIR, "server.log"), { flags: "a" });
    }
    logStream.write(`[${new Date().toISOString()}] ${line}\n`);
  } catch {
  }
}

installDesktopCrashListeners({
  appTarget: app,
  processTarget: process,
  record: (event) => { appendDesktopCrashRecord(DESKTOP_CRASH_LOG, DESKTOP_CRASH_LOG_MAX_BYTES, formatDesktopCrashRecord(event)); },
  isShuttingDown: () => desktopShutdownStarted,
  mainWebContents: () => mainWindow?.webContents ?? null,
});

/** Every credential writer goes through this one serialized hook, so concurrent saves never overwrite each other. */
export async function updateSecureCredentialDocument(derive, afterPersist) {
  if (!secureCredentialState) throw new Error("Secure credentials are not ready");
  try {
    return await secureCredentialState.update(derive, afterPersist);
  } finally {
    secureCredentials = secureCredentialState.read();
  }
}

async function ensurePhoneSecretIdentity() {
  const existing = readPhoneSecretIdentity(secureCredentialState?.read() ?? secureCredentials);
  if (existing) {
    phoneSecretIdentity = existing;
    return existing;
  }
  try {
    const created = await createPhoneSecretIdentity();
    await updateSecureCredentialDocument((credentials) => withPhoneSecretIdentity(credentials, created));
    phoneSecretIdentity = created;
    return created;
  } catch (error) {
    phoneSecretIdentity = null;
    slog(`phone credential key unavailable: ${error?.message ?? error}`);
    return null;
  }
}

function decorateDesktopCompanionState(state) {
  const { explicit, tunnel, lan } = jdxbInterfaceAddresses(os.networkInterfaces());
  const jdxbCandidates = [...explicit, ...tunnel.filter((address) => !explicit.includes(address))];
  syncCompanionKeepAwake(reachableForKeepAwake(state, privateNetShare.state()), state.keepAwake === true);
  return { ...state, privateNetShare: privateNetShare.state(), jdxbCandidates, jdxbLanCandidates: lan };
}

async function desktopCompanionState() {
  return decorateDesktopCompanionState(await companionState());
}

function companionLaunchOptions() {
  return {
    resourcesPath: process.resourcesPath,
    harnessPort: SERVER_PORT,
    mutationToken: companionMutationToken,
    // Only an embedded server receives the private half; a dev server must not advertise the public key.
    secretPublicKey: app.isPackaged && serverProc ? phoneSecretIdentity?.publicKey ?? null : null,
    log: slog,
  };
}

async function startDesktopCompanion({ remember = true, routes = ["wifi"] } = {}) {
  const localState = await startCompanion(companionLaunchOptions());
  if (!localState.enabled || localState.error) return desktopCompanionState();
  if (remember) for (const route of routes.filter((name) => name === "wifi")) await rememberCompanionRoute(route, true);
  phoneLinkRoutes.touched();
  return desktopCompanionState();
}

async function stopDesktopCompanion({ remember = true } = {}) {
  if (remember) {
    for (const route of ["wifi", "jdxb"]) await rememberCompanionRoute(route, false);
    await privateNetShare.apply(companionSettings().routes.jdxb);
  }
  syncCompanionKeepAwake(false, false);
  await stopCompanion();
  return desktopCompanionState();
}

const privateNetShare = createPrivateNetShare({
  check: (savedAddress) => checkJdxb({ savedAddress }),
  allowed: () => true,
  log: slog,
});
const phoneLinkRoutes = createPhoneLinkRoutes({
  shareChanged: () => privateNetShare.apply(companionSettings().routes.jdxb),
  rememberRoute: rememberCompanionRoute,
  routeOn: companionRouteOn,
  jdxbRoute: () => companionSettings().routes.jdxb,
  dismissNotice: dismissCompanionNotice,
  state: () => desktopCompanionState(),
  running: companionRunning,
  log: slog,
  changed: () => Promise.resolve(),
  wake: () => (!companionRunning() && companionStartsAtLaunch({ remoteClient: Boolean(desktopRemoteAccess), serverReady }) ? startDesktopCompanion({ remember: false }) : null),
  sleep: () => stopDesktopCompanion({ remember: false }),
});

setCompanionLifecycleListener(({ expected, pid }) => {
  if (expected) return;
  slog(`owned companion exited unexpectedly pid=${pid ?? "unknown"}`);
  syncCompanionKeepAwake(false, false);
});

function installationDisplayName() {
  const hostname = [...os.hostname()]
    .filter((character) => character.codePointAt(0) >= 32 && character.codePointAt(0) !== 127)
    .join("")
    .trim();
  return hostname.slice(0, 80) || "This computer";
}

async function gatherDiagnostics() {
  const serverStatus = await fetch(`http://127.0.0.1:${SERVER_PORT}/api/config`, {
    signal: AbortSignal.timeout(3_000),
  })
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
  const performance = await fetch(`http://127.0.0.1:${SERVER_PORT}/api/diagnostics/performance`, { signal: AbortSignal.timeout(3_000) })
    .then((res) => (res.ok ? res.json() : null))
    .then((body) => (typeof body?.text === "string" ? body.text : ""))
    .catch(() => "");
  const log = readSafeLogTail(path.join(LOG_DIR, "server.log"));
  const desktopLog = readSafeLogTail(DESKTOP_CRASH_LOG);
  const updaterLog = readSafeLogTail(path.join(LOG_DIR, "updater.log"));
  return buildDiagnosticsReport({
    appInfo: {
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron,
      node: process.versions.node,
      packaged: app.isPackaged,
      uptimeSeconds: Math.round(process.uptime()),
    },
    configSummary: serverStatus ?? {},
    performance,
    desktopLogTail: desktopLog?.tail ?? "",
    updaterLogTail: updaterLog?.tail ?? "",
    logTail: log?.tail ?? "",
  });
}

let serverStartConflictOnly = false;

function syncPhoneSecretKey(proc) {
  const message = phoneSecretPrivateKeyMessage(phoneSecretIdentity);
  if (!message) return;
  try {
    proc.postMessage(message);
  } catch (error) {
    slog(`phone credential key sync failed: ${error?.message ?? error}`);
  }
}

function syncDesktopMutationToken(proc) {
  try {
    proc.postMessage({
      type: "lantera:desktop-mutation-token",
      token: desktopMutationToken,
      companionToken: companionMutationToken,
    });
  } catch (error) {
    slog(`desktop mutation capability sync failed: ${error?.message ?? error}`);
  }
}

const savePhoneSecretOnce = createPhoneSecretSaveCoordinator((target, value) =>
  saveWorkspaceCredential(target, value),
);

function receivePhoneSecretSave(proc, rawMessage) {
  const request = decodePhoneSecretSaveRequest(rawMessage);
  if (!request) return false;
  void savePhoneSecretOnce(request).then((result) => {
    try {
      proc.postMessage(result);
    } catch (error) {
      slog(`phone credential save result failed: ${error?.message ?? error}`);
    }
  });
  return true;
}

async function startServerOn(port, dataDir = runningDataDir ?? startupEnvironmentDir(environmentsState, desktopDataDir())) {
  if (desktopShutdownStarted) return { proc: null, abort: true };
  const { entry, compileCacheDir } = serverChildLaunch({
    resourcesPath: process.resourcesPath,
    userData: app.getPath("userData"),
  });
  const childEnv = {
    // The parent owns the data-dir lease; a child only validates it, so fallback-port children never replace it.
    ...process.env,
    ...systemProxy.latest(),
    ...desktopDataDirLease.utilityServerLeaseEnvironment(),
    OMB_DATA_DIR: dataDir,
    // Fail-closed until this process sends the private connection; never a descriptor inherited from the shell.
    OMB_DESKTOP_PARENT: "1",
    OMB_DESKTOP_LAUNCH_ID: desktopLaunchId,
    OMB_STATIC_DIR: path.join(process.resourcesPath, "ui"),
    OMB_RESOURCES_PATH: process.resourcesPath,
    // The server runs engine installs on this executable as Node: the app's own runtime, not the person's.
    OMB_ELECTRON_PATH: process.execPath,
    OMB_SKILLS_DIR: path.join(process.resourcesPath, "skills"),
    OMB_PORT: String(port),
    OMB_APP_VERSION: app.getVersion(),
    OMB_USER_DATA: app.getPath("userData"),
    OMB_CREDENTIAL_STORE: credentialStoreUnavailable ? "unavailable" : "ok",
    ...workspaceCredentialEnv(secureCredentials),
  };
  delete childEnv.OMB_BROWSER_CONNECTION;
  if (app.isPackaged) delete childEnv.OMB_TEST_COOKIE_KEY;
  delete childEnv.OMB_SERVER_COMPILE_CACHE;
  if (compileCacheDir) childEnv.OMB_SERVER_COMPILE_CACHE = compileCacheDir;
  slog(`fork ${entry} port=${port}`);
  launchRecord.mark("serverForked");
  const proc = utilityProcess.fork(entry, [], {
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let resolveServerExit;
  utilityServerExits.set(proc, new Promise((resolve) => {
    resolveServerExit = resolve;
  }));
  const listening = listeningSignal();
  proc.stdout?.on("data", (d) => {
    listening.hear(String(d));
    if (listening.heard()) launchRecord.mark("serverListening");
    slog(`[out] ${String(d).trimEnd()}`);
  });
  proc.stderr?.on("data", (d) => slog(`[err] ${String(d).trimEnd()}`));
  proc.on("message", (message) => {
    if (!serverSupervisor.isCurrent(proc)) return;
    try {
      if (browserPanes.receive(proc, message) || trustedApprovalMode.receive(proc, message)) return;
      if (receivePhoneSecretSave(proc, message) || privateNetShare.receive(message)) return;
    } catch (error) {
      slog(`desktop private sync rejected: ${error?.message ?? error}`);
    }
  });
  proc.once("spawn", () => {
    slog(`spawned pid=${proc.pid}`);
    launchRecord.mark("serverSpawned");
    if (!serverSupervisor.isCurrent(proc)) return;
    syncDesktopMutationToken(proc);
    void privateNetShare.attach(proc, port, companionSettings().routes.jdxb);
    syncPhoneSecretKey(proc);
    grantLocalComputer(proc, (child) => serverSupervisor.isCurrent(child));
    browserPanes.attach(proc);
  });
  let exited = false;
  proc.once("exit", (code) => {
    exited = true;
    trustedApprovalMode.rejectProcess(proc);
    resolveServerExit();
    slog(`exited code=${code}`);
  });
  serverSupervisor.watch(proc);
  const identity = await pollServerIdentity({
    port,
    pid: () => proc.pid,
    bootTimeoutMs: SERVER_BOOT_TIMEOUT_MS,
    isExited: () => exited || desktopShutdownStarted,
    isListening: listening.heard,
    listened: listening.announced,
    listeningGraceMs: SERVER_LISTENING_GRACE_MS,
  });
  if (identity.outcome === "ready" && serverSupervisor.isCurrent(proc)) return { proc };
  slog(bootFailureMessage(port, identity));
  const stopped = await stopUtilityServer(proc);
  if (!stopped) {
    slog(`child on port ${port} did not exit after termination; refusing to start a sibling server`);
  }
  return { proc: null, reason: stopped ? identity.outcome : "stuck-child", abort: !stopped };
}

async function startServerPackaged() {
  let everyPortForeignOwned = true;
  await bootHeadStart.take("proxy");
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const port of DESKTOP_PORTS) {
      if (desktopShutdownStarted) return false;
      const started = await startServerOn(port);
      if (started.proc) {
        SERVER_PORT = port;
        if (serverSupervisor.ready(started.proc)) return true;
      }
      if (started.abort) return false;
      if (started.reason !== "foreign-owner") everyPortForeignOwned = false;
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  serverStartConflictOnly = everyPortForeignOwned;
  return false;
}

let cuaReady = Promise.resolve({ mode: "unavailable", reason: "not-started" });
const androidDevice = createAndroidDeviceController({ resourcesPath: process.resourcesPath });
const displayMediaGuard = createDisplayMediaGuard();
let displayMediaRequestCount = 0;

function rendererOrigin() {
  return new URL(app.isPackaged || desktopRemoteAccess ? `http://127.0.0.1:${SERVER_PORT}` : DEV_URL).origin;
}

function respondToDisplayMediaRequest(callback, response) {
  const error = invokeDisplayMediaCallback(callback, response);
  if (error && response.video) {
    console.error("[screen-preview] failed to deliver selected source:", error);
  }
}

function notifyDesktopViewer(open) {
  if (!desktopViewerOwner?.isDestroyed()) {
    desktopViewerOwner.send("desktop-viewer:state", {
      open,
      contextId: desktopViewerContextId,
    });
  }
}

function openDesktopViewer(owner, rawUrl, rawTitle, contextId) {
  if (!owner || owner.isDestroyed()) throw new Error("The Lantera window is unavailable");
  const url = desktopViewerUrl(rawUrl);
  const titleCandidate = Object.prototype.toString.call(rawTitle) === "[object String]" ? rawTitle.trim() : "";
  const title = titleCandidate ? titleCandidate.slice(0, 80) : nativeT("native.viewer.fallbackTitle");
  const nextContextId = Object.prototype.toString.call(contextId) === "[object String]" ? contextId.slice(0, 120) : null;

  if (desktopViewerWindow && !desktopViewerWindow.isDestroyed()) {
    const previous = desktopViewerWindow;
    const previousOwner = desktopViewerOwner;
    const previousContextId = desktopViewerContextId;
    desktopViewerWindow = null;
    previous.close();
    if (previousContextId !== nextContextId && previousOwner && !previousOwner.isDestroyed()) {
      previousOwner.send("desktop-viewer:state", { open: false, contextId: previousContextId });
    }
  }
  desktopViewerOwner = owner.webContents;
  desktopViewerContextId = nextContextId;

  const viewer = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    parent: owner,
    modal: false,
    show: false,
    title,
    icon: resolvedWindowIcon(),
    backgroundColor: windowBackground(savedSkinPrefersDark()),
    autoHideMenuBar: process.platform !== "win32",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // Non-persistent partition: provider cookies stay out of the app renderer and die on exit.
      partition: "lantera-desktop-viewer",
    },
  });
  if (process.platform === "win32") {
    try { viewer.setMenuBarVisibility(false); } catch {}
  }
  desktopViewerWindow = viewer;
  const viewerOrigin = url.origin;

  viewer.webContents.session.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
    desktopViewerPermissionAllowed(permission, requestingOrigin, viewerOrigin),
  );
  viewer.webContents.session.setPermissionRequestHandler((webContents, permission, callback, details) =>
    callback(desktopViewerPermissionAllowed(permission, details?.requestingUrl || webContents.getURL(), viewerOrigin)),
  );

  viewer.once("ready-to-show", () => {
    if (viewer.isDestroyed()) return;
    viewer.show();
    viewer.focus();
    viewer.webContents.focus();
  });
  viewer.on("closed", () => {
    if (desktopViewerWindow !== viewer) return;
    desktopViewerWindow = null;
    notifyDesktopViewer(false);
    desktopViewerOwner = null;
    desktopViewerContextId = null;
  });
  viewer.on("page-title-updated", (event) => {
    event.preventDefault();
    viewer.setTitle(title);
  });
  viewer.webContents.setWindowOpenHandler(({ url: target }) => {
    try {
      const external = desktopViewerUrl(target);
      void shell.openExternal(external.toString());
    } catch {
    }
    return { action: "deny" };
  });
  viewer.webContents.on("will-navigate", (event, target) => {
    if (sameDesktopViewerOrigin(target, viewerOrigin)) return;
    event.preventDefault();
    try {
      void shell.openExternal(desktopViewerUrl(target).toString());
    } catch {
    }
  });
  viewer.webContents.on("did-fail-load", (_event, code, description, failedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3 || viewer.isDestroyed() || failedUrl.startsWith("data:")) return;
    void viewer.loadURL(desktopViewerErrorPage(description || nativeT("native.viewer.noResponse"), url.toString(), nativeText));
  });

  notifyDesktopViewer(true);
  void viewer.loadURL(url.toString()).catch((error) => {
    if (viewer.isDestroyed()) return;
    void viewer.loadURL(desktopViewerErrorPage(error?.message ?? nativeT("native.viewer.noResponse"), url.toString(), nativeText));
  });
  return true;
}

function ensureDesktopWorkspace(owner) {
  if (!owner || owner.isDestroyed()) throw new Error("The Lantera window is unavailable");
  if (desktopWorkspaceManager) {
    if (desktopWorkspaceOwner !== owner) {
      throw new Error("The two-desktop view belongs to another app window");
    }
    return desktopWorkspaceManager;
  }

  desktopWorkspaceOwner = owner;
  const manager = createDesktopWorkspaceManager({
    owner,
    createView: (options) => new WebContentsView(options),
    partitionPrefix: `lantera-desktop-workspace-${randomUUID()}`,
    notify: (state) => {
      if (!owner.isDestroyed() && !owner.webContents.isDestroyed()) {
        owner.webContents.send("desktop-workspace:state", state);
      }
    },
  });
  desktopWorkspaceManager = manager;

  owner.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) manager.closeAll();
  });
  owner.webContents.on("render-process-gone", () => manager.closeAll());
  owner.once("closed", () => {
    manager.closeAll();
    if (desktopWorkspaceManager === manager) {
      desktopWorkspaceManager = null;
      desktopWorkspaceOwner = null;
    }
  });
  return manager;
}

function desktopWorkspaceForEvent(event, create = false) {
  const owner = mainWindow;
  if (!owner || owner.isDestroyed() || event.sender !== owner.webContents) {
    throw new Error("The two-desktop view is available only to the main app window");
  }
  if (desktopWorkspaceManager && desktopWorkspaceOwner !== owner) {
    throw new Error("The two-desktop view belongs to another app window");
  }
  return create ? ensureDesktopWorkspace(owner) : desktopWorkspaceManager;
}

ipcMain.on("screen:preview-intent", localOnlySync("screen:preview-intent", (event) => {
  event.returnValue = displayMediaGuard.begin(event.senderFrame);
}));

ipcMain.on("desktop:unread-count", (event, value) => {
  const sender = BrowserWindow.fromWebContents(event.sender);
  if (!sender || sender !== mainWindow || sender.isDestroyed()) return;
  const next = normalizeUnreadCount(value);
  const increased = next > unreadCount;
  unreadCount = next;
  applyUnreadBadge(sender, { notify: increased });
});

const {
  LOCAL_ID,
  activeEnvironment,
  activeRemote,
  allowedOrigins,
  bootEnvironmentDir,
  savedPlace,
  startupEnvironmentDir,
  withActive,
  withEnvironment,
  withLocalEnvironment,
  withMicrophone,
  withPlaceColor,
  withPlaceName,
  withoutEnvironment,
  workspaceMenuTemplate,
  workspaceNavigationAllowed,
  workspaceSenderAllowed,
  workspaceSummary,
  workspaceWindowTitle,
} = environmentsModule;

let environmentsState = { environments: [], activeId: LOCAL_ID };
let computerSharing;
let sharedComputersAllowed = false;

async function refreshSharedComputersAllowed() {
  sharedComputersAllowed = await fetch(`http://127.0.0.1:${SERVER_PORT}/api/config`, { signal: AbortSignal.timeout(3_000) })
    .then((res) => (res.ok ? res.json() : null))
    .then((status) => status?.features?.sharedComputers === true)
    .catch(() => false);
  return sharedComputersAllowed;
}

function sharingController() {
  computerSharing ??= createComputerSharing({
    file: path.join(app.getPath("userData"), "computer-sharing.json"),
    protectedPaths: [desktopDataDir(), cleanWorkspaceDir(desktopDataDir()), profilesDir(desktopDataDir())],
    fetch: (...args) => session.defaultSession.fetch(...args),
    environments: () => environmentsState.environments,
    localEnvironments: () => ownEnvironmentIds([desktopDataDir(), runningDataDir]),
    enabled: refreshSharedComputersAllowed,
    t: nativeT,
    serverPorts: () => [SERVER_PORT],
    screen: screenControl.now,
    askForScreen,
    prompt: createAskPrompt({
      t: nativeT,
      dialog,
      window: () => mainWindow,
      idleSeconds: () => (powerMonitor.getSystemIdleState(1) === "unknown" ? null : powerMonitor.getSystemIdleTime()),
    }),
    startScreen: screenControl.start,
    confirmTerminal: () => lendingDialogs.lendTerminal(true, () => sharingController().lendTerminal(true)),
    log: slog,
    linkHeaders: async (env) => ({ cookie: (await session.defaultSession.cookies.get({ url: env.origin })).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") }),
    onChange: (summary) => {
      lendingIndicator().update(summary);
      loginItem.follow(summary.lending.length > 0);
    },
    cuaConnection: () => cuaReady,
    screenLocked: () => powerMonitor.getSystemIdleState(1) === "locked",
    idleSeconds: () => (powerMonitor.getSystemIdleState(1) === "unknown" ? null : powerMonitor.getSystemIdleTime()),
    hostControl: createHostScreenLease({
      url: () => `http://127.0.0.1:${SERVER_PORT}/api/desktop/shared-computer-control`,
      headers: () => desktopServerHeaders({}, { packaged: app.isPackaged, token: desktopMutationToken }),
    }),
  });
  return computerSharing;
}

const cleanWorkspace = createCleanWorkspace({
  t: nativeT,
  dataDir: desktopDataDir,
  running: () => runningDataDir,
  swap: (dir, how) => switchLocalEnvironmentTo(dir, LOCAL_ID, true, how?.background === true),
  allowed: () => app.isPackaged && !desktopRemoteAccess,
  changed: () => { railChanged(); },
  log: slog,
});

const screenControl = createScreenControl({
  connection: () => cuaReady,
  remote: () => Boolean(desktopRemoteAccess),
  request: requestComputerUse,
  log: slog,
});

let screenAskedAt = -Infinity;
function askForScreen(connection) {
  if (process.platform !== "darwin" || desktopRemoteAccess || !missingPermissions(connection?.reason).length || Date.now() - screenAskedAt < 10 * 60_000) return;
  screenAskedAt = Date.now();
  void requestComputerUse().catch((error) => slog(`computer control: ${error?.message ?? error}`));
}

const loginItem = createOpenAtLogin({ app, file: path.join(app.getPath("userData"), "open-at-login.json"), home: os.homedir() });
installOpenAtLogin({ ipcMain, guard: localOnly, loginItem, changed: refreshApplicationMenu });

function readDefaultUpdateFeedUrl() {
  try {
    const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    const configured = typeof pkg?.lanteraUpdate?.feedUrl === "string" ? pkg.lanteraUpdate.feedUrl.trim() : "";
    return configured || DEFAULT_UPDATE_FEED_URL;
  } catch {
    return DEFAULT_UPDATE_FEED_URL;
  }
}

const autoUpdater = createAutoUpdater({
  currentVersion: app.getVersion(),
  packaged: app.isPackaged,
  userDataDir: app.getPath("userData"),
  logsDir: LOG_DIR,
  execPath: process.execPath,
  defaultFeedUrl: readDefaultUpdateFeedUrl(),
  envFeedUrl: process.env.LANTERA_UPDATE_URL ?? "",
  forceEnable: process.env.LANTERA_UPDATE_FORCE_ENABLE === "1",
  ...(Number(process.env.LANTERA_UPDATE_CHECK_INTERVAL_MS) > 0
    ? { checkIntervalMs: Number(process.env.LANTERA_UPDATE_CHECK_INTERVAL_MS) }
    : {}),
  fetchFn: (...args) => net.fetch(...args),
  prepareForInstall: async () => {
    await performDesktopShutdownCleanup();
    desktopTray?.destroy();
    linuxTray?.destroy();
    try { await privateNetShare.stop(); } catch {}
    releaseDesktopDataDirLease();
    releaseSingleInstanceLock(app);
  },
  quitApp: () => {
    app.quit();
    const force = setTimeout(() => app.exit(0), 2_000);
    force.unref?.();
  },
  onState: (state) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      if (mainWindow.webContents.getURL().startsWith(rendererOrigin())) {
        mainWindow.webContents.send("updater:state", state);
      }
    } catch {}
  },
  log: slog,
});

const alwaysOnHome = installAlwaysOnHome({
  ipcMain,
  guard: localOnly,
  loginItem,
  changed: refreshApplicationMenu,
  file: path.join(app.getPath("userData"), "always-on-home.json"),
  blocker: powerSaveBlocker,
  isOnBattery: () => powerMonitor.isOnBatteryPower(),
  updates: () => autoUpdater.unattendedMode(),
  lending: () => computerSharing?.lendingSomewhere() === true,
  log: slog,
});
let hiddenStart = false;

const lendingActivity = createActivityWindow({
  BrowserWindow,
  icon: APP_ICON,
  background: () => windowBackground(savedSkinPrefersDark()),
  entries: () => sharingController().activity(undefined, 200),
  locale: nativeText.intlTag,
});

let lendingTray = null;
function lendingIndicator() {
  lendingTray ??= createLendingIndicator({
    Tray: linuxTray?.Borrowed ?? Tray,
    Menu,
    nativeImage,
    Notification,
    iconPath: APP_ICON,
    t: nativeT,
    onPause: () => sharingController().pause(),
    onActivity: () => lendingActivity.show(),
    onResume: () => void sharingController().resume()?.catch((error) => slog(`lending resume: ${error?.message ?? error}`)),
    onStartScreen: () => void screenControl.start(),
    onTerminal: (on) => void lendingDialogs.lendTerminal(on, () => sharingController().lendTerminal(on)).catch((error) => slog(`lending terminal: ${error?.message ?? error}`)),
    onQuit: process.platform === "win32" || linuxTray ? () => app.quit() : null,
  });
  return lendingTray;
}

const lendableServer = (env) => Boolean(env?.origin) && env.kind !== "local";
const placeColorDot = dotIcons(nativeImage);

function environmentsFile() {
  return path.join(app.getPath("userData"), "environments.json");
}

const environmentsStore = createEnvironmentsFile({ file: environmentsFile, fs, path, log: slog });
vouchForPlainHttpServers(app.commandLine, environmentsStore.read().environments);

function activeOrigin() {
  return activeEnvironment(environmentsState)?.origin ?? rendererOrigin();
}

function refreshApplicationMenu() {
  Menu.setApplicationMenu(
    buildApplicationMenu({
      environments: environmentsState.environments,
      activeId: environmentsState.activeId,
      onSwitch: (id) => void workspaceMenuAction(() => switchEnvironment(id)),
      onAddFromClipboard: () => void addServerFromClipboard(),
      onConnect: () => void workspaceMenuAction(openWorkspaceSettings),
      onForget: (id) => void workspaceMenuAction(() => forgetEnvironment(id)),
      onOpenSettings: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("app:open-settings"); },
      onCheckForUpdates: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          activateExistingWindow([mainWindow]);
          mainWindow.webContents.send("app:open-settings", "app");
        }
        void autoUpdater.checkNow({ manual: true });
      },
      openAtLogin: loginItem.available() ? { checked: loginItem.chosen(), onToggle: (on) => { loginItem.choose(on); refreshApplicationMenu(); } } : null,
      t: nativeT,
    }),
  );
}

function mainWindowTitle() {
  return workspaceWindowTitle(environmentsState, desktopRemoteAccess, nativeT);
}

function persistEnvironments(next) {
  environmentsStore.write(next);
  environmentsState = next;
  refreshApplicationMenu();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(mainWindowTitle());
  try { railChanged(); } catch {}
}

function applyNativeLanguage() {
  relabelDesktop({ menu: refreshApplicationMenu, trays: [desktopTray, linuxTray, lendingTray], window: mainWindow, title: mainWindowTitle, badge: applyUnreadBadge });
}

async function workspaceMenuAction(action) {
  try {
    await action();
  } catch (error) {
    await dialog.showMessageBox({
      type: "error",
      message: nativeT("native.dialog.updateServers.title"),
      detail: error?.code === ENVIRONMENTS_SAVE_FAILED ? nativeT("native.dialog.updateServers.saveFailed") : error.message,
    });
  }
}

function navigateMainWindow(url) {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve(false);
  return mainWindow.loadURL(url).then(() => true, () => false);
}

function acquireDataDirLeaseFor(dir) {
  return dir === desktopDataDir()
    ? acquireDataDirLease(dir, { t: nativeT, legacyDataDir: legacyDesktopDataDirs() })
    : acquireDataDirLease(dir, { t: nativeT });
}

/** Pause the supervisor first, or its recovery forks on the wrong data dir; resume() stays in the finally. */
async function switchLocalEnvironmentTo(targetDir, targetId, quiet = false, background = false) {
  if (!app.isPackaged) return { ok: false, error: "dev" };
  if (localSwitchInFlight) return { ok: false, error: "busy" };
  const previousDir = runningDataDir ?? startupEnvironmentDir(environmentsState, desktopDataDir());
  const asked = placeSwitch.turn();
  const windowFollows = () => !background && (placeSwitch.turn() === asked || (mainWindow && !mainWindow.isDestroyed() && senderIsLocal({ sender: mainWindow.webContents })));
  let startedProc = null;
  let switchSucceeded = false;
  const failedSwitch = () => {
    if (!quiet) dialog.showErrorBox(nativeT("native.dialog.switchEnv.title"), nativeT("native.dialog.switchEnv.body"));
    return { ok: false, error: "switch-failed" };
  };
  localSwitchInFlight = true;
  serverSupervisor.pause();
  try {
    const result = await switchLocalEnvironment({
      targetDir,
      targetId,
      port: SERVER_PORT,
      deps: {
        stopChild: async () => {
          const proc = serverProc;
          if (proc && !(await stopUtilityServer(proc))) throw new Error("the server child did not stop");
        },
        releaseLease: async () => {
          desktopDataDirLease?.release();
          desktopDataDirLease = null;
        },
        acquireLease: async (dir) => {
          desktopDataDirLease = acquireDataDirLeaseFor(dir);
          runningDataDir = dir;
        },
        createDir: async (dir) => {
          await fs.promises.mkdir(dir, { recursive: true });
        },
        startChild: async (port) => {
          const started = await startServerOn(port, targetDir);
          if (!started.proc) return null;
          startedProc = started.proc;
          serverSupervisor.ready(started.proc);
          return started.proc;
        },
        probeReady: async () => "ready",
        rollback: async () => {
          if (startedProc) await stopUtilityServer(startedProc);
          try {
            desktopDataDirLease?.release();
          } catch (error) {
            slog(`switch rollback lease release failed: ${error?.message ?? error}`);
          }
          desktopDataDirLease = null;
          desktopDataDirLease = acquireDataDirLeaseFor(previousDir);
          runningDataDir = previousDir;
          const restored = await startServerOn(SERVER_PORT, previousDir);
          if (restored.proc) serverSupervisor.ready(restored.proc);
          else {
            const error = new Error(`could not restart the server on ${previousDir}`);
            slog(`switch rollback ${error.message}`);
            throw error;
          }
        },
        persistActive: (id) => { if (windowFollows()) persistEnvironments(withActive(environmentsState, id)); },
        log: slog,
      },
    });
    if (!result.ok) {
      slog(`environment switch to ${targetDir} failed (${result.error})`);
      return failedSwitch();
    }
    switchSucceeded = true;
    if (windowFollows() && mainWindow && !mainWindow.isDestroyed()) navigateMainWindow(rendererOrigin());
    return { ok: true };
  } catch (error) {
    slog(`environment switch to ${targetDir} failed (${error?.message ?? error})`);
    return failedSwitch();
  } finally {
    serverSupervisor.resume();
    if (!switchSucceeded && (!serverProc || !serverSupervisor.isCurrent(serverProc))) {
      slog(`environment switch to ${targetDir} left no server child; restarting the active environment`);
      await reviveAfterFailedSwitch({
        previousDir,
        hasLease: () => Boolean(desktopDataDirLease),
        log: slog,
        acquireLease: async (dir) => { desktopDataDirLease = acquireDataDirLeaseFor(dir); runningDataDir = dir; },
        startChild: async (dir) => { const revived = await startServerOn(SERVER_PORT, dir); if (revived.proc) serverSupervisor.ready(revived.proc); return revived.proc; },
      });
    }
    localSwitchInFlight = false;
  }
}

async function switchEnvironment(id, stale = () => false) {
  if (id === LOCAL_ID && cleanWorkspace.profile()) return void await localProfiles.computer();
  if (id !== LOCAL_ID && !environmentsState.environments.some((entry) => entry.id === id)) return;
  if (id === environmentsState.activeId) return;
  const entry = environmentsState.environments.find((candidate) => candidate.id === id);
  if (entry?.kind === "local") return await switchLocalEnvironmentTo(entry.dataDir, entry.id);
  if (id === LOCAL_ID && (runningDataDir ?? desktopDataDir()) !== desktopDataDir() && !cleanWorkspace.active()) {
    return await switchLocalEnvironmentTo(desktopDataDir(), LOCAL_ID);
  }
  if ((entry && !(await serverOpens(entry, { t: nativeT, fetch: (...args) => session.defaultSession.fetch(...args), dialog, forget: (gone) => forgetEnvironment(gone, false, true) }))) || stale()) return;
  persistEnvironments(withActive(environmentsState, id));
  await navigateMainWindow(activeOrigin());
}

function createLocalEnvironment(name, dataDir) {
  if (!app.isPackaged) return { ok: false, error: "dev", state: environmentsState };
  const state = environmentsState;
  let candidateDir;
  if (dataDir === undefined || dataDir === null || dataDir === "") {
    const slug = typeof name === "string"
      ? name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
      : "";
    if (typeof name !== "string" || !name.trim()) return { ok: false, error: "name", state };
    candidateDir = path.join(os.homedir(), `.lantera-${slug && slug !== "clean" && slug !== "profiles" ? slug : randomUUID().slice(0, 8)}`);
  } else {
    candidateDir = typeof dataDir === "string" ? dataDir.trim() : "";
    if (
      !candidateDir
      || candidateDir.split(/[\\/]/).some((segment) => segment === "." || segment === "..")
      || candidateDir !== path.normalize(candidateDir)
    ) {
      return { ok: false, error: "path", state };
    }
  }
  const result = withLocalEnvironment(state, { name, dataDir: candidateDir }, randomUUID, desktopDataDir());
  if (!result.ok) return { ok: false, error: result.error, state };
  persistEnvironments(result.state);
  return { ok: true, state: environmentsState };
}

function openWorkspaceSettings(computerId) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const id = typeof computerId === "string" ? computerId : null;
  if (senderIsLocal({ sender: mainWindow.webContents })) {
    mainWindow.webContents.send("workspaces:open-settings", id);
  } else {
    persistEnvironments(withActive(environmentsState, LOCAL_ID));
    navigateMainWindow(`${rendererOrigin()}/?desktop-settings=workspaces${id ? `&share-computer=${encodeURIComponent(id)}` : ""}`);
  }
}

async function addServerFromClipboard() {
  try {
    return await connectHostedWorkspace(clipboard.readText());
  } catch (error) {
    await dialog.showMessageBox({
      type: "info",
      message: nativeT("native.dialog.connectFailed.title"),
      detail: `${error.message}\n${nativeT("native.dialog.connectFailed.detailOther")}`,
    });
    return false;
  }
}

const serverConnect = createServerConnect({
  fetch: (...args) => session.defaultSession.fetch(...args),
  t: nativeT,
  privateNet: () => onPrivateNetwork(os.networkInterfaces()),
  ownEnvironmentId: async () => (await (await localServerRequest("/.well-known/lantera/environment")).json())?.environmentId ?? null,
  ask: async (found) => (await dialog.showMessageBox({
    type: "question",
    buttons: [nativeT("native.dialog.connect.button"), nativeT("native.common.cancel")],
    defaultId: 0,
    cancelId: 1,
    message: nativeT("native.dialog.connect.title", { host: found.label }),
    detail: nativeT(found.code || found.credential ? "native.dialog.connect.withCode" : "native.dialog.connect.noCode"),
  })).response === 0,
  open: (found, name) => {
    const next = withEnvironment(
      environmentsState,
      { origin: found.origin, name: name ?? environmentsState.environments.find((e) => e.origin === found.origin)?.name ?? found.label },
      () => randomUUID(),
    );
    persistEnvironments(withActive(next, next.environments.find((e) => e.origin === found.origin).id));
    navigateMainWindow(pairingPageUrl(found.origin, found.code ?? found.credential));
  },
});
const connectHostedWorkspace = (input, name) => serverConnect.connectAsking(input, name);

// Per-server microphone consent; "Don't Allow" holds until quit or forget, so a page cannot keep re-asking.
const remoteMicrophoneAsks = new Map();
const remoteMicrophoneRefused = new Set();
function askRemoteMicrophone(origin) {
  const env = activeEnvironment(environmentsState);
  if (!env || env.origin !== origin || env.microphone === true || remoteMicrophoneRefused.has(origin)) return null;
  if (!remoteMicrophoneAsks.has(origin)) {
    const ask = (async () => {
      const options = {
        type: "question",
        buttons: [nativeT("native.dialog.mic.allow"), nativeT("native.dialog.mic.deny")],
        defaultId: 1,
        cancelId: 1,
        message: nativeT("native.dialog.mic.title", { name: env.name }),
        detail: nativeT("native.dialog.mic.detail", { host: new URL(origin).host }),
      };
      const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
      const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
      if (response !== 0) return void remoteMicrophoneRefused.add(origin);
      if (environmentsState.environments.some((e) => e.id === env.id && e.origin === origin)) persistEnvironments(withMicrophone(environmentsState, env.id));
    })().finally(() => remoteMicrophoneAsks.delete(origin));
    remoteMicrophoneAsks.set(origin, ask);
  }
  return remoteMicrophoneAsks.get(origin);
}

async function forgetEnvironment(id, purge = false, confirmed = false) {
  const env = environmentsState.environments.find((e) => e.id === id);
  if (!env) return;
  if (env.kind === "local" && environmentsState.activeId === id) return { ok: false, error: "active" };
  if (env.kind !== "local" && !confirmed) {
    const { response } = await dialog.showMessageBox({
      type: "warning",
      buttons: [nativeT("native.dialog.removeServer.button"), nativeT("native.common.cancel")],
      defaultId: 1,
      cancelId: 1,
      message: nativeT("native.dialog.removeServer.title", { name: env.name }),
      detail: nativeT("native.dialog.removeServer.detail"),
    });
    if (response !== 0) return;
  }
  sharingController().forget(env);
  remoteMicrophoneRefused.delete(env.origin);
  const wasActive = environmentsState.activeId === id;
  if (purge === true && env.kind === "local") {
    if (localSwitchInFlight) return { ok: false, error: "busy" };
    const resolved = path.resolve(env.dataDir);
    const root = path.resolve(desktopDataDir());
    const canonical = (dir) => { try { return fs.realpathSync(dir); } catch { return dir; } };
    const resolvedCanon = canonical(resolved);
    const rootCanon = canonical(root);
    if (runningDataDir && canonical(runningDataDir) === resolvedCanon) return { ok: false, error: "active" };
    if (path.basename(resolved).startsWith(".lantera") && resolvedCanon !== rootCanon && !resolvedCanon.startsWith(rootCanon + path.sep)) {
      try {
        await fs.promises.rm(resolved, { recursive: true, force: true });
      } catch (error) {
        slog(`forget environment: purge failed (${error?.message ?? error})`);
        return { ok: false, error: "purge" };
      }
    } else {
      slog(`forget environment: purge skipped for ${env.dataDir}`);
    }
  }
  persistEnvironments(withoutEnvironment(environmentsState, id));
  if (wasActive) navigateMainWindow(activeOrigin());
  if (!env.origin) return { ok: true };
  try {
    const response = await session.defaultSession.fetch(`${env.origin}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: { origin: env.origin },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    slog(`forget server: logout skipped (${error?.message ?? error})`);
    await dialog.showMessageBox({ type: "warning", message: nativeT("native.dialog.forgotten.title"), detail: nativeT("native.dialog.forgotten.detail") });
  }
  try {
    await session.defaultSession.clearStorageData({ origin: env.origin, storages: ["localstorage", "indexdb", "serviceworkers", "cachestorage"] });
  } catch (error) {
    slog(`forget server: storage clear failed: ${error?.message ?? error}`);
  }
  return { ok: true };
}

function showContextMenu(win, params) {
  Menu.buildFromTemplate(contextMenuTemplate(params, { webContents: win.webContents, clipboard, downloads: mediaDownloads, t: nativeT })).popup({ window: win, frame: params.frame });
}
const mediaDownloads = createMediaDownloads({
  dialog,
  shell,
  t: (...args) => nativeT(...args),
  log: slog,
  openDir: () => path.join(app.getPath("temp"), "lantera-open-media"),
  downloadsDir: () => app.getPath("downloads"),
});

function createWindow({ deferNavigation = false } = {}) {
  const waitsForSkinSync = process.platform === "win32";
  const primary = screen.getPrimaryDisplay();
  const displays = [primary, ...screen.getAllDisplays().filter((display) => display.id !== primary.id)];
  const restored = resolveWindowState(windowStateFile.read(), displays.map((display) => display.workArea));
  const isWin = process.platform === "win32";
  const winIcon = resolvedWindowIcon();
  const win = new BrowserWindow({
    ...restored.bounds,
    minWidth: MIN_BOUNDS.width,
    minHeight: MIN_BOUNDS.height,
    show: !waitsForSkinSync && !startupScreen,
    icon: winIcon,
    backgroundColor: windowBackground(savedSkinPrefersDark()),
    autoHideMenuBar: process.platform !== "darwin" && !isWin,
    ...windowChromeOptions(process.platform, windowFrameMade = desktopPrefs?.windowFrame() === true),
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, "preload.cjs"),
      additionalArguments: [
        ...desktopCompanionRendererArguments(rendererOrigin(), desktopRemoteAccess),
        `--omb-app-version=${app.getVersion()}`,
        ...(linuxSoftwareRendering ? [SOFTWARE_RENDERING_ARG] : []),
      ],
    },
  });
  if (isWin) {
    try { win.setMenuBarVisibility(false); } catch {}
    applyWindowIcon(win, winIcon, { platform: process.platform, log: slog });
  }
  mainWindow = win;
  browserPanes.windowOpened(win);
  hiddenStart = false;
  chromeRail.attach(win);
  win.on("show", () => desktopTray?.windowShown(win));
  win.on("focus", () => { if (isWin) try { win.flashFrame(false); } catch {} });
  win.on("enter-full-screen", () => { void broadcastDesktopCapabilities().catch(() => undefined); });
  win.on("leave-full-screen", () => { void broadcastDesktopCapabilities().catch(() => undefined); });
  mainWindowCloseControl = installMainWindowClose(win, {
    isQuitting: () => desktopShutdownStarted,
    isSmokeTest: process.env.OMB_SMOKE_TEST === "1",
    hideToTray: desktopTray ? (target) => desktopTray.hide(target) : null,
  });
  win.setTitle(mainWindowTitle());
  win.webContents.on("page-title-updated", (event) => {
    if (!desktopRemoteAccess && !activeEnvironment(environmentsState)) return;
    event.preventDefault();
    win.setTitle(mainWindowTitle());
  });
  if (startupScreen) {
    pendingSkinSyncShow = null;
    startupScreen.attach(win, { maximized: restored.maximized });
  } else if (waitsForSkinSync) {
    const reveal = () => {
      if (pendingSkinSyncShow === reveal) pendingSkinSyncShow = null;
      if (win.isDestroyed()) return;
      if (!win.isVisible()) win.show();
      if (restored.maximized && !win.isMaximized()) win.maximize();
    };
    pendingSkinSyncShow = reveal;
    const skinSyncFallback = setTimeout(reveal, 5_000);
    skinSyncFallback.unref?.();
    const clearSkinSyncFallback = () => {
      clearTimeout(skinSyncFallback);
      if (pendingSkinSyncShow === reveal) pendingSkinSyncShow = null;
    };
    win.once("show", clearSkinSyncFallback);
    win.once("closed", clearSkinSyncFallback);
  }
  windowStateFile.install(win);
  applyUnreadBadge(win);
  if (restored.maximized && !startupScreen && !waitsForSkinSync) win.maximize();
  win.once("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
      mainWindowCloseControl = null;
      browserPanes.windowClosed(win);
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      void shell.openExternal(externalLinkUrl(url)).catch(() => {
        console.warn("The external web link could not be opened");
      });
    } catch {
    }
    return { action: "deny" };
  });
  const guardNavigation = (event, url) => {
    let origin = null;
    try {
      origin = new URL(url).origin;
    } catch {}
    if (workspaceNavigationAllowed(url, environmentsState, rendererOrigin())) return;
    event.preventDefault();
    slog(`blocked navigation to ${origin ?? "an invalid address"}`);
  };
  win.webContents.on("will-navigate", guardNavigation);
  win.webContents.on("will-redirect", guardNavigation);
  // No page may embed the local server, or any saved server, in this preload-bearing window.
  win.webContents.on("will-frame-navigate", (details) => {
    if (details.isMainFrame) return;
    if (!appFrameNavigationAllowed(details)) return void details.preventDefault();
    let target = null;
    let page = null;
    try {
      target = new URL(details.url).origin;
      page = new URL(win.webContents.getURL()).origin;
    } catch {}
    if (!target || !page || target === page) return;
    if (target === rendererOrigin() || allowedOrigins(environmentsState, rendererOrigin()).has(target)) {
      details.preventDefault();
      slog(`blocked subframe navigation to ${details.url}`);
    }
  });
  win.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    const remote = activeRemote(environmentsState);
    if (!remote) return;
    let origin = null;
    try {
      origin = new URL(validatedURL).origin;
    } catch {}
    if (origin !== remote.origin) return;
    slog(`remote server unreachable (${errorDescription}); back to Local`);
    void dialog.showMessageBox({
      type: "warning",
      message: nativeT("native.dialog.unreachable.title", { name: remote.name }),
      detail: nativeT("native.dialog.unreachable.detail", { reason: `${errorDescription}.` }),
    });
    void workspaceMenuAction(() => switchEnvironment(LOCAL_ID));
  });
  // Not did-finish-load: Electron still reports the main frame as loading then.
  win.webContents.on("did-stop-loading", () => {
    deliverPackageInstall(win);
    deliverChatLink(win);
    desktopNotifications.arrived();
  });
  win.webContents.on("did-finish-load", () => void serverLending.offer(win));

  win.webContents.on("context-menu", (_event, params) => {
    showContextMenu(win, params);
  });

  if (process.env.OMB_SMOKE_TEST === "1") {
    win.webContents.once("did-finish-load", async () => {
      try {
        const result = await win.webContents.executeJavaScript(`
          (async () => {
            if (!window.ogb?.getCapabilities) throw new Error("desktop preload bridge is unavailable");
            let crashPromise = null;
            if (${JSON.stringify(process.env.OMB_SMOKE_CUA === "1")}) {
              crashPromise = new Promise((resolve, reject) => {
                const timeout = setTimeout(() => {
                  unsubscribe?.();
                  reject(new Error("timed out waiting for CUA crash invalidation"));
                }, 10000);
                const unsubscribe = window.ogb.onCapabilitiesChanged((next) => {
                  if (next.localComputer.reasonCode !== "daemon-exited") return;
                  clearTimeout(timeout);
                  unsubscribe();
                  resolve(next.localComputer.reasonCode);
                });
              });
            }
            const [initialCapabilities, healthResponse, ownerMutationResponse] = await Promise.all([
              window.ogb.getCapabilities(),
              fetch("/api/health"),
              fetch("/api/auth/stream-ticket", { method: "POST" }),
            ]);
            if (!healthResponse.ok) {
              throw new Error(\`health request failed: \${healthResponse.status} \${healthResponse.statusText}\`);
            }
            const health = await healthResponse.json();
            if (!ownerMutationResponse.ok) {
              throw new Error(
                \`desktop mutation capability failed: \${ownerMutationResponse.status} \${ownerMutationResponse.statusText}\`,
              );
            }
            let capabilities = initialCapabilities;
            let cuaCrashReason = null;
            let cuaRetryStatus = null;
            if (crashPromise) {
              if (!initialCapabilities.localComputer.available) {
                throw new Error("CUA was not ready before the simulated crash");
              }
              cuaCrashReason = await crashPromise;
              cuaRetryStatus = await window.ogb.localControl.retry();
              capabilities = await window.ogb.getCapabilities();
            }
            return {
              initialCapabilities,
              capabilities,
              cuaCrashReason,
              cuaRetryStatus,
              health,
              location: window.location.href,
              title: document.title,
            };
          })()
        `);
        const expectedLocation = `http://127.0.0.1:${SERVER_PORT}/`;
        if (result.location !== expectedLocation) {
          throw new Error(`unexpected packaged renderer URL: ${result.location} (expected ${expectedLocation})`);
        }
        if (process.env.OMB_SMOKE_BUNDLED_CUA === "1") {
          const connection = await cuaReady;
          const expectedDriver = path.join(process.resourcesPath, "cua-linux-x64", "cua-driver");
          let exactBundledPath = false;
          try {
            exactBundledPath =
              Boolean(connection?.driver?.path) &&
              fs.realpathSync(connection.driver.path) === fs.realpathSync(expectedDriver);
          } catch {}
          result.cuaRuntime = {
            driverSource: connection?.driver?.source,
            exactBundledPath,
            appImagePrivateStage:
              Boolean(process.env.APPIMAGE) &&
              connection?.driver?.path !== expectedDriver &&
              path.basename(path.dirname(connection?.driver?.path ?? "")).startsWith(APPIMAGE_CUA_STAGE_PREFIX),
            driverPath: connection?.driver?.path,
            driverVersion: connection?.driver?.version,
            daemonPid: connection?.daemon?.pid,
            socketPath: connection?.daemon?.socketPath,
            pidFile: connection?.daemon?.socketPath
              ? path.join(path.dirname(connection.daemon.socketPath), "driver.pid")
              : undefined,
            mcpEnv: connection?.mcp?.env,
          };
        }
        result.hardwareAccelerationEnabled = app.isHardwareAccelerationEnabled();
        result.displayMediaRequests = displayMediaRequestCount;
        console.log(`[smoke] renderer-ready ${JSON.stringify(result)}`);
      } catch (error) {
        console.error(`[smoke] renderer-failed ${error?.stack ?? error}`);
      } finally {
        if (process.env.OMB_SMOKE_KEEP_OPEN !== "1") win.close();
      }
    });
  }

  const remote = activeRemote(environmentsState);
  if (!serverReady && (desktopRemoteAccess || (app.isPackaged && !remote))) serverUnavailableWindows.add(win);
  if (deferNavigation) return win;
  if (desktopRemoteAccess) {
    win.loadURL(serverReady ? `http://127.0.0.1:${SERVER_PORT}` : buildErrorPage({ allPortsOccupied: serverStartConflictOnly, logDir: LOG_DIR }, nativeText));
  } else if (remote) {
    void win.loadURL(remote.origin).catch(() => {});
  } else if (app.isPackaged) {
    win.loadURL(serverReady ? `http://127.0.0.1:${SERVER_PORT}` : buildErrorPage({ allPortsOccupied: serverStartConflictOnly, logDir: LOG_DIR, keepTrying: alwaysOnHome.on() }, nativeText));
  } else {
    win.loadURL(DEV_URL);
  }
  return win;
}

// From main so macOS attributes the Screen Recording prompt to the app, not the server.
ipcMain.handle("screen:frame", localOnly("screen:frame", async () => {
  if (process.platform !== "darwin" && process.platform !== "win32") return null;
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: 1280, height: 800 },
  });
  return sources[0]?.thumbnail.toDataURL() ?? null;
}));

// Renderer-controlled text must never become a process argument: the user reviews and pastes it.
ipcMain.handle("engine:open-terminal", localOnly("engine:open-terminal", async (_event, command) => {
  if (typeof command !== "string" || !command.trim()) return false;
  clipboard.writeText(command);
  return openBlankTerminal();
}));
ipcMain.handle("engine:open-cli-terminal", localOnly("engine:open-cli-terminal", async (_event, cli) => {
  const dataDir = runningDataDir ?? desktopDataDir();
  return openCliTerminal(cli, { dataDir, scriptDir: path.join(app.getPath("userData"), "terminal-launch") });
}));

ipcMain.handle("clipboard:write-text", localOnly("clipboard:write-text", (_event, text) => writeClipboardText(clipboard, text)));

ipcMain.handle("desktop:pick-folder", localOnly("desktop:pick-folder", async (event, current) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
  const result = await dialog.showOpenDialog(win, {
    title: nativeT("native.picker.workingFolder"),
    properties: ["openDirectory", "createDirectory"],
    ...(typeof current === "string" && current ? { defaultPath: current } : {}),
  });
  return result.canceled ? null : (result.filePaths[0] ?? null);
}));

ipcMain.handle("desktop:export-diagnostics", localOnly("desktop:export-diagnostics", async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined;
  const report = await gatherDiagnostics();
  const result = await dialog.showSaveDialog(owner, {
    title: nativeT("native.picker.diagnostics"),
    defaultPath: diagnosticsFileName(),
    filters: [{ name: nativeT("native.picker.textFilter"), extensions: ["txt"] }],
  });
  if (result.canceled || !result.filePath) return null;
  if (process.platform === "win32") {
    fs.writeFileSync(result.filePath, report, { mode: 0o600 });
  } else {
    const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_NOFOLLOW;
    const handle = fs.openSync(result.filePath, flags, 0o600);
    try {
      fs.fchmodSync(handle, 0o600);
      fs.writeFileSync(handle, report, "utf8");
    } finally {
      fs.closeSync(handle);
    }
  }
  return result.filePath;
}));

ipcMain.handle("desktop:save-file", localOnly("desktop:save-file", async (event, rawPath) => {
  return withSavableFile(rawPath, { home: os.homedir() }, async ({ defaultName, copyTo }) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const defaultPath = await defaultSaveName(app.getPath("downloads"), defaultName);
    const choice = await dialog.showSaveDialog(parent ?? undefined, {
      title: nativeT("native.picker.saveWhere"),
      message: nativeT("native.picker.saveWhere"),
      defaultPath,
      buttonLabel: nativeT("native.picker.save"),
      properties: ["createDirectory", "showOverwriteConfirmation"],
    });
    if (choice.canceled || !choice.filePath) return null;
    await copyTo(choice.filePath);
    shell.showItemInFolder(choice.filePath);
    return choice.filePath;
  });
}));

ipcMain.handle("desktop:reveal-file", localOnly("desktop:reveal-file", async (_event, rawPath) => {
  if (desktopRemoteAccess) throw new Error("That file is on the computer this app is connected to");
  return revealInFolder(rawPath, { reveal: (target) => shell.showItemInFolder(target) });
}));
ipcMain.handle("desktop:open-folder", localOnly("desktop:open-folder", async (_event, rawPath) => {
  if (desktopRemoteAccess) throw new Error("That folder is on the computer this app is connected to");
  return openFolder(rawPath, { open: (target) => shell.openPath(target) });
}));
ipcMain.handle("desktop:open-html", localOnly("desktop:open-html", (_event, source, name) =>
  openHtmlCopy(source, name, { dir: path.join(app.getPath("userData"), "open-html"), t: nativeT, open: (file) => shell.openPath(file) }),
));
ipcMain.handle("desktop:open-logs", localOnly("desktop:open-logs", () => openLogsFolder(LOG_DIR, { open: (folder) => shell.openPath(folder) })));
ipcMain.handle("desktop:skin", (event, skin) => {
  if (!isKnownSkin(skin)) return false;
  if (chromeRail.owns(event)) return true;
  try {
    (desktopPrefs ?? nativeText.prefs).setSkin(skin);
    syncNativeTheme(skin);
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (win && !win.isDestroyed()) {
      try { win.setBackgroundColor(windowBackground(!skinIsLight(skin))); } catch {}
      if (win === mainWindow && pendingSkinSyncShow) pendingSkinSyncShow();
    }
    if (mainWindow && event.sender === mainWindow.webContents) chromeRail.send("rail:skin", skin);
  } catch {}
  return true;
});

for (const [channel, act] of [
  ["window:minimize", (win) => win.minimize()],
  ["window:toggle-maximize", (win) => (win.isFullScreen() ? win.setFullScreen(false) : win.isMaximized() ? win.unmaximize() : win.maximize())],
  ["window:close", (win) => win.close()],
]) {
  ipcMain.handle(channel, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed()) return false;
    act(win);
    return true;
  });
}
ipcMain.handle("window:state", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  return { maximized: Boolean(win && !win.isDestroyed() && (win.isMaximized() || win.isFullScreen())) };
});

ipcMain.handle("desktop:open-external", localOnly("desktop:open-external", async (_event, rawUrl) => {
  await shell.openExternal(externalLinkUrl(rawUrl));
  return true;
}));

ipcMain.handle("desktop-viewer:open", localOnly("desktop-viewer:open", (event, rawUrl, title, contextId) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  return openDesktopViewer(owner, rawUrl, title, contextId);
}));

ipcMain.handle("desktop-workspace:open", localOnly("desktop-workspace:open", (event, input) =>
  desktopWorkspaceForEvent(event, true).open(input),
));
ipcMain.handle("desktop-workspace:layout", localOnly("desktop-workspace:layout", (event, items) => {
  const manager = desktopWorkspaceForEvent(event);
  if (!manager) return false;
  return manager.layout(items);
}));
ipcMain.handle("browser-pane:show", localOnly("browser-pane:show", (event, input) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error("The browser pane belongs to the main app window");
  return browserPanes.show(input);
}));
ipcMain.handle("browser-pane:hold", localOnly("browser-pane:hold", (event, input) => {
  fromAppWindow(event, mainWindow);
  return browserPanes.hold(input);
}));
ipcMain.handle("browser-pane-overlay:stop", (event) => {
  if (!browserPaneOverlay.owns(event)) throw new Error("Only the browser overlay can stop AI control");
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("browser-pane:overlay-stop");
  }
  return true;
});
ipcMain.handle("browser-cookies:sources", localOnly("browser-cookies:sources", (event) => {
  fromAppWindow(event, mainWindow);
  return browserPanes.cookieSources();
}));
ipcMain.handle("browser-cookies:offer", localOnly("browser-cookies:offer", (event, input) => {
  fromAppWindow(event, mainWindow);
  return browserPanes.cookieOffer(input);
}));
ipcMain.handle("browser-cookies:import", localOnly("browser-cookies:import", (event, input) => {
  fromAppWindow(event, mainWindow);
  return browserPanes.importCookies(input);
}));
ipcMain.handle("desktop-workspace:set-interactive", localOnly("desktop-workspace:set-interactive", (event, contextId) => {
  const manager = desktopWorkspaceForEvent(event);
  if (!manager) return contextId == null;
  return manager.setInteractive(contextId);
}));
ipcMain.handle("desktop-workspace:close", localOnly("desktop-workspace:close", (event, contextId) => {
  const manager = desktopWorkspaceForEvent(event);
  if (!manager) return true;
  return manager.close(contextId);
}));

ipcMain.handle("desktop-viewer:close", localOnly("desktop-viewer:close", (_event, contextId) => {
  const scoped = Object.prototype.toString.call(contextId) === "[object String]" ? contextId : null;
  if (scoped !== desktopViewerContextId) return false;
  if (desktopViewerWindow && !desktopViewerWindow.isDestroyed()) desktopViewerWindow.close();
  return true;
}));

ipcMain.handle("desktop-viewer:state-now", localOnly("desktop-viewer:state-now", () => ({
  open: Boolean(desktopViewerWindow && !desktopViewerWindow.isDestroyed()),
  contextId: desktopViewerContextId,
})));

let appPermissions = null;
ipcMain.handle("perm:status", (event) => ({
  mic:
    nativeActions.appleMediaPermissions
      ? systemPreferences.getMediaAccessStatus?.("microphone") ?? "unknown"
      : "unsupported",
  pageMic: appPermissions?.pageMicrophone(event) ?? "refused",
}));
ipcMain.handle("perm:request-mic", localOnly("perm:request-mic", () => askForMicrophone({ available: nativeActions.appleMediaPermissions, systemPreferences })));
const privacySettings = (pane) => openPrivacySettings(pane, { available: nativeActions.applePrivacySettings, openExternal: (url) => shell.openExternal(url) });
ipcMain.handle("perm:open-settings", localOnly("perm:open-settings", (_event, pane) => privacySettings(pane)));

let dataResetInFlight = false;
ipcMain.handle("desktop:reset-all-data", localOnly("desktop:reset-all-data", async (event) => {
  requireMainWindowSender(event);
  if (desktopShutdownStarted || localSwitchInFlight || dataResetInFlight) {
    throw new Error("Another workspace operation is in progress.");
  }
  dataResetInFlight = true;
  try {
    return await resetAllDesktopData({
      packaged: app.isPackaged,
      defaultDataDir: desktopDataDir(),
      runningDataDir,
      userDataDir: app.getPath("userData"),
      environments: environmentsState.environments,
      cleanWorkspaceDir,
      profilesDir,
      stopHelpers: async () => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (win !== mainWindow && !win.isDestroyed()) win.close();
        }
        if (desktopViewerWindow && !desktopViewerWindow.isDestroyed()) desktopViewerWindow.close();
        desktopWorkspaceManager?.closeAll();
        browserPanes.closeAll();
        computerSharing?.close();
        lendingTray?.destroy();
        lendingTray = null;
        routineWake.stop();
        syncCompanionKeepAwake(false, false);
        await stopDesktopCompanion({ remember: true }).catch(() => {});
        try { alwaysOnHome.set(false); } catch {}
        if (loginItem.available()) try { loginItem.choose(false); } catch {}
        await privateNetShare.stop().catch(() => {});
      },
      pauseSupervisor: () => serverSupervisor.pause(),
      resumeSupervisor: () => serverSupervisor.resume(),
      stopChild: async () => {
        const proc = serverProc;
        if (proc && !(await stopUtilityServer(proc))) throw new Error("The server child did not stop");
      },
      releaseLease: async () => releaseDesktopDataDirLease(),
      ensureDir: (dir) => fs.promises.mkdir(dir, { recursive: true }),
      acquireLease: async (dir) => {
        desktopDataDirLease = acquireDataDirLeaseFor(dir);
        runningDataDir = dir;
      },
      startChild: async (_dir) => {
        const started = await startServerOn(SERVER_PORT, desktopDataDir());
        if (!started.proc || !serverSupervisor.ready(started.proc)) {
          throw new Error("Could not restart the local server after clearing data.");
        }
      },
      resetRemoteServer: async () => {
        const response = await fetch(`http://127.0.0.1:${SERVER_PORT}/api/data/reset`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: rendererOrigin() },
          body: JSON.stringify({ confirmation: "CLEAR" }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(typeof payload?.error === "string" ? payload.error : `Reset failed (${response.status})`);
        }
      },
      waitForServer: async () => {
        const ready = await waitForResetServerReady({ url: `http://127.0.0.1:${SERVER_PORT}/api/config` });
        if (!ready) throw new Error("Timed out waiting for the local server to restart.");
      },
      clearSessions: () => clearDesktopSessions({ session, userDataDir: app.getPath("userData"), log: slog }),
      resetInMemoryState: async () => {
        desktopPrefs?.reset?.();
        environmentsState = { environments: [], activeId: LOCAL_ID };
        desktopRemoteAccess = null;
        phoneSecretIdentity = null;
        secureCredentials = {};
        secureCredentialState = createSecureCredentialState({}, saveSecureCredentials, { writable: !credentialStoreUnavailable });
        runningDataDir = desktopDataDir();
        applyNativeLanguage();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(mainWindowTitle());
        try { railChanged(); } catch {}
      },
      reloadWindow: async () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const target = `${rendererOrigin()}/`;
        let current = "";
        try { current = mainWindow.webContents.getURL(); } catch {}
        if (current === target) mainWindow.webContents.reloadIgnoringCache();
        else await navigateMainWindow(target);
      },
    });
  } finally {
    dataResetInFlight = false;
  }
}));

ipcMain.handle("desktop:relaunch", localOnly("desktop:relaunch", (event) => {
  requireMainWindowSender(event);
  relaunchAfterDesktopRemoteChange();
  return true;
}));

ipcMain.handle("updater:state", localOnly("updater:state", (event) => {
  requireMainWindowSender(event);
  return autoUpdater.state();
}));
ipcMain.handle("updater:check", localOnly("updater:check", (event) => {
  requireMainWindowSender(event);
  return autoUpdater.checkNow({ manual: true });
}));
ipcMain.handle("updater:install", localOnly("updater:install", (event) => {
  requireMainWindowSender(event);
  return autoUpdater.installNow();
}));
ipcMain.handle("updater:cancel-restart", localOnly("updater:cancel-restart", (event) => {
  requireMainWindowSender(event);
  return autoUpdater.cancelAutoRestart();
}));
ipcMain.handle("updater:dismiss-just-updated", localOnly("updater:dismiss-just-updated", (event) => {
  requireMainWindowSender(event);
  return autoUpdater.dismissJustUpdated();
}));
ipcMain.handle("updater:configure", localOnly("updater:configure", (event, patch) => {
  requireMainWindowSender(event);
  const next = autoUpdater.configure(patch);
  return next;
}));

ipcMain.handle("companion:state", localOnly("companion:state", () => desktopCompanionState()));
ipcMain.handle("companion:start", localOnly("companion:start", (_event, routes) => startDesktopCompanion({ routes: Array.isArray(routes) ? routes : undefined })));
ipcMain.handle("companion:stop", localOnly("companion:stop", () => stopDesktopCompanion()));
ipcMain.handle("companion:keep-awake", localOnly("companion:keep-awake", async (_event, enabled) => {
  rememberCompanionKeepAwake(Boolean(enabled));
  return desktopCompanionState();
}));
ipcMain.handle("routines:wake-state", localOnly("routines:wake-state", () => routineWake.poll()));
ipcMain.handle("routines:keep-awake", localOnly("routines:keep-awake", async (_event, enabled) => {
  rememberRoutineWake(app.getPath("userData"), Boolean(enabled));
  return routineWake.poll();
}));
phoneLinkRoutes.install(ipcMain, localOnly);
ipcMain.handle("companion:pairing", localOnly("companion:pairing", (_event, open, expectedToken) => {
  phoneLinkRoutes.touched();
  return companionPairing(Boolean(open), expectedToken).then(decorateDesktopCompanionState);
}));
ipcMain.handle("companion:cloud-desktop", localOnly("companion:cloud-desktop", (_event, deviceId, allowed) =>
  companionCloudDesktopAccess(deviceId, Boolean(allowed)).then(() => desktopCompanionState()),
));
ipcMain.handle("companion:browser-control", localOnly("companion:browser-control", (_event, deviceId, allowed) =>
  companionBrowserControlAccess(deviceId, Boolean(allowed)).then(() => desktopCompanionState()),
));
ipcMain.handle("companion:revoke", localOnly("companion:revoke", (_event, deviceId) =>
  companionRevoke(deviceId).then(() => desktopCompanionState()),
));
ipcMain.handle("companion:pairing-renew", localOnly("companion:pairing-renew", () => companionPairingRenew().then(decorateDesktopCompanionState)));
ipcMain.handle("companion:routes", localOnly("companion:routes", (_event, deviceId, routes) =>
  companionDeviceRoutes(deviceId, routes === "local" ? "local" : "any").then(() => desktopCompanionState()),
));

function publicDesktopRemoteState() {
  return desktopRemoteAccess
    ? {
        active: true,
        endpoint: desktopRemoteAccess.endpoint,
        serverName: desktopRemoteAccess.serverName,
        deviceId: desktopRemoteAccess.deviceId,
      }
    : { active: false };
}

function requireMainWindowSender(event) {
  const sender = BrowserWindow.fromWebContents(event.sender);
  if (!sender || sender !== mainWindow || sender.isDestroyed() ||
      !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
    throw new Error("The desktop client window is unavailable");
  }
}

function relaunchAfterDesktopRemoteChange() {
  if (desktopShutdownStarted) return;
  desktopShutdownStarted = true;
  const timer = setTimeout(() => {
    app.relaunch({ args: process.argv.slice(1) });
    app.quit();
  }, 250);
  timer.unref?.();
}

ipcMain.handle("desktop-remote:state", () => publicDesktopRemoteState());
ipcMain.handle("desktop-remote:pair", localOnly("desktop-remote:pair", async (event, endpoint, code) => {
  requireMainWindowSender(event);
  const access = await pairDesktopCompanion({
    endpoint,
    code,
    deviceName: `${installationDisplayName()} desktop`,
  });
  await updateSecureCredentialDocument((credentials) => withDesktopCompanionAccess(credentials, access));
  desktopRemoteAccess = access;
  relaunchAfterDesktopRemoteChange();
  return publicDesktopRemoteState();
}));
ipcMain.handle("desktop-remote:disconnect", localOnly("desktop-remote:disconnect", async (event) => {
  requireMainWindowSender(event);
  await updateSecureCredentialDocument(withoutDesktopCompanionAccess);
  desktopRemoteAccess = null;
  relaunchAfterDesktopRemoteChange();
  return { active: false };
}));

const workspaceOnly = (handler) => (event, ...args) => {
  if (!workspaceSenderAllowed(event, mainWindow?.webContents, environmentsState, rendererOrigin())) throw new Error("These controls are only available in the main desktop window");
  return handler(event, ...args);
};
const localWorkspaceOnly = (channel, handler) => localOnly(channel, workspaceOnly(handler));

const activePageOrigin = (event) => {
  const origin = activeEnvironment(environmentsState)?.origin;
  const contents = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
  if (!origin || !contents || event?.sender !== contents || event?.senderFrame !== contents.mainFrame) return null;
  try { return new URL(event.senderFrame.url).origin === origin ? origin : null; } catch { return null; }
};

const savedWorkspace = (id) => {
  const env = environmentsState.environments.find((entry) => entry.id === id);
  if (!env) throw new Error("This server is no longer connected");
  return env;
};

const localServerRequest = (route, init = {}) => (
  serverProc && serverReady
    ? fetch(`http://127.0.0.1:${SERVER_PORT}${route}`, {
        ...init,
        redirect: "error",
        credentials: "omit",
        headers: { ...init.headers, [DESKTOP_MUTATION_HEADER]: desktopMutationToken },
      })
    : Promise.reject(new Error("not running"))
);
launchRecord.deliverWith((part) => localServerRequest("/api/diagnostics/launch", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(part),
  signal: AbortSignal.timeout(5_000),
}).then((res) => res.json()));

const placeInbox = createPlaceInboxWatch({
  places: () => [{ id: LOCAL_ID, local: true }, ...environmentsState.environments.filter((entry) => entry.kind !== "local" && entry.origin)],
  activeId: () => environmentsState.activeId,
  local: localServerRequest,
  cloudFetch: (...args) => session.defaultSession.fetch(...args),
  shown: () => !desktopRemoteAccess && serverReady && Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()),
  changed: () => railChanged(),
});

const localProfiles = createLocalProfiles({
  registry: createProfileRegistry({ dataDir: desktopDataDir }),
  clean: cleanWorkspace,
  dataDir: desktopDataDir,
  allowed: () => app.isPackaged && !desktopRemoteAccess,
  home: () => (cleanWorkspace.marker().frozen ? null : "local"),
  window: { openProfile: async () => false, profile: () => null, showCloud: async () => {} },
  showLocal: () => {
    persistEnvironments(withActive(environmentsState, LOCAL_ID));
    return navigateMainWindow(rendererOrigin());
  },
  onLocal: () => Boolean(mainWindow && !mainWindow.isDestroyed() && senderIsLocal({ sender: mainWindow.webContents })),
  busy: async () => {
    const said = await (await localServerRequest("/api/move/freeze", { signal: AbortSignal.timeout(5_000) })).json();
    return typeof said?.busy === "string" ? { name: said.busy, what: said.what } : null;
  },
  trash: (dir) => shell.trashItem(dir),
  reserved: () => nativeT(process.platform === "darwin" ? "rail.thisMac" : "rail.thisPc"),
  changed: () => railChanged(),
  log: slog,
});

const railList = () => {
  const settling = localProfiles.settling();
  return railPlaces({
    saved: environmentsState,
    waiting: placeInbox.waiting,
    profiles: localProfiles.places({ activeLocal: environmentsState.activeId === LOCAL_ID }),
    computerSettling: settling && settling.id === null ? settling.name : null,
  });
};

const placeSwitch = createPlaceSwitch({
  changed: () => railChanged(),
  pageSettled: () => {
    const page = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
    if (page?.isLoadingMainFrame()) return new Promise((done) => { page.once("did-stop-loading", done); page.once("destroyed", done); });
  },
});

const openPlace = (id, stale) => workspaceMenuAction(async () => {
  if (id === LOCAL_ID) await cleanWorkspace.settled();
  if (!stale()) await switchEnvironment(id, stale);
});

const chromeRail = createChromeRail({
  createView: (options) => new WebContentsView(options),
  preload: path.join(__dirname, "preload.cjs"),
  log: slog,
  prefs: () => desktopPrefs,
  changed: () => rail.changed(),
  openComputer: (page) => openComputerSettings({
    window: () => mainWindow,
    onLocal: (win) => senderIsLocal({ sender: win.webContents }),
    showLocal: () => placeSwitch.ask(LOCAL_ID, (stale) => { localProfiles.cancel(); return openPlace(LOCAL_ID, stale); }),
  }, page),
  args: () => [...desktopCompanionRendererArguments(rendererOrigin(), desktopRemoteAccess), `--omb-app-version=${app.getVersion()}`],
  url: () => `${rendererOrigin()}${CHROME_RAIL_PATH}`,
  wanted: () => !desktopRemoteAccess && (serverReady || placeSwitch.target() !== null) && railList().length > 0,
});
chromeRail.install(ipcMain);

function railChanged() {
  chromeRail.refresh();
  rail.changed();
}

const rail = installWorkspaceRail({
  t: nativeT,
  ipcMain,
  guard: (handler) => (event, ...args) => (chromeRail.owns(event) ? handler(event, ...args) : workspaceOnly(handler)(event, ...args)),
  lists: (event) => chromeRail.owns(event),
  trusted: (event) => chromeRail.owns(event) || senderIsLocal(event),
  beside: () => chromeRail.shown(),
  targets: () => [mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null, { send: (channel) => chromeRail.send(channel), isDestroyed: () => false }],
  places: railList,
  ask: placeSwitch.ask,
  switching: placeSwitch.target,
  open: openPlace,
  forget: (id) => forgetEnvironment(id, false, true),
  rename: (id, name) => {
    const next = withPlaceName(environmentsState, id, name);
    if (next) persistEnvironments(next);
    return Boolean(next);
  },
  openProfile: (id, stale = () => false) => workspaceMenuAction(async () => {
    await cleanWorkspace.settled();
    if (stale()) return;
    const opened = await localProfiles.open(id);
    railChanged();
    if (opened === false) throw new Error(nativeT("native.places.profileFailed"));
  }),
  local: localProfiles,
  add: {
    choices: () => ({ link: !desktopRemoteAccess, address: !desktopRemoteAccess }),
    probe: serverConnect.probe,
    run: (choice, link, code) => (
      choice === "link"
        ? (link ? (code === null ? connectHostedWorkspace(link) : serverConnect.connect(link, code)) : addServerFromClipboard())
        : openWorkspaceSettings()
    ),
  },
});

const desktopNotifications = installDesktopNotifications({
  ipcMain,
  Notification,
  nativeImage,
  fetch: (...args) => session.defaultSession.fetch(...args),
  window: () => mainWindow,
  mayNotify: (contents, url) => appPermissions?.check(contents, "notifications", url, { isMainFrame: true }) === true,
  reveal: revealForLink,
  openPlace: (origin) => workspaceMenuAction(() => switchEnvironment(
    origin === rendererOrigin() ? LOCAL_ID : environmentsState.environments.find((entry) => entry.origin === origin)?.id,
  )),
});

installPlaceLook({
  ipcMain,
  guard: workspaceOnly,
  place: () => savedPlace(environmentsState),
  save: (id, color) => persistEnvironments(withPlaceColor(environmentsState, id, color)),
  rail: { owns: (event) => chromeRail.owns(event), places: railList, saved: (id) => savedPlace(environmentsState, id) },
  t: nativeT,
});

const lendingDialogs = createLendingDialogs({
  dialog,
  window: () => mainWindow,
  validate: validateSharedFolders,
  isHome: isHomeFolder,
  isSystemDrive,
  t: nativeT,
});

const serverLending = installServerLending({
  ipcMain,
  guard: localWorkspaceOnly,
  sharing: sharingController,
  dialogs: lendingDialogs,
  validate: validateSharedFolders,
  dialog,
  window: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
  saved: savedWorkspace,
  candidate: lendableServer,
  flag: refreshSharedComputersAllowed,
  environments: () => environmentsState.environments,
  active: () => activeEnvironment(environmentsState),
  openSettings: openWorkspaceSettings,
  t: nativeT,
  log: slog,
  screen: screenControl.now,
  allowScreen: screenControl.start,
  local: (event) => senderIsLocal(event) && workspaceSenderAllowed(event, mainWindow?.webContents, environmentsState, rendererOrigin()),
  page: (event) => {
    const env = activeEnvironment(environmentsState);
    return env?.origin && env.kind !== "local" && activePageOrigin(event) === env.origin ? env : null;
  },
});

// window.confirm() has no parent window, so (tiling) window managers cannot center it over the app.
ipcMain.handle("dialog:confirm", localWorkspaceOnly("dialog:confirm", async (_event, message) => {
  if (typeof message !== "string" || !message.trim() || message.length > 4096 || !mainWindow || mainWindow.isDestroyed()) return false;
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    message,
    buttons: [nativeT("native.common.ok"), nativeT("native.common.cancel")],
    defaultId: 1,
    cancelId: 1,
  });
  return response === 0;
}));

ipcMain.handle("environments:state", localWorkspaceOnly("environments:state", (event) => ({
  localOrigin: rendererOrigin(),
  remote: !senderIsLocal(event),
  packaged: app.isPackaged,
  activeId: environmentsState.activeId,
  environments: environmentsState.environments,
})));
ipcMain.handle("environments:switch", localWorkspaceOnly("environments:switch", (_event, id) => switchEnvironment(typeof id === "string" ? id : LOCAL_ID)));
ipcMain.handle("environments:create", localWorkspaceOnly("environments:create", (_event, name, dataDir) => createLocalEnvironment(
  typeof name === "string" ? name : "",
  typeof dataDir === "string" ? dataDir : undefined,
)));
ipcMain.handle("environments:pick-dir", localWorkspaceOnly("environments:pick-dir", async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory", "createDirectory"] });
  const chosen = canceled ? null : filePaths[0];
  return chosen ? { ok: true, path: chosen } : { ok: false };
}));
ipcMain.handle("environments:add-from-link", localWorkspaceOnly("environments:add-from-link", (_event, link, name) =>
  connectHostedWorkspace(link, typeof name === "string" ? name : undefined),
));
ipcMain.handle("environments:forget", localWorkspaceOnly("environments:forget", (_event, id, purge) =>
  forgetEnvironment(typeof id === "string" ? id : "", purge === true),
));

const savedServerStatus = createServerStatus({
  entries: () => environmentsState.environments.filter((e) => e.kind === "remote"),
  check: (origin) => checkServer(origin, (...args) => session.defaultSession.fetch(...args)),
  appVersion: app.getVersion(),
  onChange: () => {
    if (mainWindow && !mainWindow.isDestroyed() && senderIsLocal({ sender: mainWindow.webContents })) {
      mainWindow.webContents.send("environments:status-changed");
    }
  },
});
installServerStatus({ ipcMain, guard: localWorkspaceOnly, status: savedServerStatus, app, powerMonitor, online: () => net.isOnline() });

const appInstaller = createDesktopAppInstaller({ app, shell, nativeImage, env: process.env, platform: process.platform, log: slog });
installAppInstall({ ipcMain, guard: localWorkspaceOnly, installer: appInstaller });
installLocalAppWindows({
  ipcMain,
  guard: localOnly,
  BrowserWindow,
  senderOrigin: (event) => { try { return new URL(event.senderFrame.url).origin; } catch { return null; } },
  webPreferences: () => ({
    contextIsolation: true,
    preload: path.join(__dirname, "preload.cjs"),
    additionalArguments: [
      ...desktopCompanionRendererArguments(rendererOrigin(), desktopRemoteAccess),
      `--omb-app-version=${app.getVersion()}`,
      ...(linuxSoftwareRendering ? [SOFTWARE_RENDERING_ARG] : []),
    ],
  }),
  openChat: queueChatLink,
  openExternal: (url) => shell.openExternal(externalLinkUrl(url)),
  sizes: createAppWindowSizes({ file: () => path.join(app.getPath("userData"), "app-windows.json"), log: slog }),
  workAreas: () => screen.getAllDisplays().map((display) => display.workArea),
  icon: APP_ICON,
  background: () => windowBackground(savedSkinPrefersDark()),
  log: slog,
  launches: appLaunches,
  ready: () => app.isReady() && serverReady,
  launchOrigin: () => rendererOrigin(),
  windowDetails: (id) => appInstaller.windowDetails(id),
});

ipcMain.handle("workspaces:state", workspaceOnly((event) => ({
  ...workspaceSummary(environmentsState),
  ...(cleanWorkspace.profile() && senderIsLocal(event)
    ? { profile: cleanWorkspace.profile(), ...(localProfiles.name(cleanWorkspace.profile()) ? { profileName: localProfiles.name(cleanWorkspace.profile()) } : {}) }
    : {}),
})));

let workspaceMenuOpen = false;
ipcMain.handle("workspaces:menu", workspaceOnly(async (event) => {
  if (workspaceMenuOpen) return;
  workspaceMenuOpen = true;
  try {
    const menu = Menu.buildFromTemplate(workspaceMenuTemplate(environmentsState, {
      onSwitch: (id) => void workspaceMenuAction(() => switchEnvironment(id)),
      onConnect: () => void workspaceMenuAction(openWorkspaceSettings),
      onForget: (id) => void workspaceMenuAction(() => forgetEnvironment(id)),
      iconFor: placeColorDot,
      foldSublabels: process.platform !== "darwin",
      text: nativeText,
      locals: localProfiles.places({ activeLocal: environmentsState.activeId === LOCAL_ID }).map((local) => ({
        id: local.id,
        label: local.name ?? nativeT(process.platform === "darwin" ? "rail.thisMac" : "rail.thisPc"),
        shown: local.active === true,
      })),
      onLocal: (id) => void workspaceMenuAction(async () => {
        if ((await localProfiles.open(id)) === false) throw new Error(nativeT("native.places.profileFailed"));
      }),
      ...(localProfiles.creatable() && senderIsLocal(event) ? { onNewLocal: () => event.sender.send("workspaces:new-local") } : {}),
    }));
    await new Promise((resolve) => menu.popup({ window: mainWindow, callback: resolve }));
  } finally {
    workspaceMenuOpen = false;
  }
}));

ipcMain.handle("desktop:capabilities", async (event) =>
  desktopCapabilities({
    remote: !senderIsLocal(event),
    platform: process.platform,
    env: process.env,
    packaged: app.isPackaged,
    localConnection: await cuaReady,
    frame: windowFrameNow(),
    fullScreen: BrowserWindow.fromWebContents(event.sender)?.isFullScreen() === true,
  }),
);

async function saveWorkspaceCredential(name, value, options) {
  const patchFor = CREDENTIAL_PATCH[name];
  if (!patchFor || typeof value !== "string") {
    throw new Error("Unsupported credential");
  }
  if (app.isPackaged && !(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error("The operating-system credential store is unavailable");
  }
  const secret = value.trim();
  const applyToHarness = async () => {
    if (app.isPackaged && !serverReady) throw new Error("The embedded bot server is unavailable");
    const secretStorage = app.isPackaged ? "?secretStorage=external" : "";
    const response = await fetch(`http://127.0.0.1:${SERVER_PORT}/api/config${secretStorage}`, {
      method: "PUT",
      headers: desktopServerHeaders(
        { "content-type": "application/json" },
        { packaged: app.isPackaged, token: desktopMutationToken },
      ),
      body: JSON.stringify(patchFor(secret, options)),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw credentialSaveError(response.status, body, nativeT);
    return body;
  };
  if (!app.isPackaged) return applyToHarness();

  return updateSecureCredentialDocument(
    (credentials) => {
      if (secret) credentials[name] = secret;
      else delete credentials[name];
      return credentials;
    },
    applyToHarness,
  );
}

installCredentialStoreIpc({
  ipcMain,
  localOnly,
  dialog,
  windowFor: (sender) => BrowserWindow.fromWebContents(sender),
  t: nativeT,
  appName: () => app.name,
  unreadable: () => credentialStoreUnavailable,
  quitting: () => desktopShutdownStarted,
  moveAside: () => fs.renameSync(CREDENTIALS_FILE, `${CREDENTIALS_FILE}.unreadable-${Date.now()}`),
  log: slog,
  relaunch: relaunchAfterDesktopRemoteChange,
});
serveCredentialSaves({ ipcMain, localOnly, setPhoneSaver: setCompanionProviderKeySaver, save: saveWorkspaceCredential });

ipcMain.handle("approvals:set-trusted-mode", localOnly("approvals:set-trusted-mode", (_event, botId, mode, options) => {
  if (!app.isPackaged || !serverProc) {
    throw new Error("Full and Custom approval modes require the embedded desktop server");
  }
  return trustedApprovalMode.request(serverProc, botId, mode, options);
}));

// Both macOS (hiddenInset) and Windows (hidden) apply the frame layout live without a restart.
const windowFrameNow = () => desktopPrefs?.windowFrame() === true;
async function broadcastDesktopCapabilities() {
  const localConnection = await cuaReady;
  const build = (remote, fullScreen) =>
    desktopCapabilities({ remote, platform: process.platform, env: process.env, packaged: app.isPackaged, localConnection, frame: windowFrameNow(), fullScreen });
  const mainFullScreen = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
  chromeRail.send("desktop:capabilities-changed", build(false, mainFullScreen));
  for (const window of appWindows()) {
    if (window.isDestroyed()) continue;
    let isLocal = false;
    try {
      isLocal = new URL(window.webContents.getURL()).origin === rendererOrigin();
    } catch {}
    window.webContents.send("desktop:capabilities-changed", build(!isLocal, window.isFullScreen()));
  }
}

setCuaStateListener((connection) => {
  screenControl.changed(connection);
  cuaReady = Promise.resolve(connection);
  void computerSharing?.screenChanged();
  void broadcastDesktopCapabilities().catch((error) => {
    console.error("[desktop] capability broadcast failed:", error);
  });
});

app.whenReady().then(async () => {
  launchRecord.mark("ready");
  // Keep dev electron.exe on a separate AppUserModelId so Windows taskbar does not cache Electron's icon under com.lantera.app.
  if (process.platform === "win32") {
    app.setAppUserModelId(app.isPackaged ? "com.lantera.app" : "com.lantera.app.dev");
  }
  syncNativeTheme((desktopPrefs ?? nativeText.prefs).skin() ?? DEFAULT_SKIN);
  await evictStartupCacheOnce({
    userData: app.getPath("userData"),
    currentVersion: app.getVersion(),
    clearCache: () => session.defaultSession.clearCache(),
    log: slog,
  });
  if (process.platform === "win32" || process.platform === "linux") {
    try {
      const tray = createSystemTray({
        Tray,
        Menu,
        nativeImage,
        iconPath: TRAY_ICON,
        badgeIconPath: TRAY_BADGE_ICON,
        fallbackIconPath: APP_ICON_PNG,
        log: slog,
        t: nativeT,
        getWindow: () => startupScreen?.window ?? mainWindow ?? (openWindowForLink?.(), mainWindow),
        onQuit: () => app.quit(),
      });
      if (process.platform === "win32") desktopTray = tray; else linuxTray = tray;
    } catch (error) {
      slog(`system tray unavailable: ${error?.message ?? error}`);
    }
  }
  hiddenStart = loginItem.startedHidden();
  launchRecord.setHidden(hiddenStart);
  startupScreen = hiddenStart ? null : createStartupScreen({
    BrowserWindow,
    iconPath: resolvedWindowIcon(),
    log: slog,
    isQuitting: () => desktopShutdownStarted,
    t: nativeT,
    lang: nativeText.intlTag(),
    skin: nativeText.prefs.skin() ?? DEFAULT_SKIN,
    updatedTo: autoUpdater.state().justUpdatedFrom ? app.getVersion() : null,
    onQuit: () => app.quit(),
    onHide: desktopTray ? (win) => desktopTray.hide(win) : undefined,
    isHidden: () => desktopTray?.isHidden() ?? false,
    onShow: (win) => desktopTray?.windowShown(win),
    onFinished: () => { startupScreen = null; },
  });
  bootHeadStart.start();
  // Let the splash window finish its own renderer boot in parallel with lease acquisition and server fork.
  if (desktopShutdownStarted) return;
  session.defaultSession.on("will-download", (_event, item) => {
    if (mediaDownloads.claim(item)) return;
    item.setSavePath(collisionFreeDownloadPath(app.getPath("downloads"), item.getFilename()));
    revealDownloadWhenDone(item, (filePath) => shell.showItemInFolder(filePath));
  });

  environmentsState = environmentsStore.read();
  let bootDataDir = desktopDataDir();
  if (app.isPackaged) {
    const boot = bootEnvironmentDir(environmentsState, desktopDataDir());
    if (boot.fellBack) {
      slog(`boot environment ${boot.missingDir} is missing; falling back to the default data dir`);
      persistEnvironments({ ...environmentsState, activeId: LOCAL_ID });
      dialog.showErrorBox(nativeT("native.boot.folderMissing.title"), nativeT("native.boot.folderMissing.body", { folder: boot.missingDir }));
    }
    bootDataDir = boot.dataDir;
  }
  if (app.isPackaged) {
    try {
      launchRecord.begin("lease");
      await bootHeadStart.take("hostIdentity");
      desktopDataDirLease = acquireDataDirLease(bootDataDir, {
        t: nativeT,
        legacyDataDir: legacyDesktopDataDirs(),
      });
      runningDataDir = bootDataDir;
      launchRecord.end("lease");
      launchRecord.mark("leaseTaken");
    } catch (error) {
      dialog.showErrorBox(
        nativeT("native.boot.unsafe.title"),
        error?.message ?? nativeT("native.boot.unsafe.fallback"),
      );
      app.quit();
      return;
    }
  }

  installServerSessions({
    app,
    defaultSession: session.defaultSession,
    serverPort: () => SERVER_PORT,
    ownerToken: () => (app.isPackaged && serverReady ? desktopMutationToken : null),
  });
  if (app.isPackaged) app.setAsDefaultProtocolClient("lantera");
  if (process.platform === "darwin" && !app.isPackaged) app.dock.setIcon(APP_ICON);

  secureCredentials = await bootHeadStart.take("credentials");
  launchRecord.mark("keysRead");
  if (secureCredentials && Object.hasOwn(secureCredentials, "assemblyAiApiKey") && !credentialStoreUnavailable) {
    try {
      const { assemblyAiApiKey: _removed, ...rest } = secureCredentials;
      await saveSecureCredentials(rest);
      secureCredentials = rest;
    } catch (error) {
      slog(`orphaned AssemblyAI key not removed: ${error?.message ?? error}`);
    }
  }
  if (app.isPackaged) {
    await secureWorkspaceConfig();
  }
  secureCredentialState = createSecureCredentialState(secureCredentials, saveSecureCredentials, {
    writable: !credentialStoreUnavailable,
  });
  secureCredentials = secureCredentialState.read();
  if (app.isPackaged) await ensurePhoneSecretIdentity();
  desktopRemoteAccess = desktopCompanionAccess(secureCredentials);

  if (process.platform === "darwin" || process.platform === "win32" || process.platform === "linux") {
    session.defaultSession.setDisplayMediaRequestHandler(
      (request, callback) => {
        displayMediaRequestCount += 1;
        if (!displayMediaGuard.consume(request, rendererOrigin())) {
          respondToDisplayMediaRequest(callback, {});
          return;
        }
        const capabilities = desktopCapabilities({
          platform: process.platform,
          env: process.env,
          packaged: app.isPackaged,
        });
        const captureHost = process.platform === "darwin"
          ? "darwin"
          : process.platform === "win32"
            ? "win32"
            : capabilities.host.session;
        if (!capabilities.screenPreview.available) {
          respondToDisplayMediaRequest(callback, {});
          return;
        }
        desktopCapturer
          .getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } })
          .then((sources) => {
            const source = selectCaptureSource({
              sources,
              host: captureHost,
              primaryDisplayId:
                process.platform === "win32" || (process.platform === "linux" && captureHost === "x11")
                  ? screen.getPrimaryDisplay().id
                  : null,
            });
            if (!source) {
              console.warn(`[screen-preview] rejected ${captureHost} source set (${sources.length} candidates)`);
            }
            respondToDisplayMediaRequest(callback, source ? { video: source } : {});
          })
          .catch((error) => {
            console.warn("[screen-preview] source discovery failed:", error);
            respondToDisplayMediaRequest(callback, {});
          });
      },
      { useSystemPicker: false },
    );
  }

  registerCuaIpc();
  androidDevice.registerIpc(ipcMain);
  desktopPrefs = nativeText.prefs;
  registerDesktopPrefs({
    ipcMain,
    prefs: desktopPrefs,
    frame: { made: () => windowFrameMade, restarts: false, changed: () => void broadcastDesktopCapabilities() },
    languageChanged: (language, sender) => {
      for (const win of appWindows()) if (!win.isDestroyed() && win.webContents !== sender) win.webContents.send("desktop-language:changed", language);
      chromeRail.send("desktop-language:changed", language);
    },
    onLanguage: (language) => { if (nativeText.set(language)) applyNativeLanguage(); },
    onShown: (language, sender) => { if (sender === mainWindow?.webContents && nativeText.follow(language)) applyNativeLanguage(); },
    page: (event) => (senderIsLocal(event) ? "local" : (workspaceSenderAllowed(event, mainWindow?.webContents, environmentsState, rendererOrigin()) ? "server" : null)),
  });

  const startCuaLater = () => {
    cuaReady =
      !desktopRemoteAccess && (process.platform === "darwin" || process.platform === "linux" || process.platform === "win32")
        ? startCua().catch((e) => {
            console.error("[cua] start failed:", e);
            return { mode: "unavailable", reason: String(e) };
          })
        : Promise.resolve({ mode: "unavailable", reason: "unsupported-platform" });
  };

  const precreatedPort = SERVER_PORT;
  let precreatedWindow = null;
  if (desktopRemoteAccess) {
    try {
      desktopCompanionRelay = await startDesktopCompanionRelay({
        access: desktopRemoteAccess,
        staticDir: app.isPackaged ? path.join(process.resourcesPath, "ui") : path.join(app.getAppPath(), "dist"),
      });
      SERVER_PORT = desktopCompanionRelay.port;
      serverReady = true;
    } catch (error) {
      serverReady = false;
      slog(`desktop companion relay failed: ${error?.message ?? error}`);
    }
  } else if (app.isPackaged) {
    if (!hiddenStart && !activeRemote(environmentsState)) {
      // Spin up the hidden BrowserWindow (renderer + GPU) in parallel with the server boot.
      precreatedWindow = createWindow({ deferNavigation: true });
    }
    const booted = await startServerPackaged();
    if (!booted && !desktopShutdownStarted && bootDataDir !== desktopDataDir()) {
      slog(`boot environment ${bootDataDir} did not start; falling back to the default data dir`);
      persistEnvironments({ ...environmentsState, activeId: LOCAL_ID });
      try {
        desktopDataDirLease?.release();
      } catch (error) {
        slog(`boot fallback lease release failed: ${error?.message ?? error}`);
      }
      desktopDataDirLease = null;
      try {
        desktopDataDirLease = acquireDataDirLease(desktopDataDir(), {
          t: nativeT,
          legacyDataDir: legacyDesktopDataDirs(),
        });
        runningDataDir = desktopDataDir();
      } catch (error) {
        dialog.showErrorBox(
          nativeT("native.boot.unsafe.title"),
          error?.message ?? nativeT("native.boot.unsafe.fallback"),
        );
        app.quit();
        return;
      }
      if (showBootFailure(dialog, nativeT, { retried: await startServerPackaged(), folder: bootDataDir })) app.quit();
    }
    if (!serverReady && !desktopShutdownStarted) serverSupervisor.startLater(startServerPackaged);
  } else {
    const { createDevPaneBridgeClient } = await import("./dev-pane-bridge.mjs");
    devPaneBridge = createDevPaneBridgeClient({
      dataDir: desktopDataDir(),
      browserPanes,
      log: slog,
    });
    await devPaneBridge.start();
  }
  if (desktopShutdownStarted) return;

  if (companionStartsAtLaunch({ remoteClient: Boolean(desktopRemoteAccess), serverReady })) {
    const wanted = () => !desktopShutdownStarted && companionEnabledAtRest() && !companionRunning();
    void autoStartCompanion({ start: () => startDesktopCompanion({ remember: false }), wanted, log: slog });
  }
  phoneLinkRoutes.start();
  setLocalOrigin(rendererOrigin());

  appPermissions = appPermissionHandlers({
    rendererOrigin,
    mainContents: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null),
    activeRemoteOrigin: () => activeEnvironment(environmentsState)?.origin ?? null,
    activeRemoteMicrophone: () => activeEnvironment(environmentsState)?.microphone === true,
    askRemoteMicrophone,
  });
  session.defaultSession.setPermissionRequestHandler(appPermissions.request);
  session.defaultSession.setPermissionCheckHandler(appPermissions.check);

  void refreshSharedComputersAllowed().then((allowed) => {
    sharingController().start({ maintainer: allowed });
  });

  if (!hiddenStart) {
    if (precreatedWindow && !precreatedWindow.isDestroyed()) {
      if (SERVER_PORT === precreatedPort) {
        if (serverReady) serverUnavailableWindows.delete(precreatedWindow);
        precreatedWindow.loadURL(
          serverReady
            ? `http://127.0.0.1:${SERVER_PORT}`
            : buildErrorPage({ allPortsOccupied: serverStartConflictOnly, logDir: LOG_DIR, keepTrying: alwaysOnHome.on() }, nativeText),
        );
      } else {
        precreatedWindow.destroy();
        createWindow();
      }
    } else {
      createWindow();
    }
  }
  startCuaLater();
  if (serverReady) browserPaneOverlay.warm();
  alwaysOnHome.start(powerMonitor);
  autoUpdater.start();
  refreshApplicationMenu();
  openWindowForLink = () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  };
  app.on("activate", () => {
    if (desktopTray?.show()) return;
    if (startupScreen) {
      activateExistingWindow([startupScreen.window]);
      return;
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      openWindowForLink();
      return;
    }
    mainWindowCloseControl?.cancelPendingHide();
    activateExistingWindow([mainWindow]);
  });
}).finally(() => allWindowsClosedQuit.settleStartup());

const allWindowsClosedQuit = createAllWindowsClosedQuit({
  app,
  allWindows: () => appWindows(),
  stayOpen: () => hiddenStart || alwaysOnHome.on(),
});

// The embedded CUA daemon's async cleanup cannot run after the host exits, so the first quit waits for it (capped).
const CUA_STOP_TIMEOUT_MS = 2500;
let cuaCleanedUp = false;
let signalQuitRequested = false;

const requestSignalQuit = () => {
  if (signalQuitRequested) return;
  signalQuitRequested = true;
  app.quit();
};
process.once("SIGINT", requestSignalQuit);
process.once("SIGTERM", requestSignalQuit);

let desktopCleanupPromise = null;
function performDesktopShutdownCleanup() {
  if (desktopCleanupPromise) return desktopCleanupPromise;
  devPaneBridge?.stop();
  desktopShutdownStarted = true;
  autoUpdater.stop();
  startupScreen?.dispose();
  computerSharing?.close();
  lendingTray?.destroy();
  const flushingPanes = Promise.race([
    browserPanes.flushCookies().catch((error) => slog(`browser pane cookie flush failed: ${error?.message ?? error}`)),
    new Promise((resolve) => setTimeout(resolve, 1_500).unref()),
  ]).finally(() => {
    browserPanes.closeAll();
  });
  const stoppingServer = serverSupervisor.shutdown();
  syncCompanionKeepAwake(false, false);
  routineWake.stop();
  try {
    desktopCompanionRelay?.close?.();
  } catch {}
  const ownedHelperCleanup = Promise.race([
    Promise.all([
      stopCua().catch(() => {}),
      stopDesktopCompanion({ remember: false }).catch(() => {}),
    ]),
    new Promise((resolve) => setTimeout(resolve, CUA_STOP_TIMEOUT_MS).unref()),
  ]);
  desktopCleanupPromise = Promise.all([
    flushingPanes,
    ownedHelperCleanup,
    stoppingServer.then((stopped) => {
      if (!stopped) slog("server child did not stop before desktop exit; retaining the data-directory lease");
    }),
  ]).then(() => {
    cuaCleanedUp = true;
  });
  return desktopCleanupPromise;
}

app.on("before-quit", (e) => {
  if (cuaCleanedUp) {
    browserPanes.closeAll();
    return;
  }
  e.preventDefault();
  performDesktopShutdownCleanup().then(() => {
    app.quit();
  });
});

function releaseDesktopDataDirLease() {
  if (!desktopDataDirLease) return;
  try {
    desktopDataDirLease.release();
    desktopDataDirLease = null;
  } catch (error) {
    slog(`data-directory lease release failed: ${error?.message ?? error}`);
  }
}

// before-quit is too early (this app defers it); will-quit is Electron's last boundary, and the process hook covers app.exit().
app.on("will-quit", releaseDesktopDataDirLease);
app.on("will-quit", () => { desktopTray?.destroy(); linuxTray?.destroy(); void privateNetShare.stop(); });
process.once("exit", releaseDesktopDataDirLease);
