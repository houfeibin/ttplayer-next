import { useCallback, useEffect, useRef } from 'react';
import { useLyricsStore } from '@/stores/lyrics';
import type { LrcLine } from '@/utils/ipc';
import { seek } from '@/utils/ipc';

export default function FullscreenLyrics() {
  const { lines, currentIndex, progress, hasLyrics, addOffset } = useLyricsStore();
  // 与标准模式歌词面板一致：接入用户设置的歌词未唱颜色
  const inactiveColor = useLyricsStore((s) => s.inactiveColor);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (currentIndex !== null && lineRefs.current[currentIndex]) {
      lineRefs.current[currentIndex]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [currentIndex]);

  const handleLineClick = useCallback((timeMs: number) => {
    void seek(timeMs);
  }, []);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (!hasLyrics) return;
      e.preventDefault();
      // 阶段 3.1: ±500ms per tick, Shift for fine ±100ms（与 LyricsPanel 一致）
      const step = e.shiftKey ? 100 : 500;
      addOffset(e.deltaY > 0 ? -step : step);
    },
    [hasLyrics, addOffset],
  );

  if (!hasLyrics) {
    return (
      <div className="fs-lyrics-empty">
        <span>♪ ♪ ♪</span>
      </div>
    );
  }

  return (
    <div
      className="fs-lyrics-section"
      style={{ '--lyrics-inactive-color': inactiveColor } as React.CSSProperties}
      onWheel={handleWheel}
    >
      <div className="fs-lyrics-spacer" />
      {lines.map((line: LrcLine, i: number) => {
        const isActive = i === currentIndex;
        const isPast = currentIndex !== null && i < currentIndex;
        return (
          <div
            key={`${line.timeMs}-${line.text}`}
            ref={(el) => {
              lineRefs.current[i] = el;
            }}
            className={`fs-lyrics-line${isActive ? ' fs-lyrics-active' : ''}${isPast ? ' fs-lyrics-past' : ''}`}
            onClick={() => handleLineClick(line.timeMs)}
          >
            {isActive ? (
              <span
                className="fs-karaoke-line"
                style={
                  {
                    '--fs-karaoke-fill-right': `${((1 - Math.max(0, Math.min(1, progress))) * 100).toFixed(2)}%`,
                  } as React.CSSProperties
                }
              >
                <span className="fs-karaoke-base">{line.text || '♪ ♪ ♪'}</span>
                <span className="fs-karaoke-shine">{line.text || '♪ ♪ ♪'}</span>
              </span>
            ) : (
              <span>{line.text || '♪ ♪ ♪'}</span>
            )}
          </div>
        );
      })}
      <div className="fs-lyrics-spacer" />
    </div>
  );
}
