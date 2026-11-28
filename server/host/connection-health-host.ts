import { MCP_FAILURE_CLASS, forbidsRatherThanSignsOut } from "../connection-outcome.ts";
import { mcpFailureKind, mcpServerOfTool } from "../mcp-failure.ts";
import type { McpOAuthManager } from "../mcp-oauth.ts";
import { isRemoteMcpServer, parseStoredMcpServer } from "../mcp-registry.ts";

type OAuth = Pick<McpOAuthManager, "authState" | "tokenRefused" | "endsAt">;

export interface ConnectionHealthHostDeps {
  mcpServers(): Record<string, unknown>;
  mcpOAuth: OAuth;
}

export function createConnectionHealthHost(deps: ConnectionHealthHostDeps) {
  const remote = (name: string) => {
    const raw = deps.mcpServers()[name];
    const parsed = raw === undefined ? null : parseStoredMcpServer(name, raw);
    return parsed?.ok && isRemoteMcpServer(parsed.server) ? parsed.server : null;
  };

  return {
    async toolStep(step: { threadId: string; generation?: string; tool: string; ok?: boolean; output?: string }): Promise<void> {
      if (step.ok !== false || !step.output) return;
      const name = mcpServerOfTool(step.tool, Object.keys(deps.mcpServers()));
      if (!name) return;
      const kind = mcpFailureKind(step.output);
      if (!kind) return;
      const error = MCP_FAILURE_CLASS[kind];
      if (error !== "sign-in" && error !== "refused") return;
      const server = remote(name);
      if (!server) return;
      if (deps.mcpOAuth.authState(name, server.url) !== "signed-in" || forbidsRatherThanSignsOut(step.output)) return;
      await deps.mcpOAuth.tokenRefused(name, server.url);
    },
    start(): void {},
    stop(): void {},
  };
}

export type ConnectionHealthHost = ReturnType<typeof createConnectionHealthHost>;
