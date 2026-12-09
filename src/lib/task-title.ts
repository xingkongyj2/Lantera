import { SHARED_CHAT_TITLE } from "../../shared/wire";
import { t } from "./i18n";

const INCIDENTS_TITLES = new Set(["Problems to look at", "Team incidents"]);
const RESULTS_SUFFIX = " · Results";
const ROOM_JOB_SUFFIX = " · room job";

/** Localize the factory title while preserving titles chosen by the user. */
export function localizedTaskTitle(title: string): string {
  if (title === SHARED_CHAT_TITLE) return t("task.sharedChat");
  if (INCIDENTS_TITLES.has(title)) return t("task.incidents");
  if (title === "New thread") return t("task.untitledChat");
  if (title.endsWith(RESULTS_SUFFIX) && title.length > RESULTS_SUFFIX.length) {
    return t("task.resultsSuffix", { name: title.slice(0, -RESULTS_SUFFIX.length) });
  }
  if (title.endsWith(ROOM_JOB_SUFFIX) && title.length > ROOM_JOB_SUFFIX.length) {
    return t("task.roomJobSuffix", { room: title.slice(0, -ROOM_JOB_SUFFIX.length) });
  }
  return title;
}
