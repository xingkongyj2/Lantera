import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, CircleAlert, Waypoints, Wifi, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Device, DeviceAction, DeviceGroup, PrivateNetwork } from "@/lib/devices";
import { FIELD_EDGE, SettingsEmptyRow, SettingsGroup, SettingsMark, SettingsRows, Switch } from "../SettingsPrimitives";
import { actionLabel, DeviceDetails, type DeviceExtra } from "./DeviceDetails";
import { BotsOn, botsLabel, needOf, StatusLine, StatusMark, useBotsOn } from "./device-parts";
import { KIND_ICON, groupLabel, networkShort, shortName, statusText } from "./device-words";

export interface NetworkAction {
  label: string;
  run?: () => void;
  href?: string;
  busy?: boolean;
}

/** What the open row's details need from the page. */
export interface Opened {
  id: string | null;
  pairing: boolean;
  toggle: (id: string) => void;
  close: () => void;
  onPairing: (device: Device, open: boolean, connected?: boolean) => void;
  onRemoved: (notice: string | null, device: Device) => void;
  /** More of an open device's details, from what only the page reads (a phone's own controls). */
  extra?: (device: Device) => DeviceExtra | undefined;
  /** Its Update all state, under the row, while and after a run. */
  progress?: (device: Device) => ReactNode;
}

const SLOT = "flex size-8 shrink-0 items-center justify-center text-ink-secondary";

/**
 * One device: its kind's mark, its name, its state and how it connects in one line, the bots on it, and the one thing it
 * needs. The whole row opens its details right under it, in the same card; Escape closes them (the page listens).
 */
function DeviceRow({ device, mark, opened, onAction, now }: {
  device: Device; mark?: ReactNode; opened: Opened; onAction: (device: Device, action: DeviceAction) => void; now: number;
}) {
  const Icon = KIND_ICON[device.kind];
  const bots = useBotsOn(device);
  const need = needOf(device);
  const open = opened.id === device.id;
  const detailsId = useId();
  const node = device.here ? "here" : device.id;
  const label = [device.name, statusText(device, now), botsLabel(bots)].filter(Boolean).join(", ");
  return (
    <div data-device-row={device.id} data-device-status={device.status} data-open={open ? "" : undefined} className="scroll-mt-4">
      <div className="relative flex min-h-11 items-center gap-3 px-4 py-3">
        <span aria-hidden="true" className={SLOT}>{mark ?? <SettingsMark><Icon /></SettingsMark>}</span>
        <button type="button" data-device-node={node} aria-expanded={open} aria-controls={detailsId} aria-label={label} title={device.name}
          onClick={() => opened.toggle(device.id)}
          className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 text-start after:absolute after:inset-0 after:content-[''] hover:after:bg-ink/[0.03] focus-visible:outline-none! focus-visible:after:rounded-xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus">
          <span className="break-words text-[14px] font-medium leading-5 text-ink">{device.name}</span>
          <StatusLine device={device} now={now} />
          {bots.length > 0 && <span className="pt-1 @min-[480px]/rows:hidden"><BotsOn bots={bots} /></span>}
        </button>
        {bots.length > 0 && <span className="hidden @min-[480px]/rows:flex"><BotsOn bots={bots} /></span>}
        {need && !open && (
          <button type="button" data-row-action={need.type} onClick={() => onAction(device, need)} aria-label={`${actionLabel(need)}: ${device.name}`}
            className="ui-button ui-button-sm relative z-10 shrink-0">{actionLabel(need)}</button>
        )}
        <ChevronRight size={14} aria-hidden="true" className={cn("-me-1 shrink-0 text-ink-tertiary transition-transform duration-150 motion-reduce:transition-none rtl:-scale-x-100", open && "rotate-90")} />
      </div>
      {opened.progress?.(device)}
      <div id={detailsId} hidden={!open} data-device-details={open ? device.id : undefined} className="ps-[60px] pe-4 pb-4 motion-safe:animate-fade-in">
        {open && <DeviceDetails device={device} onAction={onAction} now={now} pairing={opened.pairing} extra={opened.extra?.(device)}
          onPairing={(on, connected) => opened.onPairing(device, on, connected)} onRemoved={(text) => opened.onRemoved(text, device)} />}
      </div>
    </div>
  );
}

const NETWORK_MARK: Partial<Record<PrivateNetwork["state"], Device["status"]>> = { ready: "online", unknown: "unknown" };
/** The private network's mark: a choice left off reads as away, not as needing the person. */
export const networkMark = (network: PrivateNetwork): Device["status"] => (network.state === "ready" && !network.shared ? "offline" : NETWORK_MARK[network.state] ?? "attention");
/** 节点小宝 is missing, not running, or needs a virtual IP/tunnel address: the row, notice, and nav mark say so. */
export const networkNeedsPerson = (network: PrivateNetwork | null): network is PrivateNetwork => Boolean(network && networkMark(network) === "attention");

/** Your other computers on 节点小宝, as a switch once ready: on lets them open this computer. */
export interface NetworkShare {
  on: boolean;
  busy: boolean;
  blocked: boolean;
  onToggle: () => void;
  /** 节点小宝 stays on for phones after the computer share is off: this turns it off for them too. */
  onPhonesOff: (() => void) | null;
}

/** Manual or one-click address entry for 节点小宝 virtual IP / HTTPS tunnel origin. */
export interface NetworkAddressConfig {
  busy: boolean;
  onSave: (address: string) => void;
}

export function NetworkAddressEditor({ network, config, onClose, autoFocus = false }: {
  network: PrivateNetwork; config: NetworkAddressConfig; onClose?: () => void; autoFocus?: boolean;
}) {
  const [draft, setDraft] = useState(network.address ?? "");
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setDraft(network.address ?? "");
  }, [network.address]);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const trimmed = draft.trim();
  const submit = () => {
    if (config.busy || !trimmed) return;
    config.onSave(trimmed);
  };

  const hasVirtual = network.candidates.length > 0;
  const invalid = network.state === "invalid-address";
  return (
    <div data-jdxb-editor="" className="flex w-full flex-col gap-2 rounded-lg bg-ink/[0.03] p-3 shadow-[inset_0_0_0_0.5px_var(--settings-edge)]">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          dir="auto"
          data-jdxb-address-input=""
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); submit(); }
            if (event.key === "Escape" && onClose) { event.preventDefault(); event.stopPropagation(); onClose(); }
          }}
          placeholder={t("devicesPage.network.addressPlaceholder")}
          aria-label={t("devicesPage.network.addressLabel")}
          aria-invalid={invalid || undefined}
          disabled={config.busy}
          autoComplete="off"
          spellCheck={false}
          className={cn(
            "h-8 min-w-[min(100%,13rem)] flex-1 rounded-lg bg-app px-2.5 font-mono text-[13px] leading-5 text-ink outline-none placeholder:font-sans placeholder:text-ink-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus disabled:opacity-40",
            FIELD_EDGE,
          )}
        />
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" data-jdxb-address-save="" disabled={config.busy || !trimmed} onClick={submit} className="ui-button ui-button-primary shrink-0">
            {t("common.save")}
          </button>
          {onClose && (
            <button type="button" className="ui-button shrink-0" disabled={config.busy} onClick={onClose}>
              {t("common.cancel")}
            </button>
          )}
        </div>
      </div>
      {hasVirtual && (
        <div className="flex flex-wrap items-center gap-1.5" data-jdxb-candidates="">
          <span className="text-[12px] leading-4 text-ink-tertiary">{t("devicesPage.network.detectedAddresses")}</span>
          {network.candidates.map((ip) => {
            const active = trimmed === ip;
            return (
              <button
                key={`v:${ip}`}
                type="button"
                data-jdxb-candidate={ip}
                data-active={active ? "" : undefined}
                disabled={config.busy}
                onClick={() => { setDraft(ip); config.onSave(ip); }}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-full bg-ink/[0.06] px-2.5 py-0.5 text-[12px] leading-5 text-ink shadow-[inset_0_0_0_0.5px_var(--settings-edge)] transition-colors hover:bg-ink/[0.11] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
                  active && "font-medium",
                )}
              >
                {active && <Check size={12} strokeWidth={2.25} aria-hidden="true" className="shrink-0 text-success" />}
                <span className="font-mono tabular-nums">{ip}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The private network (节点小宝) on this computer: its state, active address, inline editor, and share switch. */
function NetworkRow({ network, line, action, secondary, share, addressConfig }: {
  network: PrivateNetwork; line: string | null; action: NetworkAction | null; secondary?: ReactNode; share?: NetworkShare | null; addressConfig?: NetworkAddressConfig | null;
}) {
  const shareLabel = t("devicesPage.network.shareSwitch");
  const phonesOff = network.state === "ready" && !network.shared ? share?.onPhonesOff ?? null : null;
  const mark = phonesOff ? "online" : networkMark(network);
  const shown = line || null;
  const addressLabel = network.state === "ready" && network.address ? shortName(network.address) : null;
  const autoOpenEditor = network.state === "needs-address" || network.state === "invalid-address";
  const [editing, setEditing] = useState(false);
  const showEditor = Boolean(addressConfig) && (autoOpenEditor || editing);

  useEffect(() => {
    if (network.state === "ready") setEditing(false);
  }, [network.state, network.address]);

  return (
    <div data-settings-block="computers" className="contents">
      <div data-settings-block="network" data-private-network="" tabIndex={-1} className="flex scroll-mt-4 flex-col gap-y-2 px-4 py-3 outline-none">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-[min(100%,14rem)] flex-1 items-center gap-3">
            <span aria-hidden="true" className={SLOT}><SettingsMark><Waypoints /></SettingsMark></span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[14px] leading-5 text-ink">{t("devicesPage.network.title")}</span>
              <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] leading-[18px]">
                <span data-network-state={network.state} aria-live="polite" className={cn("inline-flex min-w-0 items-center gap-x-1.5", mark === "attention" ? "text-ink" : "text-ink-secondary")}>
                  {mark !== "unknown" && <span className="flex h-[18px] shrink-0 items-center"><StatusMark status={mark} /></span>}
                  <span className="min-w-0">{phonesOff ? t("devicesPage.network.short.onPhonesOnly") : networkShort(network)}</span>
                </span>
                {addressLabel && (
                  <>
                    <span aria-hidden="true" className="text-ink-tertiary">·</span>
                    <span data-network-address="" className="min-w-0 truncate font-mono text-[12px] text-ink-secondary">{addressLabel}</span>
                  </>
                )}
              </div>
              {shown && <span data-network-line={network.state} aria-live="polite" className="text-[12px] leading-4 text-danger">{shown}</span>}
            </div>
          </div>
          <span className="ms-auto flex shrink-0 flex-wrap items-center gap-2 ps-11 @min-[480px]/rows:ps-0">
            {addressConfig && !autoOpenEditor && !editing && (
              <button type="button" data-jdxb-edit-address="" className="settings-quiet cursor-pointer" onClick={() => setEditing(true)}>
                {network.state === "ready" ? t("devicesPage.network.changeAddress") : t("devicesPage.network.manualAddress")}
              </button>
            )}
            {phonesOff && share && (
              <button type="button" data-network-phones-off="" title={t("devicesPage.network.turnOffHint")} disabled={share.busy} onClick={phonesOff}
                className="ui-button ui-button-sm">{t("devicesPage.network.turnOff")}</button>
            )}
            {action && (action.href
              ? <a href={action.href} target="_blank" rel="noreferrer" className="ui-button ui-button-sm" data-network-action="">{action.label}</a>
              : <button type="button" className="ui-button ui-button-sm" data-network-action="" disabled={action.busy} onClick={action.run}>{action.label}</button>)}
            {secondary}
            {share && <label className="flex cursor-pointer items-center gap-2 text-[13px] leading-[18px] text-ink">
              {shareLabel}
              <Switch checked={share.on} aria-label={shareLabel} data-network-share={share.on ? "on" : "off"}
                disabled={share.busy || (share.blocked && !share.on)} onClick={share.onToggle} />
            </label>}
          </span>
        </div>
        {showEditor && addressConfig && (
          <div className="mt-1 ps-0 @min-[480px]/rows:ps-11">
            <NetworkAddressEditor
              network={network}
              config={{
                busy: addressConfig.busy,
                onSave: (address) => {
                  setEditing(false);
                  addressConfig.onSave(address);
                },
              }}
              autoFocus={editing && !autoOpenEditor}
              onClose={autoOpenEditor ? undefined : () => setEditing(false)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** This computer's local network (same Wi-Fi): its detected address and the switch that lets phones reach it here. */
export interface LanConfig {
  on: boolean;
  busy: boolean;
  address: string | null;
  onToggle: () => void;
}

function LanRow({ on, busy, address, onToggle }: LanConfig) {
  const title = t("devicesPage.lan.title");
  const mark: Device["status"] = on ? "online" : "offline";
  const addressLabel = on && address ? shortName(address) : null;
  return (
    <div data-settings-block="lan" data-lan-row="" className="flex scroll-mt-4 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <div className="flex min-w-[min(100%,14rem)] flex-1 items-center gap-3">
        <span aria-hidden="true" className={SLOT}><SettingsMark><Wifi /></SettingsMark></span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[14px] leading-5 text-ink">{title}</span>
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] leading-[18px] text-ink-secondary">
            <span data-lan-state={on ? "on" : "off"} aria-live="polite" className="inline-flex min-w-0 items-center gap-x-1.5">
              <span className="flex h-[18px] shrink-0 items-center"><StatusMark status={mark} /></span>
              <span className="min-w-0">{on ? t("devicesPage.network.short.ready") : t("devicesPage.lan.off")}</span>
            </span>
            {addressLabel && (
              <>
                <span aria-hidden="true" className="text-ink-tertiary">·</span>
                <span data-lan-address="" className="min-w-0 truncate font-mono text-[12px] text-ink-secondary">{addressLabel}</span>
              </>
            )}
          </div>
        </div>
      </div>
      <span className="ms-auto flex shrink-0 items-center ps-11 @min-[480px]/rows:ps-0">
        <Switch checked={on} aria-label={title} data-lan-switch={on ? "on" : "off"} disabled={busy} onClick={onToggle} />
      </span>
    </div>
  );
}

/** This place first: its row (open like any other) and, on This computer, the private network and local network under it. */
export function HereSection({ device, mark, network, lan, pending = false, opened, onAction, now, more, titled = true }: {
  device: Device; mark: ReactNode; opened: Opened; onAction: (device: Device, action: DeviceAction) => void; now: number;
  network: { network: PrivateNetwork; line: string | null; action: NetworkAction | null; secondary?: ReactNode; share?: NetworkShare | null; addressConfig?: NetworkAddressConfig | null } | null;
  lan?: LanConfig | null;
  pending?: boolean;
  more?: ReactNode;
  titled?: boolean;
}) {
  return (
    <SettingsGroup label={titled ? t("devicesPage.here.section") : undefined} block="here">
      <SettingsRows icons>
        <DeviceRow device={device} mark={mark} opened={opened} onAction={onAction} now={now} />
        {network && <NetworkRow {...network} />}
        {lan && <LanRow {...lan} />}
        {more}
      </SettingsRows>
      {!network && pending && <span data-settings-block="network" className="contents"><span data-settings-block="computers" className="contents" /></span>}
    </SettingsGroup>
  );
}

/**
 * What needs the person, by name, as one quiet row in its own card while anything does: each device's name opens its row,
 * and the private network's opens the network row.
 */
export function DevicesAttention({ needing, network, now, onOpen, onNetwork }: {
  needing: readonly Device[]; network: PrivateNetwork | null; now: number; onOpen: (id: string) => void; onNetwork: () => void;
}) {
  const items = [
    ...(networkNeedsPerson(network) ? [{ key: "network", name: t("devicesPage.network.title"), status: networkShort(network), open: onNetwork }] : []),
    ...needing.map((device) => ({ key: device.id, name: device.name, status: statusText(device, now), open: () => onOpen(device.id) })),
  ];
  if (items.length === 0) return null;
  return (
    <section data-settings-block="attention" className="flex scroll-mt-4 flex-col">
      <SettingsRows>
        <div data-devices-attention="" className="flex min-h-11 items-start gap-2 px-4 py-3 text-[13px] leading-[18px] text-ink-secondary">
          <span className="flex h-[18px] shrink-0 items-center"><CircleAlert size={14} aria-hidden="true" className="text-warning" /></span>
          <ul className="flex min-w-0 flex-col gap-1">
            {items.map((item) => {
              const [before = "", after = ""] = t("devicesPage.attention.item", { status: item.status }).split("{name}");
              const [, glue = "", rest = ""] = /^(\S*)([\s\S]*)$/.exec(after) ?? [];
              return <li key={item.key} data-attention-device={item.key}>
                {before}
                <button type="button" onClick={item.open}
                  className="cursor-pointer rounded-sm text-start font-medium text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                  {item.name}<span className="font-normal text-ink-secondary">{glue}</span>
                </button>
                {rest}
              </li>;
            })}
          </ul>
        </div>
      </SettingsRows>
    </section>
  );
}

/** What just happened to a device (removed, paired again), by the list it happened in, until it is closed or the page moves on. */
export function DevicesNotice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => { line.current?.scrollIntoView?.({ block: "nearest" }); }, [text]);
  return (
    <div ref={line} role="status" className="flex scroll-mt-4 items-center gap-3 rounded-[12px] bg-menu py-1.5 ps-4 pe-2 shadow-[inset_0_0_0_0.5px_var(--settings-edge)]">
      <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success"><Check size={12} strokeWidth={2.5} /></span>
      <span data-devices-notice="" className="min-w-0 flex-1 py-1 text-[13px] font-medium leading-[18px] text-ink">{text}</span>
      <button type="button" data-devices-notice-close="" aria-label={t("notice.dismiss")} title={t("notice.dismiss")} onClick={onDismiss} className="ui-icon-button size-7 shrink-0"><X size={14} aria-hidden="true" /></button>
    </div>
  );
}

/** One group of devices by what a person calls them, with its own Add and a line while it has none. */
export function GroupSection({ group, devices, addLabel, onAdd, opened, onAction, now, block = `group-${group}`, notes, lead, notice }: {
  group: DeviceGroup; devices: readonly Device[]; addLabel: string | null; onAdd: () => void; opened: Opened;
  onAction: (device: Device, action: DeviceAction) => void; now: number; block?: string; notes?: ReactNode; lead?: ReactNode; notice?: ReactNode;
}) {
  return (
    <SettingsGroup label={groupLabel(group)} block={block}
      actions={addLabel && devices.length > 0 && <button type="button" data-add-group={group} data-phone-pairing-action={group === "phones" ? "" : undefined} onClick={onAdd} className="settings-quiet cursor-pointer">{addLabel}</button>}>
      {notes}
      {notice}
      <SettingsRows icons>
        {lead}
        {devices.length
          ? devices.map((device) => <DeviceRow key={device.id} device={device} opened={opened} onAction={onAction} now={now} />)
          : <SettingsEmptyRow>
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <span data-devices-empty={group}>{t(EMPTY[group])}</span>
              {addLabel && <button type="button" data-add-empty={group} data-add-group={group} data-phone-pairing-action={group === "phones" ? "" : undefined} onClick={onAdd} className="settings-quiet -me-1.5 shrink-0 cursor-pointer">{addLabel}</button>}
            </span>
          </SettingsEmptyRow>}
      </SettingsRows>
    </SettingsGroup>
  );
}

const EMPTY = { phones: "devicesPage.empty.phones", computers: "devicesPage.empty.computers", servers: "devicesPage.empty.servers" } as const;
