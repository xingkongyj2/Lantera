import { createElement, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export const inputCls =
  "w-full rounded-xl bg-ink/[0.04] px-3 py-2 text-[13.5px] text-ink ring-1 ring-inset ring-ink/[0.07] placeholder:text-ink-tertiary transition-[background-color,box-shadow] focus:bg-composer focus:outline-none focus:ring-ink/25 focus:shadow-(--shadow-float)";

export const settingsCardCls = "computer-surface-card rounded-[14px] p-3.5";

export const settingsInsetCls = "rounded-xl bg-ink/[0.035] ring-1 ring-inset ring-ink/[0.05]";

export const settingsListCls = "divide-y divide-ink/[0.06] overflow-hidden rounded-xl bg-ink/[0.025] ring-1 ring-inset ring-ink/[0.06]";

export const settingsSectionTitleCls = "text-[13.5px] font-semibold leading-5 tracking-[-0.01em] text-ink";

export const settingsBtnCls =
  "computer-action-btn inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[12.5px] font-medium transition-[background-color,box-shadow,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-45";

export const settingsPrimaryBtnCls =
  "computer-action-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-medium transition-[opacity,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-45";

export const settingsQuietBtnCls =
  "inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:cursor-not-allowed disabled:opacity-45";

export const settingsLinkBtnCls =
  "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-45";

export const settingsSegmentedTrackCls = "computer-tab-track flex gap-0.5 p-[3px]";

export function settingsSegmentedItemCls(active: boolean) {
  return cn(
    "computer-tab-item flex-1 px-2.5 py-1.5 text-[12.5px] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-45",
    active ? "computer-tab-active" : "text-ink-secondary hover:text-ink",
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return createElement(
    "label",
    { className: "block" },
    createElement("div", { className: "mb-1.5 text-[12.5px] font-medium text-ink-secondary" }, label),
    children,
  );
}
