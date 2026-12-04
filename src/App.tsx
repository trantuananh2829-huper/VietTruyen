import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { screenVariants, spring } from './lib/anim';
import { BookMarked, Compass, Search, Settings, WifiOff } from './components/icons';
import type {
  AppSettings,
  BatchDownloadProgress,
  ChapterContent,
  ComicDetail,
  DownloadProgress,
  FavoriteEntry,
  Genre,
  HistoryEntry,
  OfflineChapterMeta,
} from './types';
import { fetchComicDetail, fetchGenres } from './lib/api';
import {
  clearAllOfflineData,
  deleteOfflineChapter,
  deleteOfflineComic,
  downloadChapterOffline,
  fetchChapterWithRetry,
  getOfflineComic,
  saveOfflineComic,
  loadPendingDownloads,
  requestPersistentStorage,
  savePendingDownloads,
  listOfflineChaptersMeta,
  loadFavorites,
  loadHistory,
  loadSettings,
  saveFavorites,
  saveHistory,
  saveSettings,
} from './lib/storage';
import { ExploreView } from './components/ExploreView';
import {
  abortBackgroundFetches,
  bgFetchAvailable,
  listActiveBackgroundFetches,
  startBackgroundFetch,
  takeBackgroundFetchResults,
  type BgResult,
} from './lib/bgfetch';

// Code-split secondary screens: first load only ships Explore.
const loadSearch = () => import('./components/SearchView');
const loadLibrary = () => import('./components/LibraryView');
const loadSettingsView = () => import('./components/SettingsView');
const loadDetail = () => import('./components/ComicDetailView');
const loadReader = () => import('./components/ReaderView');
const SearchView = lazy(() => loadSearch().then((m) => ({ default: m.SearchView })));
const LibraryView = lazy(() => loadLibrary().then((m) => ({ default: m.LibraryView })));
const SettingsView = lazy(() => loadSettingsView().then((m) => ({ default: m.SettingsView })));
const ComicDetailView = lazy(() => loadDetail().then((m) => ({ default: m.ComicDetailView })));
const ReaderView = lazy(() => loadReader().then((m) => ({ default: m.ReaderView })));

type MainTab = 'explore' | 'search' | 'library' | 'settings';

type Route =
  | { kind: 'tab'; tab: MainTab }
  | { kind: 'comic'; slug: string }
  | { kind: 'read'; chapterSlug: string };

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  if (!raw || raw === 'explore') return { kind: 'tab', tab: 'explore' };
  if (raw === 'search' || raw === 'library' || raw === 'settings') {
    return { kind: 'tab', tab: raw };
  }
  if (raw.startsWith('comic/')) {
    return { kind: 'comic', slug: decodeURIComponent(raw.slice(6)) };
  }
  if (raw.startsWith('read/')) {
    return { kind: 'read', chapterSlug: decodeURIComponent(raw.slice(5)) };
  }
  return { kind: 'tab', tab: 'explore' };
}

function navigateTo(hash: string, replace = false) {
  const target = hash.startsWith('#') ? hash : `#${hash}`;
  if (window.location.hash === target) return;
  if (replace) {
    window.location.replace(target);
  } else {
    window.location.hash = target;
  }
}

type DownloadComicInfo = { slug: string; title: string; cover: string; detail?: ComicDetail };
type QueueItem = {
  chapterSlug: string;
  comicInfo: DownloadComicInfo;
  isBatch: boolean;
  retries?: number;
  // Bỏ qua Background Fetch (đã thử nền mà lỗi): tải bằng đường thường.
  noBg?: boolean;
};

// Số chương mỗi lượt tải nền (mỗi lượt là 1 thông báo của Android).
const BG_CHUNK_SIZE = 20;

// Giữ màn hình sáng khi đang tải: trên điện thoại, PWA bị treo JS ngay khi
// màn hình tắt/ứng dụng xuống nền, làm đứt các lượt tải đang chạy.
type WakeLockSentinelLike = { release: () => Promise<void>; released?: boolean };
let wakeLock: WakeLockSentinelLike | null = null;
async function acquireWakeLock() {
  try {
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    }).wakeLock;
    if (!wl || document.visibilityState !== 'visible') return;
    if (wakeLock && !wakeLock.released) return;
    wakeLock = await wl.request('screen');
  } catch {
    wakeLock = null;
  }
}
function releaseWakeLock() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseHash());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [favorites, setFavorites] = useState<FavoriteEntry[]>(() => loadFavorites());
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [offlineChapters, setOfflineChapters] = useState<OfflineChapterMeta[]>([]);
  const [offlineLoading, setOfflineLoading] = useState(true);
  const [downloads, setDownloads] = useState<Record<string, DownloadProgress>>({});
  const [batchDownload, setBatchDownload] = useState<BatchDownloadProgress | null>(null);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [selectedGenre, setSelectedGenre] = useState<Genre | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => navigator.onLine);
  const [toast, setToast] = useState('');
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const cachedComicRef = useRef<ComicDetail | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Hàng đợi tải offline: chạy tuần tự từng chương để không dội nguồn
  // (tải tất cả có thể là hàng trăm chương — tải song song sẽ lỗi / treo máy).
  const downloadQueueRef = useRef<QueueItem[]>([]);
  const currentDownloadRef = useRef<QueueItem | null>(null);
  const currentAbortRef = useRef<AbortController | null>(null);
  const queueRunningRef = useRef(false);
  const cancelBatchRef = useRef(false);
  const batchActiveRef = useRef(false);
  const batchTotalRef = useRef(0);
  const batchDoneRef = useRef(0);
  const batchFailedRef = useRef(0);
  const activeDownloadSlugsRef = useRef(new Set<string>());
  // Background Fetch: các lượt tải nền đang chạy (id → chương + truyện).
  const bgPendingRef = useRef(
    new Map<string, { slugs: string[]; comic: { slug: string; title: string; cover: string } }>()
  );
  const bgAvailableRef = useRef(false);
  const handedOffRef = useRef(new Set<string>());
  // Chương đang được chuyển sang tải nền: vẫn lưu trong hàng đợi cho tới khi
  // trình duyệt nhận xong, để app bị đóng giữa chừng không làm mất chương.
  const handingOffRef = useRef<QueueItem[]>([]);
  // Danh sách ảnh của các chương sắp tải (lấy trước) để chuyển sang tải
  // nền tức thì khi app xuống nền — lúc đó không kịp gọi API nữa.
  const chapterMetaRef = useRef(new Map<string, ChapterContent>());
  const prefetchingMetaRef = useRef(false);

  const persistQueue = useCallback(() => {
    const items = [
      ...handingOffRef.current,
      ...(currentDownloadRef.current && !handedOffRef.current.has(currentDownloadRef.current.chapterSlug)
        ? [currentDownloadRef.current]
        : []),
      ...downloadQueueRef.current,
    ].map(({ chapterSlug, comicInfo, isBatch }) => ({
      chapterSlug,
      comicInfo: { slug: comicInfo.slug, title: comicInfo.title, cover: comicInfo.cover },
      isBatch,
    }));
    savePendingDownloads(items);
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2800);
  }, []);

  // Sync theme to document & Android address bar
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', settings.theme === 'dark' ? '#171310' : '#f6efdc');
    }
    saveSettings(settings);
  }, [settings]);

  // Listen to hash navigation (enables native Android Back gesture)
  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Track online/offline & PWA install prompt
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onInstall);
    };
  }, []);

  // Prefetch split screens after first paint so navigation is instant and the
  // service worker caches them for offline reading.
  useEffect(() => {
    const id = window.setTimeout(() => {
      for (const load of [loadDetail, loadReader, loadSearch, loadLibrary, loadSettingsView]) {
        load().catch(() => {});
      }
    }, 1500);
    return () => window.clearTimeout(id);
  }, []);

  // Load genres and offline chapters metadata
  useEffect(() => {
    listOfflineChaptersMeta()
      .then(setOfflineChapters)
      .catch(() => {})
      .finally(() => setOfflineLoading(false));
    fetchGenres()
      .then(setGenres)
      .catch(() => {});
  }, []);

  const refreshOffline = useCallback(() => {
    listOfflineChaptersMeta()
      .then(setOfflineChapters)
      .catch(() => {});
  }, []);

  const offlineCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ch of offlineChapters) {
      counts[ch.comicSlug] = (counts[ch.comicSlug] || 0) + 1;
    }
    return counts;
  }, [offlineChapters]);

  const handleToggleFavorite = useCallback(
    (comic: ComicDetail) => {
      setFavorites((prev) => {
        const exists = prev.some((f) => f.slug === comic.slug);
        const next = exists
          ? prev.filter((f) => f.slug !== comic.slug)
          : [
              {
                slug: comic.slug,
                title: comic.title,
                cover: comic.cover,
                fallbackCover: comic.fallbackCover,
                latestChapter: comic.chapters[0]?.name,
                addedAt: Date.now(),
              },
              ...prev,
            ];
        saveFavorites(next);
        showToast(exists ? 'Đã bỏ theo dõi truyện' : 'Đã thêm vào danh sách theo dõi');
        return next;
      });
    },
    [showToast]
  );

  const handleSaveProgress = useCallback(
    (payload: {
      slug: string;
      title: string;
      cover: string;
      chapterSlug: string;
      chapterName: string;
      scrollPercent: number;
    }) => {
      setHistory((prev) => {
        const existing = prev.find((h) => h.slug === payload.slug);
        const readSet = new Set(existing?.readChapters || []);
        readSet.add(payload.chapterSlug);

        const updated: HistoryEntry = {
          slug: payload.slug,
          title: payload.title || existing?.title || payload.slug,
          cover: payload.cover || existing?.cover || '',
          fallbackCover: existing?.fallbackCover,
          chapterSlug: payload.chapterSlug,
          chapterName: payload.chapterName,
          scrollPercent: payload.scrollPercent,
          readChapters: Array.from(readSet),
          updatedAt: Date.now(),
        };

        const next = [updated, ...prev.filter((h) => h.slug !== payload.slug)].slice(0, 120);
        saveHistory(next);
        return next;
      });
    },
    []
  );

  const handleRemoveHistory = useCallback((slug: string) => {
    setHistory((prev) => {
      const next = prev.filter((h) => h.slug !== slug);
      saveHistory(next);
      return next;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    saveHistory([]);
  }, []);

  const updateBatchState = useCallback((currentSlug: string | null) => {
    setBatchDownload({
      total: batchTotalRef.current,
      done: batchDoneRef.current,
      failed: batchFailedRef.current,
      currentSlug,
      active: true,
      background: bgPendingRef.current.size > 0,
    });
  }, []);

  const finishBatchIfIdle = useCallback(() => {
    if (!batchActiveRef.current) return;
    if (queueRunningRef.current || downloadQueueRef.current.length > 0 || bgPendingRef.current.size > 0) {
      return;
    }
    const wasCancelled = cancelBatchRef.current;
    const done = batchDoneRef.current;
    const failed = batchFailedRef.current;
    const total = batchTotalRef.current;
    batchActiveRef.current = false;
    cancelBatchRef.current = false;
    batchTotalRef.current = 0;
    batchDoneRef.current = 0;
    batchFailedRef.current = 0;
    setBatchDownload(null);
    showToast(
      `Đã tải xong ${done}/${total} chương${failed > 0 ? `, lỗi ${failed} chương` : ''}${wasCancelled ? ' (đã hủy)' : ''}`
    );
  }, [showToast]);

  const prefetchQueueMeta = useCallback(async () => {
    if (!bgAvailableRef.current || prefetchingMetaRef.current) return;
    prefetchingMetaRef.current = true;
    try {
      const targets = downloadQueueRef.current
        .filter((q) => q.isBatch && !q.noBg && !chapterMetaRef.current.has(q.chapterSlug))
        .slice(0, BG_CHUNK_SIZE * 2);
      let next = 0;
      const worker = async () => {
        while (next < targets.length) {
          const slug = targets[next++].chapterSlug;
          try {
            chapterMetaRef.current.set(slug, await fetchChapterWithRetry(slug));
          } catch {
            // chưa lấy được thì lúc tải thường sẽ lấy lại
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    } finally {
      prefetchingMetaRef.current = false;
    }
  }, []);

  // Đợi lượt lấy danh sách ảnh đang chạy (tối đa 2,5s) để chuyển được
  // nhiều chương nhất có thể sang tải nền.
  const handOffReady = useCallback(async () => {
    const deadline = Date.now() + 2500;
    while (prefetchingMetaRef.current && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }, []);

  /**
   * App xuống nền (tắt màn hình, chuyển app) khi đang tải hàng loạt: giao
   * các chương còn lại cho Background Fetch để trình duyệt tải tiếp kể cả
   * khi app bị treo/đóng. Khi app mở, tải thường vẫn nhanh hơn nhiều.
   */
  const handOffToBackground = useCallback(async (): Promise<void> => {
    if (!bgAvailableRef.current || cancelBatchRef.current) return;
    const current = currentDownloadRef.current;
    const candidates = [
      ...(current?.isBatch && !current.noBg ? [current] : []),
      ...downloadQueueRef.current.filter((q) => q.isBatch && !q.noBg),
    ].filter((q) => chapterMetaRef.current.has(q.chapterSlug));
    if (candidates.length === 0) {
      // Chưa có chương nào sẵn danh sách ảnh: đợi lượt lấy trước rồi thử lại.
      if (!prefetchingMetaRef.current) return;
      await handOffReady();
      if (document.visibilityState !== 'hidden') return;
      const ready = downloadQueueRef.current.some(
        (q) => q.isBatch && !q.noBg && chapterMetaRef.current.has(q.chapterSlug)
      );
      return ready ? handOffToBackground() : undefined;
    }

    const handed = new Set(candidates.map((q) => q.chapterSlug));
    handed.forEach((slug) => handedOffRef.current.add(slug));
    handingOffRef.current = candidates;
    downloadQueueRef.current = downloadQueueRef.current.filter((q) => !handed.has(q.chapterSlug));
    if (current && handed.has(current.chapterSlug)) currentAbortRef.current?.abort();

    // Gom theo truyện, mỗi lượt tối đa BG_CHUNK_SIZE chương.
    const byComic = new Map<string, QueueItem[]>();
    for (const q of candidates) {
      const list = byComic.get(q.comicInfo.slug) ?? [];
      list.push(q);
      byComic.set(q.comicInfo.slug, list);
    }
    const failedBack: QueueItem[] = [];
    for (const items of byComic.values()) {
      const comicInfo = items[0].comicInfo;
      if (comicInfo.detail) void saveOfflineComic(comicInfo.detail).catch(() => {});
      const info = { slug: comicInfo.slug, title: comicInfo.title, cover: comicInfo.cover };
      for (let i = 0; i < items.length; i += BG_CHUNK_SIZE) {
        const chunk = items.slice(i, i + BG_CHUNK_SIZE);
        const contents = chunk.map((q) => chapterMetaRef.current.get(q.chapterSlug)!);
        const id = await startBackgroundFetch(info, contents);
        if (id) {
          bgPendingRef.current.set(id, { slugs: chunk.map((q) => q.chapterSlug), comic: info });
          // Trình duyệt đã nhận: bỏ khỏi hàng đợi đã lưu.
          const done = new Set(chunk.map((q) => q.chapterSlug));
          handingOffRef.current = handingOffRef.current.filter((q) => !done.has(q.chapterSlug));
          persistQueue();
        } else {
          failedBack.push(...chunk);
        }
      }
    }
    handingOffRef.current = [];
    for (const q of candidates) {
      handedOffRef.current.delete(q.chapterSlug);
      chapterMetaRef.current.delete(q.chapterSlug);
    }
    if (failedBack.length > 0) {
      // Trình duyệt từ chối tải nền: trả lại hàng đợi thường.
      bgAvailableRef.current = false;
      downloadQueueRef.current.unshift(...failedBack);
    }
    // Vẫn còn chương chưa có danh sách ảnh và app vẫn đang ẩn: lấy tiếp
    // rồi chuyển nốt sang tải nền (hệ điều hành cho chạy thêm được bao
    // lâu thì chuyển được bấy nhiêu; phần còn lại tải tiếp khi mở app).
    if (
      failedBack.length === 0 &&
      document.visibilityState === 'hidden' &&
      downloadQueueRef.current.some((q) => q.isBatch && !q.noBg)
    ) {
      await handOffReady();
      await prefetchQueueMeta();
      if (document.visibilityState === 'hidden') return handOffToBackground();
    }
    persistQueue();
    if (batchActiveRef.current) updateBatchState(null);
    if (downloadQueueRef.current.length > 0) void processDownloadQueue();
  }, [handOffReady, persistQueue, prefetchQueueMeta, updateBatchState]);

  const processDownloadQueue = useCallback(async () => {
    if (queueRunningRef.current) return;
    queueRunningRef.current = true;
    void acquireWakeLock();
    try {
      while (downloadQueueRef.current.length > 0) {
        if (cancelBatchRef.current) {
          // Hủy: bỏ các chương hàng loạt còn chờ, giữ lại chương lẻ (nếu có).
          downloadQueueRef.current = downloadQueueRef.current.filter((item) => {
            if (item.isBatch) {
              activeDownloadSlugsRef.current.delete(item.chapterSlug);
              return false;
            }
            return true;
          });
          persistQueue();
          if (downloadQueueRef.current.length === 0) break;
        }

        const item = downloadQueueRef.current.shift();
        if (!item) break;
        currentDownloadRef.current = item;
        persistQueue();
        const { chapterSlug, isBatch } = item;
        let { comicInfo } = item;
        // Hàng đợi khôi phục sau khi app bị đóng không có chi tiết truyện:
        // lấy lại 1 lần để tủ offline có danh sách chương.
        if (!comicInfo.detail && comicInfo.slug) {
          const saved = await getOfflineComic(comicInfo.slug).catch(() => undefined);
          if (!saved) {
            const detail = await fetchComicDetail(comicInfo.slug).catch(() => undefined);
            if (detail) {
              comicInfo = { ...comicInfo, detail };
              for (const q of downloadQueueRef.current) {
                if (q.comicInfo.slug === comicInfo.slug) q.comicInfo = comicInfo;
              }
            }
          }
        }
        const abort = new AbortController();
        currentAbortRef.current = abort;
        let requeued = false;
        void prefetchQueueMeta();
        if (batchActiveRef.current) updateBatchState(chapterSlug);
        setDownloads((prev) => ({
          ...prev,
          [chapterSlug]: { chapterSlug, done: 0, total: 0, status: 'downloading' },
        }));
        try {
          // Lấy danh sách ảnh trước (và giữ lại) để lỡ app xuống nền giữa
          // chừng thì chuyển ngay chương này sang tải nền được.
          let content = chapterMetaRef.current.get(chapterSlug);
          if (!content) {
            content = await fetchChapterWithRetry(chapterSlug, abort.signal);
            chapterMetaRef.current.set(chapterSlug, content);
          }
          await downloadChapterOffline(chapterSlug, comicInfo, (done, total) => {
            setDownloads((prev) => ({
              ...prev,
              [chapterSlug]: { chapterSlug, done, total, status: 'downloading' },
            }));
          }, abort.signal, content);
          if (isBatch) batchDoneRef.current += 1;
          refreshOffline();
          if (!isBatch) showToast('Đã tải chương để đọc offline');
        } catch (err) {
          const cancelled = abort.signal.aborted;
          // Lỗi mạng: cho chương xuống cuối hàng đợi thử thêm 1 lần.
          if (!cancelled && (item.retries ?? 0) < 1) {
            downloadQueueRef.current.push({ ...item, comicInfo, retries: (item.retries ?? 0) + 1 });
            requeued = true;
            continue;
          }
          if (cancelled) continue;
          if (isBatch) batchFailedRef.current += 1;
          if (!isBatch) {
            const msg = err instanceof Error ? err.message : 'Tải chương thất bại';
            showToast(`Lỗi tải offline: ${msg}`);
          }
        } finally {
          currentDownloadRef.current = null;
          currentAbortRef.current = null;
          // Chương đã giao cho tải nền thì vẫn tính là đang tải.
          if (!requeued && !handedOffRef.current.has(chapterSlug)) {
            activeDownloadSlugsRef.current.delete(chapterSlug);
            chapterMetaRef.current.delete(chapterSlug);
          }
          persistQueue();
          setDownloads((prev) => {
            const next = { ...prev };
            delete next[chapterSlug];
            return next;
          });
          if (batchActiveRef.current) updateBatchState(null);
        }
      }
    } finally {
      queueRunningRef.current = false;
      releaseWakeLock();
      persistQueue();
      finishBatchIfIdle();
    }
  }, [finishBatchIfIdle, persistQueue, prefetchQueueMeta, refreshOffline, showToast, updateBatchState]);

  /** Cho chương vào hàng đợi (bỏ trùng + bỏ chương đang tải). Trả về số chương được thêm. */
  const enqueueDownloads = useCallback(
    (
      chapterSlugs: string[],
      comicInfo: DownloadComicInfo,
      isBatch: boolean,
      noBg = false
    ): number => {
      const fresh = chapterSlugs.filter((slug) => {
        if (activeDownloadSlugsRef.current.has(slug)) return false;
        activeDownloadSlugsRef.current.add(slug);
        return true;
      });
      if (fresh.length === 0) return 0;
      if (isBatch || batchActiveRef.current) {
        if (!batchActiveRef.current) {
          batchActiveRef.current = true;
          batchTotalRef.current = 0;
          batchDoneRef.current = 0;
          batchFailedRef.current = 0;
        }
        batchTotalRef.current += fresh.length;
        updateBatchState(null);
      }
      downloadQueueRef.current.push(
        ...fresh.map((chapterSlug) => ({ chapterSlug, comicInfo, isBatch, noBg }))
      );
      persistQueue();
      void requestPersistentStorage();
      if (isBatch && !noBg) void prefetchQueueMeta();
      void processDownloadQueue();
      return fresh.length;
    },
    [persistQueue, prefetchQueueMeta, processDownloadQueue, updateBatchState]
  );

  const handleDownloadChapter = useCallback(
    async (chapterSlug: string, comicInfo: DownloadComicInfo) => {
      enqueueDownloads([chapterSlug], comicInfo, false);
    },
    [enqueueDownloads]
  );

  const handleDownloadChapters = useCallback(
    (chapterSlugs: string[], comicInfo: DownloadComicInfo) => {
      const added = enqueueDownloads(chapterSlugs, comicInfo, true);
      if (added === 0) showToast('Các chương này đã tải hoặc đang tải rồi');
    },
    [enqueueDownloads, showToast]
  );

  const handleCancelBatchDownload = useCallback(() => {
    cancelBatchRef.current = true;
    if (currentDownloadRef.current?.isBatch) currentAbortRef.current?.abort();
    void abortBackgroundFetches(Array.from(bgPendingRef.current.keys()));
  }, []);

  // Kết quả 1 lượt tải nền (service worker đã lưu các chương đủ ảnh).
  const handleBgResult = useCallback(
    (result: BgResult) => {
      const tracked = bgPendingRef.current.get(result.id);
      bgPendingRef.current.delete(result.id);
      const comic = tracked?.comic ?? result.comic;
      for (const slug of result.done) {
        activeDownloadSlugsRef.current.delete(slug);
        if (tracked && batchActiveRef.current) batchDoneRef.current += 1;
      }
      if (result.aborted) {
        for (const slug of tracked?.slugs ?? []) activeDownloadSlugsRef.current.delete(slug);
      } else if (result.failed.length > 0 && comic) {
        if (tracked) {
          // Chương thiếu ảnh: tải lại bằng đường thường (có URL dự phòng + proxy).
          downloadQueueRef.current.push(
            ...result.failed.map((chapterSlug) => ({
              chapterSlug,
              comicInfo: comic,
              isBatch: true,
              noBg: true,
            }))
          );
          persistQueue();
        } else {
          enqueueDownloads(result.failed, comic, true, true);
        }
      }
      if (result.done.length > 0) refreshOffline();
      if (batchActiveRef.current) updateBatchState(null);
      if (downloadQueueRef.current.length > 0) void processDownloadQueue();
      finishBatchIfIdle();
    },
    [enqueueDownloads, finishBatchIfIdle, persistQueue, processDownloadQueue, refreshOffline, updateBatchState]
  );

  const sweepBgResultsRef = useRef<Promise<void> | null>(null);
  const sweepBgResults = useCallback(() => {
    // Một lượt quét tại một thời điểm để không xử lý trùng kết quả.
    if (sweepBgResultsRef.current) return sweepBgResultsRef.current;
    sweepBgResultsRef.current = takeBackgroundFetchResults()
      .then((results) => results.forEach(handleBgResult))
      .catch(() => {})
      .finally(() => {
        sweepBgResultsRef.current = null;
      });
    return sweepBgResultsRef.current;
  }, [handleBgResult]);

  // App mở lại (sau khi bị hệ điều hành đóng khi chạy nền): nhận kết quả
  // các lượt tải nền đã xong, theo dõi các lượt còn chạy, rồi tải tiếp các
  // chương còn dở trong hàng đợi đã lưu.
  useEffect(() => {
    void (async () => {
      bgAvailableRef.current = await bgFetchAvailable();
      await sweepBgResults();
      const active = await listActiveBackgroundFetches().catch(() => []);
      let added = 0;
      for (const m of active) {
        if (bgPendingRef.current.has(m.id)) continue;
        const slugs = m.chapters.map((c) => c.chapterSlug);
        slugs.forEach((slug) => activeDownloadSlugsRef.current.add(slug));
        bgPendingRef.current.set(m.id, { slugs, comic: m.comic });
        if (!batchActiveRef.current) {
          batchActiveRef.current = true;
          batchTotalRef.current = 0;
          batchDoneRef.current = 0;
          batchFailedRef.current = 0;
        }
        batchTotalRef.current += slugs.length;
        added += slugs.length;
      }
      if (added > 0) updateBatchState(null);

      // Chương đã nằm trong lượt tải nền sẽ bị bỏ qua (trùng).
      const pending = loadPendingDownloads();
      if (pending.length > 0) {
        const groups = new Map<string, { info: DownloadComicInfo; batch: string[]; single: string[] }>();
        for (const p of pending) {
          const key = p.comicInfo.slug;
          const g = groups.get(key) ?? { info: p.comicInfo, batch: [], single: [] };
          (p.isBatch ? g.batch : g.single).push(p.chapterSlug);
          groups.set(key, g);
        }
        let resumed = 0;
        for (const g of groups.values()) {
          if (g.batch.length) resumed += enqueueDownloads(g.batch, g.info, true);
          if (g.single.length) resumed += enqueueDownloads(g.single, g.info, false);
        }
        if (resumed > 0) showToast(`Tiếp tục tải ${resumed} chương còn dở`);
        else persistQueue();
      }
    })();

    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'bgfetch-complete') void sweepBgResults();
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, []);

  // App xuống nền giữa lúc tải hàng loạt: chuyển phần còn lại sang tải nền.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden' && queueRunningRef.current) {
        void handOffToBackground();
      }
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, [handOffToBackground]);

  // Màn hình bật lại: xin giữ sáng lại (wake lock tự mất khi ẩn app) và
  // nhận kết quả tải nền có thể đã về trong lúc app bị treo.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (queueRunningRef.current) void acquireWakeLock();
      void sweepBgResults();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [sweepBgResults]);

  const handleDeleteOfflineChapter = useCallback(
    async (chapterSlug: string) => {
      await deleteOfflineChapter(chapterSlug);
      refreshOffline();
      showToast('Đã xóa chương offline');
    },
    [refreshOffline, showToast]
  );

  const handleDeleteOfflineChapters = useCallback(
    async (chapterSlugs: string[]) => {
      for (const slug of chapterSlugs) await deleteOfflineChapter(slug);
      refreshOffline();
      showToast(`Đã xóa ${chapterSlugs.length} chương offline`);
    },
    [refreshOffline, showToast]
  );

  const handleMarkChapters = useCallback(
    (comic: ComicDetail, chapterSlugs: string[], read: boolean) => {
      setHistory((prev) => {
        const existing = prev.find((h) => h.slug === comic.slug);
        const readSet = new Set(existing?.readChapters || []);
        for (const slug of chapterSlugs) {
          if (read) readSet.add(slug);
          else readSet.delete(slug);
        }
        let next: HistoryEntry[];
        if (existing) {
          next = prev.map((h) =>
            h.slug === comic.slug ? { ...h, readChapters: Array.from(readSet) } : h
          );
        } else if (read) {
          // No history yet: resume point becomes the newest chapter just marked.
          const newest = comic.chapters.find((c) => readSet.has(c.slug));
          if (!newest) return prev;
          next = [
            {
              slug: comic.slug,
              title: comic.title,
              cover: comic.cover,
              fallbackCover: comic.fallbackCover,
              chapterSlug: newest.slug,
              chapterName: newest.name,
              scrollPercent: 100,
              readChapters: Array.from(readSet),
              updatedAt: Date.now(),
            },
            ...prev,
          ].slice(0, 120);
        } else {
          return prev;
        }
        saveHistory(next);
        return next;
      });
      showToast(`Đã đánh dấu ${chapterSlugs.length} chương là ${read ? 'đã đọc' : 'chưa đọc'}`);
    },
    [showToast]
  );

  const handleDeleteOfflineComic = useCallback(
    async (comicSlug: string) => {
      await deleteOfflineComic(comicSlug);
      refreshOffline();
      showToast('Đã xóa dữ liệu offline của truyện');
    },
    [refreshOffline, showToast]
  );

  const handleClearAllOffline = useCallback(async () => {
    await clearAllOfflineData();
    refreshOffline();
  }, [refreshOffline]);

  const handleInstallPwa = useCallback(async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  }, [deferredPrompt]);

  const handleImportBackup = useCallback(
    (data: { favorites?: FavoriteEntry[]; history?: HistoryEntry[] }) => {
      if (Array.isArray(data.favorites)) {
        setFavorites(data.favorites);
        saveFavorites(data.favorites);
      }
      if (Array.isArray(data.history)) {
        setHistory(data.history);
        saveHistory(data.history);
      }
    },
    []
  );

  const openComic = useCallback((slug: string) => {
    navigateTo(`comic/${encodeURIComponent(slug)}`);
  }, []);

  const openChapter = useCallback((chapterSlug: string, comic?: ComicDetail) => {
    if (comic) cachedComicRef.current = comic;
    navigateTo(`read/${encodeURIComponent(chapterSlug)}`);
  }, []);

  const navigateChapterInReader = useCallback((chapterSlug: string) => {
    navigateTo(`read/${encodeURIComponent(chapterSlug)}`, true);
  }, []);

  const goBackFromDetail = useCallback(() => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      navigateTo('explore', true);
    }
  }, []);

  const goBackFromReader = useCallback((comicSlug?: string) => {
    if (comicSlug) {
      navigateTo(`comic/${encodeURIComponent(comicSlug)}`, true);
    } else if (window.history.length > 1) {
      window.history.back();
    } else {
      navigateTo('explore', true);
    }
  }, []);

  const activeTab: MainTab = route.kind === 'tab' ? route.tab : 'explore';
  const reduced = useReducedMotion();
  const routeKey =
    route.kind === 'tab'
      ? `tab-${route.tab}`
      : route.kind === 'comic'
        ? `comic-${route.slug}`
        : `read-${route.chapterSlug}`;

  const navItems: { id: MainTab; label: string; icon: ReactNode; hash: string }[] = [
    { id: 'explore', label: 'Lượn lờ', icon: <Compass size={21} />, hash: 'explore' },
    { id: 'search', label: 'Tìm truyện', icon: <Search size={21} />, hash: 'search' },
    { id: 'library', label: 'Tủ truyện', icon: <BookMarked size={21} />, hash: 'library' },
    { id: 'settings', label: 'Chỉnh chọt', icon: <Settings size={21} />, hash: 'settings' },
  ];

  return (
    <div className="app-shell">
      <AnimatePresence>
        {!isOnline && (
          <motion.div
            className="global-offline-bar"
            initial={reduced ? false : { y: '-100%', opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduced ? undefined : { y: '-100%', opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
          >
            <WifiOff size={14} />
            Đang ngoại tuyến — bạn vẫn đọc được các chương trong Tủ truyện → Đã tải
          </motion.div>
        )}
      </AnimatePresence>

      {/* Entrance-only transition: waiting for the old screen's exit made navigation feel laggy. */}
        <motion.div
          key={routeKey}
          variants={screenVariants}
          initial={reduced ? false : 'hidden'}
          animate={reduced ? undefined : 'show'}
        >
      <Suspense fallback={null}>
      {route.kind === 'tab' && route.tab === 'explore' && (
        <ExploreView
          genres={genres}
          selectedGenre={selectedGenre}
          onClearGenre={() => setSelectedGenre(null)}
          onSelectGenre={setSelectedGenre}
          latestHistory={history[0] || null}
          offlineCounts={offlineCounts}
          isOnline={isOnline}
          theme={settings.theme}
          onToggleTheme={() =>
            setSettings((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }))
          }
          onOpenComic={openComic}
          onResumeChapter={(chapSlug) => openChapter(chapSlug)}
        />
      )}

      {route.kind === 'tab' && route.tab === 'search' && (
        <SearchView
          genres={genres}
          offlineCounts={offlineCounts}
          onOpenComic={openComic}
          onPickGenre={(g) => {
            setSelectedGenre(g);
            navigateTo('explore');
          }}
        />
      )}

      {route.kind === 'tab' && route.tab === 'library' && (
        <LibraryView
          favorites={favorites}
          history={history}
          offlineChapters={offlineChapters}
          offlineLoading={offlineLoading}
          onOpenComic={openComic}
          onOpenChapter={(chapSlug) => openChapter(chapSlug)}
          onRemoveHistory={handleRemoveHistory}
          onClearHistory={handleClearHistory}
          onDeleteOfflineChapter={handleDeleteOfflineChapter}
          onDeleteOfflineComic={handleDeleteOfflineComic}
        />
      )}

      {route.kind === 'tab' && route.tab === 'settings' && (
        <SettingsView
          settings={settings}
          onUpdateSettings={setSettings}
          favorites={favorites}
          history={history}
          offlineChapters={offlineChapters}
          canInstallPwa={Boolean(deferredPrompt)}
          onInstallPwa={handleInstallPwa}
          onClearHistory={handleClearHistory}
          onClearOffline={handleClearAllOffline}
          onImportBackup={handleImportBackup}
        />
      )}

      {route.kind === 'comic' && (
        <ComicDetailView
          slug={route.slug}
          isFavorite={favorites.some((f) => f.slug === route.slug)}
          historyEntry={history.find((h) => h.slug === route.slug)}
          offlineChapters={offlineChapters}
          downloads={downloads}
          batchDownload={batchDownload}
          onBack={goBackFromDetail}
          onToggleFavorite={handleToggleFavorite}
          onOpenChapter={(chapSlug, comic) => openChapter(chapSlug, comic)}
          onDownloadChapter={(chapSlug, comic) =>
            handleDownloadChapter(chapSlug, {
              slug: comic.slug,
              title: comic.title,
              cover: comic.cover,
              detail: comic,
            })
          }
          onDownloadChapters={(chapSlugs, comic) =>
            handleDownloadChapters(chapSlugs, {
              slug: comic.slug,
              title: comic.title,
              cover: comic.cover,
              detail: comic,
            })
          }
          onCancelBatchDownload={handleCancelBatchDownload}
          onDeleteOfflineChapter={handleDeleteOfflineChapter}
          onDeleteOfflineChapters={handleDeleteOfflineChapters}
          onMarkChapters={handleMarkChapters}
          onSelectGenre={(g) => {
            setSelectedGenre(g);
            navigateTo('explore');
          }}
        />
      )}

      {route.kind === 'read' && (
        <ReaderView
          chapterSlug={route.chapterSlug}
          cachedComic={cachedComicRef.current}
          historyEntry={history.find(
            (h) =>
              h.chapterSlug === route.chapterSlug ||
              route.chapterSlug.startsWith(`${h.slug}-chap-`)
          )}
          settings={settings}
          offlineChapters={offlineChapters}
          downloads={downloads}
          onUpdateSettings={setSettings}
          onBack={goBackFromReader}
          onNavigateChapter={navigateChapterInReader}
          onSaveProgress={handleSaveProgress}
          onDownloadChapter={handleDownloadChapter}
        />
      )}
      </Suspense>
        </motion.div>

      {route.kind === 'tab' && (
        <nav className="bottom-nav" aria-label="Điều hướng chính">
          {navItems.map((item) => (
            <motion.button
              key={item.id}
              type="button"
              className={`nav-item ${activeTab === item.id ? 'nav-item-active' : ''}`}
              onClick={() => navigateTo(item.hash)}
              whileTap={reduced ? undefined : { scale: 0.94 }}
              transition={spring}
            >
              {activeTab === item.id && (
                <motion.span
                  layoutId="nav-pill"
                  className="anim-pill anim-pill-nav"
                  transition={spring}
                />
              )}
              <span className="anim-pill-content-col">
                {item.icon}
                <span>{item.label}</span>
              </span>
            </motion.button>
          ))}
        </nav>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            className="floating-toast"
            role="status"
            initial={reduced ? false : { opacity: 0, y: 16, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={reduced ? undefined : { opacity: 0, y: 8, x: '-50%' }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
