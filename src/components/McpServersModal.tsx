import { useEffect } from "react";
import { X } from "lucide-react";

import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { Layer } from "./Layer";
import { McpServersPanel } from "./McpServersPanel";

export function McpServersModal() {
  const { dispatch } = useStore();
  const close = () => dispatch({ type: "toggleMcpServers", open: false });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch]);

  return (
    <Layer modal>
      <div
        className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mcp-servers-title"
          data-mcp-modal
          className="ui-modal flex max-h-[86vh] w-full max-w-[820px] flex-col overflow-hidden text-ink"
        >
          <div className="flex items-center justify-between px-6 pt-4 sm:px-8">
            <span className="text-[12px] font-medium text-ink-tertiary">{t("mcp.title")}</span>
            <button
              type="button"
              onClick={close}
              aria-label={t("common.close")}
              className="ui-icon-button"
            >
              <X size={16} />
            </button>
          </div>
          <McpServersPanel />
        </div>
      </div>
    </Layer>
  );
}
