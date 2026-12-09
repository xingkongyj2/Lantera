// Settings → Import: everything that brings work in from elsewhere, in one place. "From your AI apps" brings the skills
// and MCP servers another AI tool keeps on this computer.
import { BookOpen, Check, Info, Loader2, Plug } from "lucide-react";
import { useContext, useEffect, useState, type ReactNode } from "react";
import { SettingRow, SettingsLook, SettingsRows, Switch } from "./SettingsPrimitives";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { importOutcome, localSetupImport, setupImportApi, skillsSummary, toolsSummary, type SetupImportClient } from "@/lib/setup-import";
import { detectionCount, detectionSources, type SetupDetection, type SetupImportResult, type SetupSource } from "../../shared/setup-import";
import { ClaudeMark, CodexMark, PresetProviderMark } from "./ProviderIcons";

// OpenClaw's lobster mark (openclaw/openclaw, MIT), inlined so no source filename triggers Windows EDR/AV path filters.
function LobsterMark({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" fill="currentColor" className={cn("text-ink", className)} aria-hidden>
      <path fillRule="evenodd" d="M60 10 C30 10 15 35 15 55 C15 75 30 95 45 100 L45 110 L55 110 L55 100 C55 100 60 102 65 100 L65 110 L75 110 L75 100 C90 95 105 75 105 55 C105 35 90 10 60 10Z M45 29 a6 6 0 1 0 0.01 0Z M75 29 a6 6 0 1 0 0.01 0Z" />
      <path d="M20 45 C5 40 0 50 5 60 C10 70 20 65 25 55 C28 48 25 45 20 45Z" />
      <path d="M100 45 C115 40 120 50 115 60 C110 70 100 65 95 55 C92 48 95 45 100 45Z" />
      <path d="M45 15 Q35 5 30 8 M75 15 Q85 5 90 8" fill="none" stroke="currentColor" strokeWidth={6} strokeLinecap="round" />
    </svg>
  );
}

function SourceMarks({ sources }: { sources: readonly SetupSource[] }) {
  const marks = [...new Set(sources.map((source) => (source === "claudeDesktop" ? "claudeCode" : source)))];
  return (
    <span className="mr-1.5 inline-flex items-center gap-1 align-[-1px]" aria-hidden="true">
      {marks.map((source) => {
        switch (source) {
          case "codex": return <CodexMark key={source} size={12} />;
          case "gemini": return <PresetProviderMark key={source} preset="google" size={12} />;
          case "openclaw": return <LobsterMark key={source} size={12} />;
          default: return <ClaudeMark key={source} size={12} />;
        }
      })}
    </span>
  );
}

export function ImportRow({ icon, label, summary, hint, sources, checked, disabled, onChange }: {
  icon: ReactNode;
  label: string;
  summary: string;
  hint: string;
  sources: readonly SetupSource[];
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  if (useContext(SettingsLook)) {
    return (
      <div className="flex items-center gap-6 py-2">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-1.5 text-[13px] leading-5 text-ink"><SourceMarks sources={sources} />{label}</span>
          <span className="text-[12px] leading-4 text-ink-secondary">{summary}</span>
        </span>
        <Switch checked={checked} disabled={disabled} aria-label={label} onClick={() => onChange(!checked)} />
      </div>
    );
  }
  return (
    <label className={cn("flex items-start gap-3 px-3.5 py-3 transition-colors", disabled ? "cursor-default" : "cursor-pointer hover:bg-ink/[0.03]")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-[inherit] accent-[var(--color-accent)]"
      />
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-ink-secondary">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        {/* One run of text, so a narrow card wraps the summary under the label, marks included. */}
        <span className="text-[13px] leading-5 text-ink-secondary">
          <span className="mr-2 text-[14px] font-medium text-ink">{label}</span>
          <SourceMarks sources={sources} />
          {summary}
        </span>
        <span className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{hint}</span>
      </span>
    </label>
  );
}

const BUTTON = "ui-button ui-button-primary rounded-xl px-3.5 py-2 text-[13px] font-medium";

export interface AiAppsImportViewProps {
  local: boolean;
  /** undefined while looking; null when the look failed. */
  detection: SetupDetection | null | undefined;
  chosen: { skills: boolean; tools: boolean };
  status: "idle" | "working" | "failed";
  result: SetupImportResult | null;
  onChoose: (chosen: { skills: boolean; tools: boolean }) => void;
  onBring: () => void;
  /** Settings' error line: Try again (look or bring again) and Skip (put the failure away) */
  onRetry?: () => void;
  onSkip?: () => void;
}

export function AiAppsImportView({ local, detection, chosen, status, result, onChoose, onBring, onRetry, onSkip }: AiAppsImportViewProps) {
  const working = status === "working";
  const settings = useContext(SettingsLook);
  // In Settings a failure is the row's error line (§6.5: 12/16 danger, 4 under the description, ending in Try again),
  // with Skip as the row's quiet button, never a dead end.
  if (settings && local && (detection === null || status === "failed")) {
    return (
      <div data-import-section="apps" className="contents">
        <SettingRow title={t("settings.import.appsTitle")} subtitle={t("settings.import.appsShort")}
          message={<span role="alert" className="text-danger">{t(detection === null ? "settings.import.lookFailed" : "settings.import.bringFailed")}
            {onRetry && <>{" "}<button type="button" data-import-retry="" className="cursor-pointer text-accent-text hover:underline focus-visible:underline" onClick={onRetry}>{t("common.tryAgain")}</button></>}</span>}>
          {onSkip && <button type="button" data-import-skip="" className="settings-quiet cursor-pointer" onClick={onSkip}>{t("settings.import.skip")}</button>}
        </SettingRow>
      </div>
    );
  }
  const buttonClass = settings ? "ui-button self-end gap-1.5" : BUTTON;
  let body;
  if (!local) body = <p className="text-[13px] text-ink-secondary">{t("settings.import.appsLocalOnly")}</p>;
  else if (detection === undefined) {
    body = <p className="flex items-center gap-2 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" />{t("settings.import.appsLooking")}</p>;
  } else if (result) {
    const { line, notes, done } = importOutcome(result);
    body = (
      <div role="status" className="flex items-start gap-3">
        <span className={cn("mt-px flex size-5 shrink-0 items-center justify-center rounded-full", done ? "bg-success/15 text-success" : "bg-control text-ink-secondary")}>
          {done ? <Check size={12} strokeWidth={3} /> : <Info size={12} strokeWidth={2.5} />}
        </span>
        <div className="min-w-0">
          <p className="text-[14px] font-medium text-ink">{line}</p>
          {notes.map((note) => <p key={note} className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{note}</p>)}
        </div>
      </div>
    );
  } else if (!detection || detectionCount(detection) === 0) {
    body = <p className="text-[13px] text-ink-secondary">{detection === null ? t("onboarding.import.error") : t("settings.import.appsNothing")}</p>;
  } else {
    body = (
      <>
        <div className={settings ? "flex flex-col" : "divide-y divide-ink/[0.06] overflow-hidden rounded-xl ring-1 ring-inset ring-ink/[0.07]"}>
          {detection.skills.length > 0 && (
            <ImportRow icon={<BookOpen size={15} />} label={t("onboarding.import.skills")} summary={skillsSummary(detection)}
              hint={t("onboarding.import.skillsHint")} sources={detectionSources(detection.skills)} checked={chosen.skills}
              disabled={working} onChange={(skills) => onChoose({ ...chosen, skills })} />
          )}
          {detection.tools.length > 0 && (
            <ImportRow icon={<Plug size={15} />} label={t("onboarding.import.tools")} summary={toolsSummary(detection)}
              hint={t("onboarding.import.toolsHint")} sources={detectionSources(detection.tools)} checked={chosen.tools}
              disabled={working} onChange={(tools) => onChoose({ ...chosen, tools })} />
          )}
        </div>
        {status === "failed" && <p role="alert" className="mt-3 text-[13px] text-danger">{t("onboarding.import.error")}</p>}
        <button onClick={onBring} disabled={working || !(chosen.skills || chosen.tools)} className={cn(buttonClass, !settings && "mt-3")}>
          {working && <Loader2 size={14} className="animate-spin" />}
          {working ? t("onboarding.import.bringing") : t("onboarding.import.bring")}
        </button>
      </>
    );
  }
  if (settings && !local) {
    // Only the desktop app on the computer running MausBot can read that computer's AI apps: the row stays, inert.
    return (
      <div data-import-section="apps" className="contents">
        <SettingRow title={t("settings.import.appsTitle")} subtitle={t("settings.import.appsShort")} inert={t("settings.import.appsLocalOnly")} inertText={t("settings.import.appsLocalOnly")}>
          <button type="button" className="ui-button" tabIndex={-1}>{t("settings.import.choose")}</button>
        </SettingRow>
      </div>
    );
  }
  if (settings) {
    return (
      <div data-import-section="apps" className="flex flex-col gap-2 px-4 py-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-[14px] leading-5 text-ink">{t("settings.import.appsTitle")}</span>
          <span className="text-[13px] leading-[18px] text-ink-secondary">{t("settings.import.appsShort")}</span>
        </div>
        {body}
      </div>
    );
  }
  return (
    <section data-import-section="apps" className="rounded-2xl bg-composer p-4 shadow-(--shadow-float) ring-1 ring-inset ring-ink/[0.06]">
      <div className="text-[15px] font-medium text-ink">{t("settings.import.appsTitle")}</div>
      <div className="mt-0.5 text-[13px] leading-relaxed text-ink-secondary">{t("settings.import.appsSubtitle")}</div>
      <div className="mt-4">{body}</div>
    </section>
  );
}

/** The welcome step's importer, outside the tour: look, tick, bring in. */
function AiAppsImport({ client, local }: { client: SetupImportClient; local: boolean }) {
  const [detection, setDetection] = useState<SetupDetection | null | undefined>(undefined);
  const [chosen, setChosen] = useState({ skills: true, tools: true });
  const [status, setStatus] = useState<"idle" | "working" | "failed">("idle");
  const [result, setResult] = useState<SetupImportResult | null>(null);
  const [look, setLook] = useState(0);

  useEffect(() => {
    if (!local) return;
    const controller = new AbortController();
    setDetection(undefined);
    client.detect(controller.signal).then(setDetection, () => setDetection(null));
    return () => controller.abort();
  }, [client, local, look]);

  const bring = async () => {
    if (!detection || status === "working") return;
    const request = { ...(chosen.skills && detection.skills.length ? { skills: true } : {}), ...(chosen.tools && detection.tools.length ? { tools: true } : {}) };
    if (!request.skills && !request.tools) return;
    setStatus("working");
    try {
      const brought = await client.apply(request);
      setResult(brought);
      setStatus("idle");
    } catch {
      setStatus("failed");
    }
  };

  return <AiAppsImportView local={local} detection={detection} chosen={chosen} status={status} result={result} onChoose={setChosen} onBring={() => void bring()}
    onRetry={() => (status === "failed" ? void bring() : setLook((count) => count + 1))}
    onSkip={() => (status === "failed" ? setStatus("idle") : setDetection({ skills: [], tools: [] }))} />;
}

export function ImportSettings({ client = setupImportApi, children }: { client?: SetupImportClient; children?: ReactNode }) {
  if (useContext(SettingsLook)) {
    return (
      <SettingsRows>
        <AiAppsImport client={client} local={localSetupImport(false)} />
        {children}
      </SettingsRows>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <AiAppsImport client={client} local={localSetupImport(false)} />
      {children}
    </div>
  );
}
