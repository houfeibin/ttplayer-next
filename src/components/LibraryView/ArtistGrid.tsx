import { useEffect, useMemo, useState } from 'react';
import { useLibraryStore } from '@/stores/library';
import ArtistCard from './ArtistCard';
import styles from './Grid.module.css';
import PaginationBar from './PaginationBar';

const PAGE_SIZE = 24;

interface Props {
  /** When set, filter to this subset of artist names (used by GenreDetail). */
  filterNames?: string[];
}

export default function ArtistGrid({ filterNames }: Props) {
  const allArtists = useLibraryStore((s) => s.library?.artists ?? []);
  const searchQuery = useLibraryStore((s) => s.searchQuery);
  const sortMode = useLibraryStore((s) => s.artistSort);
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, sortMode, filterNames]);

  const filtered = useMemo(() => {
    let list = allArtists;
    if (filterNames) {
      const set = new Set(filterNames);
      list = list.filter((a) => set.has(a.name));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((a) => a.name.toLowerCase().includes(q));
    }
    const sorted = [...list];
    switch (sortMode) {
      case 'fans':
        // Fan count proxied by album count (more albums ≈ more fans).
        sorted.sort((a, b) => b.albumCount - a.albumCount || b.trackCount - a.trackCount);
        break;
      case 'alpha':
        sorted.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans'));
        break;
    }
    return sorted;
  }, [allArtists, searchQuery, sortMode, filterNames]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  if (filtered.length === 0) {
    return <div className={styles.empty}>未找到匹配的艺术家</div>;
  }

  return (
    <div>
      <div className={styles.count}>共 {filtered.length} 位艺术家</div>
      <div className={styles.grid}>
        {pageItems.map((artist) => (
          <ArtistCard key={artist.name} artist={artist} />
        ))}
      </div>
      <PaginationBar
        currentPage={currentPage}
        totalPages={totalPages}
        onPageChange={setCurrentPage}
      />
    </div>
  );
}
