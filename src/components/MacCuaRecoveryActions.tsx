import { useState } from "react";
import { missingMacCuaPermissions, type MacCuaPermission } from "@/lib/mac-cua-permissions";
import { t } from "@/lib/i18n";
import { useDesktopCapabilities } from "./DesktopCapabilities";

const paneName: Record<MacCuaPermission, "computer.mac.permission.screenSettings" | "computer.mac.permission.accessibilitySettings"> = {
  screen: "computer.mac.permission.screenSettings",
  accessibility: "computer.mac.permission.accessibilitySettings",
};

export function MacCuaRecoveryActions({ reason }: { reason: string }) {
  const { capabilities, ready } = useDesktopCapabilities();
  const permissions = missingMacCuaPermissions(reason);
  const currentPermissions = missingMacCuaPermissions(capabilities.localComputer.message);
  const [error, setError] = useState<string | null>(null);
  if (!permissions.length || permissions.join(",") !== currentPermissions.join(",") ||
      !ready || capabilities.host.platform !== "darwin" ||
      capabilities.localComputer.available !== false || capabilities.localComputer.reasonCode === "remote-server" ||
      typeof window.ogb?.permOpenSettings !== "function") return null;

  const openSettings = async (permission: MacCuaPermission) => {
    try {
      await window.ogb?.permOpenSettings(permission);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const relaunch = async () => {
    try {
      await window.ogb?.relaunch?.();
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {permissions.map((permission, index) => (
        <button key={permission} type="button" onClick={() => void openSettings(permission)}
          className={index === 0
            ? "computer-action-primary inline-flex h-8 items-center rounded-full px-3.5 text-[12px] font-medium transition-[opacity,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            : "computer-screen-cta inline-flex h-8 items-center rounded-full px-3.5 text-[12px] font-medium transition-[background-color,box-shadow,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"}>
          {t(paneName[permission])}
        </button>
      ))}
      {typeof window.ogb.relaunch === "function" && (
        <button type="button" onClick={() => void relaunch()}
          className="computer-screen-cta inline-flex h-8 items-center rounded-full px-3.5 text-[12px] font-medium transition-[background-color,box-shadow,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
          {t("computer.mac.permission.relaunch")}
        </button>
      )}
      {error && <span role="alert" className="w-full text-[12px]">{error}</span>}
    </div>
  );
}
