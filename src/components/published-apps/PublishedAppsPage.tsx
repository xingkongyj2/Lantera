import { useEffect, useRef } from "react";

import { t } from "@/lib/i18n";
import { openLocalApp, useOpenLocalApp } from "@/lib/local-apps";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { TOOL_PAGE_TITLE, ToolPage, ToolPageHeader } from "../ToolPageShell";
import { chatOfApp, LocalAppsSection, openAppWindow } from "./LocalAppsSection";
import { LocalAppView } from "./LocalAppView";

export function PublishedAppsPage() {
  const open = useOpenLocalApp();
  return open ? <OpenApp id={open} /> : <AppsList />;
}

function OpenApp({ id: open }: { id: string }) {
  const bots = useStoreSelector((state) => state.bots);
  const dispatch = useStoreDispatch();
  return (
    <LocalAppView key={open} id={open} botOf={(id) => bots.find((bot) => bot.id === id)} onBack={() => openLocalApp(null)}
      onGoToChat={(app) => { const action = chatOfApp(app, { bots }); return action ? () => { openLocalApp(null); dispatch(action); } : undefined; }}
      onOpenWindow={openAppWindow(open)} />
  );
}

function AppsList() {
  const dispatch = useStoreDispatch();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);

  return (
    <ToolPage label={t("publishedApps.title")}>
      <ToolPageHeader backLabel={t("automations.back")} onBack={() => dispatch({ type: "showChat" })} backRef={back}>
        <h1 className={TOOL_PAGE_TITLE}>{t("publishedApps.title")}</h1>
      </ToolPageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto" data-published-apps="0">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 p-4 sm:p-6">
          <LocalAppsSection place="computer" alone />
        </div>
      </div>
    </ToolPage>
  );
}
