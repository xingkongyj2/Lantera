import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { AppWindow, Bell, ChevronRight, ExternalLink, FileText, MessageSquareText, ShieldCheck, Slack, Tag, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { simpleApprovalName } from "@/lib/approval-mode-options";
import { t } from "@/lib/i18n";
import { mcpServersForBot, useMcpServers } from "@/lib/mcp-servers";
import { requestNotificationPermission } from "@/lib/notify";
import { firstSentence } from "@/lib/soul";
import { currentTaskBot, type Bot } from "@/state/store";
import type { ApprovalMode } from "../../../shared/approval-mode";
import { BOT_PROFILE_LIMITS } from "../../../shared/bot-profile";
import { REPLY_STYLES, type ReplyStyle } from "../../../shared/reply-style";
import { ApprovalChip } from "../ComposerPlusMenu";
import { DefaultBotHideRow } from "../DefaultBotControls";
import { SoulField } from "../SoulField";
import { BotApiCard } from "../bot-settings/BotApiCard";
import { REPLY_STYLE_LABELS } from "../bot-settings/ReplyStyleField";
import { useSlackManagementUrl } from "../bot-settings/useSlackManagement";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { useThreadApproval } from "../thread-approval";
import { AdvancedSettingsRow } from "./AdvancedSettingsRow";
import { BackupAis } from "./BackupAis";
import { HeavyBotRow } from "./HeavyBotRow";
import { SoulChanges } from "./SoulChanges";
import type { SimplePageId } from "./page-registry";
import { Card, ColRow, NavRow, RowIcon, rowCls, RowText, Segmented, SwitchRow, TrashButton, type SegmentOption } from "./rows";
import { useStoreActions, useStoreDispatch } from "@/state/store-select";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function SettingsPage({ bot, derived, onOpen, editingInstructions = false, onEditInstructions }: {
  bot: Bot;
  derived: Derived;
  onOpen?: (page: SimplePageId) => void;
  editingInstructions?: boolean;
  onEditInstructions?: (open: boolean) => void;
}) {
  const dispatch = useStoreDispatch(), { flushBotPatches } = useStoreActions();
  const { servers: allServers } = useMcpServers();
  const approval = useThreadApproval(currentTaskBot(bot));
  const slackUrl = useSlackManagementUrl(bot.id);
  const [jobDraft, setJobDraft] = useState<string | null>(null);
  const editSoulRef = useRef<HTMLButtonElement>(null);
  const soulDialogRef = useRef<HTMLDivElement>(null);
  const refocusSoul = useRef(false);
  const { patch, approvalMode, engine } = derived;
  const name = bot.name;
  const commitJob = () => {
    if (jobDraft !== null && jobDraft.trim() !== bot.title.trim()) patch({ title: jobDraft.trim() });
    setJobDraft(null);
  };

  // Antigravity's old Auto still executes as Ask: show that without changing the saved mode or granting Full.
  const displayedMode: ApprovalMode = engine?.driverKind === "antigravityAgent" && approvalMode === "auto" ? "ask" : approvalMode;
  const actsLabel = (mode: ApprovalMode) => simpleApprovalName(mode, engine?.driverKind);
  const actsOptions: SegmentOption<ApprovalMode>[] = [
    { value: "ask", label: actsLabel("ask"), tooltip: t("botSettings.simple.askHint") },
    { value: "full", label: actsLabel("full"), tooltip: t("botSettings.simple.fullHint") },
    ...(displayedMode === "ask" || displayedMode === "full"
      ? []
      : [{ value: displayedMode, label: actsLabel(displayedMode), disabled: true, tooltip: displayedMode === "custom" ? t("botPanel.acts.customHint") : undefined }]),
  ];
  const chooseActs = (mode: ApprovalMode) => {
    if (mode === approvalMode || (mode !== "ask" && mode !== "full")) return;
    dispatch({ type: "updateBot", botId: bot.id, patch: { approvalMode: mode, applyToAllThreads: true } });
  };

  const replyOptions: SegmentOption<ReplyStyle>[] = REPLY_STYLES.map((style) => ({
    value: style,
    label: t(REPLY_STYLE_LABELS[style][0]),
    tooltip: t(REPLY_STYLE_LABELS[style][1]),
  }));
  const toggleNotifications = () => {
    const enabled = !bot.notifications;
    if (enabled) void requestNotificationPermission();
    patch({ notifications: enabled });
  };
  const alwaysAllow = bot.alwaysAllow ?? [];

  const soulOpen = editingInstructions;
  const enabledApps = allServers ? mcpServersForBot(allServers, bot.mcpServers, bot.id).map((server) => server.name) : [];
  const closeInstructions = () => {
    refocusSoul.current = true;
    void flushBotPatches(bot.id);
    onEditInstructions?.(false);
  };

  useEffect(() => {
    if (soulOpen || !refocusSoul.current) return;
    refocusSoul.current = false;
    editSoulRef.current?.focus();
  }, [soulOpen]);

  const onSoulDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeInstructions();
      return;
    }
    if (event.key === "Tab") {
      const dialog = soulDialogRef.current;
      if (!dialog) return;
      const controls = [
        ...dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const soulSummary = firstSentence(bot.soul ?? "");
  const soulModal = soulOpen ? (
    <div
      data-panel-scrim="soul"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/28 p-5 backdrop-blur-[4px] sm:p-8"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeInstructions();
      }}
    >
      <div
        ref={soulDialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bot-soul-dialog-title"
        data-panel-dialog="soul"
        data-panel-row="soul"
        onKeyDown={onSoulDialogKeyDown}
        className="flex h-[min(68vh,540px)] w-full max-w-[660px] flex-col overflow-hidden rounded-[20px] bg-composer shadow-[0_24px_64px_-16px_rgb(0_0_0/0.22),0_2px_8px_rgb(0_0_0/0.06)]"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 px-6 pt-5 pb-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h2 id="bot-soul-dialog-title" className="shrink-0 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              {t("botSettings.simple.instructions")}
            </h2>
            <span dir="auto" className="truncate text-[13px] text-ink-tertiary">
              {name}
            </span>
          </div>
          <button
            type="button"
            data-panel-close="soul"
            onClick={closeInstructions}
            aria-label={t("botSettings.simple.close")}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={16} className="pointer-events-none" />
          </button>
        </div>

        <SoulField
          bot={bot}
          onPatch={patch}
          simple={{
            label: t("botSettings.simple.instructions"),
            placeholder: t("botSettings.simple.instructionsPlaceholder", { name }),
            variant: "modal",
            onDone: closeInstructions,
          }}
        />
        <div className="shrink-0 px-6 empty:hidden">
          <SoulChanges bot={bot} />
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 px-6 pt-2 pb-5">
          <button
            type="button"
            data-panel-done="soul"
            onClick={closeInstructions}
            className="inline-flex h-8 items-center justify-center rounded-full bg-ink px-4 text-[13px] font-medium text-app transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t("botSettings.simple.done")}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div data-panel-settings className="flex flex-col gap-2.5">
      <Card anchor="instructions">
        <button
          ref={editSoulRef}
          type="button"
          data-panel-edit="soul"
          aria-label={`${t("botSettings.simple.edit")}: ${t("botSettings.simple.instructions")}`}
          onClick={() => onEditInstructions?.(true)}
          className={cn(rowCls, "w-full text-left transition-colors hover:bg-ink/[0.03]")}
        >
          <RowIcon icon={FileText} />
          <RowText
            title={t("botSettings.simple.instructions")}
            hint={<span className="line-clamp-1 text-[12.5px] text-ink-tertiary">{soulSummary || t("botPanel.instructionsHint", { name })}</span>}
          />
          {bot.soulDrift && <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden="true" />}
          <ChevronRight size={15} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
        </button>
      </Card>

      <HeavyBotRow bot={bot} />

      <Card anchor="approval">
        <ColRow data-panel-row="approval">
          <div className="flex items-center gap-2.5">
            <RowIcon icon={ShieldCheck} />
            <RowText title={t("botSettings.simple.beforeActs", { name })} hint={bot.busy ? t("approvalMode.whileWorking") : undefined} />
          </div>
          <Segmented
            attr="data-approval-choice"
            label={t("botSettings.simple.beforeActs", { name })}
            value={displayedMode}
            onChange={chooseActs}
            options={actsOptions}
          />
          {approval.choice && (
            <div data-panel-row="thread-approval" className="mt-0.5 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-ink/[0.05] pt-2.5">
              <span className="text-[13px] text-ink-secondary">{t("botPanel.thisConversation")}</span>
              <span className="flex">
                <ApprovalChip choice={approval.choice} />
              </span>
            </div>
          )}
          {alwaysAllow.length > 0 && (
            <div data-panel-row="always-allow" className="mt-0.5 flex min-w-0 flex-col gap-1 border-t border-ink/[0.05] pt-2.5">
              <span className="text-[12.5px] font-medium text-ink-secondary">{t("botAccess.always.title")}</span>
              {alwaysAllow.map((entry) => (
                <div key={entry} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">{entry}</span>
                  <TrashButton
                    data-panel-action={`always-allow:${entry}`}
                    label={t("botAccess.always.remove", { entry })}
                    onClick={() => patch({ alwaysAllow: alwaysAllow.filter((key) => key !== entry) })}
                  />
                </div>
              ))}
            </div>
          )}
        </ColRow>
      </Card>

      <BackupAis bot={bot} onChange={(fallback) => patch({ fallback })} />

      <Card anchor="replies">
        <ColRow data-panel-row="reply-style">
          <div className="flex items-center gap-2.5">
            <RowIcon icon={MessageSquareText} />
            <RowText title={t("botSettings.replyStyle.title")} />
          </div>
          <Segmented
            attr="data-reply-style"
            label={t("botSettings.replyStyle.title")}
            value={bot.replyStyle ?? "default"}
            onChange={(style) => patch({ replyStyle: style })}
            options={replyOptions}
          />
        </ColRow>
        <SwitchRow
          data-panel-row="notifications"
          icon={Bell}
          title={t("voice.notifications.title")}
          color={bot.color}
          checked={bot.notifications}
          onChange={toggleNotifications}
        />
      </Card>

      <Card anchor="uses">
        <NavRow
          data-panel-page="apps"
          icon={AppWindow}
          title={t("connectors.tab.mcp")}
          value={enabledApps.length > 0 ? enabledApps.join(", ") : t("botPanel.appsNoneYet")}
          onClick={() => onOpen?.("apps")}
        />
        <label data-panel-row="job" className={cn(rowCls, "cursor-text")}>
          <RowIcon icon={Tag} />
          <span className="shrink-0 text-[14px] font-medium text-ink">{t("botSettings.simple.job")}</span>
          <input
            data-panel-job
            value={jobDraft ?? bot.title}
            placeholder={t("botSettings.simple.jobPlaceholder")}
            aria-label={t("botSettings.simple.job")}
            maxLength={BOT_PROFILE_LIMITS.title}
            onChange={(event) => setJobDraft(event.target.value)}
            onBlur={commitJob}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === "Escape" && jobDraft !== null) {
                event.preventDefault();
                event.stopPropagation();
                setJobDraft(null);
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-right text-[13px] text-ink-secondary outline-none placeholder:text-ink-tertiary focus:text-ink"
          />
        </label>
        {slackUrl && (
          <a data-panel-row="slack" href={slackUrl} target="_blank" rel="noopener noreferrer" className={cn(rowCls, "hover:bg-ink/[0.03]")}>
            <RowIcon icon={Slack} />
            <RowText title={t("botPanel.page.slack")} hint={t("botSlack.manage")} />
            <ExternalLink size={14} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
          </a>
        )}
      </Card>

      <AdvancedSettingsRow />

      <BotApiCard bot={bot} webhooksLink panel />

      <DefaultBotHideRow bot={bot} />
      {approval.dialogs}
      {soulModal && (typeof document !== "undefined" ? createPortal(soulModal, document.body) : soulModal)}
    </div>
  );
}
