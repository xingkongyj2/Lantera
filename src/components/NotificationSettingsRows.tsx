import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import {
  setFinishedNotifications,
  setNotificationFeed,
  setNotificationSounds,
  setReportNotifications,
  useFinishedNotifications,
  useNotificationFeed,
  useNotificationSounds,
  useReportNotifications,
} from "@/lib/notification-preferences";
import { requestNotificationPermission } from "@/lib/notify";
import { SettingRow, Switch } from "./SettingsPrimitives";

export function NotificationRows() {
  return (
    <>
      <DeviceNotificationsRow />
      <ReportNotificationsRow />
      <NotificationSoundsRow />
      <NotificationFeedRow />
    </>
  );
}

const currentPermission = (): NotificationPermission => (typeof Notification !== "undefined" ? Notification.permission : "default");

/** Every mounted row, so a permission one row asked for reaches the others at once. */
const permissionRows = new Set<(permission: NotificationPermission) => void>();
const publishPermission = (permission: NotificationPermission) => {
  for (const row of permissionRows) row(permission);
};

/** The person may change the site permission elsewhere, so it is read again whenever the app comes back. */
function useNotificationPermission() {
  const [permission, setPermission] = useState(currentPermission);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") setPermission(currentPermission());
    };
    permissionRows.add(setPermission);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      permissionRows.delete(setPermission);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return [permission, publishPermission] as const;
}

/** A browser shows nothing until it is asked from a click. */
export function DeviceNotificationsRow() {
  const [permission, setPermission] = useNotificationPermission();
  const enabled = useFinishedNotifications();
  if (typeof Notification === "undefined") return null;

  const blocked = permission === "denied";
  const toggle = async () => {
    if (permission === "granted") return setFinishedNotifications(!enabled);
    const next = await requestNotificationPermission();
    if (!next) return;
    setPermission(next);
    if (next === "granted") setFinishedNotifications(true);
  };

  return (
    <SettingRow
      title={t("settings.deviceNotifications.title")}
      subtitle={blocked ? t("settings.deviceNotifications.blocked") : undefined}
    >
      <Switch
        checked={permission === "granted" && enabled}
        disabled={blocked}
        aria-label={t("settings.deviceNotifications.show")}
        onClick={() => void toggle()}
      />
    </SettingRow>
  );
}

/** Scheduled routine reports, apart from chat replies; it can be changed once the browser lets this app notify. */
export function ReportNotificationsRow() {
  const [permission] = useNotificationPermission();
  const enabled = useReportNotifications();
  if (typeof Notification === "undefined") return null;
  const allowed = permission === "granted";
  return (
    <SettingRow title={t("settings.reportNotifications.title")}>
      <Switch
        checked={allowed && enabled}
        disabled={!allowed}
        aria-label={t("settings.reportNotifications.show")}
        onClick={() => setReportNotifications(!enabled)}
      />
    </SettingRow>
  );
}

export function NotificationSoundsRow() {
  const enabled = useNotificationSounds();
  return (
    <SettingRow title={t("settings.notificationSounds.title")}>
      <Switch
        checked={enabled}
        aria-label={t("settings.notificationSounds.play")}
        onClick={() => setNotificationSounds(!enabled)}
      />
    </SettingRow>
  );
}

export function NotificationFeedRow() {
  const enabled = useNotificationFeed();
  return (
    <SettingRow title={t("settings.notificationFeed.title")}>
      <Switch
        checked={enabled}
        aria-label={t("settings.notificationFeed.show")}
        onClick={() => setNotificationFeed(!enabled)}
      />
    </SettingRow>
  );
}
