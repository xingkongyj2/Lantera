import { createElement, memo, useEffect, useState, type ComponentType, type MemoExoticComponent, type ReactNode } from "react";
import { useActiveLocale } from "@/lib/use-active-locale";
import { createPortal } from "react-dom";
import { t } from "@/lib/i18n";
import { ComputerPanelFrame } from "./ComputerPanelFrame";

// Not React.lazy: it suspends on every first render even with the chunk loaded (React holds a commit after a fallback
// up to 300 ms) and rethrows a failed import on every render. Chromium keeps a failed import() in its module map and
// rejects every later import of it without refetching.

export type LazyScreen<P> = (((props: P) => ReactNode) | MemoExoticComponent<(props: P) => ReactNode>) & {
  preload: () => Promise<ComponentType<P>>;
};

export function lazyScreen<Props>(
  name: string,
  load: () => Promise<((props: Props) => ReactNode) | MemoExoticComponent<(props: Props) => ReactNode>>,
  placeholder?: ComponentType<NonNullable<Props>>,
): LazyScreen<NonNullable<Props>> {
  type P = NonNullable<Props>;
  let ready: ComponentType<P> | undefined;
  let loading: Promise<ComponentType<P>> | undefined;
  const preload = () => (loading ??= load().then(
    (component) => (ready = component as ComponentType<P>),
    (error: unknown) => {
      loading = undefined;
      console.warn(`[lazy-screens] ${name} could not be loaded; reloading the window fetches it again.`, error);
      throw error;
    },
  ));
  function Screen(props: P) {
    const [Loaded, setLoaded] = useState(() => ready);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (Loaded) return;
      let live = true;
      void preload().then(
        (component) => { if (live) setLoaded(() => component); },
        () => { if (live) setFailed(true); },
      );
      return () => {
        live = false;
      };
    }, [Loaded]);
    if (Loaded) return <Loaded {...props} />;
    if (failed) return <ScreenUnavailable />;
    return placeholder ? createElement(placeholder, props) : null;
  }
  return Object.assign(Screen, { preload });
}

function pureScreen<Props>(screen: LazyScreen<Props>): LazyScreen<Props> {
  function PureScreen(props: Props) {
    useActiveLocale();
    return createElement(screen as ComponentType<Props & object>, props as Props & object);
  }
  return Object.assign(memo(PureScreen), { preload: screen.preload }) as LazyScreen<Props>;
}

function ScreenUnavailable() {
  return createPortal(
    <div
      role="alert"
      data-screen-unavailable
      className="fixed bottom-4 left-1/2 z-[100] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-danger/30 bg-card px-3.5 py-2.5 text-[13px] text-danger shadow-xl"
    >
      <span>{t("screenLoad.failed")}</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="shrink-0 rounded-md px-1.5 py-0.5 font-medium text-accent hover:bg-raised"
      >
        {t("screenLoad.reload")}
      </button>
    </div>,
    document.body,
  );
}

export const ActivityPanel = lazyScreen("ActivityPanel", async () => (await import("./ActivityPanel")).ActivityPanel);
export const BotSettingsDialog = pureScreen(lazyScreen("BotSettingsDialog", async () => (await import("./BotSettingsDialog")).BotSettingsDialog));
export const ComputerPanel = lazyScreen("ComputerPanel", async () => (await import("./ComputerPanel")).ComputerPanel, ComputerPanelFrame);
export const InspectorPanel = lazyScreen("InspectorPanel", async () => (await import("./InspectorPanel")).InspectorPanel);
export const KeyboardShortcutsModal = lazyScreen("KeyboardShortcutsModal", async () => (await import("./KeyboardShortcutsModal")).KeyboardShortcutsModal);
export const McpServersModal = lazyScreen("McpServersModal", async () => (await import("./McpServersModal")).McpServersModal);
export const NewBotDialog = lazyScreen("NewBotDialog", async () => (await import("./NewBotDialog")).NewBotDialog);
export const RemoteAgentSettingsPanel = lazyScreen("RemoteAgentSettingsPanel", async () => (await import("./RemoteAgentSettingsPanel")).RemoteAgentSettingsPanel);
export const RoomPanel = lazyScreen("RoomPanel", async () => (await import("./room-panel/RoomPanel")).RoomPanel);
export const RemoteDesktopPanel = lazyScreen("RemoteDesktopPanel", async () => (await import("./remote-desktop-panel")).RemoteDesktopPanel);
export const TriggersPage = pureScreen(lazyScreen("TriggersPage", async () => (await import("./TriggersPage")).TriggersPage));
export const SettingsModal = pureScreen(lazyScreen("SettingsModal", async () => (await import("./SettingsModal")).SettingsModal));
export const TeamMapPage = lazyScreen("TeamMapPage", async () => (await import("./TeamMapPage")).TeamMapPage);
export const PublishedAppsPage = lazyScreen("PublishedAppsPage", async () => (await import("./published-apps/PublishedAppsPage")).PublishedAppsPage);
export const SkillBurgersPage = lazyScreen("SkillBurgersPage", async () => (await import("./skill-burger/SkillBurgersPage")).SkillBurgersPage);
export const InboxPanel = lazyScreen("InboxPanel", async () => (await import("./inbox/InboxPanel")).InboxPanel);
export const TeamDialog = lazyScreen("TeamDialog", async () => (await import("./TeamDialog")).TeamDialog);
export const TraceDialog = lazyScreen("TraceDialog", async () => (await import("./usage/TraceView")).TraceDialog);
export const CommandAllowlistDialog = lazyScreen("CommandAllowlistDialog", async () => (await import("./CommandAllowlistDialog")).CommandAllowlistDialog);

export const PhoneAppDialog = lazyScreen("PhoneAppDialog", async () => (await import("./PhoneAppDialog")).PhoneAppDialog);
export const ShareTemplateDialog = lazyScreen("ShareTemplateDialog", async () => (await import("./ShareTemplateDialog")).ShareTemplateDialog);
export const ImportDialog = lazyScreen("ImportDialog", async () => (await import("./ImportDialog")).ImportDialog);

// Secondary views, previews, onboarding flows, and rich message cards split out of App.js
export const GroupView = lazyScreen("GroupView", async () => (await import("./GroupView")).GroupView);
export const RoomFeedView = lazyScreen("RoomFeedView", async () => (await import("./room-feed/RoomFeedView")).RoomFeedView);
export const ForkPanel = lazyScreen("ForkPanel", async () => (await import("./ForkPanel")).ForkPanel);
export const WebPanelPage = lazyScreen("WebPanelPage", async () => (await import("./WebPanelPage")).WebPanelPage);
export const AppPreviewPanel = lazyScreen("AppPreviewPanel", async () => (await import("./published-apps/AppPreviewPanel")).AppPreviewPanel);
export const FilePreviewPanel = lazyScreen("FilePreviewPanel", async () => (await import("./FilePreviewPanel")).FilePreviewPanel);
export const NotificationsPanel = lazyScreen("NotificationsPanel", async () => (await import("./NotificationsPanel")).NotificationsPanel);
export const NotificationRail = lazyScreen("NotificationRail", async () => (await import("./NotificationsPanel")).NotificationRail);
export const NoEngines = lazyScreen("NoEngines", async () => (await import("./NoEngines")).NoEngines);
export const EngineSetup = lazyScreen("EngineSetup", async () => (await import("./EngineSetup")).EngineSetup);
export const EmptyChatShell = lazyScreen("EmptyChatShell", async () => (await import("./onboarding/EmptyChatShell")).EmptyChatShell);
export const WelcomeGate = lazyScreen("WelcomeGate", async () => (await import("./onboarding/WelcomeGate")).WelcomeGate);
export const ProfileOnboardingGate = lazyScreen("ProfileOnboardingGate", async () => (await import("./onboarding/ProfileOnboarding")).ProfileOnboardingGate);
export const LanteraWelcome = lazyScreen("LanteraWelcome", async () => (await import("./LanteraWelcome")).LanteraWelcome);
export const GuidedTour = lazyScreen("GuidedTour", async () => (await import("./onboarding/GuidedTour")).GuidedTour);
export const FirstConversationTour = lazyScreen("FirstConversationTour", async () => (await import("./onboarding/FirstConversationTour")).FirstConversationTour);
export const TemplateChatCard = lazyScreen("TemplateChatCard", async () => (await import("./TemplateCard")).TemplateChatCard);
export const WidgetMessage = lazyScreen("WidgetMessage", async () => (await import("./widget/WidgetMessage")).WidgetMessage);
export const AppMessage = lazyScreen("AppMessage", async () => (await import("./app/AppMessage")).AppMessage);
export const SkillBurgerSlot = lazyScreen("SkillBurgerSlot", async () => (await import("./skill-burger/SkillBurgerSlot")).SkillBurgerSlot);
export const InboxCardSlot = lazyScreen("InboxCardSlot", async () => (await import("./inbox/InboxCard")).InboxCardSlot);
export const RichTable = lazyScreen("RichTable", async () => (await import("./RichTable")).RichTable);
export const MarkdownImagePreview = lazyScreen("MarkdownImagePreview", async () => (await import("./AttachmentPreview")).MarkdownImagePreview);

const SCREENS = [
  SettingsModal, BotSettingsDialog, ComputerPanel, InboxPanel,
];

if (typeof location !== "undefined" && new URLSearchParams(location.search).has("desktop-settings")) {
  void SettingsModal.preload().catch(() => {});
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const LOCAL_SETTINGS_PRELOAD_AFTER_MS = 1_200;
const REMOTE_PRELOAD_AFTER_MS = 5_000;

export function preloadScreens(hostname = location.hostname): () => void {
  let stopped = false;
  let cancelWait = () => {};
  const whenIdle = (run: () => void) => {
    if (typeof requestIdleCallback === "function") {
      const handle = requestIdleCallback(run, { timeout: 2_000 });
      cancelWait = () => cancelIdleCallback(handle);
    } else {
      // Safari has no requestIdleCallback.
      const timer = setTimeout(run, 1_000);
      cancelWait = () => clearTimeout(timer);
    }
  };
  if (LOCAL_HOSTS.has(hostname)) {
    const start = setTimeout(() => {
      if (stopped) return;
      whenIdle(() => {
        if (!stopped) void SettingsModal.preload().catch(() => {});
      });
    }, LOCAL_SETTINGS_PRELOAD_AFTER_MS);
    cancelWait = () => clearTimeout(start);
    return () => {
      stopped = true;
      cancelWait();
    };
  }
  const fetchFrom = (index: number) => {
    const screen = SCREENS[index];
    if (!screen) return;
    whenIdle(() => {
      void screen.preload().catch(() => {}).then(() => {
        if (!stopped) fetchFrom(index + 1);
      });
    });
  };
  const start = setTimeout(() => fetchFrom(0), REMOTE_PRELOAD_AFTER_MS);
  cancelWait = () => clearTimeout(start);
  return () => {
    stopped = true;
    cancelWait();
  };
}
