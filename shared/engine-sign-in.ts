/** The engine signs in only with an API key saved in the app. */
export function keyOnlyEngine(instance: {
  access?: string;
  managed?: unknown;
  driverKind: string;
  snapshot: { version?: string | null };
}): boolean {
  return instance.access === "api" && !instance.managed;
}
