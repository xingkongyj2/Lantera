import { useMemo, useState, type JSX } from "react";
import { Bug, ChartPie, Copy, Cpu, Download, ListChecks, MessagesSquare, MoreHorizontal, RotateCcw, Search, Share, SquarePen, Star, UserRound } from "lucide-react";
import { currentTaskBot, openBotThread, visibleMessages, type Bot } from "@/state/store";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useShowThreads } from "@/lib/thread-preferences";
import { requestChatFind, useChatFindOpen } from "@/lib/chat-find";
import { usageSummary } from "@/lib/chat-usage-summary";
import {
  copyTranscriptToClipboard,
  downloadMarkdownTranscript,
  slugifyTranscriptFilename,
} from "@/lib/export-transcript";
import { conversationTranscript } from "@/lib/conversation-transcript";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { localizedTaskTitle } from "@/lib/task-title";
import { useContextAction } from "./ContextWarning";
import { ELEVATED_CONTROL, ELEVATED_HOVER, ELEVATED_OPEN } from "./elevated";
import { ShortcutHint } from "./ShortcutHint";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import { MainThreadMark } from "./SidebarRowMarkers";
import { SidePanelIcon } from "./SidePanelIcon";
import { isArchived, mainThreadFirst, orderedThreadList, threadRowActions } from "./SidebarThreadRow";
import { openBotSettings } from "./bot-panel/panel-link";
import { UsageBars } from "./EngineUsage";
import { PUBLISH_ITEM, usePublishItem } from "./publish-template";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

export function useChatMoreItems(profile: Bot, phoneHeader = false): { items: SidebarMenuItem[]; on: boolean } {
  const bot = useMemo(() => currentTaskBot(profile), [profile]);
  const messages = useMemo(() => visibleMessages(bot) ?? [], [bot]);
  const state = useStoreSelector((s) => ({ activityOpen: s.activityOpen, computerOpen: s.computerOpen, inspectorOpen: s.inspectorOpen, instances: s.instances }), sameFields), dispatch = useStoreDispatch();
  const advanced = useAdvancedMode();
  const showThreads = useShowThreads();
  const findOpen = useChatFindOpen(bot.threadId);
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const usage = usageSummary(bot, state.instances);
  const hasMessages = messages.length > 0;
  const contextAction = useContextAction();
  const atFreshStart = messages.at(-1)?.compaction?.fresh === true;
  const transcript = () => conversationTranscript({ threadId: bot.threadId, hasMore: bot.hasMore, activeLeafId: bot.activeLeafId, title: bot.name, messages, botName: bot.name, isGroup: false });
  const threads = showThreads ? [] : mainThreadFirst(orderedThreadList((profile.tasks ?? []).filter((task) => !task.routineRunId)), profile.mainThreadId);
  const openTask = profile.tasks?.find((task) => task.threadId === bot.threadId);
  const canSetMain = !remoteClient && openTask !== undefined && !openTask.routineRunId && !openTask.private && !openTask.openedBy && !isArchived(openTask);
  const isMain = bot.threadId === profile.mainThreadId;
  const publish = usePublishItem(profile);
  const shareItems: SidebarMenuItem[] = publish ? [{ ...publish, separatorBefore: true }] : [];
  const selection = profile.modelSelection;
  const modelName = phoneHeader && selection
    ? state.instances.find((candidate) => candidate.instanceId === selection.instanceId)?.models.options.find((option) => option.id === selection.model)?.label ?? selection.model
    : "";
  const phoneItems: SidebarMenuItem[] = phoneHeader ? [
    {
      key: "profile",
      label: t("chat.openProfile"),
      icon: <UserRound size={16} />,
      onSelect: () => dispatch({ type: "toggleSettings", open: true }),
    },
  ] : [];
  const phoneScreen: SidebarMenuItem[] = phoneHeader ? [
    ...(remoteClient ? [] : [{
      key: "model",
      label: t("model.simple.model"),
      icon: <Cpu size={16} />,
      value: modelName,
      trailing: <UsageBars engine={selection?.instanceId} hover={false} />,
      onSelect: () => openBotSettings(dispatch, "model"),
    } satisfies SidebarMenuItem]),
    {
      key: "computer",
      label: t("chat.computer"),
      icon: <SidePanelIcon size={16} open={state.computerOpen} />,
      active: state.computerOpen,
      onSelect: () => dispatch({ type: "toggleComputer" }),
    },
  ] : [];
  const items: SidebarMenuItem[] = [
    ...phoneItems,
    {
      key: "find",
      label: t("chat.find"),
      icon: <Search size={16} />,
      active: findOpen,
      trailing: <ShortcutHint id="find-conversation" />,
      onSelect: () => requestChatFind(bot.threadId),
    },
    ...phoneScreen,
    ...(showThreads ? [] : [{
      key: "new-thread",
      heading: t("task.list"),
      separatorBefore: true,
      label: t("task.newShort"),
      icon: <SquarePen size={16} />,
      trailing: <ShortcutHint id="new-thread" />,
      onSelect: () => dispatch({ type: "newTask", botId: profile.id }),
    } satisfies SidebarMenuItem]),
    ...(threads.length < 2 ? [] : [{
      key: "threads",
      label: t("task.switch"),
      icon: <MessagesSquare size={16} />,
      value: String(threads.length),
      submenu: threads.map((task) => ({
        key: `thread:${task.threadId}`,
        label: localizedTaskTitle(task.title || t("task.newShort")),
        active: task.threadId === bot.threadId,
        trailing: task.threadId === profile.mainThreadId ? <MainThreadMark /> : undefined,
        onSelect: () => openBotThread(dispatch, profile, task.threadId, showThreads),
      })),
      onSelect: () => {},
    } satisfies SidebarMenuItem]),
    {
      key: "start-fresh",
      label: t("chat.startFresh"),
      icon: <RotateCcw size={16} />,
      disabled: bot.busy || contextAction.pending || !hasMessages || atFreshStart,
      title: t(bot.busy ? "contextWarning.busy" : "chat.startFresh.hint"),
      onSelect: () => contextAction.run(`/api/bots/${profile.id}/start-fresh`, { threadId: bot.threadId }),
    },
    ...(canSetMain ? [{
      key: "set-main",
      label: t("sidebar.bot.simple.setMainThread"),
      icon: <Star size={16} />,
      disabled: isMain,
      title: isMain ? t("sidebar.bot.simple.isMainThread") : undefined,
      onSelect: () => threadRowActions(profile.id, dispatch).onSetMain({ threadId: bot.threadId }),
    } satisfies SidebarMenuItem] : []),
    ...shareItems,
    {
      key: "copy",
      heading: t("chat.export.heading"),
      separatorBefore: true,
      label: t("chat.export.copy"),
      icon: <Copy size={16} />,
      disabled: !hasMessages,
      keepOpen: true,
      trailing: copyStatus && <span role="status" className="text-[11px] text-ink-secondary">{t(copyStatus === "copied" ? "chat.export.copied" : "chat.export.copyFailed")}</span>,
      onSelect: () => { void copyTranscriptToClipboard(transcript()).then((ok) => setCopyStatus(ok ? "copied" : "failed")); },
    },
    {
      key: "download",
      label: t("chat.export.download"),
      icon: <Download size={16} />,
      disabled: !hasMessages,
      onSelect: () => {
        const content = transcript();
        const save = (markdown: string) => downloadMarkdownTranscript(slugifyTranscriptFilename(bot.name), markdown);
        if (typeof content === "string") save(content);
        else void content.then(save).catch((cause) => dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }));
      },
    },
    ...(usage ? [{
      key: "usage",
      label: t("chat.usage.menu"),
      icon: <ChartPie size={16} />,
      separatorBefore: true,
      trailing: <span title={usage.detail} data-testid="usage-chip" className="tabular-nums text-[12px] text-ink-secondary">{usage.short}</span>,
      onSelect: () => advanced ? openBotSettings(dispatch, "usage") : dispatch({ type: "toggleAppSettings", open: true, section: "usage" }),
    } satisfies SidebarMenuItem] : []),
    ...(remoteClient ? [] : [{
      key: "activity",
      label: t("activity.panel.title"),
      icon: <ListChecks size={16} />,
      active: state.activityOpen,
      separatorBefore: !usage,
      onSelect: () => dispatch({ type: "toggleActivity" }),
    } satisfies SidebarMenuItem, {
      key: "inspector",
      label: t("chat.inspector"),
      icon: <Bug size={16} />,
      active: state.inspectorOpen,
      separatorBefore: advanced,
      onSelect: () => dispatch({ type: "toggleInspector" }),
    } satisfies SidebarMenuItem]),
  ];
  return { items, on: findOpen || state.inspectorOpen || state.activityOpen };
}

function RoundChatMoreMenu({ bot, phoneHeader }: { bot: Bot; phoneHeader: boolean }) {
  const { items, on } = useChatMoreItems(bot, phoneHeader);
  return (
    <SidebarPopoverMenu
      items={items}
      ariaLabel={t("chat.more")}
      triggerClassName="rounded-full"
      triggerTitle={t("chat.more")}
      renderTrigger={({ open }) => (
        <span
          data-testid="chat-more"
          className={cn(
            "flex size-9 items-center justify-center rounded-full",
            ELEVATED_CONTROL,
            ELEVATED_HOVER,
            open && ELEVATED_OPEN,
            "max-md:size-9 max-md:border max-md:border-hairline max-md:bg-card",
            open || on ? "text-accent" : "text-ink",
          )}
        >
          <MoreHorizontal size={16} />
        </span>
      )}
    />
  );
}

export function ChatMoreMenu({ bot, phoneHeader = false }: { bot: Bot; phoneHeader?: boolean }): JSX.Element {
  return <RoundChatMoreMenu key={bot.threadId} bot={bot} phoneHeader={phoneHeader} />;
}

export const EXPORT_ITEMS = ["copy", "download"];

export function ChatShareMenu({ bot, className }: { bot: Bot; className: string }): JSX.Element {
  return <ShareMenu key={bot.threadId} bot={bot} className={className} />;
}

const exportItems = (items: SidebarMenuItem[]): SidebarMenuItem[] => [
  ...items.filter((item) => item.key === PUBLISH_ITEM).map((item) => ({ ...item, separatorBefore: false })),
  ...items.filter((item) => EXPORT_ITEMS.includes(item.key)).map((item, index) => ({
    ...item, heading: undefined, separatorBefore: index === 0, label: t(item.key === "copy" ? "chat.export.copyConversation" : "chat.export.downloadConversation"),
  })),
];

function ShareMenu({ bot, className }: { bot: Bot; className: string }) {
  const { items } = useChatMoreItems(bot);
  return (
    <SidebarPopoverMenu
      items={exportItems(items)}
      ariaLabel={t("chat.export.heading")}
      triggerClassName="rounded-full"
      triggerTitle={t("chat.export.heading")}
      renderTrigger={({ open }) => (
        <span data-panel-share className={cn(className, open && ELEVATED_OPEN)}>
          <Share size={16} aria-hidden="true" />
        </span>
      )}
    />
  );
}

export function ChatHeaderMenu({ bot, compact = false }: { bot: Bot; compact?: boolean }): JSX.Element {
  const { items, on } = useChatMoreItems(bot);
  return (
    <SidebarPopoverMenu
      items={items}
      ariaLabel={t("chat.more")}
      openOnHover={!compact}
      align={compact ? "end" : "start"}
      placement="below"
      renderTrigger={({ open }) => (
        <span
          data-testid="chat-more"
          className={cn(
            "flex items-center justify-center rounded-full transition-colors hover:bg-ink/[0.06]",
            compact ? "size-7" : "size-9",
            open || on ? "text-accent" : "text-ink-secondary hover:text-ink",
          )}
          title={t("chat.more")}
        >
          <MoreHorizontal size={compact ? 15 : 16} />
        </span>
      )}
    />
  );
}
