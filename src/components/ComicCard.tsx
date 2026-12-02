import { useState } from 'react';
import { Flame, WifiOff } from './icons';
import type { ComicSummary } from '../types';
import { proxyImageUrl } from '../lib/api';

interface ComicCardProps {
  comic: ComicSummary;
  badgeText?: string;
  offlineCount?: number;
  // Hang dau man hinh: tai anh ngay (eager) thay vi doi lazy-load,
  // de bia hien cung luc voi danh sach thay vi hien sau ~1s.
  eager?: boolean;
  onSelect: (slug: string) => void;
}

// "6 Phút Trước" -> "6 phút trước", "1 Giờ Trước" -> "1h trước"
function teenTimeAgo(raw?: string): string {
  if (!raw) return '';
  const m = raw.trim().match(/^(\d+)\s*(phút|giờ|ngày|tuần|tháng|năm)/i);
  if (!m) return raw;
  if (m[2].toLowerCase() === 'giờ') return `${m[1]}h trước`;
  return `${m[1]} ${m[2].toLowerCase()} trước`;
}

export function ComicCard({ comic, badgeText, offlineCount, eager, onSelect }: ComicCardProps) {
  const [useFallback, setUseFallback] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const src = useFallback && comic.fallbackCover
    ? proxyImageUrl(comic.fallbackCover)
    : proxyImageUrl(comic.cover);

  // Nguồn đôi khi trả "Chapter 0" cho truyện chưa có chương thật: ẩn nhãn
  // này thay vì hiển thị gây khó hiểu.
  const latestLabel =
    comic.latestChapter && !/^chapter\s*0\s*$/i.test(comic.latestChapter.trim())
      ? comic.latestChapter
      : '';

  return (
    <button
      type="button"
      className="comic-card"
      onClick={() => onSelect(comic.slug)}
      aria-label={comic.title}
    >
      <div className="comic-cover-wrap">
        {!imgFailed && src ? (
          <img
            src={src}
            alt={comic.title}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            className="comic-cover"
            onError={() => {
              if (!useFallback && comic.fallbackCover && comic.fallbackCover !== comic.cover) {
                setUseFallback(true);
              } else {
                setImgFailed(true);
              }
            }}
          />
        ) : (
          <div className="comic-cover-placeholder">{comic.title.slice(0, 2).toUpperCase()}</div>
        )}

        <div className="comic-badges-top">
          {comic.timeAgo && <span className="badge-pill badge-time">{teenTimeAgo(comic.timeAgo)}</span>}
          {comic.isHot && (
            <span className="badge-pill badge-hot" title="Truyện hot">
              <Flame size={12} />
              Cháy
            </span>
          )}
          {offlineCount && offlineCount > 0 ? (
            <span className="badge-pill badge-offline">
              <WifiOff size={10} />
              {offlineCount}
            </span>
          ) : null}
        </div>

        {(badgeText || latestLabel) && (
          <div className="comic-badge-bottom">{badgeText || latestLabel}</div>
        )}
      </div>
      <div className="comic-title">{comic.title}</div>
    </button>
  );
}
