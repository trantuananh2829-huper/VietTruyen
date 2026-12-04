export interface Genre {
  id: string;
  slug: string;
  name: string;
}

export interface ComicSummary {
  slug: string;
  title: string;
  cover: string;
  fallbackCover?: string;
  timeAgo?: string;
  isHot?: boolean;
  latestChapter?: string;
  latestChapterSlug?: string;
}

export interface ComicListResponse {
  items: ComicSummary[];
  page: number;
  totalPages: number;
  hasNext: boolean;
  /** true khi dữ liệu lấy từ cache cũ vì nguồn đang lỗi */
  stale?: boolean;
}

export interface SuggestItem {
  slug: string;
  title: string;
  altTitle: string;
  cover: string;
  fallbackCover?: string;
  latestChapter: string;
}

export interface ChapterItem {
  slug: string;
  name: string;
  updatedAt: string;
}

export interface ComicDetail {
  slug: string;
  title: string;
  altNames: string;
  cover: string;
  fallbackCover?: string;
  author: string;
  status: string;
  likes: string;
  follows: string;
  views: string;
  genres: { slug: string; name: string }[];
  description: string;
  chapters: ChapterItem[];
}

export interface ChapterImage {
  index: number;
  url: string;
  fallbackUrl?: string;
}

export interface ChapterContent {
  chapterSlug: string;
  comicSlug: string;
  comicTitle: string;
  chapterTitle: string;
  updatedAt: string;
  prevChapter: string | null;
  nextChapter: string | null;
  images: ChapterImage[];
}

export interface FavoriteEntry {
  slug: string;
  title: string;
  cover: string;
  fallbackCover?: string;
  latestChapter?: string;
  addedAt: number;
}

export interface HistoryEntry {
  slug: string;
  title: string;
  cover: string;
  fallbackCover?: string;
  chapterSlug: string;
  chapterName: string;
  scrollPercent: number;
  readChapters: string[];
  updatedAt: number;
}

export interface OfflineChapterRecord {
  chapterSlug: string;
  comicSlug: string;
  comicTitle: string;
  comicCoverUrl: string;
  chapterTitle: string;
  prevChapter: string | null;
  nextChapter: string | null;
  pageCount: number;
  totalBytes: number;
  downloadedAt: number;
  images: Blob[];
}

export type OfflineChapterMeta = Omit<OfflineChapterRecord, 'images'>;

export interface OfflineComicRecord {
  slug: string;
  title: string;
  coverUrl: string;
  coverBlob?: Blob;
  author: string;
  status: string;
  genres: { slug: string; name: string }[];
  description: string;
  chapters: ChapterItem[];
  savedAt: number;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  readerWidth: 'full' | 'compact';
  showPageBadge: boolean;
  autoNextChapter: boolean;
}

export interface FilterState {
  categories: string[];
  status: string;
  sort: string;
  country: string;
}

export interface DownloadProgress {
  chapterSlug: string;
  done: number;
  total: number;
  status: 'downloading' | 'error';
  error?: string;
}

/** Tiến độ tải hàng loạt (tải tất cả / tải N chương), chạy tuần tự từng chương. */
export interface BatchDownloadProgress {
  total: number;
  done: number;
  failed: number;
  currentSlug: string | null;
  active: boolean;
  /** Có lượt tải nền (Background Fetch) đang chạy. */
  background?: boolean;
}
