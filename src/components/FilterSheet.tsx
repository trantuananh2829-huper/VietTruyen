import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { FilterState, Genre } from '../types';

interface FilterSheetProps {
  open: boolean;
  genres: Genre[];
  value: FilterState;
  onApply: (next: FilterState) => void;
  onClose: () => void;
}

const STATUS_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: '0', label: 'Đang ra' },
  { value: '2', label: 'Hoàn thành' },
];

const SORT_OPTIONS = [
  { value: '', label: 'Mặc định' },
  { value: '2', label: 'Mới cập nhật' },
  { value: '4', label: 'Lượt xem nhiều' },
  { value: '0', label: 'Mới đăng' },
  { value: '5', label: 'Lượt xem ít' },
];

const COUNTRY_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: '1', label: 'Trung Quốc' },
  { value: '2', label: 'Việt Nam' },
  { value: '3', label: 'Hàn Quốc' },
  { value: '4', label: 'Nhật Bản' },
  { value: '5', label: 'Mỹ' },
];

export function FilterSheet({ open, genres, value, onApply, onClose }: FilterSheetProps) {
  const [draft, setDraft] = useState<FilterState>(value);

  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  // Đóng sheet bằng phím Esc (và nút Back trên desktop)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggleCategory = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      categories: prev.categories.includes(id)
        ? prev.categories.filter((c) => c !== id)
        : [...prev.categories, id],
    }));
  };

  const reset = () => {
    setDraft({ categories: [], status: '', sort: '', country: '' });
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="sheet-handle" />
        <div className="sheet-header">
          <h2>Bộ lọc truyện</h2>
          <div className="sheet-header-actions">
            <button type="button" className="icon-btn-ghost" onClick={reset} title="Đặt lại">
              <RotateCcw size={18} />
            </button>
            <button type="button" className="icon-btn-ghost" onClick={onClose} title="Đóng">
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="sheet-body">
          <section className="filter-group">
            <h3>Tình trạng</h3>
            <div className="chip-wrap">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`chip ${draft.status === opt.value ? 'chip-active' : ''}`}
                  onClick={() => setDraft((p) => ({ ...p, status: opt.value }))}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          <section className="filter-group">
            <h3>Sắp xếp</h3>
            <div className="chip-wrap">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`chip ${draft.sort === opt.value ? 'chip-active' : ''}`}
                  onClick={() => setDraft((p) => ({ ...p, sort: opt.value }))}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          <section className="filter-group">
            <h3>Quốc gia</h3>
            <div className="chip-wrap">
              {COUNTRY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`chip ${draft.country === opt.value ? 'chip-active' : ''}`}
                  onClick={() => setDraft((p) => ({ ...p, country: opt.value }))}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          <section className="filter-group">
            <h3>
              Thể loại {draft.categories.length > 0 ? `(${draft.categories.length})` : ''}
            </h3>
            <div className="chip-wrap">
              {genres
                .filter((g) => g.id)
                .map((g) => (
                  <button
                    key={g.slug}
                    type="button"
                    className={`chip ${draft.categories.includes(g.id) ? 'chip-active' : ''}`}
                    onClick={() => toggleCategory(g.id)}
                  >
                    {g.name}
                  </button>
                ))}
            </div>
          </section>
        </div>

        <div className="sheet-footer">
          <button type="button" className="btn-secondary" onClick={reset}>
            Xóa lọc
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
}
