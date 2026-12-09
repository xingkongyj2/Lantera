import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { SettingsPageId } from "../settings-index";
import { useSettingsShell } from "../settings-shell";
import { SettingsSkeletonCard } from "../SettingsStates";
import { OverviewPage } from "./OverviewPage";

type PageComponent = ComponentType<Record<string, never>>;
type PageLoader = () => Promise<PageComponent>;

const LOADERS: Partial<Record<SettingsPageId, PageLoader>> = {
  devices: async () => (await import("./DevicesPage")).DevicesPage,
  ai: async () => (await import("./PlacePages")).AiPage,
  mcp: async () => (await import("./PlacePages")).McpPage,
  bots: async () => (await import("./PlacePages")).BotsPage,
  desktops: async () => (await import("./PlacePages")).DesktopsPage,
  vault: async () => (await import("./DataPages")).VaultPage,
  usage: async () => (await import("./DataPages")).SpendingPage,
  transfer: async () => (await import("./DataPages")).ImportExportPage,
  data: async () => (await import("./DataPages")).DataPage,
  app: async () => (await import("./AppPages")).AppPage,
  general: async () => (await import("./AppPages")).GeneralPage,
  appearance: async () => (await import("./AppPages")).AppearancePage,
  features: async () => (await import("./FeaturesPage")).FeaturesPage,
};

const resolved = new Map<SettingsPageId, PageComponent>([["overview", OverviewPage]]);
const inflight = new Map<SettingsPageId, Promise<PageComponent>>();

export function preloadSettingsPage(page: SettingsPageId): Promise<PageComponent | undefined> {
  const ready = resolved.get(page);
  if (ready) return Promise.resolve(ready);
  const load = LOADERS[page];
  if (!load) return Promise.resolve(undefined);
  let pending = inflight.get(page);
  if (!pending) {
    pending = load().then(
      (component) => {
        resolved.set(page, component);
        return component;
      },
      (error: unknown) => {
        inflight.delete(page);
        throw error;
      },
    );
    inflight.set(page, pending);
  }
  return pending;
}

export function preloadAllSettingsPages(): Promise<unknown> {
  return Promise.all((Object.keys(LOADERS) as SettingsPageId[]).map((page) => preloadSettingsPage(page)));
}

export function SettingsPageBody({ page }: { page: SettingsPageId }): ReactNode {
  const { place } = useSettingsShell();
  const [Loaded, setLoaded] = useState<PageComponent | undefined>(() => resolved.get(page));

  useEffect(() => {
    const cached = resolved.get(page);
    if (cached) {
      setLoaded(() => cached);
      return;
    }
    setLoaded(undefined);
    let live = true;
    void preloadSettingsPage(page).then(
      (component) => {
        if (live && component) setLoaded(() => component);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [page]);

  const Page = resolved.get(page) ?? Loaded;
  if (!Page) {
    return (
      <>
        <SettingsSkeletonCard place={place.name} />
        <SettingsSkeletonCard place={place.name} />
      </>
    );
  }
  return <Page />;
}
