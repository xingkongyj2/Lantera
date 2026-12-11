import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Laptop, Loader2 } from "lucide-react";
import { deviceGroup, privateNetwork, groupByKind, type Device, type DeviceAction, type DeviceGroup, type PrivateNetwork } from "@/lib/devices";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { showTunnelRetiredNotice } from "@/lib/phone-link";
import { revealPhonePairing, takePairOnOpen } from "@/lib/phone-pairing";
import { phoneRemovePath } from "@/lib/phones";
import { useDevices } from "@/lib/use-devices";
import type { CompanionState } from "@/lib/companion-types";
import { api } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import { JDXB_DOWNLOAD_URL, JDXB_PC_DOWNLOAD_URL } from "../../../../electron/private-network.mjs";
import { AddDevicePanel, lastInputWasKeys, withinPage, type AddKind } from "../../devices/AddDevicePanel";
import { DevicesAttention, DevicesNotice, GroupSection, HereSection, networkNeedsPerson, type LanConfig, type NetworkAction, type NetworkAddressConfig, type NetworkShare, type Opened } from "../../devices/DeviceRows";
import { PhoneCodeInline } from "../../devices/CodeCard";
import { DeviceMap, deviceMapShown } from "../../devices/DeviceMap";
import { usePairAccess } from "../../devices/PairCodePanel";
import { ComputerNameMore, OtherPlacesSection, PhoneAppFacts, ServerPhoneNotes } from "../../devices/PhoneSections";
import { needsFirst, needsPerson } from "../../devices/device-parts";
import { networkLine, sshAliasOfAnchor } from "../../devices/device-words";
import { AlwaysOnHomeSection } from "../../AlwaysOnHomeSection";
import { PhoneControls } from "../../PairedPhones";
import { OpenCodeRow, PairPhoneSteps, ReachSection, RouteNotices, setCompanionJdxb, setRoute, shouldResumePausedAddress, type PairAsk } from "../../PhoneDevicesSection";
import { companionAccountBridge, usePhoneSetupController } from "../../PhoneSetupFlow";
import { canPairDevices, pairingBlockedReason } from "../../ServerPairingCard";
import { SettingsGroup, SettingsMark } from "../../SettingsPrimitives";
import { PlaceBadge } from "../SettingsNav";
import { SettingsSkeletonCard } from "../SettingsStates";
import { devicesPlaceKey, setDevicesSignal } from "../devices-signal";
import { useSettingsShell } from "../settings-shell";

/** 节点小宝 download page for this computer's system. */
export function jdxbDownload(platform: string | undefined): string {
  if (platform === "win32") return JDXB_PC_DOWNLOAD_URL;
  return JDXB_DOWNLOAD_URL;
}

export function nextNetworkStep(network: PrivateNetwork | null, run: { check: () => void }, opts: { busy: boolean; blocked: boolean; platform?: string }): NetworkAction | null {
  if (!network || opts.blocked) return null;
  switch (network.state) {
    case "unknown": return { label: t("devicesPage.network.setUpJdxb"), run: run.check, busy: opts.busy };
    case "not-installed": return { label: t("remote.jdxb.getIt"), href: jdxbDownload(opts.platform) };
    case "ready": return network.shared ? null : { label: t("devicesPage.network.allow"), run: run.check, busy: opts.busy };
    default: return { label: t("remote.checkAgain"), run: run.check, busy: opts.busy };
  }
}

const RECHECK_MS = 5_000;

const ADD_LABEL: Record<DeviceGroup, Parameters<typeof t>[0]> = { phones: "devicesPage.addGroup.phone", computers: "devicesPage.addGroup.computer", servers: "devicesPage.addGroup.cloudOrServer" };
const ADD_KIND: Record<DeviceGroup, AddKind | null> = { phones: "phone", computers: "computer", servers: null };
const PHONES_ADD = "[data-add-group=phones]";

type Adding = { start: AddKind | null; from: string; keys: boolean; ask?: PairAsk };

export function DevicesPage() {
  const { ctx, place, go, setSub, setHeaderAction, anchor } = useSettingsShell();
  const config = useStoreSelector((state) => state.config);
  const focus = useStoreSelector((state) => state.appSettingsPhonePairing);
  const { devices, companion: polled, phoneApps, loaded, refresh } = useDevices({ here: ctx.here, client: ctx.client, name: place.name, kind: place.kind });
  const c = usePhoneSetupController(config?.profile?.email);
  const access = usePairAccess();
  const [open, setOpen] = useState<string | null>(null);
  const [pairing, setPairing] = useState(false);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [problem, setProblem] = useState<CompanionState["jdxbProblem"] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; group: DeviceGroup | null } | null>(null);
  const asked = useRef(0);
  const refreshNow = useRef(refresh);
  refreshNow.current = refresh;
  useEffect(() => { if (c.state) refreshNow.current(); }, [c.state]);
  const companion = ctx.here ? c.state ?? polled : null;
  const network = ctx.here ? privateNetwork(companion, problem) : null;

  const check = useCallback(async () => {
    asked.current = Date.now();
    const route = companion?.routes?.jdxb;
    const ask = route?.on && (!route.address || route.computers || problem) ? "refresh" : "share";
    const next = await c.act((bridge) => (ask === "refresh" ? bridge.refreshJdxb() : bridge.setJdxbComputers?.(true) ?? bridge.refreshJdxb()));
    if (next) setProblem(next.jdxbProblem ?? null);
    refresh();
  }, [c, refresh, companion, problem]);

  const saveAddress = useCallback(async (address: string) => {
    asked.current = Date.now();
    const next = await c.act((bridge) => (bridge.setJdxbAddress ? bridge.setJdxbAddress(address) : bridge.refreshJdxb()));
    if (next) setProblem(next.jdxbProblem ?? null);
    refresh();
  }, [c, refresh]);

  useEffect(() => {
    if (!problem) return;
    const onFocus = () => { if (asked.current && Date.now() - asked.current > RECHECK_MS) void check(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [problem, check]);

  const resumeAsked = useRef(false);
  const resumePaused = ctx.here && shouldResumePausedAddress(c.account, c.state);
  const { accountAct } = c;
  useEffect(() => {
    if (!resumePaused || resumeAsked.current || !companionAccountBridge()?.prepare) return;
    resumeAsked.current = true;
    void accountAct((remote) => remote.prepare?.() ?? remote.state());
  }, [resumePaused, accountAct]);

  const showWayIn = () => window.requestAnimationFrame(() => {
    const lan = document.querySelector<HTMLElement>("[data-settings-block=lan]");
    lan?.scrollIntoView?.({ block: "start" });
    lan?.querySelector<HTMLElement>("[role=switch]:not([disabled])")?.focus({ preventScroll: true });
  });
  const focusNode = (id: string) => window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-device-node="${CSS.escape(id)}"]`)?.focus());
  const startAdding = useCallback((start: AddKind | null, from: string, ask: PairAsk = null) => { setNotice(null); setFailure(null); setAdding({ start, from, keys: lastInputWasKeys(), ask }); }, []);

  const pairAsked = useRef(false);
  const revealed = useRef(0);
  const pairReady = !ctx.here || Boolean(c.state);
  useEffect(() => {
    if (!focus) { revealed.current = 0; return; }
    if (revealed.current === focus || !pairReady) return;
    revealed.current = focus;
    if (takePairOnOpen()) { pairAsked.current = true; startAdding("phone", PHONES_ADD); }
    else revealPhonePairing(document.querySelector<HTMLElement>("[data-settings-block=phones]"));
  }, [focus, pairReady, startAdding]);

  const lastAnchor = useRef(anchor);
  useLayoutEffect(() => {
    if (lastAnchor.current === anchor) return;
    lastAnchor.current = anchor;
    const kept = pairAsked.current && anchor === "phones";
    pairAsked.current = false;
    if (anchor && !kept) setAdding(null);
  }, [anchor]);

  const openRow = (id: string) => {
    setNotice(null);
    setPairing(false);
    setOpen(id);
    window.requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-device-row="${CSS.escape(id)}"]`);
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      row?.scrollIntoView?.({ block: "start", behavior: still ? "auto" : "smooth" });
      row?.querySelector<HTMLElement>("[data-device-node]")?.focus({ preventScroll: true });
    });
  };
  const openedFor = useRef<string | null>(null);
  const openRowNow = useRef(openRow);
  openRowNow.current = openRow;
  useEffect(() => {
    const alias = sshAliasOfAnchor(anchor);
    if (!alias) { openedFor.current = null; return; }
    if (openedFor.current === anchor) return;
    const server = devices.find((device) => device.sources.some((source) => source.type === "vps" && source.id === alias));
    if (!server) return;
    openedFor.current = anchor;
    openRowNow.current(server.id);
  }, [anchor, devices]);

  const networkAction = nextNetworkStep(network, { check: () => void check() },
    { busy: c.busy, blocked: false, platform: window.ogb?.platform });
  const groups = groupByKind(devices, { all: true }).map((entry) => ({ ...entry, devices: needsFirst(entry.devices) }));
  const needing = groups.flatMap((entry) => entry.devices.filter(needsPerson));
  const signalPlace = devicesPlaceKey(place);
  const needsYou = needing.length > 0 || networkNeedsPerson(network);
  const phoneConnected = devices.some((device) => device.kind === "phone" && device.status === "online");
  useEffect(() => { if (loaded) setDevicesSignal({ place: signalPlace, needsYou, phoneConnected }); }, [loaded, signalPlace, needsYou, phoneConnected]);

  const isAdding = adding !== null;
  const addButton = useMemo(() => <span data-settings-block="add" className="flex scroll-mt-4 items-center gap-2">
    <button type="button" data-add-device="" onClick={() => startAdding(null, "[data-add-device]")} className="ui-button ui-button-primary ui-button-sm shrink-0">{t("devicesPage.add")}</button>
  </span>, [startAdding]);
  useLayoutEffect(() => {
    if (!setHeaderAction) return;
    setHeaderAction(isAdding ? null : addButton);
    return () => setHeaderAction(null);
  }, [setHeaderAction, isAdding, addButton]);

  const environments = ctx.here ? window.ogb?.environments : undefined;
  const workspaces = ctx.here ? window.ogb?.workspaces : undefined;

  const act = async (device: Device, action: DeviceAction) => {
    setFailure(null);
    try {
      switch (action.type) {
        case "switch": await environments?.switch(action.placeId); return;
        case "retry": await environments?.retry?.(action.placeId); break;
        case "pair-again": setOpen(device.id); setPairing(true); return;
        case "copy-address": await copyText(action.address); return;
        case "copy-update": setOpen(device.id); setPairing(false); return;
        case "manage": go(action.page, action.anchor); return;
        case "turn-on-way": showWayIn(); return;
        case "remove": {
          const sources = device.kind === "phone" ? device.actions.flatMap((one) => (one.type === "remove" ? [one.source] : [])) : [action.source];
          for (const source of sources) {
            if (source.type === "place") await environments?.forget(source.id);
            else if (source.type === "phone" && !await c.act((bridge) => bridge.revoke(source.id))) { refresh(); return; }
            else if (source.type === "phone-app") await api(phoneRemovePath(source.id), { method: "DELETE" });
            else if (source.type === "session") await api(`/api/auth/sessions/${encodeURIComponent(source.id)}`, { method: "DELETE" });
          }
          if (open === device.id) setOpen(null);
          setNotice({ text: t("devicesPage.removed", { name: device.name }), group: deviceGroup(device) });
          break;
        }
      }
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
    refresh();
  };

  const close = () => {
    const id = open;
    setOpen(null);
    setPairing(false);
    if (id) focusNode(id === "here" ? "here" : id);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open || adding) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !withinPage(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, adding]);
  const phoneExtra = (device: Device) => {
    if (device.kind !== "phone") return undefined;
    const pairedId = device.sources.find((source) => source.type === "phone")?.id;
    const paired = pairedId ? c.state?.devices.find((phone) => phone.id === pairedId) : undefined;
    const appKey = device.sources.find((source) => source.type === "phone-app")?.id;
    const app = appKey ? phoneApps.find((phone) => phone.key === appKey) : undefined;
    return {
      facts: app && <PhoneAppFacts phone={app} />,
      controls: paired && <PhoneControls device={paired} c={c} onChanged={refresh}
        onPairAgain={() => startAdding("phone", `[data-device-node="${CSS.escape(device.id)}"]`)} />,
    };
  };
  const opened: Opened = {
    id: open, pairing,
    toggle: (id) => { setNotice(null); setPairing(false); setOpen((now) => (now === id ? null : id)); },
    close,
    onPairing: (device, on, connected) => { setPairing(on); if (connected) { setNotice({ text: t("devicesPage.pairedAgain", { name: device.name }), group: deviceGroup(device) }); refresh(); } },
    onRemoved: (text, device) => { setOpen(null); setNotice(text ? { text, group: deviceGroup(device) } : null); refresh(); },
    extra: phoneExtra,
  };

  if (adding) {
    const leave = (id?: string) => {
      const from = adding.from;
      setAdding(null);
      refresh();
      if (id) { setOpen(id); focusNode(id); }
      else window.requestAnimationFrame(() => document.querySelector<HTMLElement>(from)?.focus());
    };
    const phoneSteps = !ctx.here ? null
      : c.state ? <PairPhoneSteps c={c} state={c.state} ask={adding.ask} codeView={<PhoneCodeInline c={c} started={adding.ask === "https"} />} />
      : <p aria-busy="true" className="text-ink-secondary"><Loader2 size={14} aria-hidden="true" className="motion-safe:animate-spin" /></p>;
    return <AddDevicePanel here={ctx.here} cloud={false} devices={devices} loaded={loaded} network={network} networkAction={networkAction}
      privateNetAddress={companion?.privateNetShare?.origin ?? null} start={adding.start} viaKeys={adding.keys} onBack={leave} onConnected={refresh}
      phoneSteps={phoneSteps} advanced={ctx.advanced} setSub={setSub}
      canConnectServer={Boolean(workspaces?.add)} onCheck={() => void check()} onSaveAddress={(address) => void saveAddress(address)} checking={c.busy}
      onGetCloud={null} />;
  }

  const here = devices.find((device) => device.here)!;
  const mark = place.kind === "computer" ? <SettingsMark><Laptop /></SettingsMark> : <PlaceBadge place={place} size={28} />;
  const now = Date.now();
  const onAction = (device: Device, action: DeviceAction) => void act(device, action);
  const openNetwork = () => window.requestAnimationFrame(() => {
    const row = document.querySelector<HTMLElement>("[data-private-network]");
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    row?.scrollIntoView?.({ block: "center", behavior: still ? "auto" : "smooth" });
    (row?.querySelector<HTMLElement>("a[href], button:not([disabled])") ?? row)?.focus({ preventScroll: true });
  });
  const secondary = network && networkAction?.href
    ? <button type="button" className="settings-quiet cursor-pointer" disabled={c.busy} onClick={() => void check()}>{c.busy ? t("common.checking") : t("remote.checkAgain")}</button> : null;
  const jdxbOn = companion?.routes?.jdxb?.on === true;
  const share: NetworkShare | null = network && (network.state === "ready" || network.shared || jdxbOn) ? {
    on: network.shared, busy: c.busy, blocked: false,
    onToggle: () => void (network.shared ? c.act((bridge) => bridge.setJdxbComputers?.(false) ?? bridge.state()).then(refresh) : check()),
    onPhonesOff: jdxbOn && !network.shared ? () => void c.act((bridge) => setCompanionJdxb(bridge, false)).then(refresh) : null,
  } : null;
  const addressConfig: NetworkAddressConfig | null = network ? {
    busy: c.busy,
    onSave: (address) => void saveAddress(address),
  } : null;
  const wifiOn = companion?.routes?.wifi?.on === true;
  const lan: LanConfig | null = ctx.here && companion ? {
    on: wifiOn, busy: c.busy,
    address: companion.jdxbLanCandidates?.[0] ?? null,
    onToggle: () => void c.act((bridge) => setRoute(bridge, "wifi", !wifiOn)).then(refresh),
  } : null;
  const canAddPhone = ctx.here ? true : access.pairingCodes !== false && pairingBlockedReason(access.session) !== "chat-only";
  const state = ctx.here ? c.state : null;
  const phoneNotes: ReactNode = ctx.here ? <>
    {state && showTunnelRetiredNotice(c.account, state) && <p role="status" data-devices-notice="tunnel-retired" className="px-4 text-[12px] leading-4 text-warning">{t("remote.devices.retiredShort")}</p>}
  </> : <ServerPhoneNotes session={access.session} pairingCodes={access.pairingCodes} />;
  const startPhone = (ask: PairAsk) => startAdding("phone", PHONES_ADD, ask);
  const error = failure ?? (ctx.here ? c.error ?? state?.error ?? null : null);
  const noticeLine = notice && <DevicesNotice text={notice.text} onDismiss={() => setNotice(null)} />;
  const mapShown = deviceMapShown();
  return <>
    {state && <RouteNotices c={c} notices={state.notices ?? []} />}
    {error && <p role="alert" className="px-4 text-[13px] leading-[18px] text-danger">{error}</p>}
    {notice && !notice.group && noticeLine}
    {!setHeaderAction && addButton}
    <DevicesAttention needing={needing} network={network} now={now} onOpen={openRow} onNetwork={openNetwork} />
    {mapShown && <DeviceMap devices={devices} mark={mark} network={network} loaded={loaded} onOpen={openRow} now={now} />}
    <HereSection device={here} mark={mark} opened={opened} onAction={onAction} now={now} titled={!mapShown}
      network={network && { network, line: networkLine(network) || null, action: network.state === "ready" ? null : networkAction, secondary, share, addressConfig }} lan={lan} pending={ctx.here}
      more={!ctx.here && ctx.advanced && access.pairingCodes === true && canPairDevices(access.session) ? <ComputerNameMore /> : null} />
    {groups.map((entry) => {
      const phones = entry.group === "phones";
      return <div key={entry.group} className="contents">
        <GroupSection group={entry.group} devices={entry.devices} opened={opened} onAction={onAction} now={now}
          block={phones ? "phones" : undefined} notes={phones ? phoneNotes : undefined} notice={notice?.group === entry.group ? noticeLine : undefined}
          lead={phones && ctx.here ? <>{state && <OpenCodeRow c={c} state={state} />}</> : undefined}
          addLabel={phones && !canAddPhone ? null : t(ADD_LABEL[entry.group])}
          onAdd={() => startAdding(ADD_KIND[entry.group], `[data-add-group="${entry.group}"]`)} />
        {phones && ctx.here && (state
          ? <ReachSection c={c} state={state} simple={!ctx.advanced} moreWaysAsked={anchor === "more-ways"} managedBy={null} onPair={startPhone} />
          : <SettingsGroup label={t("phone.reach.title")} block="reach"><SettingsSkeletonCard place={place.name} /><span data-settings-block="more-ways" className="contents" /></SettingsGroup>)}
      </div>;
    })}
    {ctx.here && (state
      ? <AlwaysOnHomeSection onConnect={() => startAdding("server", "[data-always-on-connect]")} />
      : <span data-settings-block="always-on" className="contents" />)}
    <OtherPlacesSection devices={devices} />
  </>;
}
