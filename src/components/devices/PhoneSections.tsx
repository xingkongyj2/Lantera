import { useEffect, useState } from "react";
import { Laptop, Server, type LucideIcon } from "lucide-react";
import type { Device } from "@/lib/devices";
import { t } from "@/lib/i18n";
import { phoneAppChips, type PublicPhone } from "@/lib/phones";
import type { SessionState } from "@/lib/session";
import { api } from "@/state/api";
import { ComputerNameRow } from "../ComputerNameRow";
import { pairingBlockedReason } from "../ServerPairingCard";
import { SettingsGroup, SettingsLinkRow, SettingsMark, SettingsRows } from "../SettingsPrimitives";
import { useOtherPlaces, type OtherPlace } from "../settings/settings-context";
import { useSettingsShell } from "../settings/settings-shell";
import { Detail } from "./DeviceDetails";
import { KIND_ICON } from "./device-words";

const PLACE_ICON: Record<OtherPlace["kind"], LucideIcon> = { computer: Laptop, server: Server };

export function OtherPlacesSection({ devices }: { devices: readonly Device[] }) {
  const { ctx } = useSettingsShell();
  const others = useOtherPlaces("phone");
  if (!ctx.desktop || ctx.client || others.length === 0) return null;
  return (
    <SettingsGroup label={t("devicesPage.otherPlaces.title")} block="other-places">
      <SettingsRows icons>
        {others.map((place) => {
          const row = devices.find((device) => device.id === `place:${place.key}`);
          const Icon = row ? KIND_ICON[row.kind] : PLACE_ICON[place.kind];
          return <SettingsLinkRow key={place.key} title={place.name} subtitle={t("devicesPage.otherPlaces.line")}
            leading={<SettingsMark><Icon /></SettingsMark>} external onClick={place.open} data={{ "data-other-place": place.key }} />;
        })}
      </SettingsRows>
    </SettingsGroup>
  );
}

export function ServerPhoneNotes({ session, pairingCodes }: {
  session: SessionState | null; pairingCodes: boolean | null;
}) {
  if (pairingBlockedReason(session) === "chat-only") {
    return <p data-server-pairing-chat-only="" className="px-4 text-[12px] leading-4 text-ink-secondary">{t(pairingCodes === false ? "remote.serverPairing.portalChatOnly" : "remote.serverPairing.chatOnly")}</p>;
  }
  if (pairingCodes === false) return <p data-server-pairing-portal="" className="px-4 text-[12px] leading-4 text-ink-secondary">{t("remote.serverPairing.portal")}</p>;
  return null;
}

/** What a paired phone calls this server, in Advanced, under its own row. */
export function ComputerNameMore() {
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void api<{ computerName?: unknown }>("/api/config").then((config) => { if (alive) setSaved(typeof config?.computerName === "string" ? config.computerName : ""); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (saved === null) return null;
  return <div data-settings-block="computer-name"><ComputerNameRow saved={saved} onSaved={setSaved} className="px-4 py-3" /></div>;
}

/** A phone app's capabilities, as its details list them. */
export function PhoneAppFacts({ phone }: { phone: PublicPhone }) {
  const chips = phoneAppChips(phone);
  if (!chips.length) return null;
  return (
    <Detail label={t("devicesPage.detail.phoneShares")}>
      <span data-phone-app-chips="" className="flex flex-wrap gap-1.5">
        {chips.map((cap) => <span key={cap} className="rounded-full bg-control px-2 py-0.5 text-[11px] text-ink-secondary">{t(`botAccess.phone.cap.${cap}`)}</span>)}
      </span>
    </Detail>
  );
}
