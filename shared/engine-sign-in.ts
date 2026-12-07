/** The engine signs in only with an API key saved in the app. Claude's API-key instance counts once Claude Code is
 * installed: until then the card offers the install, not the key. */
export function keyOnlyEngine(instance: {
  access?: string;
  managed?: unknown;
  driverKind: string;
  snapshot: { version?: string | null };
}): boolean {
  if (instance.access !== "api" || instance.managed) return false;
  return instance.driverKind !== "claudeAgent" || Boolean(instance.snapshot.version);
}
