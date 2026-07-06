import { useEffect, useRef, useState } from 'react';
import { useLibraryStore } from '@/stores/library';

/**
 * Lazy-load cover art for a track path.
 *
 * Attaches an `IntersectionObserver` to the returned ref; when the element
 * enters the viewport, it calls `getCover(path)` on the library store,
 * which caches the data URL (or an empty string for "no cover") and bumps
 * `coverVersion` to trigger a re-render.
 *
 * Returns `[coverRef, coverUrl]` where `coverUrl` is the cached data URL,
 * or `null` while loading / when the file has no embedded cover.
 */
export function useLazyCover(
  path: string | null | undefined,
): [React.RefObject<HTMLDivElement | null>, string | null] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  // Subscribe to coverVersion so we re-render when the cache updates.
  const coverVersion = useLibraryStore((s) => s.coverVersion);
  const getCover = useLibraryStore((s) => s.getCover);

  useEffect(() => {
    const el = ref.current;
    if (!el || !path) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            setVisible(true);
            io.disconnect();
            break;
          }
        }
      },
      { rootMargin: '100px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [path]);

  useEffect(() => {
    if (visible && path) {
      getCover(path);
    }
  }, [visible, path, getCover]);

  // Read the current cache value. The coverVersion subscription above
  // guarantees this re-runs when the background fetch completes.
  void coverVersion;
  const cached = path ? useLibraryStore.getState().coverCache.get(path) : undefined;
  const coverUrl = !cached || cached === '' ? null : cached;
  return [ref, coverUrl];
}
