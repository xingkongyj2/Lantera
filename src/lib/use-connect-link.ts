import { useEffect } from "react";

import type { Action } from "@/state/store";
import { takeConnectRequest } from "./connect-link";
import { replaceUrl } from "./replace-url";

export function useConnectLink(dispatch: (action: Action) => void): void {
  useEffect(() => {
    const request = takeConnectRequest(window.location.href);
    if (!request) return;
    replaceUrl(request.rest);
    if ("section" in request) dispatch({ type: "toggleAppSettings", open: true, section: request.section });
    else dispatch({ type: "toggleMcpServers", open: true });
  }, [dispatch]);
}
