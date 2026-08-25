import { useLibraryStore } from '@/stores/library';
import AlbumCard from './AlbumCard';
import ArtistCard from './ArtistCard';
import styles from './GenreDetail.module.css';
import gridStyles from './Grid.module.css';

interface Props {
  genreName: string;
}

export default function GenreDetail({ genreName }: Props) {
  const genre = useLibraryStore((s) => s.library?.genres.find((g) => g.name === genreName));
  const allAlbums = useLibraryStore((s) => s.library?.albums ?? []);
  const allArtists = useLibraryStore((s) => s.library?.artists ?? []);

  if (!genre) {
    return (
      <div
        style={{
          padding: '40px 20px',
          textAlign: 'center',
          color: 'var(--text-secondary)',
          fontSize: 13,
        }}
      >
        流派未找到
      </div>
    );
  }

  const albums = genre.albumIds
    .map((id) => allAlbums.find((a) => a.id === id))
    .filter((a): a is NonNullable<typeof a> => a !== undefined);

  const artists = allArtists.filter((a) => genre.artistNames.includes(a.name));

  return (
    <div className={styles.detail} role="region" aria-labelledby="genre-detail-title">
      <div className={styles.header}>
        <span className={styles.label}>流派</span>
        <div id="genre-detail-title" className={styles.name}>
          {genre.name}
        </div>
        <div className={styles.stats}>
          {genre.albumCount} 张专辑 · {genre.artistCount} 位艺术家
        </div>
      </div>

      <div>
        <div className={styles.sectionTitle}>代表专辑</div>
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

      {artists.length > 0 && (
        <div>
          <div className={styles.sectionTitle}>代表艺术家</div>
          <div className={gridStyles.grid}>
            {artists.slice(0, 12).map((artist) => (
              <ArtistCard key={artist.name} artist={artist} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
