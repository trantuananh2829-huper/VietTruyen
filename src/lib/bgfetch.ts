// Background Fetch (Chrome Android): trình duyệt tự tải ảnh chương kể cả khi
// app đã xuống nền hoặc bị đóng, có thông báo tiến độ của hệ thống. Service
// worker (public/sw.js) ghi kết quả vào IndexedDB khi tải xong.
//
// Trao đổi với service worker qua Cache Storage:
//   /__bgfetch/<id>         manifest: chương nào gồm những ảnh nào
//   /__bgfetch-result/<id>  kết quả: chương nào đã lưu, chương nào lỗi

import type { ChapterContent } from '../types';

export const BG_CACHE = 'viettruyen-bgfetch';
const MANIFEST_PREFIX = '/__bgfetch/';
const RESULT_PREFIX = '/__bgfetch-result/';

export interface BgChapter {
  chapterSlug: string;
  comicSlug: string;
  comicTitle: string;
  comicCoverUrl: string;
  chapterTitle: string;
  prevChapter: string | null;
  nextChapter: string | null;
  urls: string[];
}

export interface BgManifest {
  id: string;
  comic: { slug: string; title: string; cover: string };
  chapters: BgChapter[];
}

export interface BgResult {
  id: string;
  comic?: { slug: string; title: string; cover: string };
  done: string[];
  failed: string[];
  aborted?: boolean;
}

interface BgFetchRegistration {
  id: string;
  abort: () => Promise<boolean>;
}

interface BgFetchManager {
  fetch: (
    id: string,
    requests: Request[],
    options?: { title?: string; icons?: { src: string; sizes: string; type: string }[]; downloadTotal?: number }
  ) => Promise<BgFetchRegistration>;
  get: (id: string) => Promise<BgFetchRegistration | undefined>;
  getIds: () => Promise<string[]>;
}

async function getManager(): Promise<BgFetchManager | null> {
  if (!import.meta.env.PROD) return null;
  if (!('serviceWorker' in navigator) || !('BackgroundFetchManager' in window)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.active) return null;
    return (reg as ServiceWorkerRegistration & { backgroundFetch?: BgFetchManager }).backgroundFetch ?? null;
  } catch {
    return null;
  }
}

export async function bgFetchAvailable(): Promise<boolean> {
  return (await getManager()) !== null;
}

/** Đăng ký 1 lượt tải nền cho nhiều chương. Trả về id, hoặc null nếu không dùng được. */
export async function startBackgroundFetch(
  comic: { slug: string; title: string; cover: string },
  chapters: ChapterContent[]
): Promise<string | null> {
  const manager = await getManager();
  if (!manager || chapters.length === 0) return null;

  const id = `vt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const manifest: BgManifest = {
    id,
    comic,
    chapters: chapters.map((ch) => ({
      chapterSlug: ch.chapterSlug,
      comicSlug: comic.slug || ch.comicSlug,
      comicTitle: comic.title || ch.comicTitle,
      comicCoverUrl: comic.cover,
      chapterTitle: ch.chapterTitle,
      prevChapter: ch.prevChapter,
      nextChapter: ch.nextChapter,
      urls: ch.images.map((img) => img.url),
    })),
  };

  // Cùng 1 URL không được xuất hiện 2 lần trong 1 lượt tải nền.
  const urls = Array.from(new Set(manifest.chapters.flatMap((c) => c.urls)));
  const cache = await caches.open(BG_CACHE);
  await cache.put(MANIFEST_PREFIX + id, new Response(JSON.stringify(manifest)));

  try {
    await manager.fetch(
      id,
      urls.map((u) => new Request(u, { mode: 'cors', referrerPolicy: 'no-referrer' })),
      {
        title:
          chapters.length === 1
            ? `${comic.title} • ${chapters[0].chapterTitle}`
            : `${comic.title} • ${chapters.length} chương`,
        icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
      }
    );
    return id;
  } catch {
    await cache.delete(MANIFEST_PREFIX + id);
    return null;
  }
}

/** Các lượt tải nền đang chạy (kể cả từ lần mở app trước). */
export async function listActiveBackgroundFetches(): Promise<BgManifest[]> {
  const manager = await getManager();
  if (!manager) return [];
  const ids = await manager.getIds().catch(() => [] as string[]);
  const cache = await caches.open(BG_CACHE);
  const out: BgManifest[] = [];
  for (const id of ids) {
    const res = await cache.match(MANIFEST_PREFIX + id);
    if (res) out.push((await res.json()) as BgManifest);
  }
  return out;
}

/** Lấy (và xóa) kết quả các lượt tải nền đã xong mà app chưa xử lý. */
export async function takeBackgroundFetchResults(): Promise<BgResult[]> {
  if (!('caches' in window)) return [];
  const cache = await caches.open(BG_CACHE);
  const out: BgResult[] = [];
  for (const req of await cache.keys()) {
    if (!new URL(req.url).pathname.startsWith(RESULT_PREFIX)) continue;
    const res = await cache.match(req);
    await cache.delete(req);
    if (res) out.push((await res.json()) as BgResult);
  }
  return out;
}

export async function abortBackgroundFetches(ids: string[]): Promise<void> {
  const manager = await getManager();
  if (!manager) return;
  await Promise.all(
    ids.map(async (id) => {
      const reg = await manager.get(id).catch(() => undefined);
      await reg?.abort().catch(() => false);
    })
  );
}
