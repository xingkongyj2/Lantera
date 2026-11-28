export function takeConnectRequest(href: string): ({ rest: string } & ({ surface: "mcp" } | { section: "connections" | "engines" | "logins" })) | null {
  const url = new URL(href);
  const id = url.searchParams.get("connect");
  if (id === null) return null;
  url.searchParams.delete("connect");
  const rest = `${url.pathname}${url.search}${url.hash}`;
  if (id === "vault") return { rest, section: "logins" };
  if (id === "keys" || id === "ai") return { rest, section: id === "keys" ? "connections" : "engines" };
  if (/^mcp(?::[a-z][a-z0-9_-]{0,31})?$/u.test(id)) return { rest, surface: "mcp" };
  return null;
}
