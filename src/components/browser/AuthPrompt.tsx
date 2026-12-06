import { LockKeyhole } from "lucide-react";
import type { FormEvent } from "react";
import { t } from "@/lib/i18n";

/**
 * A site's HTTP sign-in (basic or digest), which a page cannot draw itself. Security: the password goes only to that
 * site's challenge; the fields are uncontrolled and cleared once sent, so it is never kept in state.
 */
export function AuthPrompt({ origin, realm, onAnswer }: {
  origin: string;
  realm: string;
  onAnswer: (answer: { username: string; password: string } | null) => void;
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const username = form.elements.namedItem("username") as HTMLInputElement;
    const password = form.elements.namedItem("password") as HTMLInputElement;
    onAnswer({ username: username.value, password: password.value });
    username.value = "";
    password.value = "";
  };
  return (
    <form role="dialog" aria-label={t("browser.auth.label")} onSubmit={submit} className="ui-modal absolute inset-x-3 top-3 z-20 mx-auto flex max-w-sm flex-col gap-2.5 p-4 text-ink">
      <div className="flex items-center gap-2 text-[13px] font-medium"><LockKeyhole size={14} aria-hidden="true" />{t("browser.auth.signIn")}</div>
      <p className="break-words text-[12px] text-ink-secondary">{realm ? t("browser.auth.asks", { origin, realm }) : origin}</p>
      <input name="username" aria-label={t("browser.auth.username")} autoComplete="off" spellCheck={false} maxLength={1024} placeholder={t("browser.auth.username")} className="rounded-xl bg-ink/[0.04] px-3 py-2 text-[13px] outline-none ring-1 ring-inset ring-ink/[0.08] focus:bg-composer focus:ring-ink/25" />
      <input name="password" type="password" aria-label={t("logins.password")} autoComplete="new-password" maxLength={1024} placeholder={t("logins.password")} className="rounded-xl bg-ink/[0.04] px-3 py-2 text-[13px] outline-none ring-1 ring-inset ring-ink/[0.08] focus:bg-composer focus:ring-ink/25" />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => onAnswer(null)} className="rounded-xl px-3 py-1.5 text-[12px] text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink">{t("common.cancel")}</button>
        <button type="submit" className="ui-button ui-button-md ui-button-primary rounded-xl px-3.5 text-[12px]">{t("browser.auth.signIn")}</button>
      </div>
    </form>
  );
}
