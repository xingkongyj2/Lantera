import { activeLocale, intlLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

const ENGLISH_ACTIONS: Readonly<Record<string, LocaleKey>> = {
  "Create routine": "server.routines.card.action.create.detail",
  "Update routine": "server.routines.card.action.update.detail",
  "Pause routine": "server.routines.card.action.pause.detail",
  "Resume routine": "server.routines.card.action.resume.detail",
  "Run routine now": "server.routines.card.action.run_now.detail",
  "Delete routine": "server.routines.card.action.delete.detail",
};

const ENGLISH_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const ZH_TIME_ZONES: Readonly<Record<string, string>> = {
  "China time": "中国时间",
  "Eastern time": "美国东部时间",
  "Central time": "美国中部时间",
  "Mountain time": "美国山地时间",
  "Pacific time": "美国太平洋时间",
  "UK time": "英国时间",
  "Japan time": "日本时间",
  "Korea time": "韩国时间",
  "India time": "印度时间",
  "Singapore time": "新加坡时间",
  "Hong Kong time": "香港时间",
  "Taiwan time": "台湾时间",
};

function localizeZone(zone: string): string {
  const trimmed = zone.trim();
  if (activeLocale().startsWith("zh")) return ZH_TIME_ZONES[trimmed] ?? trimmed;
  return trimmed;
}

function localizeWeekdays(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "every day") return t("server.routines.card.everyDay");
  if (trimmed === "weekdays") return t("server.routines.card.weekdays");
  const parts = trimmed.split(/\s*,\s*/);
  const indexes = parts.map((part) => ENGLISH_WEEKDAYS.indexOf(part as (typeof ENGLISH_WEEKDAYS)[number]));
  if (indexes.some((index) => index < 0)) return null;
  const formatter = new Intl.DateTimeFormat(intlLocale(), { weekday: "long", timeZone: "UTC" });
  return indexes.map((day) => formatter.format(Date.UTC(2023, 0, 1 + day))).join(t("server.routines.card.weekdaySeparator"));
}

function localizeIntervalPart(part: string): string {
  const weekdaysMatch = /^on (.+?) \((.+)\)$/.exec(part);
  if (weekdaysMatch) {
    const weekdays = localizeWeekdays(weekdaysMatch[1]!);
    if (weekdays) return t("server.routines.card.intervalOnWeekdays", { weekdays, zone: localizeZone(weekdaysMatch[2]!) });
  }
  const windowMatch = /^during (\d{1,2}:\d{2})[–-](\d{1,2}:\d{2}) (.+)$/.exec(part);
  if (windowMatch) {
    return t("server.routines.card.intervalDuringWindow", {
      start: windowMatch[1]!,
      end: windowMatch[2]!,
      zone: localizeZone(windowMatch[3]!),
    });
  }
  const untilMatch = /^until (.+?) ([A-Za-z][^,]* time|UTC)$/.exec(part);
  if (untilMatch) {
    return t("server.routines.card.intervalUntil", { at: untilMatch[1]!, zone: localizeZone(untilMatch[2]!) });
  }
  return part;
}

function localizeLegacySchedule(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "Now") return t("server.routines.card.now");
  const resetEvery = /^Each time (.+)'s usage limit resets$/.exec(trimmed);
  if (resetEvery) return t("server.routines.card.limitResetEvery", { name: resetEvery[1]! });
  const resetOnce = /^When (.+)'s usage limit resets$/.exec(trimmed);
  if (resetOnce) return t("server.routines.card.limitResetOnce", { name: resetOnce[1]! });
  const daily = /^(.+?) at (\d{1,2}:\d{2}) (.+)$/.exec(trimmed);
  if (daily) {
    const weekdays = localizeWeekdays(daily[1]!);
    if (weekdays) return t("server.routines.card.dailyAt", { weekdays, time: daily[2]!, zone: localizeZone(daily[3]!) });
  }
  const parts = trimmed.split(" · ");
  const head = parts[0]!;
  let translatedHead: string | null = null;
  const deferredRestricted = /^Every (\d+) minutes, cadence starting at confirmation; first run is the next allowed time$/.exec(head);
  if (deferredRestricted) {
    translatedHead = t("server.routines.card.intervalDeferredRestricted", { minutes: deferredRestricted[1]! });
  } else {
    const deferred = /^Every (\d+) minutes, starting one interval after confirmation$/.exec(head);
    if (deferred) {
      translatedHead = t("server.routines.card.intervalDeferred", { minutes: deferred[1]! });
    } else {
      const anchored = /^Every (\d+) minutes, anchored at (.+?) ([A-Za-z][^,]* time|UTC)$/.exec(head);
      if (anchored) {
        translatedHead = t("server.routines.card.intervalAnchored", {
          minutes: anchored[1]!,
          at: anchored[2]!,
          zone: localizeZone(anchored[3]!),
        });
      }
    }
  }
  if (translatedHead !== null) {
    const rest = parts.slice(1).map(localizeIntervalPart);
    return rest.length ? `${translatedHead} · ${rest.join(" · ")}` : translatedHead;
  }
  return trimmed;
}

function localizeLegacyNextRun(value: string): string {
  const trimmed = value.trim();
  if (/^None\s+[—-]\s+this routine remains paused$/.test(trimmed)) return t("server.routines.card.nextRemainsPaused");
  if (/^None\s+[—-]\s+this routine will be paused$/.test(trimmed)) return t("server.routines.card.nextWillPause");
  if (/^None\s+[—-]\s+this routine will be deleted$/.test(trimmed)) return t("server.routines.card.nextWillDelete");
  if (trimmed === "One interval after confirmation") return t("server.routines.card.nextDeferred");
  const deferredRestricted = /^Next allowed time after confirmation \((.+)\)$/.exec(trimmed);
  if (deferredRestricted) return t("server.routines.card.nextDeferredRestricted", { zone: localizeZone(deferredRestricted[1]!) });
  if (trimmed === "When that limit resets (the time is not known yet)") return t("server.routines.card.nextLimitResetUnknown");
  if (trimmed === "None") return t("server.routines.card.none");
  return trimmed;
}

function localizeLegacySession(value: string): string {
  if (value === "each run continues the previous run's conversation") return t("server.routines.card.sessionContinues");
  if (value === "each run starts a fresh session with the previous run's report") return t("server.routines.card.sessionWithReport");
  if (value === "each run starts a fresh session") return t("server.routines.card.sessionFresh");
  return value;
}

function localizeLegacyCadence(value: string): string {
  if (value === "every day") return t("server.routines.card.everyDay");
  if (value === "one day a week") return t("server.routines.card.cadenceOneDayAWeek");
  if (value === "about once a day") return t("server.routines.card.cadenceOnceADay");
  const timesADay = /^about (\d+) times a day$/.exec(value);
  if (timesADay) return t("server.routines.card.cadenceTimesADay", { count: timesADay[1]! });
  const daysAWeek = /^(\d+) days a week$/.exec(value);
  if (daysAWeek) return t("server.routines.card.cadenceDaysAWeek", { days: daysAWeek[1]! });
  return value;
}

function localizeLegacyConsequence(line: string): string | null {
  if (line === "Will run once; that run starts a fresh session.") return t("server.routines.card.onceFresh");
  if (line === "Will run once; each run continues the previous run's conversation.") return t("server.routines.card.onceContinues");
  if (line === "Will run a minute after each time that usage limit resets, in this conversation.") {
    return t("server.routines.card.willRunLimitResetEvery");
  }
  if (line === "Will run once, a minute after that usage limit resets, and continue in this conversation.") {
    return t("server.routines.card.willRunLimitResetOnce");
  }
  const cron = /^Will run at matching calendar times, (.+?); (.+)\.$/.exec(line);
  if (cron) {
    return t("server.routines.card.willRunCron", { zone: localizeZone(cron[1]!), session: localizeLegacySession(cron[2]!) });
  }
  const restricted = /^Will run every (\d+) minutes when its day, time, and end restrictions allow; (.+)\.$/.exec(line);
  if (restricted) {
    return t("server.routines.card.willRunIntervalRestricted", {
      minutes: restricted[1]!,
      session: localizeLegacySession(restricted[2]!),
    });
  }
  const cadence = /^Will run (.+?); (.+)\.$/.exec(line);
  if (cadence) {
    return t("server.routines.card.willRunCadence", {
      cadence: localizeLegacyCadence(cadence[1]!),
      session: localizeLegacySession(cadence[2]!),
    });
  }
  return null;
}

/** Localizes routine request detail cards that were persisted in English before server-side localization. */
export function localizeRoutineCardDetail(subtitle: string): string {
  if (activeLocale() === "en" || !subtitle.startsWith("Action: ")) return subtitle;
  const lines = subtitle.split("\n");
  const out: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (line === "Instructions:") {
      out.push(t("server.routines.card.instructionsHeader"), ...lines.slice(index + 1));
      break;
    }
    if (line.startsWith("Action: ")) {
      const raw = line.slice("Action: ".length);
      const key = ENGLISH_ACTIONS[raw];
      out.push(t("server.routines.card.actionLine", { action: key ? t(key) : raw }));
      continue;
    }
    if (line.startsWith("Name: ")) {
      out.push(t("server.routines.card.nameLine", { name: line.slice("Name: ".length) }));
      continue;
    }
    const forMatch = /^For: @(.+?)\s+[—-]\s+each run uses that bot's AI and permissions$/.exec(line);
    if (forMatch) {
      out.push(t("server.routines.card.forLine", { name: forMatch[1]! }));
      continue;
    }
    if (line.startsWith("Schedule: ")) {
      out.push(t("server.routines.card.scheduleLine", { when: localizeLegacySchedule(line.slice("Schedule: ".length)) }));
      continue;
    }
    if (line.startsWith("Next run: ")) {
      out.push(t("server.routines.card.nextRunLine", { next: localizeLegacyNextRun(line.slice("Next run: ".length)) }));
      continue;
    }
    const nextThree = /^Next 3 runs \((.+?)\): (.+)$/.exec(line);
    if (nextThree) {
      out.push(t("server.routines.card.nextThreeRunsLine", { zone: localizeZone(nextThree[1]!), runs: nextThree[2]! }));
      continue;
    }
    if (line.startsWith("Runs on: ")) {
      const raw = line.slice("Runs on: ".length);
      const destination = /^Bot['’]s current model on its cloud desktop$/.test(raw)
        ? t("server.routines.card.destinationCloud")
        : /^Bot['’]s current model, where it usually works$/.test(raw)
          ? t("server.routines.card.destinationDefault")
          : raw;
      out.push(t("server.routines.card.runsOnLine", { destination }));
      continue;
    }
    if (line.startsWith("Run limit: ")) {
      const raw = line.slice("Run limit: ".length);
      const minutes = /^(\d+) minutes$/.exec(raw);
      const limit = raw === "No limit"
        ? t("server.routines.card.noLimit")
        : minutes
          ? t("server.routines.card.minutesLimit", { minutes: minutes[1]! })
          : raw;
      out.push(t("server.routines.card.runLimitLine", { limit }));
      continue;
    }
    if (line.startsWith("Continuity: ")) {
      const raw = line.slice("Continuity: ".length);
      const continuity = raw === "Each run starts fresh"
        ? t("server.routines.card.continuityFresh")
        : raw === "Carries the previous run's report into the next run"
          ? t("server.routines.card.continuityReport")
          : raw === "Each run continues the previous run's conversation"
            ? t("server.routines.card.conversationKept")
            : raw;
      out.push(t("server.routines.card.continuityLine", { continuity }));
      continue;
    }
    if (line.startsWith("While busy: ")) {
      const raw = line.slice("While busy: ".length);
      const overlap = raw === "Skip overlapping scheduled occurrences"
        ? t("server.routines.card.overlapSkip")
        : raw === "Queue one scheduled run; skip further occurrences until it starts"
          ? t("server.routines.card.overlapQueue")
          : raw;
      out.push(t("server.routines.card.whileBusyLine", { overlap }));
      continue;
    }
    if (line.startsWith("On startup: ")) {
      const raw = line.slice("On startup: ".length);
      const startup = /^Also runs once each time (?:Lantera|MausBot|OpenMausBot) starts$/.test(raw)
        ? t("server.routines.card.startupYes")
        : raw === "Runs only on its schedule"
          ? t("server.routines.card.startupNo")
          : raw;
      out.push(t("server.routines.card.onStartupLine", { startup }));
      continue;
    }
    const consequence = localizeLegacyConsequence(line);
    out.push(consequence ?? line);
  }
  return out.join("\n");
}

/** Localizes webhook request detail cards that were persisted in English before server-side localization. */
export function localizeWebhookCardDetail(subtitle: string): string {
  if (activeLocale() === "en" || !subtitle.startsWith("When another app sends something")) return subtitle;
  const follows = /^When another app sends something( \(only (.+?)\))?, (.+?) follows: ([\s\S]+)$/.exec(subtitle);
  if (follows) {
    const events = follows[2] ? t("server.webhooks.card.onlyFilter", { filters: follows[2] }) : "";
    return t("server.webhooks.card.sentenceFollows", { events, bot: follows[3]!, instructions: follows[4]! });
  }
  const fallback = /^When another app sends something( \(only (.+?)\))?, (.+?) does what it is asked$/.exec(subtitle);
  if (fallback) {
    const events = fallback[2] ? t("server.webhooks.card.onlyFilter", { filters: fallback[2] }) : "";
    return t("server.webhooks.card.sentenceDefault", { events, bot: fallback[3]! });
  }
  return subtitle;
}
