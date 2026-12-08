import { useRef, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { executeWorkspaceReset } from "@/lib/data-reset-client";
import { t } from "@/lib/i18n";

export function DataResetSettings() {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (clearing) return;
    setClearing(true);
    setError(null);
    try {
      await executeWorkspaceReset({
        timeoutErrorMessage: t("settings.data.clearRestartTimeout"),
      });
    } catch (cause) {
      const detail = cause instanceof Error && cause.message.trim() ? cause.message : t("settings.data.clearFailed");
      setError(detail);
      setClearing(false);
      setConfirmOpen(false);
    }
  };

  return (
    <>
      <SettingsGroup label={t("settings.data.clearGroup")} block="clear-data">
        <SettingsRows>
          <SettingRow
            danger
            leading={<span className="flex size-8 items-center justify-center rounded-lg bg-danger/10 text-danger"><Trash2 aria-hidden="true" size={16} /></span>}
            title={t("settings.data.clearTitle")}
            subtitle={<span className="text-danger">{t("settings.data.clearDescription")}</span>}
            message={error ? <span role="alert" className="block break-words text-danger">{error}</span> : undefined}
          >
            <button
              ref={triggerRef}
              type="button"
              data-data-reset=""
              disabled={clearing}
              onClick={() => {
                setError(null);
                setConfirmOpen(true);
              }}
              className="ui-button ui-button-primary shrink-0 gap-1.5 !bg-danger !text-white hover:brightness-110"
            >
              {clearing ? <Loader2 aria-hidden="true" size={14} className="animate-spin" /> : <Trash2 aria-hidden="true" size={14} />}
              {clearing ? t("settings.data.clearing") : t("settings.data.clearButton")}
            </button>
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>
      <ConfirmDialog
        open={confirmOpen}
        layer="z-[60]"
        title={t("settings.data.clearConfirmTitle")}
        body={t("settings.data.clearConfirmBody")}
        confirmLabel={clearing ? t("settings.data.clearing") : t("settings.data.clearConfirmAction")}
        cancelLabel={t("common.cancel")}
        tone="danger"
        pending={clearing}
        returnFocusRef={triggerRef}
        onCancel={() => {
          if (!clearing) setConfirmOpen(false);
        }}
        onConfirm={() => void handleConfirm()}
      />
    </>
  );
}
