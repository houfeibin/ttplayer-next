import { useLazyCover } from '@/hooks/useLazyCover';
import { Icon } from '@/components/icon';
import { useLibraryStore } from '@/stores/library';
import type { LibraryAlbum } from '@/utils/ipc/library';
import styles from './AlbumCard.module.css';

interface Props {
  album: LibraryAlbum;
}

export default function AlbumCard({ album }: Props) {
  const selectAlbum = useLibraryStore((s) => s.selectAlbum);
  const [coverRef, coverUrl] = useLazyCover(album.coverPath);

  const handleActivate = () => selectAlbum(album.id);
  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleActivate();
    }
  };

  return (
    <button
      type="button"
      className={styles.card}
      onClick={handleActivate}
      onKeyDown={handleKey}
      aria-label={`查看专辑 ${album.title}${album.albumArtist ? ` - ${album.albumArtist}` : ''}`}
    >
      <div className={styles.cover} ref={coverRef}>
        {coverUrl ? (
          <img src={coverUrl} alt="" loading="lazy" />
        ) : (
          <span className={styles.placeholder} aria-hidden="true">
            <Icon name="music" size={22} />
          </span>
        )}
      </div>
      <div className={styles.title} title={album.title}>
        {album.title}
      </div>
      <div className={styles.artist} title={album.albumArtist}>
        {album.albumArtist}
      </div>
      <div className={styles.meta}>
        {album.year && <span className={styles.year}>{album.year}</span>}
        <span className={styles.trackCount}>{album.trackCount} 首</span>
      </div>
    </button>
  );
}
