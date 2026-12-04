import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/cn";

export function ComposerMenuRow({
  icon,
  name,
  description,
  kind,
  selected = false,
  className,
  type = "button",
  ...rest
}: {
  icon: ReactNode;
  name: string;
  description?: string;
  kind: string;
  selected?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      {...rest}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors duration-[120ms] motion-reduce:transition-none",
        selected ? "bg-ink/[0.06]" : "hover:bg-ink/[0.04]",
        className,
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-[18px] text-ink">{name}</span>
        {description ? (
          <span dir="auto" className="block truncate text-[12px] leading-4 text-ink-tertiary">
            {description}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-end text-[12px] leading-4 text-ink-tertiary">{kind}</span>
    </button>
  );
}
