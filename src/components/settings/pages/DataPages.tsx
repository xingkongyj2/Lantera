import { t } from "@/lib/i18n";
import { ActivitySection } from "../../ActivitySection";
import { AttachmentStorageSettings } from "../../AttachmentStorageSettings";
import { ImportSettings } from "../../ImportSettings";
import { SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { ThreadCleanupSettings } from "../../ThreadCleanupSettings";
import { UsageSection } from "../../UsageSection";
import { VaultSettings } from "../../VaultSettings";
import { WorkspaceBackupSettings } from "../../WorkspaceBackupSettings";
import { AdvancedPagePart } from "../AdvancedSection";
import { useSettingsShell } from "../settings-shell";

export function VaultPage() {
  return <div data-settings-block="saved" className="flex flex-col gap-6"><VaultSettings /></div>;
}

export function SpendingPage() {
  return <div data-settings-block="summary" className="flex flex-col gap-6"><UsageSection /></div>;
}

export function ImportExportPage() {
  return (
    <WorkspaceBackupSettings layout={({ importRow, exportRow }) => <>
      <SettingsGroup label={t("settings.data.bringIn")} block="bring-in">
        <ImportSettings>{importRow}</ImportSettings>
      </SettingsGroup>
      <SettingsGroup label={t("settings.data.takeOut")} block="take-out">
        <SettingsRows>{exportRow}</SettingsRows>
      </SettingsGroup>
    </>} />
  );
}

export function DataPage() {
  const { ctx } = useSettingsShell();
  return <>
    <AdvancedPagePart anchor="storage"><SettingsGroup label={t("settings.data.storage")} block="storage">
      <SettingsRows><AttachmentStorageSettings /></SettingsRows>
    </SettingsGroup></AdvancedPagePart>
    {ctx.advanced && <ThreadCleanupSettings />}
    {!ctx.desktop && ctx.admin && <AdvancedPagePart anchor="activity"><ActivitySection /></AdvancedPagePart>}
  </>;
}
