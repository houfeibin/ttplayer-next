import { useLazyCover } from '@/hooks/useLazyCover';
import { Icon } from '@/components/icon';
import { useLibraryStore } from '@/stores/library';
import AlbumCard from './AlbumCard';
import styles from './ArtistDetail.module.css';
import gridStyles from './Grid.module.css';

interface Props {
  artistName: string;
}

export default function ArtistDetail({ artistName }: Props) {
  const artist = useLibraryStore((s) => s.library?.artists.find((a) => a.name === artistName));
  const allAlbums = useLibraryStore((s) => s.library?.albums ?? []);

  const [coverRef, coverUrl] = useLazyCover(artist?.coverPath);

  if (!artist) {
    return (
      <div
        style={{
          padding: '40px 20px',
          textAlign: 'center',
          color: 'var(--text-secondary)',
          fontSize: 13,
        }}
      >
        艺术家未找到
      </div>
    );
  }

  // Albums belonging to this artist (matched by albumId reference).
  const albums = artist.albumIds
    .map((id) => allAlbums.find((a) => a.id === id))
    .filter((a): a is NonNullable<typeof a> => a !== undefined);

  return (
    <div className={styles.detail} role="region" aria-labelledby="artist-detail-title">
      <div className={styles.header}>
        <div className={styles.avatar} ref={coverRef}>
          {coverUrl ? (
            <img src={coverUrl} alt="" />
          ) : (
            <span className={styles.placeholder} aria-hidden="true">
              <Icon name="user" size={26} />
            </span>
          )}
        </div>
        <div className={styles.info}>
          <span className={styles.label}>艺术家</span>
          <span id="artist-detail-title" className={styles.name} title={artist.name}>
            {artist.name}
          </span>
          <div className={styles.stats}>
            {artist.albumCount} 张专辑 · {artist.trackCount} 首作品
          </div>
        </div>
      </div>

      <div>
        <div className={styles.sectionTitle}>专辑</div>
        {albums.length === 0 ? (
          <div className={gridStyles.empty}>暂无专辑</div>
        ) : (
          <div className={gridStyles.grid}>
            {albums.map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
