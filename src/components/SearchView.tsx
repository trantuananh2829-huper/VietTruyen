import { FormEvent, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Item, Pressable, Stagger, fadeUp, spring } from '../lib/anim';
import { Clock, Search, Trash2, X } from './icons';
import type { ComicSummary, Genre, SuggestItem } from '../types';
import { fetchSearchComics, fetchSuggestions } from '../lib/api';
import { CoverImg } from './CoverImg';
import { addRecentSearch, clearRecentSearches, loadRecentSearches } from '../lib/storage';
import { ComicCard } from './ComicCard';
import { SuggestSkeleton } from './Skeleton';

interface SearchViewProps {
  genres: Genre[];
  offlineCounts: Record<string, number>;
  onOpenComic: (slug: string) => void;
  onPickGenre: (genre: Genre) => void;
}

export function SearchView({ genres, offlineCounts, onOpenComic, onPickGenre }: SearchViewProps) {
  const [input, setInput] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [results, setResults] = useState<ComicSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [recent, setRecent] = useState<string[]>(() => loadRecentSearches());
  const suggestAbortRef = useRef<AbortController | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const trimmed = input.trim();
    if (trimmed.length < 2 || trimmed === submittedQuery) {
      suggestAbortRef.current?.abort();
      setSuggestions([]);
      setSuggestLoading(false);
      return;
    }

    const timer = window.setTimeout(() => {
      suggestAbortRef.current?.abort();
      const ctrl = new AbortController();
      suggestAbortRef.current = ctrl;
      setSuggestLoading(true);
      fetchSuggestions(trimmed, ctrl.signal)
        .then((items) => {
          if (!ctrl.signal.aborted) setSuggestions(items.slice(0, 8));
        })
        .catch(() => {})
        .finally(() => {
          if (!ctrl.signal.aborted) setSuggestLoading(false);
        });
    }, 280);

    return () => window.clearTimeout(timer);
  }, [input, submittedQuery]);

  const runSearch = (rawTerm: string) => {
    const term = rawTerm.trim();
    if (!term) return;
    setInput(term);
    setSubmittedQuery(term);
    setSuggestions([]);
    setRecent(addRecentSearch(term));

    searchAbortRef.current?.abort();
    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;

    setLoading(true);
    setError('');
    fetchSearchComics(term, 1, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setResults(res.items);
        setLoading(false);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Tìm kiếm thất bại');
        setLoading(false);
      });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    runSearch(input);
  };

  const clearInput = () => {
    setInput('');
    setSubmittedQuery('');
    setResults([]);
    setSuggestions([]);
    setError('');
  };

  return (
    <div className="screen">
      <header className="top-bar search-top-bar">
        <div className="brand">
          <h1 className="brand-title">ViệtTruyện</h1>
        </div>
        <form className="search-form" onSubmit={handleSubmit}>
          <Search size={18} className="search-icon" />
          <input
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Tìm tên truyện, tác giả..."
            className="search-input"
            enterKeyHint="search"
            autoComplete="off"
          />
          {input && (
            <motion.button
              type="button"
              className="search-clear"
              onClick={clearInput}
              aria-label="Xóa"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={spring}
            >
              <X size={16} />
            </motion.button>
          )}
        </form>
      </header>

      <div className="screen-content">
        {suggestLoading && suggestions.length === 0 ? (
          <SuggestSkeleton count={3} />
        ) : suggestions.length > 0 ? (
          <Stagger className="suggest-list" stagger={0.03}>
            {suggestions.map((item) => (
              <Item
                as="button"
                key={item.slug}
                type="button"
                className="suggest-row"
                onClick={() => onOpenComic(item.slug)}
              >
                <CoverImg url={item.cover} alt={item.title} className="suggest-thumb" />
                <div className="suggest-meta">
                  <strong>{item.title}</strong>
                  {item.altTitle && <span className="suggest-alt">{item.altTitle}</span>}
                  {item.latestChapter && <span className="suggest-chap">{item.latestChapter}</span>}
                </div>
              </Item>
            ))}
          </Stagger>
        ) : null}

        {submittedQuery ? (
          <>
            <motion.div
              className="section-head"
              variants={fadeUp}
              initial="hidden"
              animate="show"
            >
              <h2>Kết quả cho “{submittedQuery}”</h2>
              {!loading && <span className="muted-sm">{results.length} truyện</span>}
            </motion.div>

            {error ? (
              <div className="empty-box">
                <p>{error}</p>
              </div>
            ) : loading ? (
              <div className="comic-grid">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="comic-skeleton">
                    <div className="skeleton-box" />
                    <div className="skeleton-line" />
                  </div>
                ))}
              </div>
            ) : results.length === 0 ? (
              <div className="empty-box">
                <p>Không tìm thấy truyện nào khớp từ khóa.</p>
              </div>
            ) : (
              <Stagger className="comic-grid" stagger={0.04}>
                {results.map((comic) => (
                  <ComicCard
                    key={comic.slug}
                    comic={comic}
                    offlineCount={offlineCounts[comic.slug]}
                    onSelect={onOpenComic}
                  />
                ))}
              </Stagger>
            )}
          </>
        ) : (
          <>
            {recent.length > 0 && (
              <motion.section
                className="block-section"
                variants={fadeUp}
                initial="hidden"
                animate="show"
              >
                <div className="section-head">
                  <h2>Mới tìm gần đây</h2>
                  <Pressable
                    className="text-btn"
                    onClick={() => {
                      clearRecentSearches();
                      setRecent([]);
                    }}
                  >
                    <Trash2 size={14} />
                    Xóa
                  </Pressable>
                </div>
                <Stagger className="chip-wrap" stagger={0.03}>
                  {recent.map((term) => (
                    <Item
                      as="button"
                      key={term}
                      type="button"
                      className="chip"
                      onClick={() => runSearch(term)}
                    >
                      <Clock size={13} />
                      {term}
                    </Item>
                  ))}
                </Stagger>
              </motion.section>
            )}

            <motion.section
              className="block-section"
              variants={fadeUp}
              initial="hidden"
              animate="show"
            >
              <div className="section-head">
                <h2>Duyệt theo thể loại</h2>
                <span className="muted-sm">{genres.length} thể loại</span>
              </div>
              <Stagger className="genre-grid" stagger={0.02}>
                {genres.map((g) => (
                  <Item
                    as="button"
                    key={g.slug}
                    type="button"
                    className="genre-tile"
                    onClick={() => onPickGenre(g)}
                  >
                    {g.name}
                  </Item>
                ))}
              </Stagger>
            </motion.section>
          </>
        )}
      </div>
    </div>
  );
}
