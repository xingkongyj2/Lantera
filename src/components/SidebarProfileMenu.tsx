import { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArrowLeftRight,
  Hamburger,
  Info,
  Keyboard,
  LifeBuoy,
  LogOut,
  Rocket,
  ServerCog,
  Settings as SettingsIcon,
  Smartphone,
  UserRound,
  UsersRound,
  Zap,
} from "lucide-react";

import { usePhonePlaceState, type PhonePlaceState } from "./settings/phone-status";
import { useSettingsPlace } from "./settings/settings-place";
import { InitialsAvatar } from "./Avatar";
import { SignOutConfirm } from "./settings/SignOutConfirm";
import { AboutDialog } from "./AboutDialog";
import type { WorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { railShown, usePlaces } from "@/lib/places";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useAutomationsNeedYou } from "./SidebarFooterNav";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import { api, useStore, type AppSettingsSection } from "@/state/store";
import { productName } from "../lib/brand";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { shortcutLabel } from "./ShortcutHint";
import { useFeature } from "@/lib/use-feature";
import { profileForSession, readSessionState, type SessionState } from "@/lib/session";

export function profileInitials(profile?: { name?: string; email?: string }): string {
  const name = profile?.name?.trim();
  if (name) {
    const words = name.split(/\s+/);
    return words
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("");
  }
  const email = profile?.email?.trim();
  return email ? email[0]!.toUpperCase() : "?";
}

export function profileLabel(profile?: { name?: string; email?: string }): string {
  return profile?.name?.trim() || profile?.email?.trim() || t("sidebar.profile.you");
}

export function phoneDevicesSubtitle(state: PhonePlaceState, place: string): string {
  switch (state.kind) {
    case "paired": return t("sidebar.menu.phoneDevices.paired", { count: state.count, place });
    case "attention": return t("sidebar.menu.phoneDevices.attention", { place });
    case "chat-only": return t("remote.serverPairing.scope.client");
    default: return t("sidebar.menu.phoneDevices.notSetUp", { place });
  }
}

export function phoneDevicesItem(state: PhonePlaceState, place: string, onSelect: () => void): SidebarMenuItem {
  const dot = state.kind === "paired" && state.connected ? "bg-success" : state.kind === "attention" ? "bg-warning" : null;
  return {
    key: "phone-devices",
    label: t("settings.page.devices"),
    subtitle: phoneDevicesSubtitle(state, place),
    icon: <Smartphone size={16} />,
    trailing: dot ? <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", dot)} /> : undefined,
    onSelect,
  };
}

export function toolMenuItems({ activeView, automationsNeedYou, onAutomations, onTeamMap, onMcpServers, onPublishedApps, onSkillBurgers, archived }: {
  activeView: string;
  automationsNeedYou: boolean;
  onAutomations: () => void;
  onTeamMap: () => void;
  onMcpServers?: () => void;
  onPublishedApps?: () => void;
  onSkillBurgers?: () => void;
  archived?: ArchivedBots;
}): SidebarMenuItem[] {
  return [
    { key: "automations", label: t("sidebar.nav.automations"), icon: <Zap size={16} />, active: activeView === "routines", attention: automationsNeedYou, onSelect: onAutomations },
    { key: "team-map", label: t("sidebar.nav.teamMap"), icon: <UsersRound size={16} />, active: activeView === "team-map", onSelect: onTeamMap },
    ...(onMcpServers ? [{ key: "mcp-servers", label: t("mcp.title"), icon: <ServerCog size={16} />, onSelect: onMcpServers }] : []),
    ...(onPublishedApps ? [{ key: "published-apps", label: t("sidebar.nav.publishedApps"), icon: <Rocket size={16} />, active: activeView === "published-apps", onSelect: onPublishedApps }] : []),
    ...(onSkillBurgers ? [{ key: "skill-burgers", label: t("skillBurger.list.title"), icon: <Hamburger size={16} />, active: activeView === "skill-burgers", onSelect: onSkillBurgers }] : []),
    ...(archived?.count ? [{ key: "archived", label: t("sidebar.archived.title"), icon: <Archive size={16} />, value: String(archived.count), onSelect: archived.open }] : []),
  ];
}

export function accountLabel(name: string, { automationsNeedYou }: { automationsNeedYou: boolean }): string {
  return [name, automationsNeedYou ? t("sidebar.account.automationsNeedYou") : ""].filter(Boolean).join(" · ");
}

export type AccountDot = "danger";
const DOT_COLOR: Record<AccountDot, string> = { danger: "bg-danger" };

export function accountDot({ automationsNeedYou }: { automationsNeedYou: boolean }): AccountDot | null {
  return automationsNeedYou ? "danger" : null;
}

type PlanWindowUse = { available: boolean; usedPercent: number | null; resetsAt: string | null };
export type PlanUsageWindows = { providers: Array<{ ok: boolean; plan: string | null; weekly: PlanWindowUse; fiveHour: PlanWindowUse; extra?: Array<{ label: string; usedPercent: number }> }> };

export interface UsageSummary {
  value: string;
  weekly?: boolean;
  resets?: string;
}

export function resetsIn(at: number | null, now: number): string | undefined {
  if (at === null || !Number.isFinite(at) || at <= now) return undefined;
  const hours = (at - now) / 3_600_000;
  const format = new Intl.RelativeTimeFormat(activeLocale(), { numeric: "auto" });
  return t("sidebar.menu.resets", { when: hours < 24 ? format.format(Math.max(1, Math.round(hours)), "hour") : format.format(Math.round(hours / 24), "day") });
}

export function planUsageSummary(report: PlanUsageWindows | null, now = Date.now()): UsageSummary | null {
  const signedIn = report?.providers.filter((provider) => provider.ok) ?? [];
  for (const window of ["weekly", "fiveHour"] as const) {
    const known = signedIn.map((provider) => provider[window]).filter((entry) => entry.available && entry.usedPercent !== null);
    if (known.length === 0) continue;
    const tightest = known.reduce((most, entry) => (entry.usedPercent! > most.usedPercent! ? entry : most));
    const resets = resetsIn(tightest.resetsAt ? Date.parse(tightest.resetsAt) : null, now);
    return { value: t("sidebar.menu.usageUsed", { percent: Math.round(tightest.usedPercent!) }), weekly: window === "weekly", ...(resets ? { resets } : {}) };
  }
  const budgets = signedIn.flatMap((provider) => provider.extra?.filter((extra) => extra.label === "Monthly spend") ?? []);
  return budgets.length ? { value: t("sidebar.menu.usageUsed", { percent: Math.round(Math.max(...budgets.map((budget) => budget.usedPercent))) }) } : null;
}

function keyHint(label: string | null | undefined): React.ReactNode {
  return label ? <span aria-hidden="true" className="shrink-0 text-[12px] leading-4 text-ink-tertiary">{label}</span> : undefined;
}

function settingsKeyHint(): React.ReactNode {
  const platform = typeof window === "undefined" ? undefined : window.ogb?.platform;
  if (!platform) return undefined;
  return keyHint(platform === "darwin" ? "⌘," : "Ctrl+,");
}

export interface AccountHeader {
  name: string;
  line: string;
  avatar: React.ReactNode;
  onOpen: () => void;
}

export function profileMenuItems({
  phone,
  header,
  switchPlace = null,
  simple,
  onSettings,
  onShortcuts,
  onAbout,
  signOut = null,
}: {
  phone: SidebarMenuItem | null;
  header: AccountHeader;
  switchPlace?: SidebarMenuItem | null;
  simple?: { tools: SidebarMenuItem[] };
  onSettings: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
  signOut?: (() => void) | null;
}): SidebarMenuItem[] {
  const help: SidebarMenuItem[] = [
    { key: "shortcuts", label: t("sidebar.menu.shortcuts"), icon: <Keyboard size={16} />, trailing: keyHint(shortcutLabel("shortcuts-cheat-sheet")), onSelect: onShortcuts },
    { key: "about", label: t("sidebar.menu.aboutApp", { app: productName() }), icon: <Info size={16} />, separatorBefore: true, onSelect: onAbout },
  ];
  const account: SidebarMenuItem = { key: "account", label: header.name, subtitle: header.line, icon: header.avatar, large: true, chevron: true, onSelect: header.onOpen };
  const settings: SidebarMenuItem = { key: "settings", label: t("sidebar.menu.settings"), icon: <SettingsIcon size={16} />, trailing: settingsKeyHint(), onSelect: onSettings };
  const support: SidebarMenuItem = { key: "support", label: t("sidebar.menu.helpShort"), icon: <LifeBuoy size={16} />, submenu: help, onSelect: () => {} };
  const present = (...items: Array<SidebarMenuItem | null | false>) => items.filter((item): item is SidebarMenuItem => Boolean(item));
  const out: SidebarMenuItem[] = signOut ? [{ key: "sign-out", label: t("accounts.signOut"), icon: <LogOut size={16} />, onSelect: signOut }] : [];
  const groups = simple
    ? [[account], present(phone, settings), simple.tools, present(switchPlace), [support], out]
    : [[account], present(phone, settings), present(switchPlace, support), out];
  return groups.filter((group) => group.length > 0)
    .flatMap((group, at) => group.map((item, index) => (at > 0 && index === 0 ? { ...item, separatorBefore: true } : item)));
}

export interface ArchivedBots {
  count: number;
  open: () => void;
}

export interface SimpleAccount {
  place: WorkspacePlace;
  automationsNeedYou: boolean;
  archived?: ArchivedBots;
}

export function useSimpleAccount(place: WorkspacePlace, archived?: ArchivedBots): SimpleAccount {
  return { place, automationsNeedYou: useAutomationsNeedYou(), archived };
}

export function SidebarProfileMenu({ iconOnly = false, rail = false, circle = false, simple: account }: {
  iconOnly?: boolean; rail?: boolean; circle?: boolean; simple?: SimpleAccount;
} = {}) {
  const { state, dispatch } = useStore();
  const simple = account !== undefined;
  const [menuOpen, setMenuOpen] = useState(false);
  const advancedMode = useAdvancedMode(), skillBurger = useFeature("skillBurger");
  const automationsNeedYou = useAutomationsNeedYou();
  const phoneState = usePhonePlaceState(menuOpen);
  const place = useSettingsPlace();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [session, setSession] = useState<SessionState | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let active = true;
    void readSessionState().then((next) => {
      if (active) setSession(next);
    });
    return () => { active = false; };
  }, []);

  const profile = profileForSession(state.config?.profile, session);
  const name = profileLabel(profile);
  const remote = window.ogb?.remoteClient?.active === true;
  const besideRail = railShown(usePlaces());
  const desktop = Boolean(window.ogb);
  const openSettings = (section: AppSettingsSection) => dispatch({ type: "toggleAppSettings", open: true, section });

  const items = profileMenuItems({
    phone: remote ? null : phoneDevicesItem(phoneState, place.name, () => openSettings("phone")),
    header: {
      name,
      line: desktop ? t("settings.account.onThisDevice") : t("settings.account.signedInTo", { place: place.name }),
      avatar: <InitialsAvatar initials={profileInitials(profile)} avatarUrl={profile?.avatarUrl} size={32} fontSize={13} className="bg-ink/[0.08]" />,
      onOpen: () => openSettings("general"),
    },
    switchPlace: !besideRail && desktop && !remote && window.ogb?.workspaces && account?.place.switchable
      ? { key: "switch-place", label: t("sidebar.menu.switchPlace"), icon: <ArrowLeftRight size={16} />, chevron: true, onSelect: account.place.openMenu } : null,
    ...(account || (circle && !advancedMode) ? { simple: {
      tools: toolMenuItems({
        activeView: state.activeView,
        automationsNeedYou: account?.automationsNeedYou ?? automationsNeedYou,
        onAutomations: () => dispatch({ type: "showRoutines", view: "list" }),
        onTeamMap: () => dispatch({ type: "showTeamMap" }),
        onMcpServers: () => dispatch({ type: "toggleMcpServers", open: true }),
        onPublishedApps: () => dispatch({ type: "showPublishedApps" }),
        onSkillBurgers: skillBurger ? () => dispatch({ type: "showSkillBurgers" }) : undefined,
        archived: account?.archived,
      }),
    } } : {}),
    onSettings: () => openSettings("overview"),
    onShortcuts: () => {
      triggerRef.current?.closest("button")?.focus();
      dispatch({ type: "toggleShortcuts", open: true });
    },
    onAbout: () => setAboutOpen(true),
    signOut: !desktop && session?.kind === "session" ? () => setSigningOut(true) : null,
  });
  const needsYou = account?.automationsNeedYou === true;
  const initials = profileInitials(profile);
  const nameless = (simple || !iconOnly) && initials === "?" ? <UserRound size={14} aria-hidden /> : undefined;
  const label = accountLabel(name, { automationsNeedYou: needsYou });
  const dot = accountDot({ automationsNeedYou: needsYou });

  return (
    <>
      <SidebarPopoverMenu
        width={272}
        items={items}
        ariaLabel={name}
        onOpenChange={setMenuOpen}
        triggerClassName={iconOnly ? cn("shrink-0", circle ? "rounded-full" : "rounded-xl") : "w-full rounded-xl"}
        triggerTitle={iconOnly ? label : undefined}
        triggerLabel={label}
        triggerTour={account?.place.switchable ? "server-switcher" : undefined}
        renderTrigger={({ open }) => simple && !iconOnly ? (
          <span
            ref={triggerRef}
            data-sidebar-account=""
            className={cn(
              "flex h-9 w-full min-w-0 items-center gap-2.5 rounded-xl px-2 text-left transition-colors",
              open ? "bg-ink/[0.07]" : "hover:bg-ink/[0.05]",
            )}
          >
            <span className="relative flex shrink-0">
              <InitialsAvatar initials={initials} avatarUrl={profile?.avatarUrl} size={26} fallback={nameless} fontSize={12} className="bg-ink/[0.06] text-ink" />
              {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute -right-0.5 -top-0.5 size-2 rounded-full ring-2 ring-card", DOT_COLOR[dot])} />}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px] text-ink">{name}</span>
          </span>
        ) : iconOnly ? (
          <span
            ref={triggerRef}
            data-sidebar-account={simple ? "" : undefined}
            className={cn(
              "relative flex items-center justify-center rounded-xl transition-colors",
              rail ? "size-9" : "size-[46px]",
              circle && "size-10 rounded-full border border-hairline bg-card",
              open ? "bg-ink/[0.08]" : "hover:bg-ink/[0.06]",
            )}
          >
            <InitialsAvatar initials={initials} avatarUrl={profile?.avatarUrl} size={rail ? 26 : circle ? 26 : 28} fallback={simple && initials === "?" ? <UserRound size={14} aria-hidden /> : undefined} fontSize={rail ? 12 : undefined} className={rail ? "bg-ink/[0.06] text-ink" : undefined} />
            {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute end-1 top-1 size-2 rounded-full ring-2 ring-card", DOT_COLOR[dot])} />}
          </span>
        ) : (
          <span
            ref={triggerRef}
            className={cn(
              "flex h-9 w-full min-w-0 items-center gap-2.5 rounded-xl px-2 text-left transition-colors",
              open ? "bg-ink/[0.07]" : "hover:bg-ink/[0.05]",
            )}
          >
            <span className="relative flex shrink-0">
              <InitialsAvatar initials={initials} avatarUrl={profile?.avatarUrl} size={26} fallback={nameless} fontSize={12} className="bg-ink/[0.06] text-ink" />
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px] text-ink">{name}</span>
          </span>
        )}
      />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      {signingOut && <SignOutConfirm browser here={place.name} cloud={null} onClose={() => setSigningOut(false)}
        onConfirm={() => api("/api/auth/logout", { method: "POST" }).finally(() => location.reload())} />}
    </>
  );
}
