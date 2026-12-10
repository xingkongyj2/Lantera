import fs from "node:fs";
import path from "node:path";

// Win32 LoadImage cannot open .ico files inside app.asar; prefer the unpacked copy from asarUnpack.
export function resolveUnpackedResource(baseDir, relPath, existsSync = fs.existsSync) {
  const inside = path.join(baseDir, relPath);
  const unpacked = inside.replace(/([\\/])app\.asar([\\/])/, "$1app.asar.unpacked$2");
  if (unpacked !== inside && existsSync(unpacked)) return unpacked;
  return inside;
}

function isUsableNativeImage(image) {
  if (!image) return false;
  if (typeof image.isEmpty === "function") return !image.isEmpty();
  return true;
}

// On Windows, nativeImage.createFromPath(".ico") delegates to Win32 LoadImageW and returns an empty
// image on failure instead of throwing; fall back to the PNG asset decoded in-process by Skia.
export function loadDesktopIcon({ nativeImage, primaryPath, fallbackPath = null, log = null } = {}) {
  const candidates = [primaryPath, fallbackPath].filter(
    (item, index, list) => typeof item === "string" && item.length > 0 && list.indexOf(item) === index,
  );
  if (!nativeImage || typeof nativeImage.createFromPath !== "function") {
    return candidates[0] ?? null;
  }
  for (let i = 0; i < candidates.length; i += 1) {
    const filePath = candidates[i];
    try {
      const image = nativeImage.createFromPath(filePath);
      if (isUsableNativeImage(image)) {
        if (i > 0) log?.(`desktop icon fallback succeeded via ${filePath}`);
        return image;
      }
      log?.(`desktop icon loaded empty from ${filePath}`);
    } catch (error) {
      log?.(`desktop icon load failed from ${filePath}: ${error?.message ?? error}`);
    }
  }
  return candidates[0] ?? null;
}

export function applyWindowIcon(win, icon, { platform = process.platform, log = null } = {}) {
  if (platform !== "win32" || !win || !icon || typeof win.setIcon !== "function") return;
  const apply = () => {
    if (typeof win.isDestroyed === "function" && win.isDestroyed()) return;
    try {
      win.setIcon(icon);
    } catch (error) {
      log?.(`window setIcon failed: ${error?.message ?? error}`);
    }
  };
  apply();
  // Windows DWM/Taskbar may ignore WM_SETICON sent before a hidden BrowserWindow is first shown.
  if (typeof win.once === "function") win.once("show", apply);
}
