import { useEffect, useState } from 'react';
import { Icon } from '@/components/icon';
import { toast } from '@/stores/toast';
import type { AlbumSortMode, ArtistSortMode, LibraryViewMode } from '@/stores/library';
import { useLibraryStore } from '@/stores/library';
import { libraryWatchGetEnabled, libraryWatchSetEnabled } from '@/utils/ipc';
import { logWarn } from '@/utils/logger';
import styles from './LibraryToolbar.module.css';

interface Props {
  onScanClick: () => void;
  onClearClick: () => void;
}

const VIEW_TABS: { mode: LibraryViewMode; label: string }[] = [
  { mode: 'album', label: '专辑' },
  { mode: 'artist', label: '艺术家' },
  { mode: 'genre', label: '流派' },
];

const ALBUM_SORTS: { mode: AlbumSortMode; label: string }[] = [
  { mode: 'date', label: '按发行日期' },
  { mode: 'popularity', label: '按流行度' },
  { mode: 'alpha', label: '按字母顺序' },
];

const ARTIST_SORTS: { mode: ArtistSortMode; label: string }[] = [
  { mode: 'fans', label: '按粉丝数' },
  { mode: 'alpha', label: '按字母顺序' },
];

export default function LibraryToolbar({ onScanClick, onClearClick }: Props) {
  const viewMode = useLibraryStore((s) => s.viewMode);
  const setViewMode = useLibraryStore((s) => s.setViewMode);
  const searchQuery = useLibraryStore((s) => s.searchQuery);
  const setSearchQuery = useLibraryStore((s) => s.setSearchQuery);
  const albumSort = useLibraryStore((s) => s.albumSort);
  const setAlbumSort = useLibraryStore((s) => s.setAlbumSort);
  const artistSort = useLibraryStore((s) => s.artistSort);
  const setArtistSort = useLibraryStore((s) => s.setArtistSort);
  const scanning = useLibraryStore((s) => s.scanning);
  // 阶段 4.3: 媒体库自动更新开关（后端持久化，默认开）。
  const [watchEnabled, setWatchEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    libraryWatchGetEnabled()
      .then(setWatchEnabled)
      .catch((e) => logWarn('libraryWatchGetEnabled', e));
  }, []);

  const handleWatchToggle = async () => {
    const next = !(watchEnabled ?? true);
    setWatchEnabled(next);
    try {
      await libraryWatchSetEnabled(next);
    } catch (e) {
      setWatchEnabled(!next);
      logWarn('libraryWatchSetEnabled', e);
      toast.warn('自动更新开关保存失败');
    }
  };
  // Disable "清空" when library is missing or fully empty (no tracks AND no
  // scanned root) — clearing in that state is a no-op that would just confuse
  // the user by showing a confirmation with all-zero impact.
  const hasLibrary = useLibraryStore(
    (s) => s.library !== null && (s.library.tracks.length > 0 || s.library.scannedRoot !== ''),
  );

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="媒体库工具栏">
      <div className={styles.tabs} role="tablist" aria-label="浏览模式">
        {VIEW_TABS.map((t) => (
          <button
            key={t.mode}
            type="button"
            role="tab"
            className={`${styles.tab} ${viewMode === t.mode ? styles.active : ''}`}
            aria-selected={viewMode === t.mode}
            onClick={() => setViewMode(t.mode)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <input
        type="search"
        className={styles.search}
        placeholder="搜索专辑 / 艺术家 / 流派..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        aria-label="搜索媒体库"
      />

      {viewMode === 'album' && (
        <select
          className={styles.select}
          value={albumSort}
          onChange={(e) => setAlbumSort(e.target.value as AlbumSortMode)}
          aria-label="专辑排序方式"
        >
          {ALBUM_SORTS.map((s) => (
            <option key={s.mode} value={s.mode}>
              {s.label}
            </option>
          ))}
        </select>
      )}

      {viewMode === 'artist' && (
        <select
          className={styles.select}
          value={artistSort}
          onChange={(e) => setArtistSort(e.target.value as ArtistSortMode)}
          aria-label="艺术家排序方式"
        >
          {ARTIST_SORTS.map((s) => (
            <option key={s.mode} value={s.mode}>
              {s.label}
            </option>
          ))}
        </select>
      )}

      <div className={styles.spacer} />

      <button
        type="button"
        className={`${styles.watchToggle} ${watchEnabled ? styles.watchOn : ''}`}
        onClick={() => void handleWatchToggle()}
        disabled={watchEnabled === null}
        aria-pressed={watchEnabled ?? false}
        title="目录内文件增删后自动更新媒体库（≤2s），无需手动扫描"
      >
        <span
          className={styles.watchDot}
          style={{ background: watchEnabled ? 'var(--accent)' : 'var(--text-secondary)' }}
          aria-hidden="true"
        />
        自动更新
      </button>

      <button
        type="button"
        className={styles.clearBtn}
        onClick={onClearClick}
        disabled={scanning || !hasLibrary}
        aria-label="清空媒体库"
        title="清空媒体库（仅删除索引，不删除磁盘文件）"
      >
        <span style={{ marginRight: 5 }} aria-hidden="true">
          <Icon name="trash" size={13} />
        </span>
        清空
      </button>

      <button type="button" className={styles.scanBtn} onClick={onScanClick} disabled={scanning}>
        {scanning ? (
          '扫描中...'
        ) : (
          <>
            <span style={{ marginRight: 5 }} aria-hidden="true">
              <Icon name="folder" size={13} />
            </span>
            扫描媒体库
          </>
        )}
      </button>
    </div>
  );
}
