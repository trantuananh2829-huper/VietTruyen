import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Pressable, SheetMotion, Switch, spring } from '../lib/anim';
import { ArrowLeft, Check, CheckCircle2, ChevronLeft, ChevronRight, Download, List, Loader2, Megaphone, Moon, RefreshCw, Settings2, Sun, WifiOff, X } from './icons';
import type {
  AppSettings,
  ChapterItem,
  ComicDetail,
  DownloadProgress,
  HistoryEntry,
  OfflineChapterMeta,
} from '../types';
import { fetchChapterContent, fetchComicDetail, imageSources } from '../lib/api';
import { getOfflineChapter, getOfflineComic } from '../lib/storage';
import { ChapterRowSkeleton, ReaderPageSkeleton } from './Skeleton';

const PROMO_ASPECT = 1.9; // ảnh quảng cáo/banner ngang ở đầu hoặc cuối chương
const MAX_AUTO_RETRIES = 3;
const MAX_LOADED_CHAPTERS = 3; // tối đa số chương giữ trong DOM khi đọc liền mạch

interface ReaderViewProps {
  chapterSlug: string;
  cachedComic: ComicDetail | null;
  historyEntry?: HistoryEntry;
  settings: AppSettings;
  offlineChapters: OfflineChapterMeta[];
  downloads: Record<string, DownloadProgress>;
  onUpdateSettings: (next: AppSettings) => void;
  onBack: (comicSlug?: string) => void;
  onNavigateChapter: (chapterSlug: string) => void;
  onSaveProgress: (payload: {
    slug: string;
    title: string;
    cover: string;
    chapterSlug: string;
    chapterName: string;
    scrollPercent: number;
  }) => void;
  onDownloadChapter: (
    chapterSlug: string,
    comic: { slug: string; title: string; cover: string; detail?: ComicDetail }
  ) => void;
}

interface RenderImage {
  index: number;
  // Nguồn ảnh theo thứ tự ưu tiên: CDN trực tiếp → URL dự phòng → proxy.
  sources: string[];
}

interface LoadedChapter {
  chapterSlug: string;
  comicSlug: string;
  comicTitle: string;
  comicCover: string;
  chapterTitle: string;
  prevChapter: string | null;
  nextChapter: string | null;
  images: RenderImage[];
  isOffline: boolean;
  blobUrls: string[];
}

function ReaderPageImage({
  image,
  chapterSlug,
  totalImages,
  onVisible,
  onMeasure,
}: {
  image: RenderImage;
  chapterSlug: string;
  totalImages: number;
  onVisible: (chapterSlug: string, index: number) => void;
  onMeasure: (chapterSlug: string, index: number, height: number) => void;
}) {
  const sourcesKey = image.sources.join('\n');
  const [sourceIdx, setSourceIdx] = useState(0);
  const [src, setSrc] = useState(image.sources[0] ?? '');
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [autoRetries, setAutoRetries] = useState(0);
  // Đổi key để gắn lại thẻ <img> (tải lại) mà không phải đổi URL — giữ URL
  // sạch để vẫn trúng cache của CDN.
  const [attempt, setAttempt] = useState(0);
  const [promoCollapsed, setPromoCollapsed] = useState(false);
  const [promoChecked, setPromoChecked] = useState(false);
  const elRef = useRef<HTMLDivElement | null>(null);
  const retryTimerRef = useRef<number | null>(null);

  // Trang quảng cáo của nhóm dịch thường là banner ngang nằm ở 2 trang đầu
  // hoặc trang cuối của chương — thu gọn lại, người đọc bấm để xem nếu muốn.
  const isEdgePage = image.index < 2 || image.index === totalImages - 1;

  useEffect(() => {
    setSourceIdx(0);
    setSrc(image.sources[0] ?? '');
    setFailed(false);
    setLoaded(false);
    setAutoRetries(0);
    setPromoCollapsed(false);
    setPromoChecked(false);
    return () => {
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, [sourcesKey]);

  // Đo chiều cao thật của trang khi ảnh đã về (hoặc khi thu gọn quảng cáo):
  // dùng để bù cuộn khi chương cũ phía trên bị bỏ khỏi DOM. Không đo bằng
  // getBoundingClientRect lúc bỏ chương vì content-visibility có thể chỉ
  // còn giữ chiều cao ước lượng cho trang ngoài màn hình.
  useEffect(() => {
    const node = elRef.current;
    if (!node) return;
    const h = node.offsetHeight;
    if (h > 0) onMeasure(chapterSlug, image.index, h);
  }, [loaded, promoCollapsed, failed, chapterSlug, image.index, onMeasure]);

  useEffect(() => {
    const node = elRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onVisible(chapterSlug, image.index);
        }
      },
      { rootMargin: '-40% 0px -40% 0px', threshold: 0 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [chapterSlug, image.index, onVisible]);

  const handleError = () => {
    if (sourceIdx + 1 < image.sources.length) {
      setSourceIdx(sourceIdx + 1);
      setSrc(image.sources[sourceIdx + 1]);
      return;
    }
    // Hết nguồn: tự thử lại từ đầu chuỗi tối đa 3 lần (1,5s → 3s → 6s)
    // trước khi hiện nút "Tải lại". Đang mất mạng thì đợi có mạng mới thử.
    if (autoRetries < MAX_AUTO_RETRIES) {
      const delay = 1500 * 2 ** autoRetries;
      setAutoRetries(autoRetries + 1);
      const restart = () => {
        setSourceIdx(0);
        setSrc(image.sources[0] ?? '');
        setAttempt((a) => a + 1);
      };
      retryTimerRef.current = window.setTimeout(() => {
        if (navigator.onLine) restart();
        else window.addEventListener('online', restart, { once: true });
      }, delay);
      return;
    }
    setFailed(true);
  };

  const handleRetry = () => {
    setFailed(false);
    setLoaded(false);
    setAutoRetries(0);
    setRetryCount((c) => c + 1);
    // Thử lại từ đầu chuỗi nguồn (CDN trực tiếp trước).
    setSourceIdx(0);
    setSrc(image.sources[0] ?? '');
    setAttempt((a) => a + 1);
  };

  // Có mạng lại thì tự tải lại các trang đã báo lỗi.
  useEffect(() => {
    if (!failed) return;
    window.addEventListener('online', handleRetry);
    return () => window.removeEventListener('online', handleRetry);
  }, [failed]);

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    setLoaded(true);
    if (promoChecked || !isEdgePage) return;
    setPromoChecked(true);
    const img = e.currentTarget;
    if (
      img.naturalWidth > 0 &&
      img.naturalHeight > 0 &&
      img.naturalWidth / img.naturalHeight >= PROMO_ASPECT
    ) {
      setPromoCollapsed(true);
    }
  };

  return (
    // Plain div: a per-page scroll animation fought with scrolling; the image
    // already fades in via CSS once loaded.
    <div
      ref={elRef}
      className="reader-page-wrap"
      data-chapter={chapterSlug}
      data-page={image.index}
    >
      {failed ? (
        <div className="reader-img-error">
          <p>Không tải được trang {image.index + 1}</p>
          <Pressable
            className="btn-secondary btn-sm"
            onClick={(e) => {
              e.stopPropagation();
              handleRetry();
            }}
          >
            <RefreshCw size={14} />
            Tải lại ({retryCount})
          </Pressable>
        </div>
      ) : promoCollapsed ? (
        <button
          type="button"
          className="promo-collapsed"
          onClick={(e) => {
            e.stopPropagation();
            setPromoCollapsed(false);
          }}
        >
          <Megaphone size={14} />
          Trang quảng cáo — bấm để xem
        </button>
      ) : (
        <>
          {!loaded && <div className="skeleton-box reader-page-skeleton" aria-hidden="true" />}
          <img
            key={attempt}
            src={src}
            alt={`Trang ${image.index + 1}`}
            loading={image.index < 2 ? 'eager' : 'lazy'}
            fetchPriority={image.index === 0 ? 'high' : undefined}
            decoding="async"
            className={`reader-page-img ${loaded ? 'is-loaded' : 'is-loading'}`}
            onLoad={handleLoad}
            onError={handleError}
          />
        </>
      )}
    </div>
  );
}

export function ReaderView({
  chapterSlug,
  cachedComic,
  historyEntry,
  settings,
  offlineChapters,
  downloads,
  onUpdateSettings,
  onBack,
  onNavigateChapter,
  onSaveProgress,
  onDownloadChapter,
}: ReaderViewProps) {
  // Hàng đợi chương đang đọc: chương hiện tại + các chương sau được nối sẵn
  // để đọc liền mạch, không chuyển trang khi hết chương.
  const [chapters, setChapters] = useState<LoadedChapter[]>([]);
  const [chaptersList, setChaptersList] = useState<ChapterItem[]>(cachedComic?.chapters || []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hudVisible, setHudVisible] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeSlug, setActiveSlug] = useState(chapterSlug);
  // Chương sau đang được nối (prefetch đang chạy): hiện skeleton nối chương
  // ở cuối canvas thay vì để đoạn trắng. null khi không nối gì.
  const [joiningSlug, setJoiningSlug] = useState<string | null>(null);
  const reduced = useReducedMotion();

  const chaptersRef = useRef<LoadedChapter[]>([]);
  const activeSlugRef = useRef(chapterSlug);
  const loadingSlugsRef = useRef<Set<string>>(new Set());
  const failedPrefetchRef = useRef<Set<string>>(new Set());
  const sectionRefs = useRef(new Map<string, HTMLElement | null>());
  // Chiều cao thật từng trang đã đo được (khi ảnh về): dùng để bù cuộn
  // khi bỏ chương cũ — không đo lúc bỏ vì content-visibility chỉ còn
  // chiều cao ước lượng cho trang ngoài màn hình.
  const pageHeightsRef = useRef(new Map<string, number>());
  const progressRef = useRef({
    slug: '',
    title: '',
    cover: '',
    chapterSlug,
    chapterName: '',
    scrollPercent: 0,
  });
  const blobUrlsRef = useRef<string[]>([]);
  const restoredRef = useRef(false);
  const lastScrollYRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const pendingScrollRef = useRef<string | null>(null);
  const prevActiveRef = useRef<string | null>(null);

  if (!prefetchAbortRef.current) {
    prefetchAbortRef.current = new AbortController();
  }

  const activeChapter =
    chapters.find((c) => c.chapterSlug === activeSlug) ?? chapters[0] ?? null;
  const lastChapter = chapters[chapters.length - 1] ?? null;
  // Thẻ kết chương chỉ hiện khi đã hết truyện, hoặc khi tắt đọc liền mạch,
  // hoặc khi nối chương sau thất bại (để người đọc vẫn bấm "Chương sau" được).
  const showEndCard =
    lastChapter != null &&
    (!settings.autoNextChapter ||
      !lastChapter.nextChapter ||
      failedPrefetchRef.current.has(lastChapter.nextChapter));

  const scrollToChapterStart = useCallback((slug: string) => {
    const el = sectionRefs.current.get(slug);
    if (!el) return;
    const y = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: y, behavior: 'smooth' });
  }, []);

  const cleanupBlobs = useCallback(() => {
    for (const url of blobUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    blobUrlsRef.current = [];
  }, []);

  const loadChapterData = useCallback(
    async (slug: string, signal: AbortSignal): Promise<LoadedChapter | null> => {
      if (signal.aborted) return null;
      // 1. Ưu tiên chương đã tải offline
      const offlineRec = await getOfflineChapter(slug);
      if (offlineRec && offlineRec.images.length > 0) {
        if (signal.aborted) return null;
        const urls = offlineRec.images.map((blob) => URL.createObjectURL(blob));
        blobUrlsRef.current.push(...urls);
        return {
          chapterSlug: offlineRec.chapterSlug,
          comicSlug: offlineRec.comicSlug,
          comicTitle: offlineRec.comicTitle,
          comicCover: offlineRec.comicCoverUrl,
          chapterTitle: offlineRec.chapterTitle,
          prevChapter: offlineRec.prevChapter,
          nextChapter: offlineRec.nextChapter,
          images: urls.map((src, index) => ({ index, sources: [src] })),
          isOffline: true,
          blobUrls: urls,
        };
      }

      // 2. Tải online
      const data = await fetchChapterContent(slug, signal);
      if (signal.aborted) return null;
      return {
        chapterSlug: data.chapterSlug,
        comicSlug: data.comicSlug,
        comicTitle: data.comicTitle || cachedComic?.title || data.comicSlug,
        comicCover: cachedComic?.cover || historyEntry?.cover || '',
        chapterTitle: data.chapterTitle,
        prevChapter: data.prevChapter,
        nextChapter: data.nextChapter,
        images: data.images.map((img) => ({
          index: img.index,
          sources: imageSources(img.url, img.fallbackUrl),
        })),
        isOffline: false,
        blobUrls: [],
      };
    },
    [cachedComic, historyEntry]
  );

  const handleMeasurePage = useCallback(
    (slug: string, index: number, height: number) => {
      pageHeightsRef.current.set(`${slug}:${index}`, height);
    },
    []
  );

  const appendChapter = useCallback(
    (ch: LoadedChapter) => {
      const prev = chaptersRef.current;
      if (prev.some((c) => c.chapterSlug === ch.chapterSlug)) return;
      let dropSlug: string | null = null;
      let dropHeight = 0;
      if (prev.length >= MAX_LOADED_CHAPTERS) {
        dropSlug = prev[0].chapterSlug;
        const dropped = prev[0];
        // Dải phân cách của chương kế (idx 1) cũng biến mất khi chương đầu
        // bị bỏ (nó thành idx 0) — cộng thêm để vị trí đọc không lệch.
        const nextSeam =
          prev.length > 1
            ? (sectionRefs.current
                .get(prev[1].chapterSlug)
                ?.querySelector('.chapter-seam')
                ?.getBoundingClientRect().height ?? 0)
            : 0;
        // Ưu tiên tổng chiều cao trang đã đo được; trang nào chưa đo thì
        // ước lượng 600px.
        let measured = 0;
        let unmeasured = 0;
        for (let i = 0; i < dropped.images.length; i++) {
          const h = pageHeightsRef.current.get(`${dropSlug}:${i}`);
          if (h) measured += h;
          else unmeasured++;
        }
        if (unmeasured === 0 && measured > 0) {
          dropHeight = measured + nextSeam;
        } else {
          const el = sectionRefs.current.get(dropSlug);
          if (el) dropHeight = el.getBoundingClientRect().height;
          if (dropHeight <= 0) dropHeight = measured + unmeasured * 600;
          dropHeight += nextSeam;
        }
      }
      const next = dropSlug ? [...prev.slice(1), ch] : [...prev, ch];
      if (dropSlug) {
        prev[0].blobUrls.forEach((u) => URL.revokeObjectURL(u));
        // Dọn chiều cao đã đo của chương vừa bỏ để map không phình mãi.
        for (const key of Array.from(pageHeightsRef.current.keys())) {
          if (key.startsWith(`${dropSlug}:`)) pageHeightsRef.current.delete(key);
        }
      }
      chaptersRef.current = next;
      setChapters(next);
      if (dropHeight > 0) {
        // Bỏ chương cũ phía trên thì cuộn bù đúng chiều cao của nó để
        // vị trí đọc hiện tại không bị nhảy.
        requestAnimationFrame(() => window.scrollBy(0, -dropHeight));
      }
      if (pendingScrollRef.current === ch.chapterSlug) {
        pendingScrollRef.current = null;
        requestAnimationFrame(() => scrollToChapterStart(ch.chapterSlug));
      }
    },
    [scrollToChapterStart]
  );

  const prefetchChapter = useCallback(
    async (slug: string) => {
      if (!slug || loadingSlugsRef.current.has(slug)) return;
      if (chaptersRef.current.some((c) => c.chapterSlug === slug)) return;
      loadingSlugsRef.current.add(slug);
      setJoiningSlug(slug);
      try {
        const signal =
          prefetchAbortRef.current?.signal ?? new AbortController().signal;
        const ch = await loadChapterData(slug, signal);
        if (ch) {
          failedPrefetchRef.current.delete(slug);
          appendChapter(ch);
        }
      } catch {
        // Nối chương lỗi thì thôi — thẻ kết chương sẽ hiện nút "Chương sau".
        failedPrefetchRef.current.add(slug);
        setChapters((prev) => [...prev]);
      } finally {
        loadingSlugsRef.current.delete(slug);
        setJoiningSlug((prev) => (prev === slug ? null : prev));
      }
    },
    [appendChapter, loadChapterData]
  );

  // Lưu tiến trình ngay lập tức (dùng khi thoát reader / đổi chương) để
  // không mất vị trí đọc nếu lần lưu theo lịch 500ms chưa kịp chạy.
  const flushProgress = useCallback(() => {
    const p = progressRef.current;
    if (!p.slug || !p.chapterSlug) return;
    onSaveProgress({ ...p });
  }, [onSaveProgress]);

  // Tải chương mở đầu, đồng thời nối sẵn chương sau khi bật đọc liền mạch.
  useEffect(() => {
    const ctrl = new AbortController();
    cleanupBlobs();
    setLoading(true);
    setError('');
    setCurrentPage(0);
    setScrollPercent(0);
    setChapters([]);
    chaptersRef.current = [];
    setActiveSlug(chapterSlug);
    activeSlugRef.current = chapterSlug;
    prevActiveRef.current = null;
    restoredRef.current = false;
    window.scrollTo({ top: 0 });

    let cancelled = false;
    (async () => {
      try {
        const first = await loadChapterData(chapterSlug, ctrl.signal);
        if (cancelled || !first) return;
        chaptersRef.current = [first];
        setChapters([first]);
        setLoading(false);
        if (settings.autoNextChapter && first.nextChapter) {
          void prefetchChapter(first.nextChapter);
        }
      } catch (err) {
        if (ctrl.signal.aborted || cancelled) return;
        setError(err instanceof Error ? err.message : 'Không thể tải chương truyện');
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      ctrl.abort();
      prefetchAbortRef.current?.abort();
      prefetchAbortRef.current = new AbortController();
      cleanupBlobs();
      chaptersRef.current = [];
    };
    // Chỉ chạy lại khi đổi chương mở đầu hoặc bấm Thử lại.
  }, [chapterSlug, reloadKey, cleanupBlobs]);

  // Đảm bảo có danh sách chương + bìa truyện ngay cả khi mở thẳng từ
  // lịch sử / URL, và khi chuyển sang truyện khác trong hàng đợi.
  useEffect(() => {
    const first = chapters[0];
    if (!first) return;
    if (cachedComic && cachedComic.slug === first.comicSlug) {
      setChaptersList(cachedComic.chapters);
      return;
    }

    const ctrl = new AbortController();
    fetchComicDetail(first.comicSlug, ctrl.signal)
      .then((detail) => {
        if (ctrl.signal.aborted) return;
        setChaptersList(detail.chapters);
      })
      .catch(async () => {
        const offlineComic = await getOfflineComic(first.comicSlug);
        if (offlineComic && !ctrl.signal.aborted) {
          setChaptersList(offlineComic.chapters);
        }
      });

    return () => ctrl.abort();
  }, [chapters[0]?.comicSlug, cachedComic]);

  // Khôi phục vị trí đọc của chương mở đầu.
  useEffect(() => {
    if (chapters.length === 0 || restoredRef.current) return;
    restoredRef.current = true;
    if (
      historyEntry &&
      historyEntry.chapterSlug === chapterSlug &&
      historyEntry.scrollPercent > 5 &&
      historyEntry.scrollPercent < 96
    ) {
      const timer = window.setTimeout(() => {
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        if (maxScroll > 200) {
          window.scrollTo({ top: (historyEntry.scrollPercent / 100) * maxScroll });
        }
      }, 450);
      return () => window.clearTimeout(timer);
    }
  }, [chapters, chapterSlug, historyEntry]);

  // Đồng bộ URL (không tạo entry history mới) + lưu mục lịch sử khi đổi
  // sang chương khác trong hàng đợi.
  useEffect(() => {
    if (!activeSlug) return;
    window.history.replaceState(null, '', `#/read/${encodeURIComponent(activeSlug)}`);
    activeSlugRef.current = activeSlug;
    if (prevActiveRef.current === activeSlug) return;
    const ch = chapters.find((c) => c.chapterSlug === activeSlug);
    // Mark as handled only once the chapter has loaded, otherwise opening a
    // chapter without scrolling never records history.
    if (!ch) return;
    prevActiveRef.current = activeSlug;
    const stored =
      historyEntry?.chapterSlug === activeSlug ? historyEntry.scrollPercent : 0;
    progressRef.current = {
      slug: ch.comicSlug,
      title: ch.comicTitle,
      cover: ch.comicCover,
      chapterSlug: ch.chapterSlug,
      chapterName: ch.chapterTitle,
      scrollPercent: stored,
    };
    onSaveProgress({ ...progressRef.current });
  }, [activeSlug, chapters, historyEntry, onSaveProgress]);

  // Nối chương sau sớm: đang đọc chương cuối trong hàng đợi thì nối ngay;
  // đang ở chương kế cuối mà còn ~3 trang cuối hoặc đã cuộn qua 70%
  // chương đó thì cũng nối sớm, để tới cuối chương là có chương sau ngay.
  useEffect(() => {
    if (!settings.autoNextChapter || chapters.length === 0) return;
    const last = chapters[chapters.length - 1];
    if (!last.nextChapter) return;
    const activeIdx = chapters.findIndex((c) => c.chapterSlug === activeSlug);
    if (activeIdx === -1) return;
    const isLast = activeSlug === last.chapterSlug;
    const active = chapters[activeIdx];
    const nearEnd =
      active.images.length > 0 &&
      (currentPage >= active.images.length - 3 || scrollPercent >= 70);
    if (isLast || (activeIdx === chapters.length - 2 && nearEnd)) {
      void prefetchChapter(last.nextChapter);
    }
  }, [activeSlug, chapters, settings.autoNextChapter, prefetchChapter, currentPage, scrollPercent]);

  // Tải trước ảnh: đang đọc trang N thì tải sẵn 2 trang sau, và tải sẵn
  // 2 ảnh đầu của chương kế ngay khi chương đó vừa nối xong (không chờ
  // tới gần hết chương) để cuộn tới là có ảnh ngay. Chế độ tiết kiệm dữ
  // liệu (saveData) thì tắt hẳn preload — chỉ tải khi cuộn tới.
  const preloadedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (chapters.length === 0 || !activeChapter) return;
    if (
      typeof navigator !== 'undefined' &&
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
        ?.saveData
    ) {
      return;
    }
    const urls: string[] = [];
    const imgs = activeChapter.images || [];
    for (let i = currentPage + 1; i <= currentPage + 2 && i < imgs.length; i++) {
      urls.push(imgs[i].sources[0]);
    }
    if (activeChapter.nextChapter) {
      const next = chapters.find((c) => c.chapterSlug === activeChapter.nextChapter);
      if (next) {
        for (let i = 0; i < Math.min(2, next.images.length); i++) {
          urls.push(next.images[i].sources[0]);
        }
      }
    }
    for (const src of urls) {
      if (!src || preloadedRef.current.has(src)) continue;
      preloadedRef.current.add(src);
      const img = new Image();
      img.src = src;
    }
  }, [activeChapter, currentPage, chapters]);

  // Cuộn: lưu tiến trình theo từng chương đang đọc (không tính cả hàng đợi).
  useEffect(() => {
    if (chapters.length === 0) return;
    const handleScroll = () => {
      const slug = activeSlugRef.current;
      const ch = chaptersRef.current.find((c) => c.chapterSlug === slug);
      const el = sectionRefs.current.get(slug);
      if (!ch || !el) return;
      const y = window.scrollY;
      const top = el.getBoundingClientRect().top + y;
      const height = el.offsetHeight;
      const denom = Math.max(1, height - window.innerHeight);
      const pct = Math.min(100, Math.max(0, ((y - top) / denom) * 100));
      setScrollPercent(pct);
      progressRef.current = {
        slug: ch.comicSlug,
        title: ch.comicTitle,
        cover: ch.comicCover,
        chapterSlug: ch.chapterSlug,
        chapterName: ch.chapterTitle,
        scrollPercent: pct,
      };
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => flushProgress(), 500);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [chapters.length, flushProgress]);

  // HUD: cuộn xuống thì ẩn, cuộn lên thì hiện lại (chạm vào trang cũng
  // bật/tắt được).
  useEffect(() => {
    const onScrollHide = () => {
      const y = window.scrollY;
      if (!drawerOpen && !quickSettingsOpen) {
        if (y > lastScrollYRef.current + 60 && y > 140 && hudVisible) {
          setHudVisible(false);
        } else if (y < lastScrollYRef.current - 40 && !hudVisible) {
          setHudVisible(true);
        }
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener('scroll', onScrollHide, { passive: true });
    return () => window.removeEventListener('scroll', onScrollHide);
  }, [hudVisible, drawerOpen, quickSettingsOpen]);

  // Lưu lần cuối khi thoát reader / ẩn tab / tắt trang.
  useEffect(() => {
    const flush = () => flushProgress();
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
      flush();
    };
  }, [flushProgress]);

  // Đóng ngăn chương / bảng tùy chỉnh bằng phím Esc.
  useEffect(() => {
    if (!drawerOpen && !quickSettingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setQuickSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, quickSettingsOpen]);

  const handleVisiblePage = useCallback((slug: string, index: number) => {
    if (slug !== activeSlugRef.current) {
      setActiveSlug(slug);
      activeSlugRef.current = slug;
    }
    setCurrentPage(index);
  }, []);

  const jumpToPage = (pageIndex: number) => {
    const el = document.querySelector(
      `[data-chapter="${activeSlug}"][data-page="${pageIndex}"]`
    );
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const goToPrevChapter = () => {
    if (!activeChapter) return;
    const idx = chapters.findIndex((c) => c.chapterSlug === activeSlug);
    const prev = idx > 0 ? chapters[idx - 1] : null;
    if (prev) {
      scrollToChapterStart(prev.chapterSlug);
      return;
    }
    if (activeChapter.prevChapter) onNavigateChapter(activeChapter.prevChapter);
  };

  const goToNextChapter = () => {
    if (!activeChapter?.nextChapter) return;
    const idx = chapters.findIndex((c) => c.chapterSlug === activeSlug);
    const next = chapters[idx + 1];
    if (next) {
      scrollToChapterStart(next.chapterSlug);
      return;
    }
    if (settings.autoNextChapter) {
      failedPrefetchRef.current.delete(activeChapter.nextChapter);
      pendingScrollRef.current = activeChapter.nextChapter;
      void prefetchChapter(activeChapter.nextChapter);
    } else {
      onNavigateChapter(activeChapter.nextChapter);
    }
  };

  const openChapterFromDrawer = (slug: string) => {
    setDrawerOpen(false);
    if (chaptersRef.current.some((c) => c.chapterSlug === slug)) {
      setActiveSlug(slug);
      activeSlugRef.current = slug;
      requestAnimationFrame(() => scrollToChapterStart(slug));
    } else {
      onNavigateChapter(slug);
    }
  };

  const isDownloaded = offlineChapters.some((c) => c.chapterSlug === activeSlug);
  const activeDownload = downloads[activeSlug];

  return (
    <div className="reader-root">
      {/* Top Floating HUD — auto-hide animation already lives in CSS
          (.reader-hud transition on transform/opacity); kept as-is. */}
      <header className={`reader-hud reader-hud-top ${hudVisible ? 'hud-show' : 'hud-hide'}`}>
        <Pressable
          className="reader-icon-btn"
          onClick={() => onBack(activeChapter?.comicSlug)}
          aria-label="Quay lại"
          hoverScale={1}
        >
          <ArrowLeft size={21} />
        </Pressable>

        <div className="reader-title-block" onClick={() => setDrawerOpen(true)}>
          <strong className="reader-comic-title">
            {activeChapter?.comicTitle || 'Đang tải...'}
          </strong>
          <span className="reader-chap-sub">
            {activeChapter?.chapterTitle || chapterSlug}
            {activeChapter?.isOffline && (
              <span className="reader-offline-dot">
                <WifiOff size={11} /> Offline
              </span>
            )}
          </span>
        </div>

        <div className="reader-top-actions">
          {activeChapter && !activeChapter.isOffline && (
            <Pressable
              className="reader-icon-btn"
              disabled={isDownloaded || activeDownload?.status === 'downloading'}
              onClick={() =>
                onDownloadChapter(activeChapter.chapterSlug, {
                  slug: activeChapter.comicSlug,
                  title: activeChapter.comicTitle,
                  cover: activeChapter.comicCover,
                  detail:
                    cachedComic?.slug === activeChapter.comicSlug ? cachedComic : undefined,
                })
              }
              title={isDownloaded ? 'Đã tải offline' : 'Tải chương này'}
              hoverScale={1}
            >
              {activeDownload?.status === 'downloading' ? (
                <Loader2 size={18} className="spin" />
              ) : isDownloaded ? (
                <CheckCircle2 size={19} className="success-icon" />
              ) : (
                <Download size={19} />
              )}
            </Pressable>
          )}
          <Pressable
            className="reader-icon-btn"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                theme: settings.theme === 'dark' ? 'light' : 'dark',
              })
            }
            aria-label="Đổi màu nền"
            hoverScale={1}
          >
            {settings.theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </Pressable>
          <Pressable
            className="reader-icon-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label="Danh sách chương"
            hoverScale={1}
          >
            <List size={20} />
          </Pressable>
        </div>
      </header>

      {/* Main Continuous Vertical Canvas */}
      <main
        className={`reader-canvas ${
          settings.readerWidth === 'compact' ? 'reader-canvas-compact' : ''
        }`}
        onClick={() => {
          setQuickSettingsOpen(false);
          setHudVisible((v) => !v);
        }}
      >
        {loading && chapters.length === 0 ? (
          <div className="reader-loading-skeleton" role="status" aria-label="Đang tải trang truyện">
            <ReaderPageSkeleton />
            <ReaderPageSkeleton />
          </div>
        ) : error && chapters.length === 0 ? (
          <div className="reader-state-box" onClick={(e) => e.stopPropagation()}>
            <p>{error || 'Không thể tải chương'}</p>
            <Pressable
              className="btn-primary"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <RefreshCw size={15} />
              Thử lại
            </Pressable>
          </div>
        ) : (
          <>
            {chapters.map((ch, idx) => (
              <motion.section
                key={ch.chapterSlug}
                className="reader-chapter-section"
                ref={(el) => {
                  sectionRefs.current.set(ch.chapterSlug, el);
                }}
                initial={reduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
              >
                {idx > 0 && (
                  <div className="chapter-seam" aria-hidden="true">
                    <span>{ch.chapterTitle}</span>
                  </div>
                )}
                <div className="reader-pages">
                  {ch.images.map((img) => (
                    <ReaderPageImage
                      key={`${ch.chapterSlug}-${img.index}`}
                      image={img}
                      chapterSlug={ch.chapterSlug}
                      totalImages={ch.images.length}
                      onVisible={handleVisiblePage}
                      onMeasure={handleMeasurePage}
                    />
                  ))}
                </div>
              </motion.section>
            ))}

            {/* Đang nối chương sau: khối skeleton giữ chỗ ở cuối canvas để
                không bao giờ có đoạn trắng; biến mất khi nối xong hoặc khi
                hiện thẻ kết chương (hết truyện / tắt đọc liền mạch / nối lỗi). */}
            {joiningSlug && !showEndCard && (
              <div className="chapter-join" role="status">
                <span className="chapter-join-label">
                  <Loader2 size={15} className="spin" />
                  Đang nối chương sau…
                </span>
                <ReaderPageSkeleton />
              </div>
            )}

            {/* Thẻ kết chương: chỉ hiện khi hết truyện, tắt đọc liền mạch,
                hoặc nối chương sau thất bại */}
            {showEndCard && lastChapter && (
              <motion.div
                className="reader-end-card"
                onClick={(e) => e.stopPropagation()}
                initial={reduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
              >
                <p className="reader-end-label">Hết {lastChapter.chapterTitle}</p>
                <div className="reader-end-actions">
                  <Pressable
                    className="btn-secondary"
                    disabled={!activeChapter?.prevChapter}
                    onClick={goToPrevChapter}
                  >
                    <ChevronLeft size={18} />
                    Chương trước
                  </Pressable>
                  <Pressable
                    className="btn-primary"
                    disabled={!lastChapter.nextChapter}
                    onClick={goToNextChapter}
                  >
                    {lastChapter.nextChapter ? 'Chương tiếp theo' : 'Đã là chương mới nhất'}
                    {lastChapter.nextChapter && <ChevronRight size={18} />}
                  </Pressable>
                </div>
              </motion.div>
            )}
          </>
        )}
      </main>

      {/* Quick Reader Settings Popover */}
      <AnimatePresence>
        {quickSettingsOpen && hudVisible && (
          <motion.div
            className="reader-popover"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={spring}
          >
            <div className="reader-popover-head">
              <strong>Tùy chỉnh đọc</strong>
              <Pressable
                className="icon-btn-ghost"
                onClick={() => setQuickSettingsOpen(false)}
                hoverScale={1}
              >
                <X size={16} />
              </Pressable>
            </div>
            <label className="popover-toggle">
              <span>Tràn viền ngang</span>
              <Switch
                checked={settings.readerWidth === 'full'}
                onChange={(on) =>
                  onUpdateSettings({ ...settings, readerWidth: on ? 'full' : 'compact' })
                }
                label="Tràn viền ngang"
              />
            </label>
            <label className="popover-toggle">
              <span>Hiện số trang</span>
              <Switch
                checked={settings.showPageBadge}
                onChange={(on) => onUpdateSettings({ ...settings, showPageBadge: on })}
                label="Hiện số trang"
              />
            </label>
            <label className="popover-toggle">
              <span>Đọc liền mạch (tự nối chương sau)</span>
              <Switch
                checked={settings.autoNextChapter}
                onChange={(on) => onUpdateSettings({ ...settings, autoNextChapter: on })}
                label="Đọc liền mạch"
              />
            </label>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle corner page indicator when HUD is hidden */}
      <AnimatePresence>
        {settings.showPageBadge && !hudVisible && activeChapter && activeChapter.images.length > 0 && (
          <motion.div
            className="floating-page-badge"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            {currentPage + 1} / {activeChapter.images.length} • {Math.round(scrollPercent)}%
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Floating HUD */}
      <footer className={`reader-hud reader-hud-bottom ${hudVisible ? 'hud-show' : 'hud-hide'}`}>
        {activeChapter && activeChapter.images.length > 1 && (
          <div className="reader-scrubber">
            <span className="scrubber-num">{currentPage + 1}</span>
            <input
              type="range"
              min={0}
              max={activeChapter.images.length - 1}
              value={Math.min(currentPage, activeChapter.images.length - 1)}
              onChange={(e) => jumpToPage(Number(e.target.value))}
              aria-label="Chuyển đến trang"
            />
            <span className="scrubber-num">{activeChapter.images.length}</span>
          </div>
        )}

        <div className="reader-bottom-controls">
          <Pressable
            className="reader-nav-btn"
            disabled={!activeChapter?.prevChapter}
            onClick={goToPrevChapter}
            hoverScale={1}
          >
            <ChevronLeft size={19} />
            <span>Trước</span>
          </Pressable>

          <Pressable
            className="reader-nav-btn"
            onClick={() => setDrawerOpen(true)}
            hoverScale={1}
          >
            <List size={18} />
            <span>Chương</span>
          </Pressable>

          <Pressable
            className={`reader-nav-btn ${quickSettingsOpen ? 'accent-text' : ''}`}
            onClick={() => setQuickSettingsOpen((v) => !v)}
            hoverScale={1}
          >
            <Settings2 size={18} />
            <span>Tùy chỉnh</span>
          </Pressable>

          <Pressable
            className="reader-nav-btn"
            disabled={!activeChapter?.nextChapter}
            onClick={goToNextChapter}
            hoverScale={1}
          >
            <ChevronRight size={19} />
            <span>Sau</span>
          </Pressable>
        </div>
      </footer>

      {/* Chapter List Drawer */}
      <SheetMotion open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          <h2>Chọn chương ({chaptersList.length})</h2>
          <Pressable
            className="icon-btn-ghost"
            onClick={() => setDrawerOpen(false)}
            hoverScale={1}
          >
            <X size={20} />
          </Pressable>
        </div>
        <div className="sheet-body chapter-drawer-list">
          {chaptersList.length === 0 ? (
            <ChapterRowSkeleton count={6} />
          ) : (
            chaptersList.map((ch) => {
              const active = ch.slug === activeSlug;
              const offline = offlineChapters.some((o) => o.chapterSlug === ch.slug);
              const isRead = historyEntry?.readChapters?.includes(ch.slug) ?? false;
              return (
                <button
                  key={ch.slug}
                  type="button"
                  className={`drawer-chap-row ${active ? 'drawer-chap-active' : ''} ${
                    isRead && !active ? 'drawer-chap-read' : ''
                  }`}
                  onClick={() => openChapterFromDrawer(ch.slug)}
                >
                  <span>{ch.name}</span>
                  <span className="drawer-chap-right">
                    {isRead && !active && <Check size={13} className="drawer-chap-check" />}
                    {offline && <WifiOff size={12} />}
                    {ch.updatedAt}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </SheetMotion>
    </div>
  );
}
