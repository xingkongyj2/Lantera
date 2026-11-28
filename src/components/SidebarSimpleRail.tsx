import { SidebarPlaceStatus, SidebarSettingsButton, useSimplePlace } from "./SidebarFooter";
import { SidebarProfileMenu, useSimpleAccount, type ArchivedBots } from "./SidebarProfileMenu";

export function SidebarRailSeparator() {
  return <div aria-hidden="true" data-sidebar-rail-separator="" className="mx-auto my-1.5 h-px w-8 shrink-0 bg-hairline/70" />;
}

export function SimpleRailFooter({ archived }: {
  archived?: ArchivedBots;
}) {
  const place = useSimplePlace();
  const account = useSimpleAccount(place, archived);
  return (
    <div data-sidebar-rail-footer="" className="relative flex flex-col items-center px-2 pb-3 pt-2">
      <div data-sidebar-footer-dock="" className="flex flex-col items-center gap-1 rounded-2xl bg-card p-1 ring-[0.5px] ring-ink/[0.08]">
        <SidebarSettingsButton variant="rail" />
        <span aria-hidden="true" className="h-px w-5 shrink-0 bg-ink/[0.08]" />
        <SidebarProfileMenu iconOnly rail simple={account} />
      </div>
      <SidebarPlaceStatus place={place} className="absolute bottom-3 left-full z-40 ml-2 w-56 rounded-md bg-menu px-2 py-1 text-[12px] leading-4 shadow-lg" />
    </div>
  );
}
