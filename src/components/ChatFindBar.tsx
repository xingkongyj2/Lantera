import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

import { landOnSearchHit } from "@/lib/focus-message";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import type { SearchHit } from "@/lib/search-hit";
import { useShowThreads } from "@/lib/thread-preferences";
import { api, useStore } from "@/state/store";

export function ChatFindBar({ threadId, onClose, inForkPanel = false }: { threadId: string; onClose: () => void; inForkPanel?: boolean }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const inputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    const request = ++requestRef.current;
    if (!trimmed) {
      setHits([]);
      setIndex(0);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(() => {
      void api(`/api/search?q=${encodeURIComponent(trimmed)}&limit=100&threadId=${encodeURIComponent(threadId)}`)
        .then((body) => {
          if (request !== requestRef.current) return;
          setHits(Array.isArray(body?.hits) ? body.hits : []);
          setIndex(0);
        })
        .catch((error) => {
          if (request !== requestRef.current) return;
          setHits([]);
          dispatch({ type: "error", message: error instanceof Error ? error.message : t("chat.find.failed") });
        })
        .finally(() => {
          if (request === requestRef.current) setLoading(false);
        });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [dispatch, query, threadId]);

  const land = (next: number) => {
    const hit = hits[next];
    if (!hit) return;
    setIndex(next);
    const panel = state.forkPanel;
    const landing = inForkPanel
      ? (async () => {
        if (panel?.threadId !== hit.threadId) throw new Error(t("chat.find.unavailable"));
        if (panel.kind === "bot" && !hit.onActivePath) {
          const branch = await api(`/api/bots/${panel.ownerId}/active-branch`, {
            method: "POST",
            body: JSON.stringify({ messageId: hit.messageId, threadId: hit.threadId }),
          });
          if (branch?.activeLeafId) dispatch({ type: "forkPanelActive", threadId: hit.threadId, activeLeafId: branch.activeLeafId });
        }
        dispatch({ type: "focusMessage", threadId: hit.threadId, messageId: hit.messageId,
          matchText: hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength) });
      })()
      : landOnSearchHit(hit, state, dispatch, showThreads);
    void landing.catch((error) =>
      dispatch({ type: "error", message: error instanceof Error ? error.message : t("chat.find.unavailable") }),
    );
  };
  const move = (delta: number) => {
    if (!hits.length) return;
    land((index + delta + hits.length) % hits.length);
  };

  useEffect(() => {
    if (hits[0]) land(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hits]);

  const statusText = loading
    ? t("chat.find.searching")
    : query.trim()
      ? hits.length
        ? t("chat.find.position", { index: index + 1, count: hits.length })
        : t("chat.find.noResults")
      : "";

  return (
    <div className="flex w-full justify-center px-4 pb-1.5 pt-2.5">
      <div
        data-chat-find-bar=""
        className="chat-find-pill flex h-10 w-full max-w-[420px] items-center gap-1.5 rounded-full bg-composer pl-3.5 pr-1.5"
      >
        <Search size={15} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
        <input
          ref={inputRef}
          dir="auto"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
            if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            } else if (event.key === "Enter") {
              event.preventDefault();
              move(event.shiftKey ? -1 : 1);
            }
          }}
          placeholder={t("chat.find.placeholder")}
          aria-label={t("chat.find.placeholder")}
          className="min-w-0 flex-1 bg-transparent px-1 text-[13.5px] leading-5 text-ink outline-none placeholder:text-ink-tertiary"
        />
        {statusText && (
          <span className="shrink-0 px-1 text-[12px] tabular-nums text-ink-tertiary">
            {statusText}
          </span>
        )}
        <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-ink/[0.08]" />
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => move(-1)}
            disabled={!hits.length}
            aria-label={t("chat.find.previous")}
            className="flex size-7 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            disabled={!hits.length}
            aria-label={t("chat.find.next")}
            className="flex size-7 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronDown size={15} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("chat.find.close")}
            className="flex size-7 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
