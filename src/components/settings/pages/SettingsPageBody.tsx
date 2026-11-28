import type { SettingsPageId } from "../settings-index";
import { AppPage, AppearancePage, GeneralPage } from "./AppPages";
import { DataPage, ImportExportPage, SpendingPage, VaultPage } from "./DataPages";
import { DevicesPage } from "./DevicesPage";
import { FeaturesPage } from "./FeaturesPage";
import { AiPage, BotsPage, DesktopsPage, McpPage, OverviewPage } from "./PlacePages";

const PAGES: Record<SettingsPageId, () => React.ReactNode> = {
  overview: OverviewPage,
  devices: DevicesPage,
  ai: AiPage,
  mcp: McpPage,
  bots: BotsPage,
  desktops: DesktopsPage,
  vault: VaultPage,
  usage: SpendingPage,
  transfer: ImportExportPage,
  data: DataPage,
  app: AppPage,
  general: GeneralPage,
  appearance: AppearancePage,
  features: FeaturesPage,
};

export function SettingsPageBody({ page }: { page: SettingsPageId }) {
  const Page = PAGES[page];
  return <Page />;
}
