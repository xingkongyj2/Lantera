import {
  Blocks, Brain, CalendarClock, Database, FileText, Globe, Image, LayoutDashboard, ListChecks, Monitor, Newspaper, Plug,
  Search, Smartphone, Sparkles, SquareTerminal, Users, Wrench, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { Bot } from "@/state/store";
import type { TraceToolIcon } from "../../../shared/usage-trace";
import { BotAvatar } from "../Avatar";

export interface ToolkitCard {
  label?: string;
  logo?: string | null;
  domain?: string | null;
}

const ICONS: Record<Exclude<TraceToolIcon, "app">, LucideIcon> = {
  search: Search, web: Globe, browser: Globe, computer: Monitor, phone: Smartphone, files: FileText, terminal: SquareTerminal,
  memory: Brain, routine: CalendarClock, page: Newspaper, widget: LayoutDashboard, bots: Users, plan: ListChecks, image: Image,
  data: Database, mcp: Plug, tool: Wrench,
};

const BOX = "flex size-6 shrink-0 items-center justify-center rounded-md border border-hairline/50 bg-raised";

const EMPTY_CARDS: ReadonlyMap<string, ToolkitCard> = new Map();

export function useAppCards(): ReadonlyMap<string, ToolkitCard> {
  return EMPTY_CARDS;
}

export function appName(app: string | undefined, catalog: ReadonlyMap<string, ToolkitCard>): string | undefined {
  if (!app) return undefined;
  return catalog.get(app)?.label ?? app.charAt(0).toUpperCase() + app.slice(1);
}

export function ToolIcon({ icon, error = false }: { icon: TraceToolIcon; app?: string; catalog?: ReadonlyMap<string, ToolkitCard>; error?: boolean }) {
  const Icon = icon === "app" ? Blocks : ICONS[icon];
  return (
    <span className={BOX} aria-hidden>
      <Icon size={13} className={error ? "text-danger" : icon === "browser" || icon === "web" ? "text-accent" : "trace-tool-ink"} />
    </span>
  );
}

export function StepIcon() {
  return (
    <span className={cn(BOX, "trace-step-box")} aria-hidden>
      <Sparkles size={13} className="trace-step-ink" />
    </span>
  );
}

export function TurnAvatar({ bot, name }: { bot: Bot | undefined; name: string }) {
  if (bot) {
    return (
      <span className="flex size-6 shrink-0 items-center justify-center">
        <BotAvatar bot={bot} size={24} state="idle" animated={false} />
      </span>
    );
  }
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-raised text-[11px] font-semibold text-ink-secondary" aria-hidden>
      {(name || "?").slice(0, 1).toUpperCase()}
    </span>
  );
}
