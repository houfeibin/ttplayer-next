import styles from './PaginationBar.module.css';

interface Props {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

/** Compact pagination control with up to 5 page buttons + prev/next. */
export default function PaginationBar({ currentPage, totalPages, onPageChange }: Props) {
  if (totalPages <= 1) return null;

  // Build a window of page numbers around the current page (max 5 visible).
  const start = Math.max(1, currentPage - 2);
  const end = Math.min(totalPages, start + 4);
  const pages: number[] = [];
  for (let i = start; i <= end; i++) pages.push(i);

  return (
    <nav className={styles.bar} aria-label="分页">
      <button
        type="button"
        className={styles.btn}
        onClick={() => onPageChange(currentPage - 1)}
        disabled={currentPage <= 1}
        aria-label="上一页"
      >
        ‹
      </button>
      {start > 1 && (
        <>
          <button type="button" className={styles.btn} onClick={() => onPageChange(1)}>
            1
          </button>
          {start > 2 && <span className={styles.ellipsis}>…</span>}
        </>
      )}
      {pages.map((p) => (
        <button
          key={p}
          type="button"
          className={`${styles.btn} ${p === currentPage ? styles.active : ''}`}
          onClick={() => onPageChange(p)}
          aria-current={p === currentPage ? 'page' : undefined}
        >
          {p}
        </button>
      ))}
      {end < totalPages && (
        <>
          {end < totalPages - 1 && <span className={styles.ellipsis}>…</span>}
          <button type="button" className={styles.btn} onClick={() => onPageChange(totalPages)}>
            {totalPages}
          </button>
        </>
      )}
      <button
        type="button"
        className={styles.btn}
        onClick={() => onPageChange(currentPage + 1)}
        disabled={currentPage >= totalPages}
        aria-label="下一页"
      >
        ›
      </button>
    </nav>
  );
}
