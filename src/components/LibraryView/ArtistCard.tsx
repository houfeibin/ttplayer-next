import { useLazyCover } from '@/hooks/useLazyCover';
import { Icon } from '@/components/icon';
import { useLibraryStore } from '@/stores/library';
import type { LibraryArtist } from '@/utils/ipc/library';
import styles from './ArtistCard.module.css';

interface Props {
  artist: LibraryArtist;
}

export default function ArtistCard({ artist }: Props) {
  const selectArtist = useLibraryStore((s) => s.selectArtist);
  const [coverRef, coverUrl] = useLazyCover(artist.coverPath);

  const handleActivate = () => selectArtist(artist.name);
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
      aria-label={`查看艺术家 ${artist.name}`}
    >
      <div className={styles.avatar} ref={coverRef}>
        {coverUrl ? (
          <img src={coverUrl} alt="" loading="lazy" />
        ) : (
          <span className={styles.placeholder} aria-hidden="true">
            <Icon name="user" size={22} />
          </span>
        )}
      </div>
      <div className={styles.name} title={artist.name}>
        {artist.name}
      </div>
      <div className={styles.stats}>
        {artist.albumCount} 张专辑 · {artist.trackCount} 首
      </div>
    </button>
  );
}
