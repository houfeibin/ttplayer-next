import { useEffect, useRef } from 'react';
import { useLyricsStore } from '@/stores/lyrics';
import { usePlayerStore } from '@/stores/player';
import { lyricsAutoLoad, lyricsGetLines } from '@/utils/ipc';

/**
 * Auto-load lyrics when the current file changes.
 *
 * This hook MUST be called from a component that stays mounted in both
 * standard and mini mode (i.e. before any early `return` that unmounts the
 * lyrics panel). Otherwise, switching tracks in mini mode would leave the
 * lyrics store holding the previous track's lines, causing the desktop
 * lyrics window to show stale text.
 *
 * On file change it tries to auto-load a matching `.lrc` sibling or embedded
 * tags; on a miss it clears the store so consumers show the empty state.
 */
export function useLyricsLoader() {
  const currentFile = usePlayerStore((s) => s.currentFile);
  const setLines = useLyricsStore((s) => s.setLines);
  const clear = useLyricsStore((s) => s.clear);
  const lastFileRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentFile || currentFile === lastFileRef.current) return;
    lastFileRef.current = currentFile;

    (async () => {
      try {
        const found = await lyricsAutoLoad(currentFile);
        if (found) {
          const loadedLines = await lyricsGetLines();
          setLines(loadedLines);
        } else {
          clear();
        }
      } catch (e) {
        console.warn('[TTPlayer] lyricsAutoLoad:', e);
        clear();
      }
    })();
  }, [currentFile, setLines, clear]);
}

/**
 * Smooth-scroll the active lyrics line into view whenever it changes.
 *
 * Pure UI concern — only relevant while the lyrics panel is mounted.
 */
export function useLyricsAutoLoad(lineRefs: React.MutableRefObject<(HTMLDivElement | null)[]>) {
  // 精准 selector 订阅：不订阅整个 lyrics store（progress 每 50ms 更新，
  // 若订阅整体会导致使用本 hook 的组件随之重渲染）
  const lines = useLyricsStore((s) => s.lines);
  const currentIndex = useLyricsStore((s) => s.currentIndex);
  const hasLyrics = useLyricsStore((s) => s.hasLyrics);

  // Auto-scroll to current line.
  // 首次挂载 / 切歌（新歌词）瞬时定位到当前句；仅当行切换且歌词未变化时才平滑。
  // 因切歌时 lines 引用会整体替换，借此重置瞬时标记，使新歌的第一跳无滚动动画，
  // 配合 LyricsPanel 的 scrollTop 归零实现"歌词瞬间归零"。
  const firstRunRef = useRef(true);
  const prevLinesRef = useRef(lines);
  useEffect(() => {
    if (prevLinesRef.current !== lines) {
      prevLinesRef.current = lines;
      firstRunRef.current = true;
    }
  }, [lines]);

  useEffect(() => {
    if (currentIndex !== null && lineRefs.current[currentIndex]) {
      lineRefs.current[currentIndex]?.scrollIntoView({
        behavior: firstRunRef.current ? 'instant' : 'smooth',
        block: 'center',
      });
      firstRunRef.current = false;
    }
  }, [currentIndex, lineRefs]);

  return { lines, currentIndex, hasLyrics };
}
