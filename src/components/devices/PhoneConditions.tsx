import { useEffect, useState } from "react";
import { Check, CircleAlert } from "lucide-react";
import { t } from "@/lib/i18n";
import type { PrivateNetwork } from "@/lib/devices";
import type { SettingsPageId } from "../settings/settings-index";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows } from "../SettingsPrimitives";

export interface ConditionPlace {
  page: SettingsPageId;
  anchor?: string;
}

interface Condition {
  id: "way" | "wake";
  title: string;
  state: string;
  ok: boolean;
  place: ConditionPlace;
}

function ConditionMark({ ok }: { ok: boolean }) {
  if (!ok) {
    return <span aria-hidden="true" className="flex size-5 items-center justify-center text-warning"><CircleAlert size={16} /></span>;
  }
  return <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-success"><Check size={12} strokeWidth={2.5} /></span>;
}

/** Under Add a phone's title on This computer: what the phone needs to get through, a node still unmet opening the
 * place that meets it. */
export function PhoneConditions({ lanOn, network, onOpen }: {
  lanOn: boolean;
  network: PrivateNetwork | null;
  onOpen: (place: ConditionPlace) => void;
}) {
  const [awake, setAwake] = useState<boolean | null>(null);
  useEffect(() => {
    const bridge = typeof window === "undefined" ? undefined : window.ogb?.routines;
    if (!bridge) return;
    let live = true;
    void bridge.wakeState().then((state) => { if (live) setAwake(state.keepAwake); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const on = t("devicesPage.network.short.ready");
  const off = t("devicesPage.lan.off");
  const reachable = lanOn || network?.state === "ready";
  const conditions: Condition[] = [
    { id: "way", title: t("devicesPage.conditions.way"), state: reachable ? on : off, ok: reachable, place: { page: "devices", anchor: "lan" } },
  ];
  if (awake !== null) {
    conditions.push({ id: "wake", title: t("automations.wake"), state: awake ? on : off, ok: awake, place: { page: "features", anchor: "features" } });
  }
  return (
    <SettingsGroup label={t("devicesPage.conditions.title")} block="conditions">
      <SettingsRows>
        {conditions.map((condition) => (
          <div key={condition.id} className="contents" data-phone-condition={condition.id} data-ok={condition.ok ? "" : undefined}>
            {condition.ok
              ? <SettingRow leading={<ConditionMark ok />} title={condition.title}>
                <span className="text-[13px] leading-5 text-ink-secondary">{condition.state}</span>
              </SettingRow>
              : <SettingsLinkRow leading={<ConditionMark ok={false} />} title={condition.title} value={condition.state} onClick={() => onOpen(condition.place)} />}
          </div>
        ))}
      </SettingsRows>
    </SettingsGroup>
  );
}
