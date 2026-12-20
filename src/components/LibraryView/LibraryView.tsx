import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/icon';
import { useLibraryStore } from '@/stores/library';
import AlbumDetail from './AlbumDetail';
import AlbumGrid from './AlbumGrid';
import ArtistDetail from './ArtistDetail';
import ArtistGrid from './ArtistGrid';
import ClearLibraryDialog from './ClearLibraryDialog';
import GenreDetail from './GenreDetail';
import GenreList from './GenreList';
import LibraryToolbar from './LibraryToolbar';
import styles from './LibraryView.module.css';
import ScanDialog from './ScanDialog';

interface Props {
  onBack: () => void;
}

export default function LibraryView({ onBack }: Props) {
  const library = useLibraryStore((s) => s.library);
  const loading = useLibraryStore((s) => s.loading);
  const loadLibrary = useLibraryStore((s) => s.loadLibrary);
  const viewMode = useLibraryStore((s) => s.viewMode);
  const selectedAlbumId = useLibraryStore((s) => s.selectedAlbumId);
  const selectedArtistName = useLibraryStore((s) => s.selectedArtistName);
  const selectedGenreName = useLibraryStore((s) => s.selectedGenreName);
  const clearSelection = useLibraryStore((s) => s.clearSelection);
  const [showScan, setShowScan] = useState(false);
  const [showClear, setShowClear] = useState(false);

  // Load library on mount if not already loaded.
  useEffect(() => {
    if (!library && !loading) {
      loadLibrary();
    }
  }, [library, loading, loadLibrary]);

  // 阶段 4.3: 后端 watcher 增量扫描后有变化时自动刷新本地缓存。
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listen('library-updated', () => {
      loadLibrary();
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [loadLibrary]);

  const hasLibrary = library !== null && (library.tracks.length > 0 || library.scannedRoot !== '');
  const isEmpty = !loading && !hasLibrary;

  // Detail view takes priority over the grid.
  if (selectedAlbumId) {
    return (
      <div className={styles.container}>
        <Header onBack={onBack} />
        <LibraryToolbar
          onScanClick={() => setShowScan(true)}
          onClearClick={() => setShowClear(true)}
        />
        <div className={styles.body}>
          <div className={styles.detailWrap}>
            <button type="button" className={styles.backBtn} onClick={clearSelection}>
              ‹ 返回
            </button>
            <AlbumDetail albumId={selectedAlbumId} />
          </div>
        </div>
        {showScan && <ScanDialog onClose={() => setShowScan(false)} />}
        {showClear && <ClearLibraryDialog onClose={() => setShowClear(false)} />}
      </div>
    );
  }

  if (selectedArtistName) {
    return (
      <div className={styles.container}>
        <Header onBack={onBack} />
        <LibraryToolbar
          onScanClick={() => setShowScan(true)}
          onClearClick={() => setShowClear(true)}
        />
        <div className={styles.body}>
          <div className={styles.detailWrap}>
            <button type="button" className={styles.backBtn} onClick={clearSelection}>
              ‹ 返回
            </button>
            <ArtistDetail artistName={selectedArtistName} />
          </div>
        </div>
        {showScan && <ScanDialog onClose={() => setShowScan(false)} />}
        {showClear && <ClearLibraryDialog onClose={() => setShowClear(false)} />}
      </div>
    );
  }

  // Genre mode: sidebar list + main detail panel.
  if (viewMode === 'genre' && !selectedGenreName) {
    return (
      <div className={styles.container}>
        <Header onBack={onBack} />
        <LibraryToolbar
          onScanClick={() => setShowScan(true)}
          onClearClick={() => setShowClear(true)}
        />
        <div className={styles.body}>
          <div className={styles.genreLayout}>
            <aside className={styles.genreSidebar}>
              <GenreList />
            </aside>
            <main className={styles.genreMain}>
              {isEmpty ? (
                <EmptyState onScan={() => setShowScan(true)} />
              ) : loading ? (
                <LoadingState />
              ) : (
                <div
                  style={{
                    padding: '40px 20px',
                    textAlign: 'center',
                    color: 'var(--text-secondary)',
                    fontSize: 13,
                  }}
                >
                  ← 请从左侧选择一个流派
                </div>
              )}
            </main>
          </div>
        </div>
        {showScan && <ScanDialog onClose={() => setShowScan(false)} />}
        {showClear && <ClearLibraryDialog onClose={() => setShowClear(false)} />}
      </div>
    );
  }

  if (selectedGenreName) {
    return (
      <div className={styles.container}>
        <Header onBack={onBack} />
        <LibraryToolbar
          onScanClick={() => setShowScan(true)}
          onClearClick={() => setShowClear(true)}
        />
        <div className={styles.body}>
          <div className={styles.genreLayout}>
            <aside className={styles.genreSidebar}>
              <GenreList />
            </aside>
            <main className={styles.genreMain}>
              <button type="button" className={styles.backBtn} onClick={clearSelection}>
                ‹ 返回流派列表
              </button>
              <GenreDetail genreName={selectedGenreName} />
            </main>
          </div>
        </div>
        {showScan && <ScanDialog onClose={() => setShowScan(false)} />}
        {showClear && <ClearLibraryDialog onClose={() => setShowClear(false)} />}
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <Header onBack={onBack} />
      <LibraryToolbar
        onScanClick={() => setShowScan(true)}
        onClearClick={() => setShowClear(true)}
      />
      <div className={styles.body}>
        <div className={styles.content}>
          {isEmpty ? (
            <EmptyState onScan={() => setShowScan(true)} />
          ) : loading ? (
            <LoadingState />
          ) : viewMode === 'album' ? (
            <AlbumGrid />
          ) : viewMode === 'artist' ? (
            <ArtistGrid />
          ) : null}
        </div>
      </div>
      {showScan && <ScanDialog onClose={() => setShowScan(false)} />}
      {showClear && <ClearLibraryDialog onClose={() => setShowClear(false)} />}
    </div>
  );
}

function Header({ onBack }: { onBack: () => void }) {
  return (
    <header className={styles.header}>
      <span className={styles.headerTitle}>
        <span style={{ marginRight: 6 }}>
          <Icon name="library" size={16} />
        </span>
        媒体库
      </span>
      <div className={styles.headerActions}>
        <button type="button" className={styles.closeBtn} onClick={onBack} aria-label="关闭媒体库">
          <Icon name="close" size={13} />
        </button>
      </div>
    </header>
  );
}

function EmptyState({ onScan }: { onScan: () => void }) {
  return (
    <div className={styles.emptyState}>
      <div className={styles.emptyIcon} aria-hidden="true">
        <Icon name="music" size={40} />
      </div>
      <div className={styles.emptyTitle}>媒体库为空</div>
      <div className={styles.emptyDesc}>
        扫描一个包含音频文件的文件夹，系统将自动按专辑、艺术家、流派分类整理您的音乐收藏。
      </div>
      <button type="button" className={styles.scanPrompt} onClick={onScan}>
        <span style={{ marginRight: 6 }}>
          <Icon name="folder" size={14} />
        </span>
        立即扫描
      </button>
    </div>
  );
}

function LoadingState() {
  return (
    <div className={styles.loadingState} role="status" aria-busy="true">
      <span className={styles.spinner} aria-hidden="true" />
      加载媒体库...
    </div>
  );
}
