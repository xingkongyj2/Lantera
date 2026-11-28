import { useEffect, useState } from "react";
import { cookieImportAvailable } from "./browser/cookie-import";
import { useStoreSelector } from "@/state/store-select";

/** Whether the desktop app offers to bring the person's own sign-in for this site into the bot's browser (never for
 * Google, never into a temporary browser). */
export function useSignInImport(botId: string, _threadId: string, site: string): { site: string; threadId: string | null } | null {
  const ready = useStoreSelector((state) => cookieImportAvailable(state.config) && state.bots.find((bot) => bot.id === botId)?.browserProfile !== "guest");
  const [offered, setOffered] = useState<string | null>(null);
  useEffect(() => {
    setOffered(null);
    const bridge = window.ogb?.browserCookies;
    if (!ready || !site || !bridge) return;
    let live = true;
    void bridge.offer({ botId, threadId: null, site }).then((answer) => { if (live && answer.offered) setOffered(site); }, () => undefined);
    return () => { live = false; };
  }, [ready, site, botId]);
  return offered && offered === site ? { site, threadId: null } : null;
}
