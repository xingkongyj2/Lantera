import { useEffect, useState } from "react";
import { useAutoUpdater } from "@/hooks/use-auto-updater";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { SettingRow, SettingsGroup, SettingsRows, Switch } from "./SettingsPrimitives";

export function AppUpdatesSection() {
  const { bridge, state, remainingSeconds } = useAutoUpdater();
  const [feedDraft, setFeedDraft] = useState("");
  const [feedDirty, setFeedDirty] = useState(false);
  const [savingFeed, setSavingFeed] = useState(false);
  const [feedMessage, setFeedMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!state || feedDirty) return;
    setFeedDraft(state.feedUrl);
  }, [state, feedDirty]);

  if (!bridge || !state) return null;

  const app = productName();
  const busy = state.status === "checking" || state.status === "downloading" || state.status === "verifying" || state.status === "installing";
  const autoDownloadOn = state.enabled && state.autoDownload;

  const statusLine = (() => {
    if (!state.supported) return t("settings.updates.unsupported", { target: state.target });
    if (!state.packaged) return t("settings.updates.devOnly");
    if (!state.feedUrl) return t("settings.updates.noFeed");
    switch (state.status) {
      case "checking":
        return t("settings.updates.checking");
      case "downloading":
        return state.percent !== null
          ? t("settings.updates.downloading", { percent: state.percent })
          : t("settings.updates.startingDownload");
      case "verifying":
        return t("settings.updates.verifying");
      case "ready": {
        const ver = state.latestVersion ? `v${state.latestVersion}` : "";
        if (state.autoRestartAt && !state.autoRestartCancelled) {
          return t("settings.updates.countdown", { app, version: ver, seconds: remainingSeconds ?? 1 });
        }
        return t("settings.updates.ready", { app, version: ver });
      }
      case "installing":
        return t("settings.updates.restarting");
      case "up-to-date":
        return t("settings.updates.latest");
      case "error":
        return t("settings.updates.failed", { message: state.error || t("settings.updates.unknownError") });
      default:
        return t("settings.updates.currentVersion", { version: `v${state.currentVersion}` });
    }
  })();

  const saveFeed = async (value: string | null) => {
    if (savingFeed) return;
    setSavingFeed(true);
    setFeedMessage(null);
    try {
      const next = await bridge.configure({ feedUrl: value });
      setFeedDraft(next.feedUrl);
      setFeedDirty(false);
      setFeedMessage({ kind: "ok", text: t("settings.updates.savedFeed") });
    } catch (error) {
      setFeedMessage({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setSavingFeed(false);
    }
  };

  return (
    <SettingsGroup label={t("settings.updates.title")} block="updates">
      <SettingsRows>
        <SettingRow
          title={`${app} v${state.currentVersion}`}
          subtitle={statusLine}
          message={state.status === "downloading" ? (
            <div className="mt-1 h-[3px] w-full max-w-[260px] overflow-hidden rounded-full bg-ink/[0.08]">
              <div
                className="h-full rounded-full bg-ink transition-[width] duration-300 ease-out"
                style={{ width: `${Math.max(4, state.percent ?? 0)}%` }}
              />
            </div>
          ) : state.status === "error" && state.error ? (
            <p role="alert" className="text-danger">{state.error}</p>
          ) : undefined}
        >
          {state.status === "ready" ? (
            <div className="flex items-center gap-2">
              {state.autoRestartAt && !state.autoRestartCancelled && (
                <button type="button" className="ui-button" onClick={() => void bridge.cancelRestart().catch(() => {})}>
                  {t("settings.updates.later")}
                </button>
              )}
              <button type="button" className="ui-button ui-button-primary" onClick={() => void bridge.install().catch(() => {})}>
                {t("settings.updates.restart")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ui-button"
              disabled={busy || !state.supported || !state.packaged || !state.feedUrl}
              onClick={() => void bridge.check().catch(() => {})}
            >
              {state.status === "checking"
                ? t("settings.updates.checking")
                : state.status === "installing"
                  ? t("settings.updates.restartingShort")
                  : t("settings.updates.check")}
            </button>
          )}
        </SettingRow>

        <SettingRow
          title={t("settings.updates.autoDownloadTitle")}
          subtitle={t("settings.updates.autoDownloadSubtitle")}
        >
          <Switch
            checked={autoDownloadOn}
            disabled={!state.supported}
            aria-label={t("settings.updates.autoDownloadTitle")}
            onClick={() => {
              const next = !autoDownloadOn;
              void bridge.configure({ enabled: next, autoDownload: next }).catch(() => {});
            }}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.updates.autoRestartTitle")}
          subtitle={t("settings.updates.autoRestartSubtitle")}
        >
          <Switch
            checked={state.autoRestart}
            disabled={!state.supported || !autoDownloadOn}
            aria-label={t("settings.updates.autoRestartTitle")}
            onClick={() => {
              void bridge.configure({ autoRestart: !state.autoRestart }).catch(() => {});
            }}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.updates.feedUrlTitle")}
          subtitle={t("settings.updates.feedUrlSubtitle")}
          message={feedMessage ? (
            <p role={feedMessage.kind === "error" ? "alert" : "status"} className={feedMessage.kind === "error" ? "text-danger" : "text-success"}>
              {feedMessage.text}
            </p>
          ) : undefined}
        >
          <div className="flex w-full max-w-[360px] items-center gap-2">
            <input
              type="url"
              value={feedDraft}
              placeholder={t("settings.updates.feedUrlPlaceholder")}
              aria-label={t("settings.updates.feedUrlTitle")}
              onChange={(event) => {
                setFeedDraft(event.target.value);
                setFeedDirty(true);
                setFeedMessage(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void saveFeed(feedDraft);
                }
              }}
              className="ui-input min-w-0 flex-1"
            />
            <button
              type="button"
              className="ui-button"
              disabled={savingFeed || !feedDirty}
              onClick={() => void saveFeed(feedDraft)}
            >
              {t("settings.updates.saveFeed")}
            </button>
            {state.feedUrlOverridden && state.defaultFeedUrl && (
              <button
                type="button"
                className="ui-button"
                disabled={savingFeed}
                onClick={() => void saveFeed(null)}
              >
                {t("settings.updates.resetFeed")}
              </button>
            )}
          </div>
        </SettingRow>
      </SettingsRows>
    </SettingsGroup>
  );
}
