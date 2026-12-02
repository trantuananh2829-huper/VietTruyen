import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, Compass, Search, Settings, WifiOff } from './components/icons';
import type {
  AppSettings,
  ComicDetail,
  DownloadProgress,
  FavoriteEntry,
  Genre,
  HistoryEntry,
  OfflineChapterMeta,
} from './types';
import { fetchGenres } from './lib/api';
import {
  clearAllOfflineData,
  deleteOfflineChapter,
  deleteOfflineComic,
  downloadChapterOffline,
  listOfflineChaptersMeta,
  loadFavorites,
  loadHistory,
  loadSettings,
  saveFavorites,
  saveHistory,
  saveSettings,
} from './lib/storage';
import { ExploreView } from './components/ExploreView';
import { SearchView } from './components/SearchView';
import { LibraryView } from './components/LibraryView';
import { SettingsView } from './components/SettingsView';
import { ComicDetailView } from './components/ComicDetailView';
import { ReaderView } from './components/ReaderView';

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

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseHash());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [favorites, setFavorites] = useState<FavoriteEntry[]>(() => loadFavorites());
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [offlineChapters, setOfflineChapters] = useState<OfflineChapterMeta[]>([]);
  const [downloads, setDownloads] = useState<Record<string, DownloadProgress>>({});
  const [genres, setGenres] = useState<Genre[]>([]);
  const [selectedGenre, setSelectedGenre] = useState<Genre | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => navigator.onLine);
  const [toast, setToast] = useState('');
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const cachedComicRef = useRef<ComicDetail | null>(null);
  const toastTimerRef = useRef<number | null>(null);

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

  // Load genres and offline chapters metadata
  useEffect(() => {
    listOfflineChaptersMeta()
      .then(setOfflineChapters)
      .catch(() => {});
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

  const handleDownloadChapter = useCallback(
    async (
      chapterSlug: string,
      comicInfo: { slug: string; title: string; cover: string; detail?: ComicDetail }
    ) => {
      setDownloads((prev) => ({
        ...prev,
        [chapterSlug]: { chapterSlug, done: 0, total: 0, status: 'downloading' },
      }));

      try {
        await downloadChapterOffline(chapterSlug, comicInfo, (done, total) => {
          setDownloads((prev) => ({
            ...prev,
            [chapterSlug]: { chapterSlug, done, total, status: 'downloading' },
          }));
        });
        setDownloads((prev) => {
          const next = { ...prev };
          delete next[chapterSlug];
          return next;
        });
        refreshOffline();
        showToast('Đã tải chương để đọc offline');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Tải chương thất bại';
        setDownloads((prev) => {
          const next = { ...prev };
          delete next[chapterSlug];
          return next;
        });
        showToast(`Lỗi tải offline: ${msg}`);
      }
    },
    [refreshOffline, showToast]
  );

  const handleDeleteOfflineChapter = useCallback(
    async (chapterSlug: string) => {
      await deleteOfflineChapter(chapterSlug);
      refreshOffline();
      showToast('Đã xóa chương offline');
    },
    [refreshOffline, showToast]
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

  return (
    <div className="app-shell">
      {!isOnline && (
        <div className="global-offline-bar">
          <WifiOff size={14} />
          Đang ngoại tuyến — bạn vẫn đọc được các chương trong Tủ truyện → Đã tải
        </div>
      )}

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
          onDeleteOfflineChapter={handleDeleteOfflineChapter}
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

      {route.kind === 'tab' && (
        <nav className="bottom-nav" aria-label="Điều hướng chính">
          <button
            type="button"
            className={`nav-item ${activeTab === 'explore' ? 'nav-item-active' : ''}`}
            onClick={() => navigateTo('explore')}
          >
            <Compass size={21} />
            <span>Lượn lờ</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'search' ? 'nav-item-active' : ''}`}
            onClick={() => navigateTo('search')}
          >
            <Search size={21} />
            <span>Tìm truyện</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'library' ? 'nav-item-active' : ''}`}
            onClick={() => navigateTo('library')}
          >
            <BookMarked size={21} />
            <span>Tủ truyện</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'settings' ? 'nav-item-active' : ''}`}
            onClick={() => navigateTo('settings')}
          >
            <Settings size={21} />
            <span>Chỉnh chọt</span>
          </button>
        </nav>
      )}

      {toast && (
        <div className="floating-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
