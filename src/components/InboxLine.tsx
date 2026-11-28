import { useStore, openThread, type Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { useShowThreads } from "@/lib/thread-preferences";
import { BotAvatar } from "./Avatar";

/** The face of who an inbox line is from: a bot's avatar or initials. */
export function InboxSender({ from, size = 16 }: { from: NonNullable<Message["inbox"]>["from"]; size?: number }) {
  const { state } = useStore();
  if (from.email) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className="flex shrink-0 items-center justify-center rounded-full bg-ink/[0.08] text-[10px] font-medium text-ink-secondary"
      >
        {(from.name.trim()[0] ?? "?").toUpperCase()}
      </span>
    );
  }
  const bot = state.bots.find((one) => one.id === from.botId);
  return <BotAvatar bot={bot ?? { name: from.name, color: "blue" }} state="happy" size={size} motion="none" motionKey={0} animated={false} />;
}

/** Where an inbox line came from, as a link that opens it there. */
export function useInboxOrigin(message: Pick<Message, "inbox">): { label: string; hint: string; open(): void } | undefined {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const origin = message.inbox?.origin;
  if (!origin) return undefined;
  return {
    label: t("inbox.in", { title: origin.title }),
    hint: t("inbox.openOrigin", { title: origin.title }),
    open: () => openThread(dispatch, { botId: origin.botId, threadId: origin.threadId }, state, showThreads),
  };
}
