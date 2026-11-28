import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Moon,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import type { ComicSummary, FilterState, Genre, HistoryEntry } from '../types';
import { fetchComicList, proxyImageUrl } from '../lib/api';
import { ComicCard } from './ComicCard';
import { FilterSheet } from './FilterSheet';

interface ExploreViewProps {
  genres: Genre[];
  selectedGenre: Genre | null;
  onClearGenre: () => void;
  onSelectGenre: (genre: Genre) => void;
  latestHistory: HistoryEntry | null;
  offlineCounts: Record<string, number>;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenComic: (slug: string) => void;
  onResumeChapter: (chapterSlug: string) => void;
}

const RANK_TABS = [
  { id: 'latest', label: 'Mới cập nhật' },
  { id: 'top-day', label: 'Top Ngày' },
  { id: 'top-week', label: 'Top Tuần' },
  { id: 'top-month', label: 'Top Tháng' },
  { id: 'completed', label: 'Truyện Full' },
  { id: 'favorite', label: 'Yêu thích' },
];

const EMPTY_FILTER: FilterState = { categories: [], status: '', sort: '', country: '' };

export function ExploreView({
  genres,
  selectedGenre,
  onClearGenre,
  onSelectGenre,
  latestHistory,
  offlineCounts,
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

    setLoading(true);
    setError('');

    fetchComicList(
      {
        tab: !selectedGenre && !hasFilter ? activeTab : undefined,
        genre: !hasFilter && selectedGenre ? selectedGenre.slug : undefined,
        categories: hasFilter ? filter.categories : undefined,
        status: hasFilter ? filter.status : undefined,
        sort: hasFilter ? filter.sort : undefined,
        country: hasFilter ? filter.country : undefined,
        page,
      },
      ctrl.signal
    )
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setItems(res.items);
        setTotalPages(res.totalPages);
        setHasNext(res.hasNext);
        setLoading(false);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Không thể tải danh sách truyện');
        setLoading(false);
      });

    return () => ctrl.abort();
  }, [activeTab, selectedGenre?.slug, filter, hasFilter, page, reloadKey]);

  const handleApplyFilter = (next: FilterState) => {
    if (selectedGenre) onClearGenre();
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
      <header className="top-bar">
        <div className="brand">
          <div className="brand-mark">
            <BookOpen size={17} />
          </div>
          <div>
            <h1>ViệtTruyện</h1>
            <span className="brand-sub">Sạch quảng cáo</span>
          </div>
        </div>
        <div className="top-bar-actions">
          <button
            type="button"
            className={`icon-pill ${filterCount > 0 ? 'icon-pill-active' : ''}`}
            onClick={() => setFilterOpen(true)}
            aria-label="Bộ lọc"
          >
            <SlidersHorizontal size={17} />
            <span>Lọc{filterCount > 0 ? ` (${filterCount})` : ''}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </div>
      </header>

      <div className="screen-content">
        {latestHistory && (
          <div className="resume-banner">
            <button
              type="button"
              className="resume-banner-main"
              onClick={() => onResumeChapter(latestHistory.chapterSlug)}
            >
              <img
                src={proxyImageUrl(latestHistory.cover)}
                alt={latestHistory.title}
                className="resume-thumb"
              />
              <div className="resume-meta">
                <span className="resume-label">Đang đọc dở</span>
                <strong className="resume-title">{latestHistory.title}</strong>
                <span className="resume-chap">
                  {latestHistory.chapterName} • {Math.round(latestHistory.scrollPercent)}%
                </span>
              </div>
              <span className="resume-play">
                <Play size={16} fill="currentColor" />
              </span>
            </button>
          </div>
        )}

        <div className="h-scroll tabs-strip" role="tablist">
          {RANK_TABS.map((t) => {
            const isActive = !selectedGenre && !hasFilter && activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`tab-pill ${isActive ? 'tab-pill-active' : ''}`}
                onClick={() => handleSelectTab(t.id)}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {quickGenres.length > 0 && (
          <div className="h-scroll genre-strip">
            {quickGenres.map((g) => (
              <button
                key={g.slug}
                type="button"
                className={`genre-mini ${selectedGenre?.slug === g.slug ? 'genre-mini-active' : ''}`}
                onClick={() => {
                  if (hasFilter) setFilter(EMPTY_FILTER);
                  if (selectedGenre?.slug === g.slug) {
                    onClearGenre();
                  } else {
                    onSelectGenre(g);
                  }
                }}
              >
                {g.name}
              </button>
            ))}
          </div>
        )}

        {(selectedGenre || hasFilter) && (
          <div className="active-filter-bar">
            <span>
              {selectedGenre
                ? `Thể loại: ${selectedGenre.name}`
                : `Đang lọc (${filterCount} tiêu chí)`}
            </span>
            <button
              type="button"
              className="clear-filter-btn"
              onClick={() => {
                onClearGenre();
                setFilter(EMPTY_FILTER);
              }}
            >
              <X size={14} />
              Xóa lọc
            </button>
          </div>
        )}

        {error ? (
          <div className="empty-box">
            <p>{error}</p>
            <p className="muted-sm">
              Nếu bạn đang mất mạng, hãy vào mục Thư viện → Đã tải để đọc truyện offline.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <RefreshCw size={15} />
              Thử lại
            </button>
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
            <div className="comic-grid">
              {items.map((comic) => (
                <ComicCard
                  key={comic.slug}
                  comic={comic}
                  offlineCount={offlineCounts[comic.slug]}
                  onSelect={onOpenComic}
                />
              ))}
            </div>

            <div className="pagination-bar">
              <button
                type="button"
                className="page-btn"
                disabled={page <= 1}
                onClick={() => {
                  setPage((p) => Math.max(1, p - 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <ChevronLeft size={18} />
                Trang trước
              </button>
              <span className="page-indicator">
                Trang {page} / {Math.max(page, totalPages)}
              </span>
              <button
                type="button"
                className="page-btn"
                disabled={!hasNext}
                onClick={() => {
                  setPage((p) => p + 1);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Trang sau
                <ChevronRight size={18} />
              </button>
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
