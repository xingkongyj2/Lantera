import type { CloudBackend } from "../../shared/wire";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function CloudBackendPicker({
  value,
  compact = false,
  onChange,
}: {
  value: CloudBackend;
  compact?: boolean;
  onChange: (backend: CloudBackend) => void;
}) {
  return (
    <div className="computer-surface-card mt-3 rounded-xl p-3.5">
      <div className="text-[12.5px] font-medium text-ink">{compact ? t("botAccess.cloud.provider") : t("botAccess.cloud.backend")}</div>
      <div className="mt-0.5 text-[12px] leading-5 text-ink-secondary">
        {compact
          ? value === "vps" ? t("botAccess.cloud.vpsDescription") : t("botAccess.cloud.hostedDescription")
          : value === "vps"
          ? t("botAccess.cloud.vpsAutoDescription")
          : t("botAccess.cloud.hostedBackendDescription")}
      </div>
      <div className="computer-tab-track mt-2.5 flex gap-0.5 rounded-lg p-[3px]">
        {(["box", "vps"] as const).map((backend) => (
          <button
            key={backend}
            type="button"
            onClick={() => onChange(backend)}
            className={cn(
              "computer-tab-item flex-1 rounded-md py-1.5 text-[12px] transition-all duration-150 motion-reduce:transition-none",
              value === backend ? "computer-tab-active font-medium text-ink" : "text-ink-secondary hover:text-ink",
            )}
          >
            {backend === "vps" ? t("botAccess.cloud.selfHostedVps") : t("botAccess.cloud.boat")}
          </button>
        ))}
      </div>
    </div>
  );
}
