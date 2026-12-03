import { useCallback, useEffect, useState } from "react";
import { Cloud, Server } from "lucide-react";
import { t } from "@/lib/i18n";
import { computerInventoryRequest } from "@/lib/computer-requests";
import { KEYS_ANCHOR_FOR_FOCUS, requestKeyFocus } from "../keys/key-focus";
import { SettingRow, SettingsGroup, SettingsMark, SettingsRows, StatusDot } from "../SettingsPrimitives";
import { useSettingsShell } from "./settings-shell";
import { serverFetch } from "@/lib/relay-server";

type Kind = "ready" | "setup" | "none" | "attention";

const read = async <T,>(which: "cloud" | "vps"): Promise<T | null> => {
  const response = await serverFetch(...computerInventoryRequest(which)).catch(() => null);
  if (!response?.ok) return null;
  return await response.json().catch(() => null) as T | null;
};

function statusLine(kind: Kind): { tone: "success" | "warning" | null; text: string } {
  if (kind === "ready") return { tone: "success", text: t("settings.ai.ready") };
  if (kind === "attention") return { tone: "warning", text: t("settings.ai.attention") };
  if (kind === "setup") return { tone: null, text: t("settings.desktops.needsSetup") };
  return { tone: null, text: t("settings.ai.notSetUp") };
}

/** Desktops: what each kind is, its state first, and one Set up. */
export function DesktopKinds() {
  const { ctx, go } = useSettingsShell();
  const [cloud, setCloud] = useState<{ configured: boolean; available: boolean } | null>(null);
  const [vps, setVps] = useState<{ configured: boolean; available: boolean } | null>(null);
  const load = useCallback(() => {
    void read<{ configured: boolean; available: boolean }>("cloud").then(setCloud);
    void read<{ configured: boolean; available: boolean }>("vps").then(setVps);
  }, []);
  useEffect(load, [load]);
  const openKey = (id: "box" | "vps") => { requestKeyFocus(id); go("ai", KEYS_ANCHOR_FOR_FOCUS); };
  const cloudKind: Kind = cloud?.configured ? (cloud.available ? "ready" : "attention") : "none";
  const serversKind: Kind = vps?.configured ? (vps.available ? "ready" : "attention") : "none";
  const row = (kind: Kind, title: string, line: string, icon: React.ReactNode, onSetUp: () => void, data: string) => {
    const status = statusLine(kind);
    return (
      <div data-desktop-kind={data} className="contents">
        <SettingRow title={title} leading={<SettingsMark>{icon}</SettingsMark>}
          subtitle={<><StatusDot tone={status.tone} />{status.text} · {line}</>}>
          <button type="button" className="ui-button" onClick={onSetUp}>{t(kind === "ready" ? "settings.simple.ai.manage" : "settings.simple.ai.setUp")}</button>
        </SettingRow>
      </div>
    );
  };
  return (
    <SettingsGroup label={t("settings.desktops.kinds")} block="desktops">
      <SettingsRows icons>
        {row(cloudKind, t("settings.desktops.cloud"), t("settings.desktops.cloudLine"), <Cloud />, () => openKey("box"), "cloud")}
        {(ctx.advanced || vps?.configured) && row(serversKind, t("settings.desktops.servers"), t("settings.desktops.serversLine"), <Server />, () => openKey("vps"), "servers")}
      </SettingsRows>
    </SettingsGroup>
  );
}
