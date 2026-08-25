import { useEffect, useMemo, useState } from 'react';
import { useLibraryStore } from '@/stores/library';
import AlbumCard from './AlbumCard';
import styles from './Grid.module.css';
import PaginationBar from './PaginationBar';

const PAGE_SIZE = 24;

/** Shared grid layout for album/artist grids. */
export { styles as gridStyles };

export default function AlbumGrid() {
  const albums = useLibraryStore((s) => s.library?.albums ?? []);
  const searchQuery = useLibraryStore((s) => s.searchQuery);
  const sortMode = useLibraryStore((s) => s.albumSort);
  const [currentPage, setCurrentPage] = useState(1);

  // Reset to page 1 when the filter / sort changes.
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, sortMode]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = albums;
    if (q) {
      list = list.filter(
        (a) => a.title.toLowerCase().includes(q) || a.albumArtist.toLowerCase().includes(q),
      );
    }
    const sorted = [...list];
    switch (sortMode) {
      case 'date':
        // Newest first; albums without year go to the end.
        sorted.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
        break;
      case 'popularity':
        sorted.sort((a, b) => b.trackCount - a.trackCount);
        break;
      case 'alpha':
        sorted.sort(
          (a, b) =>
            a.title.localeCompare(b.title, 'zh-Hans') ||
            a.albumArtist.localeCompare(b.albumArtist, 'zh-Hans'),
        );
        break;
    }
    return sorted;
  }, [albums, searchQuery, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  if (filtered.length === 0) {
    return <div className={styles.empty}>未找到匹配的专辑</div>;
  }

  return (
    <div>
      <div className={styles.count}>共 {filtered.length} 张专辑</div>
      <div className={styles.grid}>
        {pageItems.map((album) => (
          <AlbumCard key={album.id} album={album} />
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
