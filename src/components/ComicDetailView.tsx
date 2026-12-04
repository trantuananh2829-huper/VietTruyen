import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Pressable, fadeUp, scaleIn } from '../lib/anim';
import { ArrowDownUp, ArrowLeft, Bookmark, BookmarkCheck, Check, CheckCircle2, Download, Eye, Heart, Loader2, Play, RefreshCw, Search, Trash2, WifiOff, X } from './icons';
import type {
  BatchDownloadProgress,
  ComicDetail,
  DownloadProgress,
  Genre,
  HistoryEntry,
  OfflineChapterMeta,
} from '../types';
import { fetchChapterContent, fetchComicDetail, imageSources } from '../lib/api';
import { useImageChain } from '../lib/useImageChain';
import { getOfflineComic } from '../lib/storage';
import { DetailHeroSkeleton } from './Skeleton';

interface ComicDetailViewProps {
  slug: string;
  isFavorite: boolean;
  historyEntry?: HistoryEntry;
  offlineChapters: OfflineChapterMeta[];
  downloads: Record<string, DownloadProgress>;
  batchDownload: BatchDownloadProgress | null;
  onBack: () => void;
  onToggleFavorite: (comic: ComicDetail) => void;
  onOpenChapter: (chapterSlug: string, comic: ComicDetail) => void;
  onDownloadChapter: (chapterSlug: string, comic: ComicDetail) => void;
  onDownloadChapters: (chapterSlugs: string[], comic: ComicDetail) => void;
  onCancelBatchDownload: () => void;
  onDeleteOfflineChapter: (chapterSlug: string) => void;
  onDeleteOfflineChapters: (chapterSlugs: string[]) => void;
  onMarkChapters: (comic: ComicDetail, chapterSlugs: string[], read: boolean) => void;
  onSelectGenre: (genre: Genre) => void;
}

export function ComicDetailView({
  slug,
  isFavorite,
  historyEntry,
  offlineChapters,
  downloads,
  batchDownload,
  onBack,
  onToggleFavorite,
  onOpenChapter,
  onDownloadChapter,
  onDownloadChapters,
  onCancelBatchDownload,
  onDeleteOfflineChapter,
  onDeleteOfflineChapters,
  onMarkChapters,
  onSelectGenre,
}: ComicDetailViewProps) {
  const [comic, setComic] = useState<ComicDetail | null>(null);
  const [coverSrc, onCoverError] = useImageChain(imageSources(comic?.cover, comic?.fallbackCover));
  const [offlineMode, setOfflineMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [descExpanded, setDescExpanded] = useState(false);
  const [chapQuery, setChapQuery] = useState('');
  const [sortAsc, setSortAsc] = useState(false);
  const [chapFilter, setChapFilter] = useState<'all' | 'unread' | 'read' | 'offline'>('all');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [dlCount, setDlCount] = useState('10');
  const [dlScope, setDlScope] = useState<'from-start' | 'from-current' | 'latest'>('from-current');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError('');
    setOfflineMode(false);

    fetchComicDetail(slug, ctrl.signal)
      .then((data) => {
        if (ctrl.signal.aborted) return;
        setComic(data);
        setLoading(false);
      })
      .catch(async (err) => {
        if (ctrl.signal.aborted) return;
        const cached = await getOfflineComic(slug);
        if (cached) {
          setComic({
            slug: cached.slug,
            title: cached.title,
            altNames: '',
            cover: cached.coverBlob ? URL.createObjectURL(cached.coverBlob) : cached.coverUrl,
            author: cached.author,
            status: cached.status,
            likes: '',
            follows: '',
            views: '',
            genres: cached.genres,
            description: cached.description,
            chapters: cached.chapters,
          });
          setOfflineMode(true);
          setLoading(false);
          return;
        }
        setError(err instanceof Error ? err.message : 'Không thể tải thông tin truyện');
        setLoading(false);
      });

    return () => ctrl.abort();
  }, [slug, reloadKey]);

  // Tải trước nội dung chương mới nhất + chương đang đọc dở ngay khi mở
  // trang chi tiết: bấm "Đọc" là có dữ liệu sẵn trong cache trình duyệt,
  // không phải chờ ~3-4s tải từ nguồn nữa.
  useEffect(() => {
    if (!comic || comic.chapters.length === 0) return;
    const targets = new Set<string>();
    targets.add(comic.chapters[0].slug);
    if (historyEntry?.chapterSlug) targets.add(historyEntry.chapterSlug);
    for (const target of targets) {
      fetchChapterContent(target).catch(() => {});
    }
  }, [comic, historyEntry?.chapterSlug]);

  const offlineSet = useMemo(() => {
    return new Set(offlineChapters.filter((c) => c.comicSlug === slug).map((c) => c.chapterSlug));
  }, [offlineChapters, slug]);

  const readSet = useMemo(() => new Set(historyEntry?.readChapters || []), [historyEntry]);
  const selectedSet = useMemo(() => new Set(selectedSlugs), [selectedSlugs]);

  const filteredChapters = useMemo(() => {
    if (!comic) return [];
    const list = sortAsc ? [...comic.chapters].reverse() : comic.chapters;
    const q = chapQuery.trim().toLowerCase();
    return list.filter((c) => {
      if (chapFilter === 'read' && !readSet.has(c.slug)) return false;
      if (chapFilter === 'unread' && readSet.has(c.slug)) return false;
      if (chapFilter === 'offline' && !offlineSet.has(c.slug)) return false;
      return !q || c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q);
    });
  }, [comic, chapQuery, sortAsc, chapFilter, readSet, offlineSet]);

  const firstChapter = comic && comic.chapters.length > 0 ? comic.chapters[comic.chapters.length - 1] : null;
  const primaryChapterSlug = historyEntry?.chapterSlug || firstChapter?.slug || '';
  const primaryLabel = historyEntry
    ? `Đọc tiếp ${historyEntry.chapterName}`
    : firstChapter
      ? `Đọc từ đầu (${firstChapter.name})`
      : 'Chưa có chương';

  const toggleSelectChapter = (chapSlug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(chapSlug) ? prev.filter((s) => s !== chapSlug) : [...prev, chapSlug]
    );
  };

  const exitSelect = () => {
    setSelectedSlugs([]);
    setSelectMode(false);
  };

  const markSelected = (read: boolean) => {
    if (!comic || selectedSlugs.length === 0) return;
    onMarkChapters(comic, selectedSlugs, read);
    exitSelect();
  };

  const deleteSelectedOffline = () => {
    const targets = selectedSlugs.filter((s) => offlineSet.has(s));
    if (targets.length === 0) return;
    if (!window.confirm(`Xóa ${targets.length} chương đã tải khỏi máy?`)) return;
    onDeleteOfflineChapters(targets);
    exitSelect();
  };

  const scrollToCurrentChapter = () => {
    setChapFilter('all');
    setChapQuery('');
    requestAnimationFrame(() =>
      document.querySelector('.chapter-row-current')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    );
  };

  const downloadSelected = () => {
    if (!comic) return;
    const targets = selectedSlugs.filter((s) => !offlineSet.has(s));
    if (targets.length > 0) onDownloadChapters(targets, comic);
    setSelectedSlugs([]);
    setSelectMode(false);
  };

  // --- Tải tất cả / tải N chương (chỉ chương chưa tải, theo thứ tự đọc) ---
  // comic.chapters trả về mới → cũ, nên đảo lại để có thứ tự cũ → mới.
  const chaptersOldestFirst = useMemo(
    () => (comic ? [...comic.chapters].reverse() : []),
    [comic]
  );
  const notDownloadedOldestFirst = useMemo(
    () => chaptersOldestFirst.filter((c) => !offlineSet.has(c.slug)),
    [chaptersOldestFirst, offlineSet]
  );
  const notDownloadedNewestFirst = useMemo(
    () => (comic ? comic.chapters.filter((c) => !offlineSet.has(c.slug)) : []),
    [comic, offlineSet]
  );
  const remainingCount = notDownloadedOldestFirst.length;

  const resolveCustomList = (): string[] => {
    const n = Math.max(1, Math.min(parseInt(dlCount, 10) || 10, remainingCount));
    if (dlScope === 'latest') return notDownloadedNewestFirst.slice(0, n).map((c) => c.slug);
    if (dlScope === 'from-current' && historyEntry?.chapterSlug) {
      const idx = chaptersOldestFirst.findIndex((c) => c.slug === historyEntry.chapterSlug);
      const fromCurrent = idx >= 0 ? chaptersOldestFirst.slice(idx) : chaptersOldestFirst;
      return fromCurrent.filter((c) => !offlineSet.has(c.slug)).slice(0, n).map((c) => c.slug);
    }
    return notDownloadedOldestFirst.slice(0, n).map((c) => c.slug);
  };

  const confirmIfLarge = (count: number): boolean => {
    if (count <= 30) return true;
    return window.confirm(
      `Tải ${count} chương? Truyện dài sẽ tốn nhiều dung lượng và thời gian, nên để máy mở và có mạng ổn định.`
    );
  };

  const downloadAll = () => {
    if (!comic || remainingCount === 0) return;
    if (!confirmIfLarge(remainingCount)) return;
    onDownloadChapters(notDownloadedOldestFirst.map((c) => c.slug), comic);
  };

  const downloadCustom = () => {
    if (!comic || remainingCount === 0) return;
    const targets = resolveCustomList();
    if (targets.length === 0) return;
    if (!confirmIfLarge(targets.length)) return;
    onDownloadChapters(targets, comic);
  };

  return (
    <div className="screen detail-screen">
      <header className="top-bar detail-top-bar">
        <Pressable className="icon-btn" onClick={onBack} aria-label="Quay lại">
          <ArrowLeft size={21} />
        </Pressable>
        <h1 className="detail-top-title">{comic?.title || 'Chi tiết truyện'}</h1>
        {comic && (
          <Pressable
            className={`icon-btn ${isFavorite ? 'accent-text' : ''}`}
            onClick={() => onToggleFavorite(comic)}
            aria-label={isFavorite ? 'Bỏ theo dõi' : 'Theo dõi'}
          >
            {isFavorite ? <BookmarkCheck size={21} /> : <Bookmark size={21} />}
          </Pressable>
        )}
      </header>

      <div className="screen-content detail-content">
        {loading ? (
          <DetailHeroSkeleton />
        ) : error || !comic ? (
          <div className="empty-box">
            <p>{error || 'Không tìm thấy truyện'}</p>
            <Pressable
              className="btn-primary"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <RefreshCw size={15} />
              Thử lại
            </Pressable>
          </div>
        ) : (
          <>
            {offlineMode && (
              <motion.div
                className="offline-banner-inline"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              >
                <WifiOff size={15} />
                Đang xem dữ liệu đã lưu trên máy. Chỉ mở được các chương đã tải.
              </motion.div>
            )}

            <motion.div
              className="detail-hero"
              variants={fadeUp}
              initial="hidden"
              animate="show"
            >
              <div
                className="detail-backdrop"
                style={coverSrc ? { backgroundImage: `url("${coverSrc}")` } : undefined}
              />
              <div className="detail-hero-inner">
                <motion.img
                  src={coverSrc || undefined}
                  onError={onCoverError}
                  alt={comic.title}
                  className="detail-poster"
                  variants={scaleIn}
                />
                <div className="detail-meta">
                  <h2>{comic.title}</h2>
                  {comic.altNames && <p className="detail-alt">{comic.altNames}</p>}
                  <div className="detail-tags-inline">
                    <motion.span className="status-pill" variants={scaleIn}>
                      {comic.status}
                    </motion.span>
                    <span className="muted-sm">{comic.author}</span>
                  </div>
                  {(comic.views || comic.follows) && (
                    <div className="detail-stats">
                      {comic.views && (
                        <span>
                          <Eye size={13} /> {comic.views}
                        </span>
                      )}
                      {comic.follows && (
                        <span>
                          <Heart size={13} /> {comic.follows}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>

            <div className="detail-cta-row">
              <Pressable
                className="btn-primary flex-1"
                disabled={!primaryChapterSlug}
                onClick={() => primaryChapterSlug && onOpenChapter(primaryChapterSlug, comic)}
              >
                <Play size={17} fill="currentColor" />
                {primaryLabel}
              </Pressable>
              <Pressable
                className={`btn-secondary ${isFavorite ? 'btn-fav-active' : ''}`}
                onClick={() => onToggleFavorite(comic)}
              >
                {isFavorite ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
                {isFavorite ? 'Đã theo dõi' : 'Theo dõi'}
              </Pressable>
            </div>

            {comic.genres.length > 0 && (
              <div className="chip-wrap detail-genres">
                {comic.genres.map((g) => {
                  const idMatch = g.slug.match(/-(\d+)$/);
                  return (
                    <Pressable
                      key={g.slug}
                      className="chip"
                      onClick={() =>
                        onSelectGenre({ id: idMatch ? idMatch[1] : '', slug: g.slug, name: g.name })
                      }
                    >
                      {g.name}
                    </Pressable>
                  );
                })}
              </div>
            )}

            {comic.description && (
              <motion.div
                className="detail-desc-card"
                variants={fadeUp}
                initial="hidden"
                animate="show"
              >
                <p className={descExpanded ? 'detail-desc' : 'detail-desc detail-desc-clamped'}>
                  {comic.description}
                </p>
                {comic.description.length > 180 && (
                  <Pressable
                    className="text-btn"
                    onClick={() => setDescExpanded((v) => !v)}
                  >
                    {descExpanded ? 'Thu gọn' : 'Xem thêm'}
                  </Pressable>
                )}
              </motion.div>
            )}

            <section className="chapter-section">
              <div className="chapter-toolbar">
                <h3>
                  Danh sách chương ({comic.chapters.length})
                  {readSet.size > 0 && (
                    <span className="muted-sm"> • Đã đọc {readSet.size}</span>
                  )}
                </h3>
                <div className="chapter-toolbar-actions">
                  <Pressable
                    className={`mini-pill ${selectMode ? 'mini-pill-active' : ''}`}
                    onClick={() => {
                      setSelectMode((v) => !v);
                      setSelectedSlugs([]);
                    }}
                  >
                    <CheckCircle2 size={14} />
                    {selectMode ? 'Hủy chọn' : 'Chọn nhiều'}
                  </Pressable>
                  {historyEntry && (
                    <Pressable className="mini-pill" onClick={scrollToCurrentChapter}>
                      <Eye size={14} />
                      Đang đọc
                    </Pressable>
                  )}
                  <Pressable
                    className="mini-pill"
                    onClick={() => setSortAsc((v) => !v)}
                  >
                    <ArrowDownUp size={14} />
                    {sortAsc ? 'Cũ → Mới' : 'Mới → Cũ'}
                  </Pressable>
                </div>
              </div>

              {!offlineMode && comic.chapters.length > 0 && (
                <div className="dl-panel">
                  {batchDownload?.active ? (
                    <>
                      <div className="dl-panel-row">
                        <Loader2 size={14} className="spin" />
                        <span>
                          Đang tải {batchDownload.done}/{batchDownload.total} chương
                          {batchDownload.failed > 0 && ` • Lỗi ${batchDownload.failed}`}
                        </span>
                        <Pressable className="text-btn danger-text" onClick={onCancelBatchDownload}>
                          <X size={14} />
                          Hủy
                        </Pressable>
                      </div>
                      <div className="dl-progress-track">
                        <div
                          className="dl-progress-fill"
                          style={{
                            width: `${batchDownload.total > 0 ? Math.round(((batchDownload.done + batchDownload.failed) / batchDownload.total) * 100) : 0}%`,
                          }}
                        />
                      </div>
                      <span className="muted-sm">
                        {batchDownload.background
                          ? 'Đang tải nền — vẫn tải khi tắt màn hình hoặc đóng app, xem tiến độ ở thanh thông báo.'
                          : 'Tải tuần tự từng chương, tự thử lại khi rớt mạng và tải tiếp nếu app bị đóng giữa chừng.'}
                      </span>
                    </>
                  ) : (
                    <>
                      <div className="dl-panel-row">
                        <Download size={14} />
                        <span>Tải</span>
                        <input
                          type="number"
                          className="dl-count-input"
                          value={dlCount}
                          min={1}
                          max={Math.max(remainingCount, 1)}
                          onChange={(e) => setDlCount(e.target.value.replace(/[^0-9]/g, ''))}
                          aria-label="Số chương muốn tải"
                        />
                        <span>chương</span>
                        <select
                          className="dl-scope-select"
                          value={dlScope}
                          onChange={(e) => setDlScope(e.target.value as typeof dlScope)}
                          aria-label="Tải từ đâu"
                        >
                          <option value="from-start">Từ đầu truyện</option>
                          <option value="from-current">Từ chương đang đọc</option>
                          <option value="latest">Chương mới nhất</option>
                        </select>
                        <Pressable
                          className="btn-primary btn-sm"
                          disabled={remainingCount === 0}
                          onClick={downloadCustom}
                        >
                          Tải về
                        </Pressable>
                      </div>
                      <div className="dl-panel-row">
                        <Pressable
                          className="text-btn"
                          disabled={remainingCount === 0}
                          onClick={downloadAll}
                        >
                          Tải tất cả {remainingCount > 0 ? `(${remainingCount} chương chưa tải)` : '(đã tải hết)'}
                        </Pressable>
                        {remainingCount === 0 && (
                          <span className="muted-sm">Đã tải hết các chương của truyện này.</span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              <AnimatePresence>
                {selectMode && (
                  <motion.div
                    className="batch-bar"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    style={{ overflow: 'hidden' }}
                  >
                    <span>Đã chọn {selectedSlugs.length} chương</span>
                    <div className="batch-bar-actions">
                      <Pressable
                        className="text-btn"
                        onClick={() =>
                          setSelectedSlugs(
                            selectedSlugs.length === filteredChapters.length
                              ? []
                              : filteredChapters.map((c) => c.slug)
                          )
                        }
                      >
                        {selectedSlugs.length === filteredChapters.length && filteredChapters.length > 0
                          ? 'Bỏ chọn hết'
                          : `Chọn hết (${filteredChapters.length})`}
                      </Pressable>
                      <Pressable
                        className="text-btn"
                        disabled={selectedSlugs.length === 0}
                        onClick={() => markSelected(true)}
                      >
                        <Check size={14} />
                        Đã đọc
                      </Pressable>
                      <Pressable
                        className="text-btn"
                        disabled={selectedSlugs.length === 0}
                        onClick={() => markSelected(false)}
                      >
                        Chưa đọc
                      </Pressable>
                      <Pressable
                        className="text-btn danger-text"
                        disabled={!selectedSlugs.some((s) => offlineSet.has(s))}
                        onClick={deleteSelectedOffline}
                      >
                        <Trash2 size={14} />
                        Xóa offline
                      </Pressable>
                      {!offlineMode && (
                        <Pressable
                          className="btn-primary btn-sm"
                          disabled={!selectedSlugs.some((s) => !offlineSet.has(s))}
                          onClick={downloadSelected}
                        >
                          <Download size={14} />
                          Tải về ({selectedSlugs.filter((s) => !offlineSet.has(s)).length})
                        </Pressable>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="chip-row chap-filter-row" role="group" aria-label="Lọc chương">
                {(
                  [
                    ['all', `Tất cả (${comic.chapters.length})`],
                    ['unread', `Chưa đọc (${comic.chapters.filter((c) => !readSet.has(c.slug)).length})`],
                    ['read', `Đã đọc (${comic.chapters.filter((c) => readSet.has(c.slug)).length})`],
                    ['offline', `Đã tải (${offlineSet.size})`],
                  ] as const
                ).map(([id, label]) => (
                  <Pressable
                    key={id}
                    className={`mini-pill ${chapFilter === id ? 'mini-pill-active' : ''}`}
                    aria-pressed={chapFilter === id}
                    onClick={() => setChapFilter(id)}
                  >
                    {label}
                  </Pressable>
                ))}
              </div>

              {comic.chapters.length > 12 && (
                <div className="chap-search-wrap">
                  <Search size={15} />
                  <input
                    type="text"
                    value={chapQuery}
                    onChange={(e) => setChapQuery(e.target.value)}
                    placeholder="Tìm số chương (vd: 100)..."
                    className="chap-search-input"
                  />
                </div>
              )}

              {filteredChapters.length === 0 && (
                <p className="muted-sm chap-empty">Không có chương nào khớp bộ lọc.</p>
              )}
              <div className="chapter-list">
                {filteredChapters.map((ch) => {
                  const isRead = readSet.has(ch.slug);
                  const isCurrent = historyEntry?.chapterSlug === ch.slug;
                  const isOffline = offlineSet.has(ch.slug);
                  const dl = downloads[ch.slug];
                  const isChecked = selectedSet.has(ch.slug);

                  return (
                    <div
                      key={ch.slug}
                      className={`chapter-row ${isRead ? 'chapter-row-read' : ''} ${
                        isCurrent ? 'chapter-row-current' : ''
                      }`}
                    >
                      {selectMode && (
                        <button
                          type="button"
                          className={`check-box ${isChecked ? 'check-box-on' : ''}`}
                          onClick={() => toggleSelectChapter(ch.slug)}
                          aria-label={`Chọn ${ch.name}`}
                        >
                          {isChecked && <Check size={14} />}
                        </button>
                      )}

                      <button
                        type="button"
                        className="chapter-row-main"
                        disabled={offlineMode && !isOffline}
                        onClick={() =>
                          selectMode
                            ? toggleSelectChapter(ch.slug)
                            : onOpenChapter(ch.slug, comic)
                        }
                      >
                        <div className="chapter-name-line">
                          <span className="chapter-name">{ch.name}</span>
                          {isCurrent && <span className="tag-reading">Đang đọc</span>}
                          {isRead && !isCurrent && (
                            <span className="tag-read">
                              <Check size={11} /> Đã đọc
                            </span>
                          )}
                          {isOffline && (
                            <span className="tag-offline">
                              <WifiOff size={10} /> Offline
                            </span>
                          )}
                        </div>
                        {ch.updatedAt && <span className="chapter-date">{ch.updatedAt}</span>}
                      </button>

                      {!selectMode && (
                        <div className="chapter-row-action">
                          {dl && dl.status === 'downloading' ? (
                            <span className="dl-progress-pill">
                              <Loader2 size={13} className="spin" />
                              {dl.total > 0 ? `${dl.done}/${dl.total}` : '...'}
                            </span>
                          ) : isOffline ? (
                            <button
                              type="button"
                              className="icon-btn-ghost offline-done-btn"
                              onClick={() => onDeleteOfflineChapter(ch.slug)}
                              title="Đã tải offline — nhấn để xóa"
                            >
                              <CheckCircle2 size={17} className="success-icon" />
                              <Trash2 size={14} className="hover-trash" />
                            </button>
                          ) : !offlineMode ? (
                            <button
                              type="button"
                              className="icon-btn-ghost"
                              onClick={() => onDownloadChapter(ch.slug, comic)}
                              title="Tải chương để đọc offline"
                            >
                              <Download size={17} />
                            </button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
