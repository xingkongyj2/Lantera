// Stage the npm CLI (self-contained, deps bundled) into dist-native/npm so the
// app can install engine CLIs on a machine that never had Node.js: the server
// runs this npm on Electron's own Node and records the shim as `node`.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist-native", "npm");
const REGISTRY = "https://registry.npmmirror.com";

const valid = (dir) => existsSync(join(dir, "bin", "npm-cli.js"));

// Never shell out to `npm`: on Windows it is npm.cmd, whose shim resolves its own
// files from %~dp0 and breaks when PATH finds it through a wrapper. Run the CLI
// with the build's node directly.
function bundledNpm() {
  const nodeDir = dirname(process.execPath);
  // Official Node builds ship npm beside node.exe; Homebrew and distro packages
  // put it under lib/node_modules.
  for (const dir of [join(nodeDir, "node_modules", "npm"), join(nodeDir, "..", "lib", "node_modules", "npm")]) {
    if (valid(dir)) return dir;
  }
  return null;
}

/** A fresh npm from the registry, for builds whose Node has no npm of its own (corepack, a slim CI image). */
async function packedNpm() {
  const stage = mkdtempSync(join(tmpdir(), "lantera-npm-"));
  const meta = await (await fetch(`${REGISTRY}/npm/latest`)).json();
  const res = await fetch(meta.dist.tarball);
  if (!res.ok) throw new Error(`npm tarball download failed: ${res.status} ${meta.dist.tarball}`);
  writeFileSync(join(stage, "npm.tgz"), Buffer.from(await res.arrayBuffer()));
  execFileSync("tar", ["-xzf", join(stage, "npm.tgz"), "-C", stage], { stdio: "inherit" });
  return { dir: join(stage, "package"), cleanup: () => rmSync(stage, { recursive: true, force: true }) };
}

rmSync(out, { recursive: true, force: true });
mkdirSync(dirname(out), { recursive: true });
const local = bundledNpm();
const packed = local ? null : await packedNpm();
try {
  cpSync(local ?? packed.dir, out, { recursive: true, dereference: true });
} finally {
  packed?.cleanup();
}
if (!valid(out)) throw new Error(`staged npm has no bin/npm-cli.js: ${out}`);
const version = execFileSync(process.execPath, [join(out, "bin", "npm-cli.js"), "--version"], { encoding: "utf8" }).trim();
console.log(`staged npm ${version} -> ${out}`);