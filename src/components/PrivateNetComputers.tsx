import { t } from "@/lib/i18n";
import { productName } from "../lib/brand";
import type { PrivateNetShareState } from "../lib/companion-types";
import { JDXB_DOWNLOAD_URL } from "../../electron/private-network.mjs";
import { usePhoneSetupController, type CompanionState, type PhoneSetupController } from "./PhoneSetupFlow";
import { deriveJdxbPairingStatus, type JdxbPairingStatus } from "./PhoneDevicesSection";
import { useStore } from "@/state/store";
import { ServerPairingCard } from "./ServerPairingCard";
import { SettingRow, SettingsGroup, SettingsRows, Switch } from "./SettingsPrimitives";

/** What the row says about the share right now; null while it is off. */
export function privateNetShareLine(share: PrivateNetShareState | undefined): string | null {
  if (!share?.on) return null;
  if (!share.origin) return t("devices.computers.waiting", { app: productName() });
  return t(share.https ? "devices.computers.https" : "devices.computers.http", { address: share.origin });
}

/** Why 节点小宝 is not ready; null while it is off, or on and fine. */
function jdxbTrouble(status: JdxbPairingStatus): string | null {
  if (status.kind !== "not-installed" && status.kind !== "not-running" && status.kind !== "needs-address") return null;
  return status.detail ? `${status.title} ${status.detail}` : status.title;
}

/** Your other computers: lets them open this one over 节点小宝, and makes them a pairing link. */
export function PrivateNetComputers({ c, state, blocked, simple, status }: { c: PhoneSetupController; state: CompanionState; blocked: string | null; simple: boolean; status: JdxbPairingStatus }) {
  const on = state.routes?.jdxb?.on === true && state.routes.jdxb.computers === true;
  const trouble = jdxbTrouble(status);
  const line = on && !(trouble && !state.privateNetShare?.origin) ? privateNetShareLine(state.privateNetShare) : null;
  const address = on ? state.privateNetShare?.origin ?? null : null;
  return (
    <>
      <SettingsGroup block="computers">
        <SettingsRows>
          <SettingRow title={t("devices.computers.title")} subtitle={t("devices.computers.detail")}
            message={line || trouble || blocked ? <span data-private-net-share={line ? "" : undefined} data-private-net-trouble={!line && trouble ? status.kind : undefined} className="break-words" aria-live="polite">{line ?? trouble ?? blocked}</span> : undefined}>
            <span data-route-row="jdxb-computers" className="contents">
              {!on && status.kind === "not-installed" && <a href={JDXB_DOWNLOAD_URL} target="_blank" rel="noreferrer" className="ui-button">{t("remote.jdxb.getIt")}</a>}
              <Switch checked={on} aria-label={t("devices.computers.title")} disabled={c.busy || c.accountBusy || (Boolean(blocked) && !on)} title={blocked ?? undefined}
                onClick={() => void c.act((companion) => companion.setJdxbComputers?.(!on) ?? companion.state())} />
            </span>
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>
      {address && <ServerPairingCard simple={simple} reveal={false} forComputer address={address} />}
    </>
  );
}

/** The same row wherever it is shown outside its Settings page. */
export function OtherComputersSetting({ simple = true }: { simple?: boolean }) {
  const c = usePhoneSetupController(useStore().state.config?.profile?.email);
  if (!c.state) return null;
  return <PrivateNetComputers c={c} state={c.state} blocked={null} simple={simple} status={deriveJdxbPairingStatus(c.state)} />;
}
