import { useCallback, useEffect, useState } from "react";
import { Cloud, Laptop, Server } from "lucide-react";
import { t } from "@/lib/i18n";
import { productName } from "@/lib/brand";
import { computerInventoryRequest } from "@/lib/computer-requests";
import { KEYS_ANCHOR_FOR_FOCUS, requestKeyFocus } from "../keys/key-focus";
import { LocalComputerSection } from "../LocalComputerSection";
import { SettingRow, SettingsGroup, SettingsMark, SettingsRows, StatusDot } from "../SettingsPrimitives";
import { SettingsDialog } from "./SettingsDialog";
import { useSettingsShell } from "./settings-shell";
import { serverFetch } from "@/lib/relay-server";

type PrivateStatus = { runtime: string | null; daemonUp: boolean; image: boolean; ready: boolean } | null;
type Kind = "ready" | "setup" | "none" | "attention";

const read = async <T,>(which: "status" | "cloud" | "vps"): Promise<T | null> => {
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

/** The steps a private desktop needs, in plain words; the builder's own panel only behind Details. */
function PrivateSetup({ status, onCheck, onClose }: { status: PrivateStatus; onCheck: () => void; onClose: () => void }) {
  const [details, setDetails] = useState(false);
  const steps = [
    { title: t("settings.desktops.step1"), done: Boolean(status?.runtime) },
    { title: t("settings.desktops.step2"), done: Boolean(status?.daemonUp) },
    { title: t("settings.desktops.step3"), done: Boolean(status?.image) },
  ];
  return (
    <SettingsDialog title={t("settings.desktops.setupTitle")} onClose={onClose}
      footer={<>
        <button type="button" className="ui-button mr-auto" onClick={() => setDetails((open) => !open)}>{t(details ? "settings.desktops.hideDetails" : "settings.desktops.details")}</button>
        <button type="button" className="ui-button" onClick={onClose}>{t("common.close")}</button>
        <button type="button" className="ui-button ui-button-primary" onClick={onCheck}>{t("settings.desktops.checkAgain")}</button>
      </>}>
      <p className="text-[13px] leading-[18px] text-ink-secondary">{t("settings.desktops.stepsLine", { app: productName() })}</p>
      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => (
          <li key={step.title} data-desktop-step={index + 1} data-done={step.done ? "" : undefined} className="flex items-center gap-3 text-[14px] leading-5 text-ink">
            <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-[12px] font-medium leading-4 text-ink-secondary">{step.done ? "✓" : index + 1}</span>
            {step.title}
          </li>
        ))}
      </ol>
      {details && <div data-desktop-details="" className="max-h-[40vh] overflow-y-auto"><LocalComputerSection privateOnly /></div>}
    </SettingsDialog>
  );
}

/** Desktops: what each kind is, its state first, and one Set up. */
export function DesktopKinds() {
  const { ctx, go } = useSettingsShell();
  const [local, setLocal] = useState<PrivateStatus>(null);
  const [cloud, setCloud] = useState<{ configured: boolean; available: boolean } | null>(null);
  const [vps, setVps] = useState<{ configured: boolean; available: boolean } | null>(null);
  const [setup, setSetup] = useState(false);
  const load = useCallback(() => {
    void read<PrivateStatus>("status").then(setLocal);
    void read<{ configured: boolean; available: boolean }>("cloud").then(setCloud);
    void read<{ configured: boolean; available: boolean }>("vps").then(setVps);
  }, []);
  useEffect(load, [load]);
  const openKey = (id: "box" | "vps") => { requestKeyFocus(id); go("ai", KEYS_ANCHOR_FOR_FOCUS); };
  const privateKind: Kind = local?.ready ? "ready" : local?.runtime ? "setup" : "none";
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
        {row(privateKind, t("settings.desktops.private"), t("settings.desktops.privateLine"), <Laptop />, () => setSetup(true), "private")}
        {(ctx.advanced || vps?.configured) && row(serversKind, t("settings.desktops.servers"), t("settings.desktops.serversLine"), <Server />, () => openKey("vps"), "servers")}
      </SettingsRows>
      {setup && <PrivateSetup status={local} onCheck={load} onClose={() => setSetup(false)} />}
    </SettingsGroup>
  );
}
