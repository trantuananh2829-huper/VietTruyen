import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Item, Pressable, Stagger, fadeUp, spring } from '../lib/anim';
import { Bookmark, Clock, Download, Play, Search, Trash2, WifiOff } from './icons';
import type { FavoriteEntry, HistoryEntry, OfflineChapterMeta } from '../types';
import { proxyImageUrl } from '../lib/api';
import { formatBytes, formatRelativeTime } from '../lib/storage';
import { ComicCard } from './ComicCard';
import { HistoryRowSkeleton } from './Skeleton';

interface LibraryViewProps {
  favorites: FavoriteEntry[];
  history: HistoryEntry[];
  offlineChapters: OfflineChapterMeta[];
  offlineLoading: boolean;
  onOpenComic: (slug: string) => void;
  onOpenChapter: (chapterSlug: string) => void;
  onRemoveHistory: (slug: string) => void;
  onClearHistory: () => void;
  onDeleteOfflineChapter: (chapterSlug: string) => void;
  onDeleteOfflineComic: (comicSlug: string) => void;
}

type LibraryTab = 'favorites' | 'history' | 'offline';

export function LibraryView({
  favorites,
  history,
  offlineChapters,
  offlineLoading,
  onOpenComic,
  onOpenChapter,
  onRemoveHistory,
  onClearHistory,
  onDeleteOfflineChapter,
  onDeleteOfflineComic,
}: LibraryViewProps) {
  const [subTab, setSubTab] = useState<LibraryTab>('favorites');
  const [expandedOffline, setExpandedOffline] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [favSort, setFavSort] = useState<'added' | 'recent' | 'title'>('added');

  const matches = (title: string) => {
    const q = query.trim().toLowerCase();
    return !q || title.toLowerCase().includes(q);
  };

  const visibleFavorites = useMemo(() => {
    const readAt = new Map(history.map((h) => [h.slug, h.updatedAt]));
    const q = query.trim().toLowerCase();
    const list = favorites.filter((f) => !q || f.title.toLowerCase().includes(q));
    if (favSort === 'title') return [...list].sort((a, b) => a.title.localeCompare(b.title, 'vi'));
    if (favSort === 'recent') {
      return [...list].sort((a, b) => (readAt.get(b.slug) ?? 0) - (readAt.get(a.slug) ?? 0));
    }
    return list;
  }, [favorites, history, query, favSort]);

  const offlineCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of offlineChapters) {
      map[c.comicSlug] = (map[c.comicSlug] || 0) + 1;
    }
    return map;
  }, [offlineChapters]);

  const offlineGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        comicSlug: string;
        comicTitle: string;
        comicCoverUrl: string;
        totalBytes: number;
        chapters: OfflineChapterMeta[];
      }
    >();

    for (const ch of offlineChapters) {
      const existing = groups.get(ch.comicSlug);
      if (existing) {
        existing.chapters.push(ch);
        existing.totalBytes += ch.totalBytes;
      } else {
        groups.set(ch.comicSlug, {
          comicSlug: ch.comicSlug,
          comicTitle: ch.comicTitle,
          comicCoverUrl: ch.comicCoverUrl,
          totalBytes: ch.totalBytes,
          chapters: [ch],
        });
      }
    }
    return Array.from(groups.values());
  }, [offlineChapters]);

  const totalOfflineBytes = useMemo(
    () => offlineChapters.reduce((sum, ch) => sum + ch.totalBytes, 0),
    [offlineChapters]
  );

  return (
    <div className="screen">
      <header className="top-bar">
        <h1 className="screen-title">Tủ truyện</h1>
        {subTab === 'history' && history.length > 0 && (
          <Pressable className="text-btn danger-text" onClick={onClearHistory}>
            <Trash2 size={15} />
            Xóa tất cả
          </Pressable>
        )}
        {subTab === 'offline' && offlineChapters.length > 0 && (
          <span className="muted-sm">{formatBytes(totalOfflineBytes)}</span>
        )}
      </header>

      <div className="segmented-tabs" role="tablist">
        {(
          [
            { id: 'favorites', label: `Theo dõi (${favorites.length})`, icon: <Bookmark size={15} /> },
            { id: 'history', label: `Lịch sử (${history.length})`, icon: <Clock size={15} /> },
            { id: 'offline', label: `Đã tải (${offlineChapters.length})`, icon: <Download size={15} /> },
          ] as const
        ).map((t) => (
          <motion.button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={subTab === t.id}
            className={`seg-btn ${subTab === t.id ? 'seg-btn-active' : ''}`}
            onClick={() => setSubTab(t.id)}
            whileTap={{ scale: 0.97 }}
            transition={spring}
          >
            {subTab === t.id && (
              <motion.span
                layoutId="lib-seg-pill"
                className="anim-pill anim-pill-solid"
                transition={spring}
              />
            )}
            <span className="anim-pill-content-row">
              {t.icon}
              {t.label}
            </span>
          </motion.button>
        ))}
      </div>

      <div className="screen-content">
        {((subTab === 'favorites' && favorites.length > 0) ||
          (subTab === 'history' && history.length > 0) ||
          (subTab === 'offline' && offlineGroups.length > 0)) && (
          <div className="lib-tools">
            <label className="chap-search-wrap">
              <Search size={15} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm trong tủ truyện..."
                className="chap-search-input"
                aria-label="Tìm trong tủ truyện"
              />
            </label>
            {subTab === 'favorites' && (
              <select
                className="dl-scope-select"
                value={favSort}
                onChange={(e) => setFavSort(e.target.value as typeof favSort)}
                aria-label="Sắp xếp truyện theo dõi"
              >
                <option value="added">Mới theo dõi</option>
                <option value="recent">Đọc gần đây</option>
                <option value="title">Tên A → Z</option>
              </select>
            )}
          </div>
        )}
        {subTab === 'favorites' &&
          (favorites.length === 0 ? (
            <motion.div
              className="empty-box"
              variants={fadeUp}
              initial="hidden"
              animate="show"
            >
              <Bookmark size={34} className="empty-icon" />
              <p>Chưa có truyện nào được theo dõi.</p>
              <p className="muted-sm">Mở một bộ truyện và bấm Theo dõi để lưu vào đây.</p>
            </motion.div>
          ) : (
            <Stagger className="comic-grid" stagger={0.04}>
              {visibleFavorites.map((fav) => {
                const hist = history.find((h) => h.slug === fav.slug);
                return (
                  <ComicCard
                    key={fav.slug}
                    comic={{
                      slug: fav.slug,
                      title: fav.title,
                      cover: fav.cover,
                      fallbackCover: fav.fallbackCover,
                      latestChapter: hist ? `Đọc: ${hist.chapterName}` : fav.latestChapter,
                    }}
                    offlineCount={offlineCounts[fav.slug]}
                    onSelect={onOpenComic}
                  />
                );
              })}
            </Stagger>
          ))}

        {subTab === 'history' &&
          (history.length === 0 ? (
            <motion.div
              className="empty-box"
              variants={fadeUp}
              initial="hidden"
              animate="show"
            >
              <Clock size={34} className="empty-icon" />
              <p>Lịch sử đọc đang trống.</p>
              <p className="muted-sm">Các chương bạn đã mở sẽ tự động lưu tiến độ tại đây.</p>
            </motion.div>
          ) : (
            <Stagger className="list-stack" stagger={0.04}>
              {history.filter((h) => matches(h.title)).map((item) => (
                <Item key={item.slug} className="history-row">
                  <Pressable
                    className="history-thumb-btn"
                    onClick={() => onOpenComic(item.slug)}
                    hoverScale={1}
                    tapScale={0.96}
                  >
                    <img
                      src={proxyImageUrl(item.cover)}
                      alt={item.title}
                      className="history-thumb"
                    />
                  </Pressable>
                  <div className="history-body" onClick={() => onOpenComic(item.slug)}>
                    <strong className="history-title">{item.title}</strong>
                    <span className="history-chap">{item.chapterName}</span>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.min(100, Math.max(4, item.scrollPercent))}%` }}
                      />
                    </div>
                    <span className="history-time">
                      {formatRelativeTime(item.updatedAt)} • {Math.round(item.scrollPercent)}%
                    </span>
                  </div>
                  <div className="history-actions">
                    <Pressable
                      className="icon-btn-accent"
                      onClick={() => onOpenChapter(item.chapterSlug)}
                      title="Đọc tiếp"
                    >
                      <Play size={16} fill="currentColor" />
                    </Pressable>
                    <Pressable
                      className="icon-btn-ghost"
                      onClick={() => onRemoveHistory(item.slug)}
                      title="Xóa khỏi lịch sử"
                    >
                      <Trash2 size={16} />
                    </Pressable>
                  </div>
                </Item>
              ))}
            </Stagger>
          ))}

        {subTab === 'offline' &&
          (offlineLoading && offlineGroups.length === 0 ? (
            <HistoryRowSkeleton count={3} />
          ) : offlineGroups.length === 0 ? (
            <motion.div
              className="empty-box"
              variants={fadeUp}
              initial="hidden"
              animate="show"
            >
              <WifiOff size={34} className="empty-icon" />
              <p>Chưa có chương nào được tải offline.</p>
              <p className="muted-sm">
                Mở chi tiết truyện và nhấn biểu tượng tải xuống cạnh chương để đọc khi không có mạng.
              </p>
            </motion.div>
          ) : (
            <Stagger className="list-stack" stagger={0.04}>
              {offlineGroups.filter((g) => matches(g.comicTitle)).map((group) => {
                const isOpen = expandedOffline === group.comicSlug;
                return (
                  <Item key={group.comicSlug} className="offline-card">
                    <div className="offline-card-head">
                      <Pressable
                        className="offline-card-main"
                        onClick={() =>
                          setExpandedOffline(isOpen ? null : group.comicSlug)
                        }
                        hoverScale={1}
                        tapScale={0.98}
                      >
                        <img
                          src={proxyImageUrl(group.comicCoverUrl)}
                          alt={group.comicTitle}
                          className="history-thumb"
                        />
                        <div className="offline-meta">
                          <strong>{group.comicTitle}</strong>
                          <span className="muted-sm">
                            {group.chapters.length} chương • {formatBytes(group.totalBytes)}
                          </span>
                          <span className="offline-pill">
                            <WifiOff size={11} /> Sẵn sàng đọc offline
                          </span>
                        </div>
                      </Pressable>
                      <Pressable
                        className="icon-btn-ghost danger-text"
                        onClick={() => onDeleteOfflineComic(group.comicSlug)}
                        title="Xóa toàn bộ truyện đã tải"
                      >
                        <Trash2 size={17} />
                      </Pressable>
                    </div>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          className="offline-chap-list"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.25, ease: 'easeOut' }}
                          style={{ overflow: 'hidden' }}
                        >
                          {group.chapters.map((ch) => (
                            <div key={ch.chapterSlug} className="offline-chap-row">
                              <Pressable
                                className="offline-chap-btn"
                                onClick={() => onOpenChapter(ch.chapterSlug)}
                                hoverScale={1}
                                tapScale={0.98}
                              >
                                <span>{ch.chapterTitle}</span>
                                <span className="muted-sm">
                                  {ch.pageCount} trang • {formatBytes(ch.totalBytes)}
                                </span>
                              </Pressable>
                              <Pressable
                                className="icon-btn-ghost"
                                onClick={() => onDeleteOfflineChapter(ch.chapterSlug)}
                                title="Xóa chương này"
                              >
                                <Trash2 size={15} />
                              </Pressable>
                            </div>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </Item>
                );
              })}
            </Stagger>
          ))}
      </div>
    </div>
  );
}
