import { useMemo } from 'react';
import { useLazyCover } from '@/hooks/useLazyCover';
import { Icon } from '@/components/icon';
import { useLibraryStore } from '@/stores/library';
import { addFiles, playFile } from '@/utils/ipc';
import styles from './AlbumDetail.module.css';

interface Props {
  albumId: string;
}

function formatDuration(ms?: number): string {
  if (!ms) return '';
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export default function AlbumDetail({ albumId }: Props) {
  const album = useLibraryStore((s) => s.library?.albums.find((a) => a.id === albumId));
  const tracks = useLibraryStore((s) => s.library?.tracks ?? []);
  const [coverRef, coverUrl] = useLazyCover(album?.coverPath);

  // Album tracks are already sorted by track number in the backend, but
  // re-derive from the library's track list to stay defensive.
  const albumTracks = useMemo(() => {
    if (!album) return [];
    const set = new Set(album.paths);
    return tracks
      .filter((t) => set.has(t.path))
      .sort((a, b) => (a.track ?? 999) - (b.track ?? 999) || a.path.localeCompare(b.path));
  }, [album, tracks]);

  if (!album) {
    return <div className={styles.empty}>专辑未找到</div>;
  }

  const handlePlay = async () => {
    if (album.paths.length === 0) return;
    await addFiles(album.paths);
    await playFile(album.paths[0]);
  };

  const handleAddToPlaylist = async () => {
    if (album.paths.length === 0) return;
    await addFiles(album.paths);
  };

  const handleTrackPlay = async (path: string) => {
    // Add all tracks in album order, then play the clicked one.
    await addFiles(album.paths);
    await playFile(path);
  };

  return (
    <div className={styles.detail} role="region" aria-labelledby="album-detail-title">
      <div className={styles.header}>
        <div className={styles.cover} ref={coverRef}>
          {coverUrl ? (
            <img src={coverUrl} alt="" />
          ) : (
            <span className={styles.placeholder} aria-hidden="true">
              <Icon name="music" size={26} />
            </span>
          )}
        </div>
        <div className={styles.info}>
          <span className={styles.label}>专辑</span>
          <span id="album-detail-title" className={styles.title} title={album.title}>
            {album.title}
          </span>
          <span className={styles.artist} title={album.albumArtist}>
            {album.albumArtist}
          </span>
          <div className={styles.meta}>
            {album.year && <span>{album.year} · </span>}
            <span>{album.trackCount} 首</span>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.btn}
              onClick={handlePlay}
              disabled={album.paths.length === 0}
            >
              <Icon name="play" size={14} /> 播放
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.secondary}`}
              onClick={handleAddToPlaylist}
            >
              加入播放列表
            </button>
          </div>
        </div>
      </div>

      <div className={styles.trackList} role="list">
        {albumTracks.map((t, idx) => (
          <button
            key={t.path}
            type="button"
            className={styles.track}
            onClick={() => handleTrackPlay(t.path)}
          >
            <span className={styles.trackNum}>{t.track ?? idx + 1}</span>
            <span className={styles.trackTitle} title={t.title || t.path}>
              {t.title || t.path.split(/[/\\]/).pop()}
            </span>
            <span className={styles.trackDuration}>{formatDuration(t.durationMs)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
