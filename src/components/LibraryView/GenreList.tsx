import { useLibraryStore } from '@/stores/library';
import styles from './GenreList.module.css';

export default function GenreList() {
  const genres = useLibraryStore((s) => s.library?.genres ?? []);
  const selected = useLibraryStore((s) => s.selectedGenreName);
  const selectGenre = useLibraryStore((s) => s.selectGenre);
  const searchQuery = useLibraryStore((s) => s.searchQuery);

  const filtered = genres.filter((g) =>
    searchQuery.trim() ? g.name.toLowerCase().includes(searchQuery.trim().toLowerCase()) : true,
  );

  if (filtered.length === 0) {
    return (
      <div
        style={{
          padding: '40px 20px',
          textAlign: 'center',
          color: 'var(--text-secondary)',
          fontSize: 13,
        }}
      >
        未找到匹配的流派
      </div>
    );
  }

  return (
    <nav className={styles.list} aria-label="流派列表">
      {filtered.map((g) => (
        <button
          key={g.name}
          type="button"
          className={`${styles.item} ${selected === g.name ? styles.active : ''}`}
          onClick={() => selectGenre(g.name)}
          aria-current={selected === g.name ? 'true' : undefined}
        >
          <span className={styles.name} title={g.name}>
            {g.name}
          </span>
          <span className={styles.stats}>
            {g.albumCount} 专辑 / {g.artistCount} 艺术家
          </span>
        </button>
      ))}
    </nav>
  );
}
