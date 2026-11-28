import { useState } from 'react';
import { Flame, WifiOff } from 'lucide-react';
import type { ComicSummary } from '../types';
import { proxyImageUrl } from '../lib/api';

interface ComicCardProps {
  comic: ComicSummary;
  badgeText?: string;
  offlineCount?: number;
  onSelect: (slug: string) => void;
}

export function ComicCard({ comic, badgeText, offlineCount, onSelect }: ComicCardProps) {
  const [useFallback, setUseFallback] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const src = useFallback && comic.fallbackCover
    ? proxyImageUrl(comic.fallbackCover)
    : proxyImageUrl(comic.cover);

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
            loading="lazy"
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
          {comic.timeAgo && <span className="badge-pill badge-time">{comic.timeAgo}</span>}
          {comic.isHot && (
            <span className="badge-pill badge-hot" title="Truyện hot">
              <Flame size={11} />
              Hot
            </span>
          )}
          {offlineCount && offlineCount > 0 ? (
            <span className="badge-pill badge-offline">
              <WifiOff size={10} />
              {offlineCount}
            </span>
          ) : null}
        </div>

        {(badgeText || comic.latestChapter) && (
          <div className="comic-badge-bottom">{badgeText || comic.latestChapter}</div>
        )}
      </div>
      <div className="comic-title">{comic.title}</div>
    </button>
  );
}
