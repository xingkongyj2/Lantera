/**
 * Bounded in-memory cache of the latest rendered browser frame per bot/thread/profile so switching
 * into the native Browser pane renders the exact current picture synchronously on Frame 0 while
 * Electron primes the WebContentsView off-panel.
 */

const MAX_SNAPSHOTS = 12;
const MAX_STORED_WIDTH = 1280;
const MAX_STORED_HEIGHT = 800;

interface SnapshotRecord {
  canvas: HTMLCanvasElement;
  updatedAt: number;
  owned: boolean;
  url?: string;
}

type SnapshotListener = (canvas: HTMLCanvasElement, updatedAt: number, url?: string) => void;

const snapshots = new Map<string, SnapshotRecord>();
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

/** Points the cache at an already-painted live canvas (zero per-frame pixel copy). */
export function recordBrowserLiveCanvas(key: string, canvas: HTMLCanvasElement | null, now = Date.now(), url?: string): void {
  if (!canvas || canvas.width < 1 || canvas.height < 1) return;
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

/** Pre-decodes a JPEG/PNG data URL captured from the native WebContentsView into a synchronous-draw canvas. */
export function recordBrowserDataUrlSnapshot(key: string, dataUrl: string, capturedAt = Date.now(), url?: string): void {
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
    store(key, { canvas, updatedAt: capturedAt, owned: true, ...(url ? { url } : {}) });
  };
  image.src = dataUrl;
}

export function getBrowserPaneSnapshot(key: string): HTMLCanvasElement | null {
  const record = snapshots.get(key);
  if (!record || record.canvas.width < 1 || record.canvas.height < 1) return null;
  return record.canvas;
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
}

export function clearAllBrowserPaneSnapshots(): void {
  snapshots.clear();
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
