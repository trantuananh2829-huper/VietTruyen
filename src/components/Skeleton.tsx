// Hollow loading dùng chung: khung rỗng + shimmer (class skeleton-box /
// skeleton-line đã có trong styles.css). Chỉ dùng cho trạng thái tải,
// không dùng cho tác vụ nền ngắn (nút tải chương, retry vẫn giữ spinner).
import type { CSSProperties } from 'react';

export function SkeletonBox({
  className = '',
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return <div className={`skeleton-box ${className}`} style={style} aria-hidden="true" />;
}

export function SkeletonLine({
  width,
  className = '',
}: {
  width?: string | number;
  className?: string;
}) {
  return (
    <div
      className={`skeleton-line ${className}`}
      style={width ? { width } : undefined}
      aria-hidden="true"
    />
  );
}

/** Lưới bìa truyện: đúng hình dạng comic-skeleton đã có. */
export function ComicGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="comic-grid" role="status" aria-label="Đang tải danh sách truyện">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="comic-skeleton">
          <SkeletonBox />
          <SkeletonLine />
        </div>
      ))}
    </div>
  );
}

/** Hàng danh sách chương: vạch dài + vạch ngắn. */
export function ChapterRowSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div role="status" aria-label="Đang tải danh sách chương">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="skeleton-row">
          <SkeletonLine width="62%" />
          <SkeletonLine width={64} />
        </div>
      ))}
    </div>
  );
}

/** Hàng gợi ý tìm kiếm: ảnh nhỏ + 2 dòng chữ. */
export function SuggestSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="suggest-list" role="status" aria-label="Đang tải gợi ý">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="suggest-row">
          <div className="skeleton-thumb" aria-hidden="true" />
          <div className="skeleton-col">
            <SkeletonLine width="70%" />
            <SkeletonLine width="45%" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Hero trang chi tiết: bìa + tiêu đề + nút + danh sách chương. */
export function DetailHeroSkeleton() {
  return (
    <div role="status" aria-label="Đang tải thông tin truyện">
      <div className="detail-hero">
        <div className="detail-hero-inner">
          <SkeletonBox className="skeleton-poster" />
          <div className="skeleton-col">
            <SkeletonLine width="90%" />
            <SkeletonLine width="55%" />
            <SkeletonLine width="40%" />
          </div>
        </div>
      </div>
      <div className="detail-cta-row">
        <div className="skeleton-btn skeleton-btn-flex" aria-hidden="true" />
        <div className="skeleton-btn" style={{ width: 110 }} aria-hidden="true" />
      </div>
      <ChapterRowSkeleton count={6} />
    </div>
  );
}

/** Banner "Đang cày dở" ở trang chủ. */
export function ResumeBannerSkeleton() {
  return (
    <div className="resume-banner" role="status" aria-label="Đang tải truyện đang đọc dở">
      <div className="resume-banner-main">
        <div className="skeleton-thumb skeleton-thumb-lg" aria-hidden="true" />
        <div className="skeleton-col">
          <SkeletonLine width="40%" />
          <SkeletonLine width="85%" />
          <SkeletonLine width="60%" />
        </div>
      </div>
    </div>
  );
}

/** Hàng lịch sử / offline trong Tủ truyện. */
export function HistoryRowSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="list-stack" role="status" aria-label="Đang tải">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="history-row">
          <div className="skeleton-thumb skeleton-thumb-lg" aria-hidden="true" />
          <div className="skeleton-col">
            <SkeletonLine width="75%" />
            <SkeletonLine width="50%" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Trang truyện trong trình đọc: giữ chỗ đúng tỉ lệ trang, tránh nhảy layout. */
export function ReaderPageSkeleton() {
  return <div className="skeleton-box reader-page-skeleton" aria-hidden="true" />;
}
