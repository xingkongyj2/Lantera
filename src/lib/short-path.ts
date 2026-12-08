const WINDOWS_PREFIX = /^(?:[a-zA-Z]:[\\/]|\\\\)/;

export function shortPath(p: string, home: string | undefined): string {
  if (!home) return p;
  if (WINDOWS_PREFIX.test(home)) {
    const cleanHome = home.replace(/[\\/]+$/, "");
    const normHome = cleanHome.replace(/\\/g, "/").toLowerCase();
    const normPath = p.replace(/\\/g, "/");
    if (!normPath.toLowerCase().startsWith(normHome)) return p;
    const rest = p.slice(cleanHome.length);
    return rest === "" || rest.startsWith("/") || rest.startsWith("\\") ? `~${rest}` : p;
  }
  const cleanHome = home.length > 1 ? home.replace(/\/+$/, "") : home;
  if (!p.startsWith(cleanHome)) return p;
  const rest = p.slice(cleanHome.length);
  return rest === "" || rest.startsWith("/") || rest.startsWith("\\") ? `~${rest}` : p;
}
