import { ChangeEvent, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Item, Pressable, Stagger, Switch, spring } from '../lib/anim';
import { Download, HardDrive, Moon, Smartphone, Sun, Trash2, Upload } from './icons';
import type { AppSettings, FavoriteEntry, HistoryEntry, OfflineChapterMeta } from '../types';
import { formatBytes } from '../lib/storage';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  favorites: FavoriteEntry[];
  history: HistoryEntry[];
  offlineChapters: OfflineChapterMeta[];
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onClearHistory: () => void;
  onClearOffline: () => void;
  onImportBackup: (data: { favorites?: FavoriteEntry[]; history?: HistoryEntry[] }) => void;
}

export function SettingsView({
  settings,
  onUpdateSettings,
  favorites,
  history,
  offlineChapters,
  canInstallPwa,
  onInstallPwa,
  onClearHistory,
  onClearOffline,
  onImportBackup,
}: SettingsViewProps) {
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const totalBytes = offlineChapters.reduce((sum, ch) => sum + ch.totalBytes, 0);

  const exportBackup = () => {
    const payload = {
      app: 'VietTruyen',
      exportedAt: new Date().toISOString(),
      favorites,
      history,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `viettruyen-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice('Đã xuất file sao lưu thành công.');
  };

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.favorites) && !Array.isArray(parsed.history)) {
        throw new Error('File không đúng định dạng sao lưu ViệtTruyện');
      }
      onImportBackup({ favorites: parsed.favorites, history: parsed.history });
      setNotice('Đã khôi phục dữ liệu theo dõi và lịch sử.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Không thể đọc file sao lưu.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="screen">
      <header className="top-bar">
        <h1 className="screen-title">Chỉnh chọt</h1>
      </header>

      <Stagger className="screen-content settings-stack">
        <AnimatePresence>
          {notice && (
            <motion.div
              className="toast-inline"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              {notice}
            </motion.div>
          )}
        </AnimatePresence>

        <Item as="section" className="settings-card">
          <div className="settings-card-title">
            <Smartphone size={17} />
            <h2>Cài ứng dụng lên Android</h2>
          </div>
          <p className="muted-sm">
            Cài ViệtTruyện ra màn hình chính để mở toàn màn hình như app gốc và đọc các chương đã tải ngay cả khi tắt mạng.
          </p>
          {canInstallPwa ? (
            <Pressable className="btn-primary full-width" onClick={onInstallPwa}>
              <Download size={16} />
              Cài ra màn hình chính
            </Pressable>
          ) : (
            <p className="hint-box">
              Trên Chrome Android: nhấn menu <strong>⋮</strong> góc trên phải → chọn{' '}
              <strong>Thêm vào màn hình chính / Cài đặt ứng dụng</strong>.
            </p>
          )}
        </Item>

        <Item as="section" className="settings-card">
          <h2>Giao diện</h2>
          <div className="setting-row">
            <div>
              <strong>Chế độ màu</strong>
              <p className="muted-sm">Giao diện tối giúp dịu mắt khi đọc ban đêm</p>
            </div>
            <div className="theme-switch">
              {(
                [
                  { id: 'dark', label: 'Tối', icon: <Moon size={15} /> },
                  { id: 'light', label: 'Sáng', icon: <Sun size={15} /> },
                ] as const
              ).map((opt) => (
                <motion.button
                  key={opt.id}
                  type="button"
                  className={`theme-opt ${settings.theme === opt.id ? 'theme-opt-active' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, theme: opt.id })}
                  whileTap={{ scale: 0.96 }}
                  transition={spring}
                >
                  {settings.theme === opt.id && (
                    <motion.span
                      layoutId="theme-pill"
                      className="anim-pill anim-pill-solid"
                      transition={spring}
                    />
                  )}
                  <span className="anim-pill-content-row">
                    {opt.icon}
                    {opt.label}
                  </span>
                </motion.button>
              ))}
            </div>
          </div>
        </Item>

        <Item as="section" className="settings-card">
          <h2>Trình đọc cuộn dọc</h2>

          <label className="setting-row toggle-row">
            <div>
              <strong>Tràn viền màn hình</strong>
              <p className="muted-sm">Hiển thị ảnh truyện rộng tối đa theo màn hình điện thoại</p>
            </div>
            <Switch
              checked={settings.readerWidth === 'full'}
              onChange={(on) =>
                onUpdateSettings({ ...settings, readerWidth: on ? 'full' : 'compact' })
              }
              label="Tràn viền màn hình"
            />
          </label>

          <label className="setting-row toggle-row">
            <div>
              <strong>Hiện chỉ báo số trang</strong>
              <p className="muted-sm">Hiển thị góc nhỏ số trang hiện tại khi cuộn</p>
            </div>
            <Switch
              checked={settings.showPageBadge}
              onChange={(on) => onUpdateSettings({ ...settings, showPageBadge: on })}
              label="Hiện chỉ báo số trang"
            />
          </label>

          <label className="setting-row toggle-row">
            <div>
              <strong>Đọc liền mạch</strong>
              <p className="muted-sm">Hết chương này sẽ tự nối chương sau vào cùng một trang</p>
            </div>
            <Switch
              checked={settings.autoNextChapter}
              onChange={(on) => onUpdateSettings({ ...settings, autoNextChapter: on })}
              label="Đọc liền mạch"
            />
          </label>
        </Item>

        <Item as="section" className="settings-card">
          <div className="settings-card-title">
            <HardDrive size={17} />
            <h2>Dữ liệu lưu trên thiết bị</h2>
          </div>

          <Stagger className="stats-grid" stagger={0.05}>
            <Item className="stat-box">
              <strong>{favorites.length}</strong>
              <span>Theo dõi</span>
            </Item>
            <Item className="stat-box">
              <strong>{history.length}</strong>
              <span>Lịch sử</span>
            </Item>
            <Item className="stat-box">
              <strong>{offlineChapters.length}</strong>
              <span>Chương offline</span>
            </Item>
            <Item className="stat-box">
              <strong>{formatBytes(totalBytes)}</strong>
              <span>Dung lượng tải</span>
            </Item>
          </Stagger>

          <div className="settings-btn-row">
            <Pressable className="btn-secondary" onClick={exportBackup}>
              <Download size={15} />
              Sao lưu JSON
            </Pressable>
            <Pressable
              className="btn-secondary"
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={15} />
              Khôi phục
            </Pressable>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              style={{ display: 'none' }}
              onChange={handleImport}
            />
          </div>

          <div className="settings-btn-row">
            <Pressable
              className="btn-danger-outline"
              disabled={history.length === 0}
              onClick={() => {
                onClearHistory();
                setNotice('Đã xóa toàn bộ lịch sử đọc.');
              }}
            >
              <Trash2 size={15} />
              Xóa lịch sử
            </Pressable>
            <Pressable
              className="btn-danger-outline"
              disabled={offlineChapters.length === 0}
              onClick={() => {
                onClearOffline();
                setNotice('Đã xóa toàn bộ chương tải offline.');
              }}
            >
              <Trash2 size={15} />
              Xóa chương offline
            </Pressable>
          </div>
        </Item>
      </Stagger>
    </div>
  );
}
