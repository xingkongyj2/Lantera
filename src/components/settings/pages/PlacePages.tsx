import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { productName } from "@/lib/brand";
import { skillsLibraryEnabled } from "@/lib/feature-flags";
import { useStoreSelector } from "@/state/store-select";
import { AutomaticRecoverySettings } from "../../AutomaticRecoverySettings";
import { ApiProvidersPanel } from "../../ApiProvidersPanel";
import { BrowserControlModeRow, BrowserProxyRow, BrowserWorkerModelRow, BuiltInBrowserRow, NewBrowserSettings, ServerSitesRow } from "../../BrowserSettingsRows";
import { CacheKeepWarmSettings } from "../../CacheKeepWarmSettings";
import { DecisionModelSettings } from "../../DecisionModelSettings";
import { EnginesSettings } from "../../EnginesSettings";
import { ImageGenerationSettings } from "../../ImageGenerationSettings";
import { LocalComputerSection } from "../../LocalComputerSection";
import { McpCallTimeoutSettings } from "../../McpCallTimeoutSettings";
import { McpServersPanel } from "../../McpServersPanel";
import { DefaultBotSettings } from "../../NewBotDialog";
import { ProfileFields } from "../../ProfileSettings";
import { RoomTurnTimeoutSettings } from "../../RoomTurnTimeoutSettings";
import { SavedStepsRow } from "../../SavedStepsRow";
import { Card, SettingsDisclosureRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { DesktopKinds } from "../DesktopKinds";
import { SkillsSection } from "../../SkillsSection";
import { ThreadConcurrencySettings } from "../../ThreadConcurrencySettings";
import { KeysPage } from "../../keys/KeysPage";
import { BrowserProfilesRow, ExperimentalFeaturesRow, NewBotEffortRow } from "../../AppSettingsRows";
import { useSettingsShell } from "../settings-shell";
import { AdvancedPagePart, AdvancedSection } from "../AdvancedSection";

export function AiPage() {
  const [more, setMore] = useState(false);
  return <>
    <div data-settings-block="providers" className="flex scroll-mt-4 flex-col gap-6">
      <EnginesSettings simple more={{ id: "ai-more", open: more, onToggle: () => setMore((open) => !open) }} />
      <div data-settings-block="api-providers" className="scroll-mt-4">
        <ApiProvidersPanel />
      </div>
    </div>
    <SettingsGroup label={t("keys.section.helpers")} block="ai-keys">
      <KeysPage bare flat only={["helpers"]} />
    </SettingsGroup>
    <AdvancedSection anchor="backup-model"><SettingsGroup label={t("settings.ai.backupModel")} block="backup-model"><AutomaticRecoverySettings /></SettingsGroup></AdvancedSection>
    <AdvancedSection anchor="routing"><DecisionModelSettings /></AdvancedSection>
    <AdvancedSection anchor="images"><ImageGenerationSettings /></AdvancedSection>
  </>;
}

export function McpPage() {
  return <div data-settings-block="mcp" className="flex flex-col gap-6"><McpServersPanel /></div>;
}

export function BotsPage() {
  const { ctx } = useSettingsShell();
  const config = useStoreSelector((state) => state.config);
  return <>
    <AdvancedPagePart anchor="about-you"><SettingsGroup label={t("settings.bots.aboutYou")} block="about-you"
      footnote={ctx.here || !ctx.desktop ? t("settings.bots.aboutYouHome", { app: productName() }) : undefined}>
      <Card><ProfileFields /></Card>
    </SettingsGroup></AdvancedPagePart>
    <AdvancedPagePart anchor="new-bots"><SettingsGroup label={t("settings.bots.newBots")} block="new-bots">
      <SettingsRows><NewBotEffortRow /><DefaultBotSettings simple /></SettingsRows>
    </SettingsGroup></AdvancedPagePart>
    <AdvancedSection anchor="limits" also={["parallel", "group-turns", "tool-time", "keep-warm"]}><SettingsGroup label={t("settings.simple.more.limits")} block="limits">
      <SettingsRows selectWidth={160}>
        <div data-settings-block="group-turns" className="contents"><RoomTurnTimeoutSettings /></div>
        <div data-settings-block="tool-time" className="contents"><McpCallTimeoutSettings /></div>
        <ThreadConcurrencySettings />
        <div data-settings-block="keep-warm" className="contents"><CacheKeepWarmSettings /></div>
      </SettingsRows>
    </SettingsGroup></AdvancedSection>
    {skillsLibraryEnabled(config) && <AdvancedPagePart anchor="skills"><div data-settings-block="skills"><SkillsSection /></div></AdvancedPagePart>}
    <AdvancedSection anchor="early"><div data-settings-block="early"><ExperimentalFeaturesRow /></div></AdvancedSection>
  </>;
}

export function DesktopsPage() {
  const { ctx, anchor } = useSettingsShell();
  const [details, setDetails] = useState(anchor === "desktop-details");
  useEffect(() => { if (anchor === "desktop-details") setDetails(true); }, [anchor]);
  return <>
    <AdvancedPagePart anchor="browser"><SettingsGroup label={t("settings.desktops.browserSection")} block="browser">
      <SettingsRows><BuiltInBrowserRow /><BrowserControlModeRow /><div data-settings-block="new-browser" className="contents"><NewBrowserSettings /></div><BrowserWorkerModelRow /><ServerSitesRow /><BrowserProxyRow /></SettingsRows>
    </SettingsGroup></AdvancedPagePart>
    <AdvancedPagePart anchor="desktops"><DesktopKinds /></AdvancedPagePart>
    <AdvancedPagePart anchor="browser"><BrowserProfilesRow /></AdvancedPagePart>
    {ctx.advanced && (
      <SettingsDisclosureRow id="desktop-details" block="desktop-details" title={t("settings.desktops.detailsTitle")} subtitle={t("settings.desktops.detailsLine")}
        open={details} onToggle={() => setDetails((open) => !open)}>
        <div className="flex flex-col gap-6 px-4 py-4"><LocalComputerSection /></div>
      </SettingsDisclosureRow>
    )}
    {ctx.savedSteps && <AdvancedSection anchor="automation"><SettingsGroup label={t("settings.desktops.automation")} block="automation"><SettingsRows><SavedStepsRow /></SettingsRows></SettingsGroup></AdvancedSection>}
  </>;
}
