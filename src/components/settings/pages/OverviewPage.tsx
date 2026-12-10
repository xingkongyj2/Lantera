import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { DefaultBotSidebarRow } from "../../DefaultBotControls";
import { lazyScreen } from "../../lazy-screens";
import { PlaceLookRows } from "../../PlaceLookCard";
import { SettingsGroup, SettingsLinkRow, SettingsRows } from "../../SettingsPrimitives";
import { AdvancedSection } from "../AdvancedSection";
import { usePhonePlaceState } from "../phone-status";
import { useSettingsShell } from "../settings-shell";

const CustomDomainSettings = lazyScreen(
  "CustomDomainSettings",
  async () => (await import("../../CustomDomainSettings")).CustomDomainSettings,
);

export function OverviewPage() {
  const { ctx, place, go } = useSettingsShell();
  const engines = useStoreSelector((state) => state.instances.filter((instance) => instance.snapshot.state === "available").length);
  const phone = usePhonePlaceState(!ctx.client);
  const phoneValue = phone.kind === "paired" || phone.kind === "attention" ? t("settings.glance.phonePaired", { count: phone.count })
    : phone.kind === "none" ? t("settings.glance.notSetUp") : undefined;
  return <>
    <SettingsGroup label={t("settings.overview.glance")} block="glance">
      <SettingsRows>
        {!ctx.client && <SettingsLinkRow title={t("settings.page.devices")} value={phoneValue} onClick={() => go("devices", "phones")} data={{ "data-glance": "devices" }} />}
        {!ctx.client && <SettingsLinkRow title={t("settings.group.ai")} onClick={() => go("ai", "providers")} data={{ "data-glance": "ai" }}
          value={engines > 0 ? t("settings.glance.aiReady", { count: engines }) : t("settings.glance.aiStart")} />}
        {!ctx.client && <SettingsLinkRow title={t("mcp.title")} onClick={() => go("mcp")} data={{ "data-glance": "mcp" }} />}
      </SettingsRows>
    </SettingsGroup>
    <SettingsGroup label={t("settings.overview.sidebar")} block="sidebar">
      <SettingsRows><PlaceLookRows /><DefaultBotSidebarRow /></SettingsRows>
    </SettingsGroup>
    {place.kind === "server" && !ctx.client && <AdvancedSection anchor="address"><CustomDomainSettings /></AdvancedSection>}
  </>;
}
