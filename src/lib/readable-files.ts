const CODE_LANGUAGE_BY_EXT: Readonly<Record<string, string>> = {
  py: "python",
  pyi: "python",
  pyw: "python",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  json: "json",
  jsonc: "jsonc",
  json5: "json5",
  jsonl: "json",
  ndjson: "json",
  toml: "toml",
  yaml: "yaml",
  yml: "yaml",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  shell: "bash",
  fish: "fish",
  ps1: "powershell",
  css: "css",
  scss: "scss",
  sass: "sass",
  less: "less",
  xml: "xml",
  svg: "xml",
  xsl: "xml",
  plist: "xml",
  mdx: "mdx",
  sql: "sql",
  graphql: "graphql",
  gql: "graphql",
  proto: "proto",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  cs: "csharp",
  rs: "rust",
  go: "go",
  rb: "ruby",
  php: "php",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  dart: "dart",
  r: "r",
  lua: "lua",
  diff: "diff",
  patch: "diff",
};

const CODE_LANGUAGE_BY_NAME: Readonly<Record<string, string>> = {
  dockerfile: "dockerfile",
  containerfile: "dockerfile",
  makefile: "makefile",
  gnumakefile: "makefile",
  justfile: "makefile",
  gemfile: "ruby",
  rakefile: "ruby",
  brewfile: "ruby",
  vagrantfile: "ruby",
  podfile: "ruby",
};

const PLAIN_CONFIG_EXTENSIONS = new Set([
  "ini",
  "cfg",
  "conf",
  "properties",
  "env",
  "example",
  "sample",
  "template",
  "gitignore",
  "gitattributes",
  "dockerignore",
  "editorconfig",
  "npmrc",
  "nvmrc",
  "eslintrc",
  "prettierrc",
  "babelrc",
  "bat",
  "cmd",
  "pl",
  "pm",
  "ex",
  "exs",
  "erl",
  "hs",
  "scala",
  "clj",
  "groovy",
  "zig",
  "nim",
  "vue",
  "svelte",
  "astro",
  "tf",
  "hcl",
  "nix",
  "cmake",
  "gradle",
  "mod",
  "sum",
  "lock",
  "rst",
  "adoc",
  "tex",
  "bib",
  "m",
  "mm",
]);

const KNOWN_TEXT_FILENAMES = new Set([
  ...Object.keys(CODE_LANGUAGE_BY_NAME),
  "readme",
  "license",
  "licence",
  "changelog",
  "contributing",
  "authors",
  "notice",
  "version",
  "procfile",
  "pipfile",
  "cmakelists.txt",
  ".gitignore",
  ".gitattributes",
  ".dockerignore",
  ".editorconfig",
  ".npmrc",
  ".nvmrc",
  ".env",
  ".env.example",
  ".env.sample",
  ".env.local",
]);

const ABSOLUTE_LIKE_PATH = /^(?:\/(?!\/)|~[\\/]|[a-zA-Z]:[\\/]|\\\\|file:\/\/)/i;
const TRAILING_SLASH = /[\\/]+$/;
const WINDOWS_DRIVE_ROOT = /^[a-zA-Z]:$/;

export function pathBasename(path: string): string {
  const trimmed = path.replace(TRAILING_SLASH, "");
  if (!trimmed) return path;
  return trimmed.split(/[\\/]/).at(-1) || trimmed;
}

export function pathParentDir(path: string): string {
  const trimmed = path.replace(TRAILING_SLASH, "");
  if (trimmed.startsWith("\\\\")) {
    const uncParts = trimmed.slice(2).split(/[\\/]/).filter(Boolean);
    if (uncParts.length <= 2) return "";
    uncParts.pop();
    return `\\\\${uncParts.join("\\")}`;
  }
  const winStyle = /^[a-zA-Z]:\\/.test(trimmed) || (trimmed.includes("\\") && !trimmed.includes("/"));
  const sep = winStyle ? "\\" : "/";
  const parts = trimmed.split(/[\\/]/);
  if (parts.length <= 1) return "";
  parts.pop();
  const joined = parts.join(sep);
  if (!joined) return "/";
  if (WINDOWS_DRIVE_ROOT.test(joined)) return `${joined}${sep}`;
  return joined;
}

const WORKSPACE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Compact parent path for headers and subtitles (e.g. "simple_calculator/src/simple_calculator"). */
export function compactParentDisplay(path: string, maxSegments = 3): string {
  const parent = pathParentDir(path);
  if (!parent) return "";
  const sep = parent.includes("\\") ? "\\" : "/";
  const parts = parent.split(/[\\/]/).filter(Boolean);
  const wsIndex = parts.findIndex((seg, i) => seg === "workspaces" && i + 1 < parts.length && WORKSPACE_UUID.test(parts[i + 1]!));
  if (wsIndex >= 0) {
    const inside = parts.slice(wsIndex + 2);
    if (inside.length > 0) {
      return inside.length <= maxSegments ? inside.join(sep) : `…${sep}${inside.slice(-maxSegments).join(sep)}`;
    }
  }
  if (parts.length <= maxSegments) return parent;
  return `…${sep}${parts.slice(-maxSegments).join(sep)}`;
}

function extensionOf(nameOrPath: string): string {
  const base = pathBasename(nameOrPath).toLowerCase();
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot + 1);
}

export function codeLanguageForFile(nameOrPath: string): string | null {
  const base = pathBasename(nameOrPath).toLowerCase();
  if (Object.hasOwn(CODE_LANGUAGE_BY_NAME, base)) {
    return CODE_LANGUAGE_BY_NAME[base] ?? null;
  }
  const ext = extensionOf(base);
  if (ext && Object.hasOwn(CODE_LANGUAGE_BY_EXT, ext)) {
    return CODE_LANGUAGE_BY_EXT[ext] ?? null;
  }
  return null;
}

export function isCodeFile(nameOrPath: string): boolean {
  if (TRAILING_SLASH.test(nameOrPath)) return false;
  const base = pathBasename(nameOrPath).toLowerCase();
  if (!base) return false;
  if (codeLanguageForFile(base) !== null) return true;
  if (KNOWN_TEXT_FILENAMES.has(base)) return true;
  const ext = extensionOf(base);
  return ext !== "" && PLAIN_CONFIG_EXTENSIONS.has(ext);
}

export function isLikelyFolderPath(path: string): boolean {
  if (!path) return false;
  if (TRAILING_SLASH.test(path)) return true;
  if (!/[\\/]/.test(path)) return false;
  const base = pathBasename(path);
  if (!base || base === "." || base === "..") return true;
  if (base.startsWith(".") || base.includes(".")) return false;
  return !KNOWN_TEXT_FILENAMES.has(base.toLowerCase());
}

const normalizeForCompare = (value: string) =>
  value.trim().replace(/^file:\/\//i, "").replace(/\\/g, "/").replace(TRAILING_SLASH, "");

/** Decides whether a link's label is a raw path that should be compacted into a clean file/folder name. */
export function shouldCompactPathLabel(rawLabel: string | null, shownPath: string): boolean {
  if (!rawLabel) return false;
  const label = rawLabel.trim();
  if (!label) return false;
  if (ABSOLUTE_LIKE_PATH.test(label)) return true;
  if (/[\\/]/.test(label)) {
    const normLabel = normalizeForCompare(label);
    const normPath = normalizeForCompare(shownPath);
    if (normLabel === normPath) return true;
    const segments = normLabel.split("/").filter(Boolean);
    if (segments.length >= 3 && label.length >= 28) return true;
  }
  return false;
}
