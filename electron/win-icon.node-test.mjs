import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { applyWindowIcon, loadDesktopIcon, resolveUnpackedResource } from "./win-icon.mjs";
import { createSystemTray } from "./system-tray.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function assertValidIco(filePath, expectedSizes) {
  const buf = readFileSync(filePath);
  assert.equal(buf.readUInt16LE(0), 0, `${filePath}: reserved header must be 0`);
  assert.equal(buf.readUInt16LE(2), 1, `${filePath}: type must be 1 (ICO)`);
  const count = buf.readUInt16LE(4);
  assert.equal(count, expectedSizes.length, `${filePath}: frame count`);
  const sizes = [];
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    const w = buf[off] || 256;
    const h = buf[off + 1] || 256;
    const bytesInRes = buf.readUInt32LE(off + 8);
    const imgOff = buf.readUInt32LE(off + 12);
    assert.equal(w, h, `${filePath}[${i}]: icon frame must be square`);
    assert.ok(imgOff >= 6 + count * 16 && imgOff + bytesInRes <= buf.length, `${filePath}[${i}]: frame offset out of bounds`);
    const entry = buf.subarray(imgOff, imgOff + bytesInRes);
    const isPng = entry.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (isPng) {
      assert.equal(entry.readUInt32BE(16), w, `${filePath}[${i}]: PNG width`);
      assert.equal(entry.readUInt32BE(20), h, `${filePath}[${i}]: PNG height`);
    } else {
      assert.equal(entry.readUInt32LE(0), 40, `${filePath}[${i}]: BITMAPINFOHEADER size`);
      assert.equal(entry.readInt32LE(4), w, `${filePath}[${i}]: DIB width`);
      assert.equal(entry.readInt32LE(8), h * 2, `${filePath}[${i}]: DIB height must be 2x (XOR + AND)`);
      assert.equal(entry.readUInt16LE(12), 1, `${filePath}[${i}]: DIB planes`);
      assert.equal(entry.readUInt16LE(14), 32, `${filePath}[${i}]: DIB 32bpp`);
      assert.equal(entry.readUInt32LE(16), 0, `${filePath}[${i}]: DIB uncompressed BI_RGB`);
      const xorBytes = w * h * 4;
      const andBytes = Math.ceil(w / 32) * 4 * h;
      assert.equal(bytesInRes, 40 + xorBytes + andBytes, `${filePath}[${i}]: DIB total bytes`);
    }
    sizes.push(w);
  }
  assert.deepEqual(sizes, expectedSizes, `${filePath}: sizes`);
}

test("resolveUnpackedResource prefers app.asar.unpacked when present", () => {
  const base = "C:\\Users\\demo\\AppData\\Local\\Programs\\Lantera\\resources\\app.asar\\electron";
  const resolved = resolveUnpackedResource(base, "resources/app-icon.ico", (candidate) => candidate.includes("app.asar.unpacked"));
  assert.ok(resolved.includes("app.asar.unpacked"));
  const fallback = resolveUnpackedResource(base, "resources/app-icon.ico", () => false);
  assert.ok(fallback.includes("app.asar"));
  assert.ok(!fallback.includes("app.asar.unpacked"));
});

test("loadDesktopIcon returns primary .ico NativeImage when non-empty and falls back to PNG when empty or throwing", () => {
  const icoImage = { tag: "ico", isEmpty: () => false };
  const pngImage = { tag: "png", isEmpty: () => false };
  const logs = [];

  const ok = loadDesktopIcon({
    nativeImage: { createFromPath: (p) => (p.endsWith(".ico") ? icoImage : pngImage) },
    primaryPath: "C:\\app\\app-icon.ico",
    fallbackPath: "C:\\app\\app-icon.png",
    log: (line) => logs.push(line),
  });
  assert.equal(ok, icoImage);
  assert.deepEqual(logs, []);

  const fromEmpty = loadDesktopIcon({
    nativeImage: { createFromPath: (p) => (p.endsWith(".ico") ? { isEmpty: () => true } : pngImage) },
    primaryPath: "C:\\app\\app-icon.ico",
    fallbackPath: "C:\\app\\app-icon.png",
    log: (line) => logs.push(line),
  });
  assert.equal(fromEmpty, pngImage);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /loaded empty/);
  assert.match(logs[1], /fallback succeeded/);

  logs.length = 0;
  const fromThrow = loadDesktopIcon({
    nativeImage: {
      createFromPath: (p) => {
        if (p.endsWith(".ico")) throw new Error("LoadImage failed");
        return pngImage;
      },
    },
    primaryPath: "C:\\app\\app-icon.ico",
    fallbackPath: "C:\\app\\app-icon.png",
    log: (line) => logs.push(line),
  });
  assert.equal(fromThrow, pngImage);
  assert.match(logs[0], /LoadImage failed/);
});

test("applyWindowIcon sets icon immediately and once again on show on win32", () => {
  const win = new EventEmitter();
  const seen = [];
  win.isDestroyed = () => false;
  win.setIcon = (icon) => seen.push(icon);
  const icon = { tag: "icon" };

  applyWindowIcon(win, icon, { platform: "win32" });
  assert.deepEqual(seen, [icon]);
  win.emit("show");
  win.emit("show");
  assert.deepEqual(seen, [icon, icon]);
});

test("createSystemTray falls back to PNG when Windows .ico loads empty", () => {
  const assigned = [];
  class Tray extends EventEmitter {
    constructor(image) { super(); assigned.push(image); }
    setImage(image) { assigned.push(image); }
    setToolTip() {}
    setContextMenu() {}
    isDestroyed() { return false; }
  }
  const pngResized = { tag: "png-20" };
  const logs = [];
  const tray = createSystemTray({
    Tray,
    Menu: { buildFromTemplate: (items) => items },
    nativeImage: {
      createFromPath: (file) => (file.endsWith(".ico")
        ? { isEmpty: () => true }
        : { isEmpty: () => false, resize: () => pngResized }),
    },
    iconPath: "C:\\app\\tray-icon.ico",
    badgeIconPath: "C:\\app\\tray-icon-badge.ico",
    fallbackIconPath: "C:\\app\\app-icon.png",
    log: (line) => logs.push(line),
    getWindow: () => null,
    onQuit: () => {},
  });
  assert.equal(assigned[0], pngResized);
  assert.ok(logs.some((line) => line.includes("tray icon fallback succeeded")));
  tray.setUnread(1, "1 unread");
  assert.equal(assigned[1], pngResized);
});

test("Windows icon binaries, electron-builder NSIS icons, and dev AppUserModelId isolation are intact", () => {
  const buildIco = path.join(REPO_ROOT, "build", "icon.ico");
  const appIco = path.join(REPO_ROOT, "electron", "resources", "app-icon.ico");
  const trayIco = path.join(REPO_ROOT, "electron", "resources", "tray-icon.ico");
  const trayBadgeIco = path.join(REPO_ROOT, "electron", "resources", "tray-icon-badge.ico");

  assertValidIco(buildIco, [16, 20, 24, 32, 40, 48, 64, 128, 256]);
  assertValidIco(appIco, [16, 20, 24, 32, 40, 48, 64, 128, 256]);
  assertValidIco(trayIco, [16, 20, 24, 32, 40, 48, 64]);
  assertValidIco(trayBadgeIco, [16, 20, 24, 32, 40, 48, 64]);
  assert.ok(readFileSync(buildIco).equals(readFileSync(appIco)), "build/icon.ico and electron/resources/app-icon.ico must match");

  const builderYml = readFileSync(path.join(REPO_ROOT, "electron-builder.yml"), "utf8");
  assert.match(builderYml, /icon:\s*build\/icon\.ico/);
  assert.match(builderYml, /installerIcon:\s*build\/icon\.ico/);
  assert.match(builderYml, /uninstallerIcon:\s*build\/icon\.ico/);
  assert.match(builderYml, /installerHeaderIcon:\s*build\/icon\.ico/);
  assert.match(builderYml, /asarUnpack:\s*\n\s*-\s*electron\/resources\/\*\*/);

  const mainSrc = readFileSync(path.join(REPO_ROOT, "electron", "main.mjs"), "utf8");
  assert.match(mainSrc, /app\.setAppUserModelId\(app\.isPackaged\s*\?\s*"com\.lantera\.app"\s*:\s*"com\.lantera\.app\.dev"\)/);
});

test("Windows Win32 LoadImageW decodes all shipped .ico assets natively", { skip: process.platform !== "win32" }, () => {
  const probeScript = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -TypeDefinition @'",
    "using System;",
    "using System.Runtime.InteropServices;",
    "public static class WinIconProbe {",
    "  [DllImport(\"user32.dll\", CharSet = CharSet.Unicode, SetLastError = true)]",
    "  public static extern IntPtr LoadImageW(IntPtr hInst, string lpszName, uint uType, int cxDesired, int cyDesired, uint fuLoad);",
    "  [DllImport(\"user32.dll\", SetLastError = true)]",
    "  public static extern bool DestroyIcon(IntPtr hIcon);",
    "}",
    "'@",
    "$checks = @(",
    `  @{ Path = '${path.join(REPO_ROOT, "build", "icon.ico").replaceAll("'", "''")}'; Sizes = @(16, 20, 24, 32, 48, 64, 256) },`,
    `  @{ Path = '${path.join(REPO_ROOT, "electron", "resources", "app-icon.ico").replaceAll("'", "''")}'; Sizes = @(16, 20, 24, 32, 48, 64, 256) },`,
    `  @{ Path = '${path.join(REPO_ROOT, "electron", "resources", "tray-icon.ico").replaceAll("'", "''")}'; Sizes = @(16, 20, 24, 32, 48, 64) },`,
    `  @{ Path = '${path.join(REPO_ROOT, "electron", "resources", "tray-icon-badge.ico").replaceAll("'", "''")}'; Sizes = @(16, 20, 24, 32, 48, 64) }`,
    ")",
    "foreach ($item in $checks) {",
    "  foreach ($size in $item.Sizes) {",
    "    $h = [WinIconProbe]::LoadImageW([IntPtr]::Zero, $item.Path, 1, $size, $size, 0x10)",
    "    if ($h -eq [IntPtr]::Zero) {",
    "      $err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()",
    "      throw \"LoadImageW failed for $($item.Path) at ${size}px (Win32 error $err)\"",
    "    }",
    "    [void][WinIconProbe]::DestroyIcon($h)",
    "  }",
    "}",
    "Write-Output 'WIN32_ICON_PROBE_OK'",
  ].join("\n");

  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", probeScript],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, `Win32 LoadImageW probe failed:\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
  assert.match(result.stdout, /WIN32_ICON_PROBE_OK/);
});
