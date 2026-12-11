// Stage the npm CLI (self-contained, deps bundled) into dist-native/npm so the
// app can install engine CLIs on a machine that never had Node.js: the server
// runs this npm on Electron's own Node and records the shim as `node`.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist-native", "npm");

const valid = (dir) => existsSync(join(dir, "bin", "npm-cli.js"));

/** Windows ships npm as npm.cmd, which CreateProcess cannot launch without a shell. */
function npm(args, opts) {
  if (process.platform !== "win32") return execFileSync("npm", args, opts);
  return execFileSync(["npm", ...args].map((part) => `"${part}"`).join(" "), { ...opts, shell: true });
}

/** The npm that installed the Node.js running this build: no network, same CLI the build itself uses. */
function installedNpm() {
  try {
    const dir = join(npm(["root", "-g"], { encoding: "utf8" }).trim(), "npm");
    return valid(dir) ? dir : null;
  } catch {
    return null;
  }
}

/** A fresh npm from the registry, for builds whose Node has no npm of its own (corepack, a slim CI image). */
function packedNpm() {
  const stage = mkdtempSync(join(tmpdir(), "lantera-npm-"));
  npm(["pack", "npm@latest", "--pack-destination", stage], { stdio: "inherit" });
  const tarball = readdirSync(stage).find((name) => name.endsWith(".tgz"));
  if (!tarball) throw new Error(`npm pack wrote no tarball into ${stage}`);
  execFileSync("tar", ["-xzf", join(stage, tarball), "-C", stage], { stdio: "inherit" });
  return { dir: join(stage, "package"), cleanup: () => rmSync(stage, { recursive: true, force: true }) };
}

rmSync(out, { recursive: true, force: true });
mkdirSync(dirname(out), { recursive: true });
const local = installedNpm();
const packed = local ? null : packedNpm();
try {
  cpSync(local ?? packed.dir, out, { recursive: true, dereference: true });
} finally {
  packed?.cleanup();
}
if (!valid(out)) throw new Error(`staged npm has no bin/npm-cli.js: ${out}`);
const version = execFileSync(process.execPath, [join(out, "bin", "npm-cli.js"), "--version"], { encoding: "utf8" }).trim();
console.log(`staged npm ${version} -> ${out}`);