// Bundles each harness-server entry point into self-contained ESM files: the
// packaged app ships no node_modules. Entry points keep their exact relative
// paths under dist-server, where the server locates each proxy by path.
import { build } from "esbuild";
import { copyFileSync, cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { serverLocalePlugin } from "./server-locale-plugin.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const server = join(root, "server");
const outDir = join(root, "dist-server");

// Wipe any prior build artifacts so unbundled tsc files or removed entries are never packaged.
rmSync(outDir, { recursive: true, force: true });

// yaml's Node export is CommonJS with dynamic requires that cannot run once
// inlined into ESM; its browser export is the same parser without them.
const yamlEsmPlugin = {
  name: "yaml-esm",
  setup(build) {
    build.onResolve({ filter: /^yaml$/ }, () => ({
      path: join(root, "node_modules", "yaml", "browser", "index.js"),
    }));
  },
};

// ws is CommonJS and requires Node's own modules, which an ESM bundle reaches
// only through a require of its own (esbuild otherwise throws "Dynamic require
// of "events" is not supported" when it loads).
const NODE_REQUIRE = {
  js: 'import { createRequire as __ombCreateRequire } from "node:module";\nconst require = __ombCreateRequire(import.meta.url);',
};

// Local entry points living side by side in dist-server: code-splitting shares
// common dependencies (zod, undici, e2b, cli, etc.) and keeps dynamic imports
// (like vega-lite + its 1.4 MB schema) lazy instead of inlined into index.js.
const SHARED_ENTRY_POINTS = [
  "index.ts",
  "message-search.worker.ts",
  "text-changes.worker.ts",
  "lantera.ts",
  "pair-cli.ts",
  "workspace-backup.worker.ts",
  "stall-watch.worker.ts",
  "server-launcher.ts",
  "proxy-paths.ts",
  "local-computer.ts",
  "local-computer-proxy.ts",
  "hooks/lantera-hook.ts",
  "vps-container-mcp.ts",
  "permission-proxy.ts",
  "mcp-gate.ts",
  "mcp-remote-proxy.ts",
  "harness-mcp-proxy.ts",
  "drivers/agents-proxy.ts",
  "drivers/dweb-proxy.ts",
  "drivers/phone-proxy.ts",
  "drivers/chatgpt-plan-token-command.ts",
  "bot-box/box-check.ts",
];

// Standalone scripts copied individually into isolated containers/cloud hosts:
// must remain self-contained single files without external chunk imports.
const STANDALONE_ENTRY_POINTS = [
  "bot-box/box-bridge.ts",
  "bot-box/box-probe.ts",
  "meetings/meetbot.ts",
];

await build({
  entryPoints: SHARED_ENTRY_POINTS.map((entry) => join(server, entry)),
  bundle: true,
  splitting: true,
  chunkNames: "chunk-[name]-[hash]",
  platform: "node",
  target: "node20",
  format: "esm",
  outbase: server,
  outdir: outDir,
  // Function names stay in stack traces. Node prints a whole source line with an uncaught error, so no line may be long.
  minifyWhitespace: true,
  minifySyntax: true,
  lineLimit: 500,
  allowOverwrite: true,
  logLevel: "info",
  plugins: [yamlEsmPlugin, serverLocalePlugin],
  banner: NODE_REQUIRE,
});

await build({
  entryPoints: STANDALONE_ENTRY_POINTS.map((entry) => join(server, entry)),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outbase: server,
  outdir: outDir,
  minifyWhitespace: true,
  minifySyntax: true,
  lineLimit: 500,
  allowOverwrite: true,
  logLevel: "info",
  plugins: [yamlEsmPlugin, serverLocalePlugin],
  banner: NODE_REQUIRE,
});

// External MCP clients launch this as an independent stdio process, so release
// users need no repository, TypeScript, pnpm or node_modules.
await build({
  entryPoints: [join(root, "scripts", "mcp-server.ts")],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outfile: join(outDir, "mcp-server.js"),
  minifyWhitespace: true,
  minifySyntax: true,
  lineLimit: 500,
  allowOverwrite: true,
  logLevel: "info",
  plugins: [serverLocalePlugin],
});

// The packaged desktop and the container launcher run this bootstrap to turn on Node's compile cache.
// Copied, not bundled: esbuild would inline index.js into it.
copyFileSync(join(root, "scripts", "desktop-server-entry.mjs"), join(outDir, "desktop-entry.mjs"));

// The starter apps' pages (server/local-apps/starters.ts), read from local-apps/starters/ beside the bundle.
cpSync(join(server, "local-apps", "starters"), join(outDir, "local-apps", "starters"), { recursive: true });

// Desktop resources live outside app.asar, so its package.json cannot mark
// these .js bundles as ESM. Do not inherit a user's CommonJS package scope.
// The version rides along: an image ships dist-server without the root
// package.json, and the server reports this one (server/environment.ts).
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
writeFileSync(join(outDir, "package.json"), `${JSON.stringify({ type: "module", version })}\n`);
