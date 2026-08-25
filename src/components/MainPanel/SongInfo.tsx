import { useEffect, useRef, useState } from 'react';
import type { SongMetadata } from '@/stores/player';
import { getTextWidth } from '@/utils/dom';
import styles from './MainPanel.module.css';

interface Props {
  metadata: SongMetadata | null;
  displayTitle: string;
  displayArtist: string;
  audioBadge: string;
}

/** 歌曲信息：封面 + 标题（溢出时 marquee 滚动）+ 歌手 + 音质徽标。 */
export default function SongInfo({ metadata, displayTitle, displayArtist, audioBadge }: Props) {
  // ─── Scrolling title: detect overflow and activate marquee ───
  // When the title (esp. filename fallback) exceeds the container width,
  // a smooth horizontal scroll animation ensures the full text is visible.
  // Measurement uses canvas measureText (independent of DOM state) so it
  // works correctly even while the animation is running. A ResizeObserver
  // re-measures when the container size changes (window resize, etc.).
  const titleRef = useRef<HTMLSpanElement>(null);
  const [titleScrolling, setTitleScrolling] = useState(false);

  useEffect(() => {
    const container = titleRef.current;
    if (!container || !displayTitle) {
      setTitleScrolling(false);
      return;
    }
    const measure = () => {
      const font = window.getComputedStyle(container).font;
      const textWidth = getTextWidth(displayTitle, font);
      const containerWidth = container.clientWidth;
      const overflowing = textWidth > containerWidth;
      setTitleScrolling(overflowing);
      if (overflowing) {
        // Consistent scroll speed (~50px/s), clamped to 6–30s range
        const duration = Math.min(30, Math.max(6, textWidth / 50));
        container.style.setProperty('--title-scroll-duration', `${duration}s`);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  }, [displayTitle]);

  return (
    <div className={styles.songInfo}>
      <div className={styles.songCover}>
        {metadata?.coverArt ? (
          <img src={metadata.coverArt} className={styles.songCoverImg} alt="cover" />
        ) : (
          '♪'
        )}
      </div>
      <div className={styles.songMeta}>
        <span
          className={styles.songTitle}
          ref={titleRef}
          data-scrolling={titleScrolling || undefined}
        >
          <span className={styles.songTitleText} data-text={displayTitle}>
            {displayTitle}
          </span>
        </span>
        {displayArtist && <span className={styles.songArtist}>{displayArtist}</span>}
        {audioBadge && <span className={styles.songBadge}>{audioBadge}</span>}
      </div>
    </div>
  );
}
