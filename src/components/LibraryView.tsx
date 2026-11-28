import { useMemo, useState } from 'react';
import {
  Bookmark,
  Clock,
  Download,
  Play,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type { FavoriteEntry, HistoryEntry, OfflineChapterMeta } from '../types';
import { proxyImageUrl } from '../lib/api';
import { formatBytes, formatRelativeTime } from '../lib/storage';
import { ComicCard } from './ComicCard';

interface LibraryViewProps {
  favorites: FavoriteEntry[];
  history: HistoryEntry[];
  offlineChapters: OfflineChapterMeta[];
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
  onOpenComic,
  onOpenChapter,
  onRemoveHistory,
  onClearHistory,
  onDeleteOfflineChapter,
  onDeleteOfflineComic,
}: LibraryViewProps) {
  const [subTab, setSubTab] = useState<LibraryTab>('favorites');
  const [expandedOffline, setExpandedOffline] = useState<string | null>(null);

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
        <h1 className="screen-title">Thư viện</h1>
        {subTab === 'history' && history.length > 0 && (
          <button type="button" className="text-btn danger-text" onClick={onClearHistory}>
            <Trash2 size={15} />
            Xóa tất cả
          </button>
        )}
        {subTab === 'offline' && offlineChapters.length > 0 && (
          <span className="muted-sm">{formatBytes(totalOfflineBytes)}</span>
        )}
      </header>

      <div className="segmented-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'favorites'}
          className={`seg-btn ${subTab === 'favorites' ? 'seg-btn-active' : ''}`}
          onClick={() => setSubTab('favorites')}
        >
          <Bookmark size={15} />
          Theo dõi ({favorites.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'history'}
          className={`seg-btn ${subTab === 'history' ? 'seg-btn-active' : ''}`}
          onClick={() => setSubTab('history')}
        >
          <Clock size={15} />
          Lịch sử ({history.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'offline'}
          className={`seg-btn ${subTab === 'offline' ? 'seg-btn-active' : ''}`}
          onClick={() => setSubTab('offline')}
        >
          <Download size={15} />
          Đã tải ({offlineChapters.length})
        </button>
      </div>

      <div className="screen-content">
        {subTab === 'favorites' &&
          (favorites.length === 0 ? (
            <div className="empty-box">
              <Bookmark size={34} className="empty-icon" />
              <p>Chưa có truyện nào được theo dõi.</p>
              <p className="muted-sm">Mở một bộ truyện và bấm Theo dõi để lưu vào đây.</p>
            </div>
          ) : (
            <div className="comic-grid">
              {favorites.map((fav) => {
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
            </div>
          ))}

        {subTab === 'history' &&
          (history.length === 0 ? (
            <div className="empty-box">
              <Clock size={34} className="empty-icon" />
              <p>Lịch sử đọc đang trống.</p>
              <p className="muted-sm">Các chương bạn đã mở sẽ tự động lưu tiến độ tại đây.</p>
            </div>
          ) : (
            <div className="list-stack">
              {history.map((item) => (
                <div key={item.slug} className="history-row">
                  <button
                    type="button"
                    className="history-thumb-btn"
                    onClick={() => onOpenComic(item.slug)}
                  >
                    <img
                      src={proxyImageUrl(item.cover)}
                      alt={item.title}
                      className="history-thumb"
                    />
                  </button>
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
                    <button
                      type="button"
                      className="icon-btn-accent"
                      onClick={() => onOpenChapter(item.chapterSlug)}
                      title="Đọc tiếp"
                    >
                      <Play size={16} fill="currentColor" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn-ghost"
                      onClick={() => onRemoveHistory(item.slug)}
                      title="Xóa khỏi lịch sử"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))}

        {subTab === 'offline' &&
          (offlineGroups.length === 0 ? (
            <div className="empty-box">
              <WifiOff size={34} className="empty-icon" />
              <p>Chưa có chương nào được tải offline.</p>
              <p className="muted-sm">
                Mở chi tiết truyện và nhấn biểu tượng tải xuống cạnh chương để đọc khi không có mạng.
              </p>
            </div>
          ) : (
            <div className="list-stack">
              {offlineGroups.map((group) => {
                const isOpen = expandedOffline === group.comicSlug;
                return (
                  <div key={group.comicSlug} className="offline-card">
                    <div className="offline-card-head">
                      <button
                        type="button"
                        className="offline-card-main"
                        onClick={() =>
                          setExpandedOffline(isOpen ? null : group.comicSlug)
                        }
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
                      </button>
                      <button
                        type="button"
                        className="icon-btn-ghost danger-text"
                        onClick={() => onDeleteOfflineComic(group.comicSlug)}
                        title="Xóa toàn bộ truyện đã tải"
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>

                    {isOpen && (
                      <div className="offline-chap-list">
                        {group.chapters.map((ch) => (
                          <div key={ch.chapterSlug} className="offline-chap-row">
                            <button
                              type="button"
                              className="offline-chap-btn"
                              onClick={() => onOpenChapter(ch.chapterSlug)}
                            >
                              <span>{ch.chapterTitle}</span>
                              <span className="muted-sm">
                                {ch.pageCount} trang • {formatBytes(ch.totalBytes)}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="icon-btn-ghost"
                              onClick={() => onDeleteOfflineChapter(ch.chapterSlug)}
                              title="Xóa chương này"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
      </div>
    </div>
  );
}
