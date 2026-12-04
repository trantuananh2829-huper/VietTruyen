import type {
  AppSettings,
  ChapterContent,
  ComicDetail,
  FavoriteEntry,
  HistoryEntry,
  OfflineChapterMeta,
  OfflineChapterRecord,
  OfflineComicRecord,
} from '../types';
import { fetchChapterContent, imageSources } from './api';

const KEYS = {
  favorites: 'vt_favorites_v1',
  history: 'vt_history_v1',
  recentSearches: 'vt_recent_searches_v1',
  settings: 'vt_settings_v1',
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  readerWidth: 'full',
  showPageBadge: true,
  autoNextChapter: true,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors on lightweight metadata
  }
}

const THEME_MIGRATION_KEY = 'vt_theme_migrated_paper_v1';

export function loadSettings(): AppSettings {
  const settings = { ...DEFAULT_SETTINGS, ...readJson<Partial<AppSettings>>(KEYS.settings, {}) };
  // Chuyển 1 lần duy nhất sang giấy sáng cho máy đã lưu chế độ tối cũ
  // (tối trước đây chỉ là mặc định, không phải lựa chọn của người dùng).
  // Ai đã chủ động chọn tối sau đó thì không bị chuyển lại nữa.
  if (settings.theme === 'dark') {
    try {
      if (!localStorage.getItem(THEME_MIGRATION_KEY)) {
        localStorage.setItem(THEME_MIGRATION_KEY, '1');
        settings.theme = 'light';
        writeJson(KEYS.settings, settings);
      }
    } catch {
      // bỏ qua nếu không ghi được storage
    }
  }
  return settings;
}

export function saveSettings(settings: AppSettings): void {
  writeJson(KEYS.settings, settings);
}

export function loadFavorites(): FavoriteEntry[] {
  return readJson<FavoriteEntry[]>(KEYS.favorites, []);
}

export function saveFavorites(list: FavoriteEntry[]): void {
  writeJson(KEYS.favorites, list);
}

export function loadHistory(): HistoryEntry[] {
  return readJson<HistoryEntry[]>(KEYS.history, []);
}

export function saveHistory(list: HistoryEntry[]): void {
  writeJson(KEYS.history, list);
}

export function loadRecentSearches(): string[] {
  return readJson<string[]>(KEYS.recentSearches, []);
}

export function addRecentSearch(term: string): string[] {
  const clean = term.trim();
  if (!clean) return loadRecentSearches();
  const next = [clean, ...loadRecentSearches().filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 10);
  writeJson(KEYS.recentSearches, next);
  return next;
}

export function clearRecentSearches(): void {
  writeJson(KEYS.recentSearches, []);
}

// --- IndexedDB for Offline Chapters & Comics ---

const DB_NAME = 'viettruyen-offline-db';
const DB_VERSION = 1;
const STORE_CHAPTERS = 'chapters';
const STORE_COMICS = 'comics';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CHAPTERS)) {
        const store = db.createObjectStore(STORE_CHAPTERS, { keyPath: 'chapterSlug' });
        store.createIndex('comicSlug', 'comicSlug', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_COMICS)) {
        db.createObjectStore(STORE_COMICS, { keyPath: 'slug' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function idbReq<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getOfflineChapter(chapterSlug: string): Promise<OfflineChapterRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORE_CHAPTERS, 'readonly');
  return idbReq(tx.objectStore(STORE_CHAPTERS).get(chapterSlug));
}

export async function listOfflineChaptersMeta(): Promise<OfflineChapterMeta[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_CHAPTERS, 'readonly');
  const all = (await idbReq(tx.objectStore(STORE_CHAPTERS).getAll())) as OfflineChapterRecord[];
  return all
    .map(({ images: _images, ...meta }) => meta)
    .sort((a, b) => b.downloadedAt - a.downloadedAt);
}

export async function getOfflineComic(slug: string): Promise<OfflineComicRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORE_COMICS, 'readonly');
  return idbReq(tx.objectStore(STORE_COMICS).get(slug));
}

export async function listOfflineComics(): Promise<OfflineComicRecord[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_COMICS, 'readonly');
  return (await idbReq(tx.objectStore(STORE_COMICS).getAll())) as OfflineComicRecord[];
}

export async function saveOfflineComic(comic: ComicDetail): Promise<void> {
  // Đã có bìa từ lần tải chương trước thì dùng lại, không tải lại mỗi chương.
  const existing = await getOfflineComic(comic.slug).catch(() => undefined);
  let coverBlob: Blob | undefined =
    existing?.coverBlob && existing.coverUrl === comic.cover ? existing.coverBlob : undefined;
  if (!coverBlob && comic.cover) {
    try {
      coverBlob = await fetchImageBlobWithFallback(comic.cover, comic.fallbackCover);
    } catch {
      // optional cover blob
    }
  }
  const db = await openDb();
  const tx = db.transaction(STORE_COMICS, 'readwrite');
  const record: OfflineComicRecord = {
    slug: comic.slug,
    title: comic.title,
    coverUrl: comic.cover,
    coverBlob,
    author: comic.author,
    status: comic.status,
    genres: comic.genres,
    description: comic.description,
    chapters: comic.chapters,
    savedAt: Date.now(),
  };
  await idbReq(tx.objectStore(STORE_COMICS).put(record));
}

export async function deleteOfflineChapter(chapterSlug: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
  await idbReq(tx.objectStore(STORE_CHAPTERS).delete(chapterSlug));
}

export async function deleteOfflineComic(comicSlug: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_CHAPTERS, STORE_COMICS], 'readwrite');
  const chapStore = tx.objectStore(STORE_CHAPTERS);
  const all = (await idbReq(chapStore.index('comicSlug').getAllKeys(comicSlug))) as IDBValidKey[];
  for (const key of all) {
    chapStore.delete(key);
  }
  tx.objectStore(STORE_COMICS).delete(comicSlug);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllOfflineData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_CHAPTERS, STORE_COMICS], 'readwrite');
  tx.objectStore(STORE_CHAPTERS).clear();
  tx.objectStore(STORE_COMICS).clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const IMAGE_TIMEOUT_MS = 30000;
const IMAGE_ROUNDS = 4; // số vòng thử lại toàn bộ chuỗi nguồn cho 1 ảnh
const CHAPTER_CONCURRENCY = 4;

function abortError(): Error {
  return new DOMException('Đã hủy', 'AbortError');
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = window.setTimeout(done, ms);
    function done() {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }
    function onAbort() {
      window.clearTimeout(t);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Mất mạng (hoặc app vừa bị hệ điều hành treo khi chạy nền): đợi có mạng
// và app hiện lại rồi mới tải tiếp, thay vì đốt hết lượt thử lại.
function waitUntilReady(signal?: AbortSignal): Promise<void> {
  const ready = () => navigator.onLine && document.visibilityState === 'visible';
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const check = () => {
      if (!ready()) return;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    function cleanup() {
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
      signal?.removeEventListener('abort', onAbort);
    }
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Chỉ tính là "hủy" khi người dùng hủy; abort do timeout thì thử lại.
function isAbort(_err: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted);
}

async function fetchOnce(target: string, signal?: AbortSignal): Promise<Blob> {
  // Tự ghép timeout + hủy (AbortSignal.any chưa có trên iOS cũ).
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), IMAGE_TIMEOUT_MS);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(target, { referrerPolicy: 'no-referrer', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (!blob.size) throw new Error('Empty image');
    return blob;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function fetchImageBlobWithFallback(
  url: string,
  fallbackUrl?: string,
  signal?: AbortSignal
): Promise<Blob> {
  // CDN ảnh trả CORS "*" nên fetch thẳng được; lỗi mới đi qua proxy.
  // Mỗi request có timeout để một kết nối treo không chặn cả chương.
  const sources = imageSources(url, fallbackUrl);
  let lastErr: unknown = new Error('No image source');
  for (let round = 0; round < IMAGE_ROUNDS; round++) {
    if (round > 0) await sleepAbortable(800 * 2 ** (round - 1), signal);
    await waitUntilReady(signal);
    for (const target of sources) {
      try {
        return await fetchOnce(target, signal);
      } catch (err) {
        if (isAbort(err, signal)) throw abortError();
        lastErr = err;
      }
    }
  }
  throw lastErr;
}

export async function fetchChapterWithRetry(chapterSlug: string, signal?: AbortSignal) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleepAbortable(1500 * attempt, signal);
    await waitUntilReady(signal);
    try {
      return await fetchChapterContent(chapterSlug, signal);
    } catch (err) {
      if (isAbort(err, signal)) throw abortError();
      lastErr = err;
    }
  }
  throw lastErr;
}

export async function downloadChapterOffline(
  chapterSlug: string,
  comicInfo: { slug: string; title: string; cover: string; detail?: ComicDetail },
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
  preloaded?: ChapterContent
): Promise<OfflineChapterMeta> {
  const chapter = preloaded ?? (await fetchChapterWithRetry(chapterSlug, signal));
  const total = chapter.images.length;
  onProgress?.(0, total);

  const blobs: Blob[] = new Array(total);
  let completed = 0;
  let nextIdx = 0;
  let failure: unknown = null;

  const worker = async () => {
    while (nextIdx < total && !failure) {
      const current = nextIdx++;
      const img = chapter.images[current];
      try {
        blobs[current] = await fetchImageBlobWithFallback(img.url, img.fallbackUrl, signal);
      } catch (err) {
        failure = failure ?? err;
        return;
      }
      completed++;
      onProgress?.(completed, total);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CHAPTER_CONCURRENCY, total) }, () => worker())
  );
  if (failure) throw failure;
  if (signal?.aborted) throw abortError();

  const totalBytes = blobs.reduce((sum, b) => sum + b.size, 0);
  const record: OfflineChapterRecord = {
    chapterSlug: chapter.chapterSlug,
    comicSlug: comicInfo.slug || chapter.comicSlug,
    comicTitle: comicInfo.title || chapter.comicTitle,
    comicCoverUrl: comicInfo.cover,
    chapterTitle: chapter.chapterTitle,
    prevChapter: chapter.prevChapter,
    nextChapter: chapter.nextChapter,
    pageCount: total,
    totalBytes,
    downloadedAt: Date.now(),
    images: blobs,
  };

  const db = await openDb();
  const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
  await idbReq(tx.objectStore(STORE_CHAPTERS).put(record));

  if (comicInfo.detail) {
    await saveOfflineComic(comicInfo.detail).catch(() => {});
  }

  const { images: _imgs, ...meta } = record;
  return meta;
}

// Xin trình duyệt giữ dữ liệu offline lâu dài (không tự xóa khi máy thiếu
// bộ nhớ — iOS hay xóa dữ liệu web không được "persist").
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persisted && !(await navigator.storage.persisted())) {
      await navigator.storage.persist?.();
    }
  } catch {
    // không hỗ trợ thì thôi
  }
}

// Hàng đợi tải lưu lại để app bị đóng/giết khi chạy nền vẫn tải tiếp được.
const PENDING_DOWNLOADS_KEY = 'vt_pending_downloads_v1';

export interface PendingDownload {
  chapterSlug: string;
  comicInfo: { slug: string; title: string; cover: string };
  isBatch: boolean;
}

export function loadPendingDownloads(): PendingDownload[] {
  return readJson<PendingDownload[]>(PENDING_DOWNLOADS_KEY, []);
}

export function savePendingDownloads(items: PendingDownload[]): void {
  if (items.length === 0) {
    try {
      localStorage.removeItem(PENDING_DOWNLOADS_KEY);
    } catch {
      // ignore
    }
    return;
  }
  writeJson(PENDING_DOWNLOADS_KEY, items);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} ngày trước`;
  return new Date(timestamp).toLocaleDateString('vi-VN');
}
