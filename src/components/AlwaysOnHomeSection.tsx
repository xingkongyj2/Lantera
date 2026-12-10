// Settings → Devices → Always-on home: a spare computer (a Mac mini, say) as the person's own Cloud at home. On
// that computer, one switch makes it one; on their main computer, the steps to add it and what it then does for them.
import { useEffect, useState } from "react";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { makeHome } from "@/lib/places";
import { byHand, type SavedServer } from "@/lib/saved-servers";
import type { ServerStatus } from "../../electron/server-status.mjs";
import { SettingRow, SettingsFoldRow, SettingsGroup, SettingsRows, Switch } from "./SettingsPrimitives";

const ogb = () => (typeof window === "undefined" ? undefined : window.ogb);

/** On the spare computer: one switch. */
function ThisComputerHome({ home, setHome }: { home: AlwaysOnHomeState; setHome: (next: AlwaysOnHomeState) => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (on: boolean) => {
    const bridge = ogb()?.alwaysOnHome;
    if (!bridge) return;
    setBusy(true); setFailed(false);
    void bridge.set(on).then(setHome, () => setFailed(true)).finally(() => setBusy(false));
  };
  const title = t("alwaysOn.title");
  return (
    <SettingRow title={title}
      message={failed ? <span role="alert" className="text-danger">{t("alwaysOn.failed")}</span> : undefined}>
      <span data-always-on-switch="" className="contents">
        <Switch checked={home.on} disabled={busy} aria-label={title} onClick={() => set(!home.on)} />
      </span>
    </SettingRow>
  );
}

/** The servers saved by hand on this computer, and those main offers Make … my home for now, read again whenever main
 * says the places changed. */
function useSavedServers(): { servers: SavedServer[]; status: ServerStatus[]; offers: string[] } {
  const environments = ogb()?.environments;
  const workspaces = ogb()?.workspaces;
  const [servers, setServers] = useState<SavedServer[]>([]);
  const [status, setStatus] = useState<ServerStatus[]>([]);
  const [offers, setOffers] = useState<string[]>([]);
  useEffect(() => {
    if (!environments) return;
    let alive = true;
    const read = () => {
      void environments.state().then((saved) => { if (alive) setServers(saved.environments.filter(byHand)); }).catch(() => {});
      void environments.status?.().then((rows) => { if (alive) setStatus(rows); }).catch(() => {});
      void workspaces?.homeOffers?.().then((ids) => { if (alive) setOffers(Array.isArray(ids) ? ids : []); }).catch(() => {});
    };
    read();
    const off = environments.onStatus?.(read);
    const offChanged = workspaces?.onChanged?.(read);
    return () => { alive = false; off?.(); offChanged?.(); };
  }, [environments, workspaces]);
  return { servers, status, offers };
}

/** One computer added here: how it is doing, and one tap each for what it can do. Make … my home is the rail menu's own
 * one-tap move, with what it does said under it, shown only while main offers it for this server (`offered`). */
function AddedComputer({ server, status, offered }: { server: SavedServer; status: ServerStatus | undefined; offered: boolean }) {
  const [moving, setMoving] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const move = () => {
    setMoving(true); setSaid(null);
    void makeHome(server.id).then((outcome) => {
      setMoving(false);
      if (outcome !== true) setSaid(outcome);
    });
  };
  const health = !status || status.state === "checking" ? t("alwaysOn.added.checking")
    : status.state === "connected" ? t("alwaysOn.added.online") : t("alwaysOn.added.offline");
  return (
    <div data-always-on-computer={server.id} className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] leading-5 text-ink">{server.name}</div>
          <div data-always-on-health={status?.state ?? "checking"} className="text-[12px] leading-4 text-ink-secondary">{health}</div>
        </div>
        <button type="button" className="ui-button" data-always-on-open="" onClick={() => void ogb()?.environments?.switch(server.id)}>{t("alwaysOn.added.open")}</button>
        {offered && <button type="button" className="ui-button" data-always-on-move="" disabled={moving} aria-busy={moving || undefined} onClick={move}>{t("rail.makeHome", { name: server.name })}</button>}
      </div>
      {said && <p role="alert" className="text-[12px] leading-4 text-danger">{said}</p>}
      <ul className="flex list-disc flex-col gap-1 pl-4 text-[12px] leading-4 text-ink-secondary">
        <li>{t("alwaysOn.added.sidebar", { name: server.name })}</li>
        {offered && <li>{t("alwaysOn.added.keepRunning", { name: server.name })} {t("rail.makeHomeDataStays", { name: server.name })}</li>}
        <li>{t("alwaysOn.added.screen", { app: productName() })}</li>
      </ul>
    </div>
  );
}

/** On the person's main computer: the steps to add a spare computer, then each one added and what it can do. Connect is
 * Add your own server's steps (`onConnect`). */
function AddAlwaysOnComputer({ onConnect }: { onConnect: () => void }) {
  const [open, setOpen] = useState(false);
  const { servers, status, offers } = useSavedServers();
  const title = t("alwaysOn.add.title");
  return (
    <>
      <SettingsFoldRow id="add-always-on" title={title} subtitle={t("alwaysOn.add.line")} open={open} onToggle={() => setOpen(!open)}>
        <ol data-always-on-steps="" className="flex list-decimal flex-col gap-2 px-4 py-3 pl-8 text-[13px] leading-[18px] text-ink">
          <li>{t("alwaysOn.add.step1Devices", { app: productName() })}</li>
          <li>{t("alwaysOn.add.step2")}</li>
          <li className="flex flex-wrap items-center gap-3">
            <span>{t("alwaysOn.add.step3")}</span>
            <button type="button" className="ui-button ui-button-primary" data-always-on-connect="" onClick={onConnect}>{t("alwaysOn.add.connect")}</button>
          </li>
        </ol>
        {servers.map((server) => <AddedComputer key={server.id} server={server} status={status.find((row) => row.id === server.id)} offered={offers.includes(server.id)} />)}
      </SettingsFoldRow>
    </>
  );
}

/** The section: this computer as a home, and adding another computer as one. The second is left out while this one is a home. */
export function AlwaysOnHomeSection({ onConnect }: { onConnect: () => void }) {
  const bridge = ogb()?.alwaysOnHome;
  const [home, setHome] = useState<AlwaysOnHomeState | null>(null);
  useEffect(() => {
    let alive = true;
    void bridge?.state().then((next) => { if (alive) setHome(next); }).catch(() => {});
    return () => { alive = false; };
  }, [bridge]);
  const addHere = Boolean(ogb()?.environments && ogb()?.workspaces?.probe);
  if (!home && !addHere) return null;
  return (
    <SettingsGroup label={t("alwaysOn.section")} block="always-on">
      <SettingsRows>
        {home && <ThisComputerHome home={home} setHome={setHome} />}
        {addHere && !home?.on && <AddAlwaysOnComputer onConnect={onConnect} />}
      </SettingsRows>
    </SettingsGroup>
  );
}
