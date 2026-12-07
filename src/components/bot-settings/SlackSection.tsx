import { ExternalLink } from "lucide-react";

import { t } from "@/lib/i18n";
import { settingsBtnCls, settingsCardCls } from "./field";

export function SlackSection({ managementUrl }: { managementUrl: string }) {
  return (
    <div className={`${settingsCardCls} flex flex-col gap-3 text-[13px] leading-relaxed text-ink-secondary`}>
      <p>{t("botSlack.body")}</p>
      <a
        href={managementUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={`${settingsBtnCls} w-fit`}
      >
        {t("botSlack.manage")} <ExternalLink size={14} aria-hidden="true" />
      </a>
    </div>
  );
}
