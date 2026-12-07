import { cn } from "@/lib/cn";
import { tuanziBodyId, tuanziVariantFromBodyId, type TuanziBodyId, type TuanziVariantKey } from "../../../shared/tuanzi-bodies";
import { MASCOT_KEYS, mascotStyle } from "./mascots";
import { TuanziMascot } from "./TuanziMascot";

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
        aria-label={meta.name}
        title={meta.name}
        data-tuanzi-option={key}
        onClick={() => onSelect(id)}
        className={cn(
          "flex items-center justify-center rounded-xl transition-[transform,background-color,box-shadow] duration-150 hover:scale-105 disabled:opacity-50",
          compact ? "h-10" : "h-12",
          selected
            ? "bg-composer shadow-(--shadow-float) ring-[1.5px] ring-inset ring-ink"
            : "hover:bg-ink/[0.05]",
        )}
      >
        <TuanziMascot variant={key} size={iconSize} animated={false} trackPointer={false} />
      </button>
    );
  };

  return (
    <div
      data-tuanzi-picker=""
      className={cn("grid gap-1 overflow-y-auto pr-1", cols, compact ? "max-h-[240px]" : "max-h-[340px]")}
    >
      {MASCOT_KEYS.map(renderTile)}
    </div>
  );
}
