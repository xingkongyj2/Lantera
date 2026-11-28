import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { tuanziBodyId, tuanziVariantFromBodyId, type TuanziBodyId, type TuanziVariantKey } from "../../../shared/tuanzi-bodies";
import { EXTRA_SERIES, LEGACY_MASCOT_KEYS, mascotStyle, PARTY_MASCOTS, SPROUT_MASCOTS } from "./mascots";
import { TuanziMascot } from "./TuanziMascot";

const PRIMARY_ROWS: ReadonlyArray<{ id: string; label: string; keys: TuanziVariantKey[] }> = [
  { id: "sprout", label: "经典黑 · 绿豆芽", keys: Object.keys(SPROUT_MASCOTS) as TuanziVariantKey[] },
  { id: "party", label: "经典黑 · 蓝波点尖帽", keys: Object.keys(PARTY_MASCOTS) as TuanziVariantKey[] },
];

export function TuanziPicker({
  selectedBody,
  disabled = false,
  compact = false,
  onSelect,
}: {
  selectedBody?: string | null;
  disabled?: boolean;
  compact?: boolean;
  onSelect: (bodyId: TuanziBodyId) => void;
}) {
  const activeKey = tuanziVariantFromBodyId(selectedBody);
  const isExtraSelected = Boolean(
    activeKey &&
      !Object.hasOwn(SPROUT_MASCOTS, activeKey) &&
      !Object.hasOwn(PARTY_MASCOTS, activeKey),
  );
  const [expanded, setExpanded] = useState(isExtraSelected);
  const iconSize = compact ? 32 : 38;
  const cols = compact ? "grid-cols-6" : "grid-cols-5";

  const renderTile = (key: TuanziVariantKey) => {
    const id = tuanziBodyId(key);
    const meta = mascotStyle(key);
    const selected = activeKey === key;
    return (
      <button
        key={id}
        type="button"
        disabled={disabled}
        aria-pressed={selected}
        aria-label={`选择小团子形象：${meta.name}`}
        title={meta.name}
        data-tuanzi-option={key}
        onClick={() => onSelect(id)}
        className={cn(
          "flex items-center justify-center rounded-xl transition-transform hover:scale-105 disabled:opacity-50",
          compact ? "h-10" : "h-12",
          selected ? "bg-ink/[0.1] ring-[1.5px] ring-inset ring-ink/35" : "hover:bg-ink/[0.05]",
        )}
      >
        <TuanziMascot variant={key} size={iconSize} animated={false} trackPointer={false} />
      </button>
    );
  };

  return (
    <div className="space-y-2.5" data-tuanzi-picker="">
      {PRIMARY_ROWS.map((row) => (
        <div key={row.id}>
          <div className="mb-1 px-0.5 text-[11px] font-medium text-ink-tertiary">{row.label}</div>
          <div className={cn("grid gap-1", cols)}>{row.keys.map(renderTile)}</div>
        </div>
      ))}

      <button
        type="button"
        data-tuanzi-expand=""
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
        className="mx-auto flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] text-ink-secondary hover:bg-ink/[0.05] hover:text-ink"
      >
        <span>{expanded ? "收起潮玩色系" : "展开全部小团子家族（+88 款）"}</span>
        <ChevronDown size={13} aria-hidden="true" className={cn("transition-transform", expanded && "rotate-180")} />
      </button>

      {expanded && (
        <div className="max-h-[260px] space-y-3 overflow-y-auto pr-1" data-tuanzi-extra="">
          {EXTRA_SERIES.map((series) => (
            <div key={series.id}>
              <div className="mb-1 px-0.5 text-[11px] font-medium text-ink-tertiary">{series.label}</div>
              <div className={cn("grid gap-1", cols)}>
                {(Object.keys(series.items) as TuanziVariantKey[]).map(renderTile)}
              </div>
            </div>
          ))}
          <div>
            <div className="mb-1 px-0.5 text-[11px] font-medium text-ink-tertiary">经典彩蛋角色</div>
            <div className={cn("grid gap-1", cols)}>{LEGACY_MASCOT_KEYS.map(renderTile)}</div>
          </div>
        </div>
      )}
    </div>
  );
}
