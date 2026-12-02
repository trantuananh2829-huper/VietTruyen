import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Item, Pressable, Stagger, fadeUp, spring } from '../lib/anim';
import { ArrowCurve, ChevronLeft, ChevronRight, Flame, Moon, Play, RefreshCw, SlidersHorizontal, Sun, X } from './icons';
import type { ComicSummary, FilterState, Genre, HistoryEntry } from '../types';
import { fetchComicList, proxyImageUrl } from '../lib/api';
import { BRAND_BANNER } from '../lib/brandBanner';
import { ComicCard } from './ComicCard';
import { FilterSheet } from './FilterSheet';

interface ExploreViewProps {
  genres: Genre[];
  selectedGenre: Genre | null;
  onClearGenre: () => void;
  onSelectGenre: (genre: Genre) => void;
  latestHistory: HistoryEntry | null;
  offlineCounts: Record<string, number>;
  isOnline: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenComic: (slug: string) => void;
  onResumeChapter: (chapterSlug: string) => void;
}

const RANK_TABS = [
  { id: 'latest', label: 'Mới ra lò' },
  { id: 'top-day', label: 'Hot hôm nay' },
  { id: 'top-week', label: 'Hot tuần này' },
  { id: 'top-month', label: 'Hot tháng này' },
  { id: 'completed', label: 'Full rồi nè' },
  { id: 'favorite', label: 'Cưng nhất' },
];

const EMPTY_FILTER: FilterState = { categories: [], status: '', sort: '', country: '' };

export function ExploreView({
  genres,
  selectedGenre,
  onClearGenre,
  onSelectGenre,
  latestHistory,
  offlineCounts,
  isOnline,
  theme,
  onToggleTheme,
  onOpenComic,
  onResumeChapter,
}: ExploreViewProps) {
  const [activeTab, setActiveTab] = useState('latest');
  const [filter, setFilter] = useState<FilterState>(EMPTY_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ComicSummary[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [staleData, setStaleData] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const hasFilter =
    filter.categories.length > 0 ||
    filter.status !== '' ||
    filter.sort !== '' ||
    filter.country !== '';

  const filterCount =
    filter.categories.length +
    (filter.status ? 1 : 0) +
    (filter.sort ? 1 : 0) +
    (filter.country ? 1 : 0);

  useEffect(() => {
    setPage(1);
  }, [activeTab, selectedGenre?.slug, filter]);

  useEffect(() => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    // Thể loại + bộ lọc kết hợp được: thể loại chuyển thành category id
    // để gọi chung qua tìm kiếm nâng cao, thay vì lặng lẽ xóa bộ lọc.
    const genreId = selectedGenre?.id || '';
    const effectiveCategories = genreId
      ? [genreId, ...filter.categories.filter((c) => c !== genreId)]
      : filter.categories;
    const hasAdvanced =
      effectiveCategories.length > 0 ||
      filter.status !== '' ||
      filter.sort !== '' ||
      filter.country !== '';

    // Cache cuc bo 5 phut (SWR): mo lai app/tab thi hien ngay danh sach
    // cu trong luc fetch ban moi o nen, thay vi doi 4-5s xem skeleton.
    const listParams = {
      tab: !selectedGenre && !hasAdvanced ? activeTab : undefined,
      genre: selectedGenre && !hasAdvanced ? selectedGenre.slug : undefined,
      categories: hasAdvanced ? effectiveCategories : undefined,
      status: hasAdvanced ? filter.status : undefined,
      sort: hasAdvanced ? filter.sort : undefined,
      country: hasAdvanced ? filter.country : undefined,
      page,
    };
    const cacheKey = `vt:list:${JSON.stringify(listParams)}`;
    let servedFromCache = false;
    try {
      const raw = sessionStorage.getItem(cacheKey);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && Date.now() - saved.ts < 5 * 60 * 1000 && Array.isArray(saved.items)) {
          servedFromCache = true;
          setItems(saved.items);
          setTotalPages(saved.totalPages || 1);
          setHasNext(Boolean(saved.hasNext));
          setStaleData(false);
          setLoading(false);
          setError('');
        }
      }
    } catch {
      // sessionStorage day/het han: bo qua, fetch nhu cu.
    }
    if (!servedFromCache) {
      setLoading(true);
      setError('');
    }

    fetchComicList(listParams, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setItems(res.items);
        setTotalPages(res.totalPages);
        setHasNext(res.hasNext);
        setStaleData(Boolean(res.stale));
        setLoading(false);
        try {
          sessionStorage.setItem(
            cacheKey,
            JSON.stringify({
              ts: Date.now(),
              items: res.items,
              totalPages: res.totalPages,
              hasNext: res.hasNext,
            })
          );
        } catch {
          // Bo qua khi het quota.
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        // Da co du lieu cache hien san thi giu nguyen, khong doi sang
        // man hinh loi chi vi ban moi fetch hong.
        if (servedFromCache) return;
        setError(err instanceof Error ? err.message : 'Không thể tải danh sách truyện');
        setLoading(false);
      });

    return () => ctrl.abort();
  }, [activeTab, selectedGenre?.slug, selectedGenre?.id, filter, page, reloadKey]);

  const handleApplyFilter = (next: FilterState) => {
    setFilter(next);
  };

  const handleSelectTab = (tabId: string) => {
    if (selectedGenre) onClearGenre();
    if (hasFilter) setFilter(EMPTY_FILTER);
    setActiveTab(tabId);
  };

  const quickGenres = genres.slice(0, 12);

  return (
    <div className="screen">
      <header className="top-bar home-top-bar">
        <img className="brand-banner" src={BRAND_BANNER} alt="ViệtTruyện" />
        <div className="top-bar-actions">
          <Pressable
            className={`icon-pill ${filterCount > 0 ? 'icon-pill-active' : ''}`}
            onClick={() => setFilterOpen(true)}
            aria-label="Bộ lọc"
          >
            <SlidersHorizontal size={17} />
            <span>Lọc nè{filterCount > 0 ? ` (${filterCount})` : ''}</span>
          </Pressable>
          <Pressable
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </Pressable>
        </div>
      </header>

      <div className="screen-content">
        {latestHistory && (
          <motion.div
            className="resume-banner"
            variants={fadeUp}
            initial="hidden"
            animate="show"
          >
            <Pressable
              className="resume-banner-main"
              onClick={() => onResumeChapter(latestHistory.chapterSlug)}
              hoverScale={1}
              tapScale={0.98}
            >
              <img
                src={proxyImageUrl(latestHistory.cover)}
                alt={latestHistory.title}
                className="resume-thumb"
              />
              <div className="resume-meta">
                <span className="resume-label">
                  <Flame size={13} /> Đang cày dở
                </span>
                <strong className="resume-title">{latestHistory.title}</strong>
                <span className="resume-chap">
                  {latestHistory.chapterName} • cày được {Math.round(latestHistory.scrollPercent)}% rồi
                </span>
                <span className="resume-progress">
                  <i style={{ width: `${Math.round(latestHistory.scrollPercent)}%` }} />
                </span>
              </div>
              <span className="resume-play">
                <Play size={16} fill="currentColor" />
              </span>
            </Pressable>
          </motion.div>
        )}

        {latestHistory && (
          <motion.div
            className="resume-note"
            variants={fadeUp}
            initial="hidden"
            animate="show"
          >
            đọc tiếp đi, hay lắm đó <ArrowCurve size={18} />
          </motion.div>
        )}

        <Stagger className="h-scroll tabs-strip" stagger={0.04} role="tablist">
          {RANK_TABS.map((t) => {
            const isActive = !selectedGenre && !hasFilter && activeTab === t.id;
            return (
              <Item
                as="button"
                key={t.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`tab-pill ${isActive ? 'tab-pill-active' : ''}`}
                onClick={() => handleSelectTab(t.id)}
              >
                {isActive && (
                  <motion.span
                    layoutId="rank-tab-pill"
                    className="anim-pill anim-pill-solid"
                    transition={spring}
                  />
                )}
                <span className="anim-pill-content">{t.label}</span>
              </Item>
            );
          })}
        </Stagger>

        {quickGenres.length > 0 && (
          <Stagger className="h-scroll genre-strip" stagger={0.03}>
            {quickGenres.map((g) => (
              <Item
                as="button"
                key={g.slug}
                type="button"
                className={`genre-mini ${selectedGenre?.slug === g.slug ? 'genre-mini-active' : ''}`}
                onClick={() => {
                  // Không xóa bộ lọc khi chọn thể loại: thể loại sẽ kết hợp
                  // với bộ lọc đang có. Thể loại không có id số thì không
                  // kết hợp được nên về trang thể loại như cũ.
                  if (selectedGenre?.slug === g.slug) {
                    onClearGenre();
                  } else if (!g.id && hasFilter) {
                    setFilter(EMPTY_FILTER);
                    onSelectGenre(g);
                  } else {
                    onSelectGenre(g);
                  }
                }}
              >
                {g.name}
              </Item>
            ))}
          </Stagger>
        )}

        <AnimatePresence>
          {(selectedGenre || hasFilter) && (
            <motion.div
              className="active-filter-bar"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
            <span>
              {[
                selectedGenre ? `Thể loại: ${selectedGenre.name}` : '',
                hasFilter ? `Đang lọc (${filterCount} tiêu chí)` : '',
              ]
                .filter(Boolean)
                .join(' • ')}
            </span>
            <Pressable
              className="clear-filter-btn"
              onClick={() => {
                onClearGenre();
                setFilter(EMPTY_FILTER);
              }}
            >
              <X size={14} />
              Xóa lọc
            </Pressable>
            </motion.div>
          )}
        </AnimatePresence>

        {staleData && !loading && items.length > 0 && (
          <motion.div
            className="stale-note"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2 }}
          >
            Đang hiển thị dữ liệu đã lưu — nguồn truyện đang bận.
          </motion.div>
        )}

        {error ? (
          <div className="empty-box">
            <p>{error}</p>
            <p className="muted-sm">
              {isOnline
                ? 'Nguồn truyện đang bận — bấm Thử lại để tải lại danh sách.'
                : 'Bạn đang ngoại tuyến — vào mục Thư viện → Đã tải để đọc truyện offline.'}
            </p>
            <Pressable
              className="btn-primary"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <RefreshCw size={15} />
              Thử lại
            </Pressable>
          </div>
        ) : loading ? (
          <div className="comic-grid">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="comic-skeleton">
                <div className="skeleton-box" />
                <div className="skeleton-line" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="empty-box">
            <p>Không tìm thấy truyện phù hợp với bộ lọc này.</p>
          </div>
        ) : (
          <>
            <Stagger className="comic-grid" stagger={0.04}>
              {items.map((comic, idx) => (
                <ComicCard
                  key={comic.slug}
                  comic={comic}
                  offlineCount={offlineCounts[comic.slug]}
                  eager={idx < 6}
                  onSelect={onOpenComic}
                />
              ))}
            </Stagger>

            <div className="pagination-bar">
              <Pressable
                className="page-btn"
                disabled={page <= 1}
                onClick={() => {
                  setPage((p) => Math.max(1, p - 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <ChevronLeft size={18} />
                Trang trước
              </Pressable>
              <span className="page-indicator">
                Trang {page} / {Math.max(page, totalPages)}
              </span>
              <Pressable
                className="page-btn"
                disabled={!hasNext}
                onClick={() => {
                  setPage((p) => p + 1);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Trang sau
                <ChevronRight size={18} />
              </Pressable>
            </div>
          </>
        )}
      </div>

      <FilterSheet
        open={filterOpen}
        genres={genres}
        value={filter}
        onApply={handleApplyFilter}
        onClose={() => setFilterOpen(false)}
      />
    </div>
  );
}
