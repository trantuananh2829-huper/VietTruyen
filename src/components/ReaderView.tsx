import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  List,
  Loader2,
  Moon,
  RefreshCw,
  Settings2,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  ChapterItem,
  ComicDetail,
  DownloadProgress,
  HistoryEntry,
  OfflineChapterMeta,
} from '../types';
import { fetchChapterContent, fetchComicDetail, proxyImageUrl } from '../lib/api';
import { getOfflineChapter, getOfflineComic } from '../lib/storage';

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
  src: string;
  fallbackSrc?: string;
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
}

function ReaderPageImage({
  image,
  onVisible,
}: {
  image: RenderImage;
  onVisible: (index: number) => void;
}) {
  const [src, setSrc] = useState(image.src);
  const [usedFallback, setUsedFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const elRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSrc(image.src);
    setUsedFallback(false);
    setFailed(false);
  }, [image.src]);

  useEffect(() => {
    const node = elRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onVisible(image.index);
        }
      },
      { rootMargin: '-40% 0px -40% 0px', threshold: 0 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [image.index, onVisible]);

  const handleError = () => {
    if (!usedFallback && image.fallbackSrc && image.fallbackSrc !== src) {
      setUsedFallback(true);
      setSrc(image.fallbackSrc);
    } else {
      setFailed(true);
    }
  };

  const handleRetry = () => {
    setFailed(false);
    setRetryCount((c) => c + 1);
    const sep = image.src.includes('?') ? '&' : '?';
    setSrc(`${image.src}${sep}_r=${Date.now()}`);
  };

  return (
    <div ref={elRef} className="reader-page-wrap" data-page={image.index}>
      {failed ? (
        <div className="reader-img-error">
          <p>Không tải được trang {image.index + 1}</p>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={(e) => {
              e.stopPropagation();
              handleRetry();
            }}
          >
            <RefreshCw size={14} />
            Tải lại ({retryCount})
          </button>
        </div>
      ) : (
        <img
          src={src}
          alt={`Trang ${image.index + 1}`}
          loading={image.index < 3 ? 'eager' : 'lazy'}
          decoding="async"
          className="reader-page-img"
          onError={handleError}
        />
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
  const [chapter, setChapter] = useState<LoadedChapter | null>(null);
  const [chaptersList, setChaptersList] = useState<ChapterItem[]>(cachedComic?.chapters || []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hudVisible, setHudVisible] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const blobUrlsRef = useRef<string[]>([]);
  const restoredRef = useRef(false);
  const autoNextTriggeredRef = useRef(false);
  const latestProgressRef = useRef(0);

  const cleanupBlobs = useCallback(() => {
    for (const url of blobUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    blobUrlsRef.current = [];
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    cleanupBlobs();
    setLoading(true);
    setError('');
    setCurrentPage(0);
    setScrollPercent(0);
    restoredRef.current = false;
    autoNextTriggeredRef.current = false;
    window.scrollTo({ top: 0 });

    (async () => {
      try {
        // 1. Prefer offline IndexedDB chapter for instant & offline reading
        const offlineRec = await getOfflineChapter(chapterSlug);
        if (offlineRec && offlineRec.images.length > 0) {
          if (ctrl.signal.aborted) return;
          const urls = offlineRec.images.map((blob) => URL.createObjectURL(blob));
          blobUrlsRef.current = urls;
          setChapter({
            chapterSlug: offlineRec.chapterSlug,
            comicSlug: offlineRec.comicSlug,
            comicTitle: offlineRec.comicTitle,
            comicCover: offlineRec.comicCoverUrl,
            chapterTitle: offlineRec.chapterTitle,
            prevChapter: offlineRec.prevChapter,
            nextChapter: offlineRec.nextChapter,
            images: urls.map((src, index) => ({ index, src })),
            isOffline: true,
          });
          setLoading(false);
          return;
        }

        // 2. Online fetch
        const data = await fetchChapterContent(chapterSlug, ctrl.signal);
        if (ctrl.signal.aborted) return;

        setChapter({
          chapterSlug: data.chapterSlug,
          comicSlug: data.comicSlug,
          comicTitle: data.comicTitle || cachedComic?.title || data.comicSlug,
          comicCover: cachedComic?.cover || historyEntry?.cover || '',
          chapterTitle: data.chapterTitle,
          prevChapter: data.prevChapter,
          nextChapter: data.nextChapter,
          images: data.images.map((img) => ({
            index: img.index,
            src: proxyImageUrl(img.url),
            fallbackSrc: img.fallbackUrl ? proxyImageUrl(img.fallbackUrl) : undefined,
          })),
          isOffline: false,
        });
        setLoading(false);
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Không thể tải chương truyện');
        setLoading(false);
      }
    })();

    return () => {
      ctrl.abort();
      cleanupBlobs();
    };
  }, [chapterSlug, reloadKey, cleanupBlobs]);

  // Ensure chapter list & comic cover are populated even if opened directly from history/URL
  useEffect(() => {
    if (!chapter) return;
    if (cachedComic && cachedComic.slug === chapter.comicSlug) {
      setChaptersList(cachedComic.chapters);
      if (!chapter.comicCover && cachedComic.cover) {
        setChapter((prev) => (prev ? { ...prev, comicCover: cachedComic.cover } : prev));
      }
      return;
    }

    const ctrl = new AbortController();
    fetchComicDetail(chapter.comicSlug, ctrl.signal)
      .then((detail) => {
        if (ctrl.signal.aborted) return;
        setChaptersList(detail.chapters);
        setChapter((prev) =>
          prev
            ? {
                ...prev,
                comicCover: prev.comicCover || detail.cover,
                comicTitle: prev.comicTitle || detail.title,
              }
            : prev
        );
      })
      .catch(async () => {
        const offlineComic = await getOfflineComic(chapter.comicSlug);
        if (offlineComic && !ctrl.signal.aborted) {
          setChaptersList(offlineComic.chapters);
        }
      });

    return () => ctrl.abort();
  }, [chapter?.comicSlug, cachedComic]);

  // Restore scroll progress once when resuming same chapter
  useEffect(() => {
    if (!chapter || restoredRef.current) return;
    if (
      historyEntry &&
      historyEntry.chapterSlug === chapter.chapterSlug &&
      historyEntry.scrollPercent > 5 &&
      historyEntry.scrollPercent < 96
    ) {
      restoredRef.current = true;
      const timer = window.setTimeout(() => {
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        if (maxScroll > 200) {
          window.scrollTo({ top: (historyEntry.scrollPercent / 100) * maxScroll });
        }
      }, 450);
      return () => window.clearTimeout(timer);
    }
    restoredRef.current = true;
  }, [chapter, historyEntry]);

  // Save initial entry when chapter opens
  useEffect(() => {
    if (!chapter) return;
    onSaveProgress({
      slug: chapter.comicSlug,
      title: chapter.comicTitle,
      cover: chapter.comicCover,
      chapterSlug: chapter.chapterSlug,
      chapterName: chapter.chapterTitle,
      scrollPercent:
        historyEntry?.chapterSlug === chapter.chapterSlug ? historyEntry.scrollPercent : 0,
    });
  }, [chapter?.chapterSlug, chapter?.comicCover]);

  // Track vertical scroll progress & auto-next chapter
  useEffect(() => {
    if (!chapter) return;
    let saveTimer: number | null = null;

    const handleScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pct = Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100));
      latestProgressRef.current = pct;
      setScrollPercent(pct);

      if (saveTimer) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        onSaveProgress({
          slug: chapter.comicSlug,
          title: chapter.comicTitle,
          cover: chapter.comicCover,
          chapterSlug: chapter.chapterSlug,
          chapterName: chapter.chapterTitle,
          scrollPercent: latestProgressRef.current,
        });
      }, 500);

      if (
        settings.autoNextChapter &&
        chapter.nextChapter &&
        pct >= 99.2 &&
        maxScroll > 400 &&
        !autoNextTriggeredRef.current
      ) {
        autoNextTriggeredRef.current = true;
        onNavigateChapter(chapter.nextChapter);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (saveTimer) window.clearTimeout(saveTimer);
    };
  }, [chapter, settings.autoNextChapter, onNavigateChapter, onSaveProgress]);

  // Auto-hide HUD on scroll down after brief delay
  const lastScrollY = useRef(0);
  useEffect(() => {
    const onScrollHide = () => {
      const y = window.scrollY;
      if (y > lastScrollY.current + 60 && hudVisible && !drawerOpen && !quickSettingsOpen) {
        setHudVisible(false);
      }
      lastScrollY.current = y;
    };
    window.addEventListener('scroll', onScrollHide, { passive: true });
    return () => window.removeEventListener('scroll', onScrollHide);
  }, [hudVisible, drawerOpen, quickSettingsOpen]);

  const handleVisiblePage = useCallback((idx: number) => {
    setCurrentPage(idx);
  }, []);

  const jumpToPage = (pageIndex: number) => {
    const el = document.querySelector(`[data-page="${pageIndex}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isDownloaded = offlineChapters.some((c) => c.chapterSlug === chapterSlug);
  const activeDownload = downloads[chapterSlug];

  return (
    <div className="reader-root">
      {/* Top Floating HUD */}
      <header className={`reader-hud reader-hud-top ${hudVisible ? 'hud-show' : 'hud-hide'}`}>
        <button
          type="button"
          className="reader-icon-btn"
          onClick={() => onBack(chapter?.comicSlug)}
          aria-label="Quay lại"
        >
          <ArrowLeft size={21} />
        </button>

        <div className="reader-title-block" onClick={() => setDrawerOpen(true)}>
          <strong className="reader-comic-title">{chapter?.comicTitle || 'Đang tải...'}</strong>
          <span className="reader-chap-sub">
            {chapter?.chapterTitle || chapterSlug}
            {chapter?.isOffline && (
              <span className="reader-offline-dot">
                <WifiOff size={11} /> Offline
              </span>
            )}
          </span>
        </div>

        <div className="reader-top-actions">
          {chapter && !chapter.isOffline && (
            <button
              type="button"
              className="reader-icon-btn"
              disabled={isDownloaded || activeDownload?.status === 'downloading'}
              onClick={() =>
                onDownloadChapter(chapter.chapterSlug, {
                  slug: chapter.comicSlug,
                  title: chapter.comicTitle,
                  cover: chapter.comicCover,
                  detail: cachedComic?.slug === chapter.comicSlug ? cachedComic : undefined,
                })
              }
              title={isDownloaded ? 'Đã tải offline' : 'Tải chương này'}
            >
              {activeDownload?.status === 'downloading' ? (
                <Loader2 size={18} className="spin" />
              ) : isDownloaded ? (
                <CheckCircle2 size={19} className="success-icon" />
              ) : (
                <Download size={19} />
              )}
            </button>
          )}
          <button
            type="button"
            className="reader-icon-btn"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                theme: settings.theme === 'dark' ? 'light' : 'dark',
              })
            }
            aria-label="Đổi màu nền"
          >
            {settings.theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label="Danh sách chương"
          >
            <List size={20} />
          </button>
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
        {loading ? (
          <div className="reader-state-box">
            <Loader2 size={30} className="spin" />
            <span>Đang tải trang truyện...</span>
          </div>
        ) : error || !chapter ? (
          <div className="reader-state-box" onClick={(e) => e.stopPropagation()}>
            <p>{error || 'Không thể tải chương'}</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <RefreshCw size={15} />
              Thử lại
            </button>
          </div>
        ) : (
          <>
            <div className="reader-pages">
              {chapter.images.map((img) => (
                <ReaderPageImage
                  key={`${chapter.chapterSlug}-${img.index}`}
                  image={img}
                  onVisible={handleVisiblePage}
                />
              ))}
            </div>

            {/* End-of-chapter Seamless Navigation */}
            <div className="reader-end-card" onClick={(e) => e.stopPropagation()}>
              <p className="reader-end-label">Hết {chapter.chapterTitle}</p>
              <div className="reader-end-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={!chapter.prevChapter}
                  onClick={() => chapter.prevChapter && onNavigateChapter(chapter.prevChapter)}
                >
                  <ChevronLeft size={18} />
                  Chương trước
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!chapter.nextChapter}
                  onClick={() => chapter.nextChapter && onNavigateChapter(chapter.nextChapter)}
                >
                  {chapter.nextChapter ? 'Chương tiếp theo' : 'Đã là chương mới nhất'}
                  {chapter.nextChapter && <ChevronRight size={18} />}
                </button>
              </div>
            </div>
          </>
        )}
      </main>

      {/* Subtle corner page indicator when HUD is hidden */}
      {settings.showPageBadge && !hudVisible && chapter && chapter.images.length > 0 && (
        <div className="floating-page-badge">
          {currentPage + 1} / {chapter.images.length} • {Math.round(scrollPercent)}%
        </div>
      )}

      {/* Quick Reader Settings Popover */}
      {quickSettingsOpen && hudVisible && (
        <div className="reader-popover" onClick={(e) => e.stopPropagation()}>
          <div className="reader-popover-head">
            <strong>Tùy chỉnh đọc</strong>
            <button
              type="button"
              className="icon-btn-ghost"
              onClick={() => setQuickSettingsOpen(false)}
            >
              <X size={16} />
            </button>
          </div>
          <label className="popover-toggle">
            <span>Tràn viền ngang</span>
            <input
              type="checkbox"
              checked={settings.readerWidth === 'full'}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  readerWidth: e.target.checked ? 'full' : 'compact',
                })
              }
            />
          </label>
          <label className="popover-toggle">
            <span>Hiện số trang</span>
            <input
              type="checkbox"
              checked={settings.showPageBadge}
              onChange={(e) =>
                onUpdateSettings({ ...settings, showPageBadge: e.target.checked })
              }
            />
          </label>
          <label className="popover-toggle">
            <span>Tự chuyển chương cuối trang</span>
            <input
              type="checkbox"
              checked={settings.autoNextChapter}
              onChange={(e) =>
                onUpdateSettings({ ...settings, autoNextChapter: e.target.checked })
              }
            />
          </label>
        </div>
      )}

      {/* Bottom Floating HUD */}
      <footer className={`reader-hud reader-hud-bottom ${hudVisible ? 'hud-show' : 'hud-hide'}`}>
        {chapter && chapter.images.length > 1 && (
          <div className="reader-scrubber">
            <span className="scrubber-num">{currentPage + 1}</span>
            <input
              type="range"
              min={0}
              max={chapter.images.length - 1}
              value={currentPage}
              onChange={(e) => jumpToPage(Number(e.target.value))}
              aria-label="Chuyển đến trang"
            />
            <span className="scrubber-num">{chapter.images.length}</span>
          </div>
        )}

        <div className="reader-bottom-controls">
          <button
            type="button"
            className="reader-nav-btn"
            disabled={!chapter?.prevChapter}
            onClick={() => chapter?.prevChapter && onNavigateChapter(chapter.prevChapter)}
          >
            <ChevronLeft size={19} />
            <span>Trước</span>
          </button>

          <button
            type="button"
            className="reader-nav-btn"
            onClick={() => setDrawerOpen(true)}
          >
            <List size={18} />
            <span>Chương</span>
          </button>

          <button
            type="button"
            className={`reader-nav-btn ${quickSettingsOpen ? 'accent-text' : ''}`}
            onClick={() => setQuickSettingsOpen((v) => !v)}
          >
            <Settings2 size={18} />
            <span>Tùy chỉnh</span>
          </button>

          <button
            type="button"
            className="reader-nav-btn"
            disabled={!chapter?.nextChapter}
            onClick={() => chapter?.nextChapter && onNavigateChapter(chapter.nextChapter)}
          >
            <ChevronRight size={19} />
            <span>Sau</span>
          </button>
        </div>
      </footer>

      {/* Chapter List Drawer */}
      {drawerOpen && (
        <div className="sheet-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-header">
              <h2>Chọn chương ({chaptersList.length})</h2>
              <button
                type="button"
                className="icon-btn-ghost"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="sheet-body chapter-drawer-list">
              {chaptersList.length === 0 ? (
                <p className="muted-sm">Đang tải danh sách chương...</p>
              ) : (
                chaptersList.map((ch) => {
                  const active = ch.slug === chapterSlug;
                  const offline = offlineChapters.some((o) => o.chapterSlug === ch.slug);
                  return (
                    <button
                      key={ch.slug}
                      type="button"
                      className={`drawer-chap-row ${active ? 'drawer-chap-active' : ''}`}
                      onClick={() => {
                        setDrawerOpen(false);
                        if (!active) onNavigateChapter(ch.slug);
                      }}
                    >
                      <span>{ch.name}</span>
                      <span className="drawer-chap-right">
                        {offline && <WifiOff size={12} />}
                        {ch.updatedAt}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
