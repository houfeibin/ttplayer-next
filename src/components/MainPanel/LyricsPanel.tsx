import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icon';
import { useLyricsAutoLoad } from '@/hooks/useLyricsAutoLoad';
import { useOnlineLyricsSearch } from '@/hooks/useOnlineLyricsSearch';
import { useLyricsStore } from '@/stores/lyrics';
import { usePlayerStore } from '@/stores/player';
import type { LrcLine, LyricSearchResult } from '@/utils/ipc';
import { seek } from '@/utils/ipc';
import { KaraokeLine } from './KaraokeLine';
import styles from './LyricsPanel.module.css';
import Visualization from './Visualization';

interface LyricsPanelProps {
  /** 切换桌面歌词窗口开关（由 MainPanel 提升，迷你模式下保持活跃） */
  toggleDesktopLyrics: () => Promise<void>;
  /** 桌面歌词窗口是否开启 */
  desktopLyricsActive: boolean;
}

export default function LyricsPanel({
  toggleDesktopLyrics,
  desktopLyricsActive,
}: LyricsPanelProps) {
  // 精准 selector 订阅：progress 字段每 50ms 更新（卡拉 OK 进度），
  // 已下沉到 KaraokeLine 内部订阅，避免 LyricsPanel 每次进度更新都
  // 重渲染全部歌词行。这里只订阅低频字段。
  const currentIndex = useLyricsStore((s) => s.currentIndex);
  const hasLyrics = useLyricsStore((s) => s.hasLyrics);
  const offset = useLyricsStore((s) => s.offset);
  const fontSize = useLyricsStore((s) => s.fontSize);
  const lineHeight = useLyricsStore((s) => s.lineHeight);
  const activeColor = useLyricsStore((s) => s.activeColor);
  const inactiveColor = useLyricsStore((s) => s.inactiveColor);
  const fontFamily = useLyricsStore((s) => s.fontFamily);
  const textAlign = useLyricsStore((s) => s.textAlign);
  const addOffset = useLyricsStore((s) => s.addOffset);
  const setOffset = useLyricsStore((s) => s.setOffset);

  const currentTitle = usePlayerStore((s) => s.metadata.title);
  const currentArtist = usePlayerStore((s) => s.metadata.artist);
  const currentFile = usePlayerStore((s) => s.currentFile);

  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const linesContainerRef = useRef<HTMLDivElement>(null);
  const { lines } = useLyricsAutoLoad(lineRefs);

  // 歌曲切换时重置歌词滚动位置到顶部，确保新歌词从第一句开始显示。
  // 不依赖 currentIndex 变化（可能未变化导致 effect 不触发），
  // 而是监听 currentFile 真实变化，立即（无动画）将 scrollTop 归零。
  // 注意：仅在 currentFile 真正改变时重置。挂载（如从迷你模式切回标准）
  // 时 currentFile 未变，若在此归零会覆盖 useLyricsAutoLoad 的瞬时定位，
  // 导致歌词停留在顶部而非当前句。
  const lastFileRef = useRef(currentFile);
  useEffect(() => {
    if (lastFileRef.current === currentFile) return;
    lastFileRef.current = currentFile;
    if (linesContainerRef.current) {
      linesContainerRef.current.scrollTop = 0;
    }
  }, [currentFile]);

  const [showSearch, setShowSearch] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [onlineResults, setOnlineResults] = useState<LyricSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [lyricsError, setLyricsError] = useState('');

  const { handleSearch, handleLoadOnline } = useOnlineLyricsSearch(
    currentTitle,
    currentArtist,
    () => {
      setShowSearch(false);
      setOnlineResults([]);
    },
    (msg: string) => {
      setLyricsError(msg);
    },
  );

  const onSearch = useCallback(async () => {
    setLyricsError('');
    setIsSearching(true);
    try {
      setOnlineResults(await handleSearch(searchKeyword));
    } finally {
      setIsSearching(false);
    }
  }, [handleSearch, searchKeyword]);

  const onLoadOnline = useCallback(
    async (result: LyricSearchResult) => {
      await handleLoadOnline(result);
    },
    [handleLoadOnline],
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (!hasLyrics) return;
      e.preventDefault();
      // 阶段 3.1: ±500ms per tick, Shift for fine ±100ms (原版手感)
      const step = e.shiftKey ? 100 : 500;
      addOffset(e.deltaY > 0 ? -step : step);
    },
    [hasLyrics, addOffset],
  );

  // --- 拖动当前行调整时间轴（阶段 3.1） ---
  // 按住当前高亮行上下拖动：每拖过一行高度，偏移按"本行到下一行的时长"折算。
  // 向下拖 = 该行唱得更晚 = offset 减小；松开后若有位移则抑制随后的点击 seek。
  const dragState = useRef<{
    pointerId: number;
    startY: number;
    startOffset: number;
    msPerRow: number;
    rowHeight: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const handleLinePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, i: number) => {
      if (i !== currentIndex || e.button !== 0) return;
      const el = e.currentTarget;
      const rowHeight = el.offsetHeight || 32;
      // 折算系数：本行到下一行的时长（末行用上一行间隔，最少 1s）
      let msPerRow = 3000;
      if (lines[i + 1]) msPerRow = Math.max(1000, lines[i + 1].timeMs - lines[i].timeMs);
      else if (i > 0 && lines[i - 1])
        msPerRow = Math.max(1000, lines[i].timeMs - lines[i - 1].timeMs);
      dragState.current = {
        pointerId: e.pointerId,
        startY: e.clientY,
        startOffset: offset,
        msPerRow,
        rowHeight,
        moved: false,
      };
      el.setPointerCapture(e.pointerId);
    },
    [currentIndex, offset, lines],
  );

  const handleLinePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragState.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const dy = e.clientY - d.startY;
      if (!d.moved && Math.abs(dy) < 4) return;
      d.moved = true;
      const newOffset = Math.round(d.startOffset - (dy / d.rowHeight) * d.msPerRow);
      if (newOffset !== offset) setOffset(newOffset);
    },
    [offset, setOffset],
  );

  const handleLinePointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragState.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragState.current = null;
    if (d.moved) suppressClickRef.current = true;
  }, []);

  const handleLineClick = useCallback((timeMs: number) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    void seek(timeMs);
  }, []);

  const panelStyle = {
    '--lyrics-font-size': `${fontSize}px`,
    '--lyrics-line-height': lineHeight,
    '--lyrics-active-color': activeColor,
    '--lyrics-inactive-color': inactiveColor,
    '--lyrics-font-family': fontFamily,
    '--lyrics-text-align': textAlign,
  } as React.CSSProperties;

  // --- Empty state ---
  if (!hasLyrics && !showSearch) {
    return (
      <div className={styles.section} style={panelStyle}>
        <div className={styles.spectrumBg}>
          <Visualization />
        </div>
        <Header
          title="歌词"
          desktopLyricsActive={desktopLyricsActive}
          onSearchClick={() => setShowSearch(true)}
          onDesktopToggle={toggleDesktopLyrics}
        />
        <div className={styles.empty}>
          <span className={styles.emptyIcon}>
            <Icon name="music" size={40} />
          </span>
          <span className={styles.emptyText}>暂无歌词</span>
          <span className={styles.emptyHint}>将 .lrc 文件放在音频同目录下，或在线搜索</span>
        </div>
      </div>
    );
  }

  // --- Search state ---
  if (showSearch) {
    return (
      <div className={styles.section} style={panelStyle}>
        <div className={styles.spectrumBg}>
          <Visualization />
        </div>
        <div className={styles.header}>
          <span className={styles.headerTitle}>
            <span style={{ marginRight: 6 }}>
              <Icon name="search" size={14} />
            </span>
            在线搜索歌词
          </span>
          <button className={styles.btn} onClick={() => setShowSearch(false)}>
            <Icon name="close" size={13} />
          </button>
        </div>
        <div className={styles.searchBox}>
          <input
            className={styles.searchInput}
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSearch()}
            placeholder={`${currentTitle || ''} ${currentArtist || ''}`.trim() || '输入歌名或歌手'}
          />
          <button className={styles.btn} onClick={onSearch} disabled={isSearching}>
            {isSearching ? '搜索中...' : '搜索'}
          </button>
        </div>
        <div className={styles.searchResults}>
          {lyricsError && (
            <div className={styles.emptyHint} style={{ color: 'var(--color-danger)' }}>
              {lyricsError}
            </div>
          )}
          {onlineResults.length === 0 && !isSearching && !lyricsError && (
            <div className={styles.emptyHint}>输入关键词搜索在线歌词</div>
          )}
          {onlineResults.map((r) => (
            <div
              key={`${r.source}-${r.id}`}
              className={styles.searchResult}
              onClick={() => onLoadOnline(r)}
            >
              <span className={styles.resultTitle}>{r.title}</span>
              <span className={styles.resultArtist}>{r.artist}</span>
              {r.album && <span className={styles.resultAlbum}>{r.album}</span>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // --- Lyrics view ---
  return (
    <div className={styles.section} onWheel={handleWheel} style={panelStyle}>
      <div className={styles.spectrumBg}>
        <Visualization />
      </div>
      <div className={styles.header}>
        <span className={styles.headerTitle}>歌词</span>
        <div className={styles.actions}>
          {offset !== 0 && (
            <button
              type="button"
              className={styles.offsetBadge}
              onClick={() => setOffset(0)}
              title="歌词偏移中，点击归零"
            >
              偏移: {offset > 0 ? '+' : ''}
              {(offset / 1000).toFixed(1)}s
            </button>
          )}
          <button className={styles.btn} onClick={() => setShowSearch(true)} title="在线搜索歌词">
            <Icon name="search" size={13} />
          </button>
          <button
            className={`${styles.btn} ${desktopLyricsActive ? styles.btnActive : ''}`}
            onClick={toggleDesktopLyrics}
            title="桌面歌词"
          >
            <Icon name="monitor" size={13} />
          </button>
        </div>
      </div>
      <div className={styles.lines} ref={linesContainerRef}>
        {lines.map((line: LrcLine, i: number) => {
          const isActive = i === currentIndex;
          const isPast = currentIndex !== null && i < currentIndex;
          return (
            <div
              key={`${line.timeMs}-${line.text}`}
              ref={(el) => {
                lineRefs.current[i] = el;
              }}
              className={`${styles.line} ${isActive ? styles.active : ''} ${isPast ? styles.past : ''}`}
              onClick={() => handleLineClick(line.timeMs)}
              onPointerDown={(e) => handleLinePointerDown(e, i)}
              onPointerMove={handleLinePointerMove}
              onPointerUp={handleLinePointerEnd}
              onPointerCancel={handleLinePointerEnd}
              style={isActive ? { cursor: 'grab' } : undefined}
              title={isActive ? '拖动调整歌词时间轴；滚轮 ±0.5s（Shift ±0.1s）' : undefined}
            >
              {isActive ? (
                <KaraokeLine line={line} />
              ) : (
                <span className={styles.lineText}>{line.text || '♪ ♪ ♪'}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/// Header row shared by empty + lyrics views (search/action buttons).
function Header({
  title,
  desktopLyricsActive,
  onSearchClick,
  onDesktopToggle,
}: {
  title: string;
  desktopLyricsActive: boolean;
  onSearchClick: () => void;
  onDesktopToggle: () => void;
}) {
  return (
    <div className={styles.header}>
      <span className={styles.headerTitle}>{title}</span>
      <div className={styles.actions}>
        <button className={styles.btn} onClick={onSearchClick} title="在线搜索歌词">
          <Icon name="search" size={13} />
        </button>
        <button
          className={`${styles.btn} ${desktopLyricsActive ? styles.btnActive : ''}`}
          onClick={onDesktopToggle}
          title="桌面歌词"
        >
          <Icon name="monitor" size={13} />
        </button>
      </div>
    </div>
  );
}
