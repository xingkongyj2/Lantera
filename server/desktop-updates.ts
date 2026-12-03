/** A VPS desktop whose image this release no longer runs. Replacing it deletes its files, so a person does it. */
export function vpsDesktopOutdated(status: {
  configured?: boolean; daemonUp?: boolean; container?: string; managed?: boolean; imageMatches?: boolean;
} | null | undefined): boolean {
  return Boolean(status?.configured && status.daemonUp && status.container !== "missing" && status.managed && !status.imageMatches);
}

export const VPS_OUTDATED_HINT =
  "Its VPS desktop runs an older version: the person can replace it from this bot's Computer panel, which deletes the files on it.";
