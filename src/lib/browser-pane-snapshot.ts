/**
 * Bounded in-memory cache of the latest rendered browser frame per bot/thread/profile so switching
 * into the native Browser pane renders the exact current picture synchronously on Frame 0 while
 * Electron primes the WebContentsView off-panel.
 */

const MAX_SNAPSHOTS = 12;
const MAX_STORED_WIDTH = 2560;
const MAX_STORED_HEIGHT = 1600;

interface SnapshotRecord {
  canvas: HTMLCanvasElement;
  updatedAt: number;
  owned: boolean;
  url?: string;
}

interface PaneSnapshotRecord {
  canvas: HTMLCanvasElement;
  updatedAt: number;
  url?: string;
  cssWidth?: number;
  cssHeight?: number;
  screenFramesSince: number;
}

type SnapshotListener = (canvas: HTMLCanvasElement, updatedAt: number, url?: string) => void;

const snapshots = new Map<string, SnapshotRecord>();
const paneSnapshots = new Map<string, PaneSnapshotRecord>();
const listeners = new Map<string, Set<SnapshotListener>>();

export function browserPaneSnapshotKey(botId: string, threadId?: string | null, profile?: string | null): string {
  return `${botId}\n${threadId?.trim() ?? ""}\n${profile ?? ""}`;
}

function notify(key: string, record: SnapshotRecord): void {
  const subs = listeners.get(key);
  if (!subs) return;
  for (const listener of subs) {
    try { listener(record.canvas, record.updatedAt, record.url); } catch {}
  }
}

function storePane(key: string, record: PaneSnapshotRecord): void {
  const existing = paneSnapshots.get(key);
  if (existing && existing.updatedAt > record.updatedAt) return;
  paneSnapshots.delete(key);
  paneSnapshots.set(key, record);
  while (paneSnapshots.size > MAX_SNAPSHOTS) {
    const oldest = paneSnapshots.keys().next().value;
    if (oldest === undefined) break;
    paneSnapshots.delete(oldest);
  }
}

function store(key: string, record: SnapshotRecord): void {
  const existing = snapshots.get(key);
  if (existing && existing.updatedAt > record.updatedAt) return;
  snapshots.delete(key);
  snapshots.set(key, record);
  while (snapshots.size > MAX_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value;
    if (oldest === undefined) break;
    snapshots.delete(oldest);
  }
  notify(key, record);
}

function cloneCanvas(source: HTMLCanvasElement): HTMLCanvasElement | null {
  if (typeof document === "undefined" || source.width < 1 || source.height < 1) return null;
  const scale = Math.min(1, MAX_STORED_WIDTH / source.width, MAX_STORED_HEIGHT / source.height);
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const copy = document.createElement("canvas");
  copy.width = width;
  copy.height = height;
  const ctx = copy.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return copy;
}

const UNCOVER_SETTLE_MS = 600;
const UNCOVER_SETTLE_FRAMES = 2;

/** Points the cache at an already-painted live canvas (zero per-frame pixel copy). */
export function recordBrowserLiveCanvas(
  key: string,
  canvas: HTMLCanvasElement | null,
  now = Date.now(),
  url?: string,
  activeWork = false,
): void {
  if (!canvas || canvas.width < 1 || canvas.height < 1) return;
  const pane = paneSnapshots.get(key);
  if (pane) {
    const urlChanged = Boolean(url && pane.url && url !== pane.url);
    if (activeWork || urlChanged) {
      paneSnapshots.delete(key);
    } else if (now > pane.updatedAt) {
      // Allow the initial uncover burst (startScreencast + pushStill) right after Browser -> Screen so returning
      // to an unchanged idle Browser tab reuses the pixel-identical native pane snapshot; any later frame invalidates it.
      const withinUncover = now - pane.updatedAt <= UNCOVER_SETTLE_MS && pane.screenFramesSince < UNCOVER_SETTLE_FRAMES;
      if (withinUncover) pane.screenFramesSince += 1;
      else paneSnapshots.delete(key);
    }
  }
  store(key, { canvas, updatedAt: now, owned: false, ...(url ? { url } : {}) });
}

/** Copies a live canvas before it unmounts so its last frame survives across tab/chat switches. */
export function detachBrowserLiveCanvas(key: string, canvas: HTMLCanvasElement | null): void {
  const existing = snapshots.get(key);
  if (!existing || existing.owned || existing.canvas !== canvas || !canvas) return;
  const copy = cloneCanvas(canvas);
  if (copy) snapshots.set(key, { canvas: copy, updatedAt: existing.updatedAt, owned: true, ...(existing.url ? { url: existing.url } : {}) });
  else snapshots.delete(key);
}

/** Pre-decodes a PNG/JPEG data URL captured from the native WebContentsView into a synchronous-draw canvas. */
export function recordBrowserDataUrlSnapshot(
  key: string,
  dataUrl: string,
  capturedAt = Date.now(),
  url?: string,
  cssSize?: { width: number; height: number } | null,
): void {
  if (!dataUrl || typeof document === "undefined" || typeof Image === "undefined") return;
  const image = new Image();
  image.onload = () => {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (width < 1 || height < 1) return;
    const scale = Math.min(1, MAX_STORED_WIDTH / width, MAX_STORED_HEIGHT / height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    storePane(key, {
      canvas,
      updatedAt: capturedAt,
      screenFramesSince: 0,
      ...(url ? { url } : {}),
      ...(cssSize && cssSize.width >= 1 && cssSize.height >= 1 ? { cssWidth: cssSize.width, cssHeight: cssSize.height } : {}),
    });
    store(key, { canvas, updatedAt: capturedAt, owned: true, ...(url ? { url } : {}) });
  };
  image.src = dataUrl;
}

export function getBrowserPaneSnapshot(key: string): HTMLCanvasElement | null {
  const record = snapshots.get(key);
  if (!record || record.canvas.width < 1 || record.canvas.height < 1) return null;
  return record.canvas;
}

/**
 * Selects the best Frame-0 poster for BrowserPanel: prefers the lossless native pane snapshot when the page
 * has not changed or been driven while hidden and the container size matches (0% pixel diff on handoff),
 * otherwise falls back to the newest Screen frame.
 */
export function getBrowserPosterSnapshot(
  key: string,
  target?: { url?: string; width?: number; height?: number; activeWork?: boolean },
): HTMLCanvasElement | null {
  if (!target?.activeWork) {
    const pane = paneSnapshots.get(key);
    if (pane && pane.canvas.width >= 1 && pane.canvas.height >= 1) {
      const urlOk = !target?.url || !pane.url || pane.url === target.url;
      const sizeOk = !(target?.width && target?.height && pane.cssWidth && pane.cssHeight)
        || (Math.abs(pane.cssWidth - target.width) <= 1 && Math.abs(pane.cssHeight - target.height) <= 1);
      if (urlOk && sizeOk) return pane.canvas;
    }
  }
  return getBrowserPaneSnapshot(key);
}

export function getBrowserPaneSnapshotRecord(key: string): { canvas: HTMLCanvasElement; updatedAt: number; url?: string } | null {
  const record = snapshots.get(key);
  if (!record || record.canvas.width < 1 || record.canvas.height < 1) return null;
  return { canvas: record.canvas, updatedAt: record.updatedAt, ...(record.url ? { url: record.url } : {}) };
}

export function subscribeBrowserPaneSnapshot(key: string, listener: SnapshotListener): () => void {
  let subs = listeners.get(key);
  if (!subs) {
    subs = new Set();
    listeners.set(key, subs);
  }
  subs.add(listener);
  return () => {
    const current = listeners.get(key);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listeners.delete(key);
  };
}

export function clearBrowserPaneSnapshot(key: string): void {
  snapshots.delete(key);
  paneSnapshots.delete(key);
}

export function clearAllBrowserPaneSnapshots(): void {
  snapshots.clear();
  paneSnapshots.clear();
  listeners.clear();
}

/**
 * Synchronously paints `source` onto `target` aligned to the native pane's top-left `fitPaneZoom` geometry
 * so the native WebContentsView lands over identical pixels with zero flash or shift.
 */
export function paintBrowserPoster(
  target: HTMLCanvasElement | null,
  source: HTMLCanvasElement | null,
  container?: { width: number; height: number } | null,
): boolean {
  if (!target || !source || source.width < 1 || source.height < 1) return false;
  const dpr = Math.min(Math.max(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 1), 2);
  const dstW = container && container.width >= 1
    ? Math.max(1, Math.round(container.width * dpr))
    : source.width;
  const dstH = container && container.height >= 1
    ? Math.max(1, Math.round(container.height * dpr))
    : source.height;
  if (target.width !== dstW || target.height !== dstH) {
    target.width = dstW;
    target.height = dstH;
  }
  const ctx = target.getContext("2d");
  if (!ctx) return false;
  ctx.clearRect(0, 0, dstW, dstH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const srcAspect = source.width / source.height;
  const dstAspect = dstW / dstH;
  // Always draw at uniform fitPaneZoom scale so text and layout align pixel-for-pixel with the native WebContentsView;
  // for compact 16:10 rounding diffs (1-2px), clamp the outer edge row/column instead of non-uniformly stretching.
  const scale = Math.min(dstW / source.width, dstH / source.height);
  const drawW = Math.max(1, Math.round(source.width * scale));
  const drawH = Math.max(1, Math.round(source.height * scale));
  ctx.drawImage(source, 0, 0, drawW, drawH);
  if (Math.abs(srcAspect - dstAspect) / dstAspect <= 0.025) {
    if (drawW < dstW) {
      ctx.drawImage(source, source.width - 1, 0, 1, source.height, drawW, 0, dstW - drawW, drawH);
    }
    if (drawH < dstH) {
      ctx.drawImage(source, 0, source.height - 1, source.width, 1, 0, drawH, dstW, dstH - drawH);
    }
  }
  return true;
}
