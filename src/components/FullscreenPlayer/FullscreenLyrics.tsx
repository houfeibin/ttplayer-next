import { useRef, useCallback, useEffect } from 'react';
import { useLyricsStore } from '@/stores/lyrics';
import { seek } from '@/utils/ipc';
import type { LrcLine } from '@/utils/ipc';

export default function FullscreenLyrics() {
  const { lines, currentIndex, progress, hasLyrics, addOffset } = useLyricsStore();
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

  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (!hasLyrics) return;
    e.preventDefault();
    addOffset(e.deltaY > 0 ? -500 : 500);
  }, [hasLyrics, addOffset]);

  if (!hasLyrics) {
    return (
      <div className="fs-lyrics-empty">
        <span>♪ ♪ ♪</span>
      </div>
    );
  }

  return (
    <div className="fs-lyrics-section" onWheel={handleWheel}>
      <div className="fs-lyrics-spacer" />
      {lines.map((line: LrcLine, i: number) => {
        const isActive = i === currentIndex;
        const isPast = currentIndex !== null && i < currentIndex;
        return (
          <div
            key={`${i}-${line.timeMs}`}
            ref={(el) => { lineRefs.current[i] = el; }}
            className={`fs-lyrics-line${isActive ? ' fs-lyrics-active' : ''}${isPast ? ' fs-lyrics-past' : ''}`}
            onClick={() => handleLineClick(line.timeMs)}
          >
            {isActive && line.words ? (
              <span className="fs-karaoke-line">
                {line.words.map((word, wi) => {
                  const lineDuration = line.words!.length > 1
                    ? line.words![line.words!.length - 1].timeMs - line.timeMs
                    : 5000;
                  const wordProgress = lineDuration > 0
                    ? (word.timeMs - line.timeMs) / lineDuration
                    : wi / Math.max(line.words!.length - 1, 1);
                  const isSung = progress >= wordProgress;
                  return (
                    <span key={wi} className={`fs-word${isSung ? ' fs-word-sung' : ''}`}>
                      {word.text}
                    </span>
                  );
                })}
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
