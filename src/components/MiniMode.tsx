import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icon';
import { useLyricsStore } from '@/stores/lyrics';
import { usePlayerStore } from '@/stores/player';
import { getTextWidth } from '@/utils/dom';
import { playNext, playPrev, togglePlayPause } from '@/utils/ipc';
import styles from './MiniMode.module.css';

interface Props {
  onExpand: () => void;
  width: number;
  height: number;
}

// localStorage key：持久化迷你模式窗口物理坐标，供下次进入迷你模式或重启后恢复
const MINI_POS_KEY = 'ttplayer:mini-mode-pos';

export default function MiniMode({ onExpand, width, height }: Props) {
  const { state, positionMs, durationMs, metadata, currentFile } = usePlayerStore();
  // 鼠标悬停窗口时显示歌曲信息，离开后显示单行歌词
  const [hovered, setHovered] = useState(false);
  // 精准 selector 订阅歌词（currentIndex 变化较慢，不影响 50ms 的进度重渲染）
  const lyricsLines = useLyricsStore((s) => s.lines);
  const lyricsIndex = useLyricsStore((s) => s.currentIndex);
  const hasLyrics = useLyricsStore((s) => s.hasLyrics);
  // 使用 ref 稳定 window 实例，避免每次渲染都创建新实例导致 useEffect 重跑
  // getCurrentWindow() 在 Tauri 2 中每次调用返回 new Window()，若放在渲染作用域
  // 会导致 useEffect([win]) 每 50ms（positionMs 更新）重新订阅/取消订阅 onResized
  const winRef = useRef(getCurrentWindow());

  useEffect(() => {
    const win = winRef.current;
    // 监听窗口移动，持久化物理坐标到 localStorage
    // 使用 300ms debounce 避免拖拽过程中高频写入
    // 关键：exitMiniMode 中的 setPosition 也会触发 onMoved，但 MiniMode
    // 卸载时 cleanup 会清除未触发的定时器，防止标准模式位置覆盖迷你模式位置
    let moveTimer: number | null = null;
    const unlistenMoved = win.onMoved(({ payload }) => {
      if (moveTimer !== null) clearTimeout(moveTimer);
      moveTimer = window.setTimeout(() => {
        try {
          localStorage.setItem(MINI_POS_KEY, JSON.stringify({ x: payload.x, y: payload.y }));
        } catch {
          // localStorage 写入失败时忽略，不影响窗口正常使用
        }
      }, 300);
    });
    return () => {
      // 清除未触发的定时器，防止组件卸载后写入错误位置
      if (moveTimer !== null) clearTimeout(moveTimer);
      unlistenMoved.then((fn: () => void) => fn());
    };
  }, []);

  const handlePlayPause = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (state === 'Idle') return;
    await togglePlayPause();
  };

  const formatTime = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${sec.toString().padStart(2, '0')}`;
  };

  const fileName = currentFile
    ? (currentFile.split(/[/\\]/).pop() ?? currentFile)
    : 'TTPlayer-Next';
  const title = metadata?.title || fileName;
  const artist = metadata?.artist || '';
  const progress = durationMs > 0 ? (positionMs / durationMs) * 100 : 0;

  // 鼠标离开窗口时显示的单行歌词：优先当前句，无歌词时回退为 ♪ 或歌名
  const currentLyric = lyricsIndex !== null ? lyricsLines[lyricsIndex]?.text : undefined;
  const idleText = currentLyric ?? (hasLyrics ? '♪ ♪ ♪' : title);

  // 歌词行超出容器宽度时启动 marquee 滚动（机制同歌曲标题：~50px/s）
  const lyricRef = useRef<HTMLDivElement>(null);
  const [lyricScrolling, setLyricScrolling] = useState(false);
  useEffect(() => {
    const container = lyricRef.current;
    if (!container) return;
    const measure = () => {
      const font = window.getComputedStyle(container).font;
      const textWidth = getTextWidth(idleText, font);
      const overflow = textWidth > container.clientWidth;
      setLyricScrolling(overflow);
      if (overflow) {
        const duration = Math.min(30, Math.max(6, textWidth / 50));
        container.style.setProperty('--mini-lyric-duration', `${duration}s`);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  }, [idleText]);

  // 按钮基础样式：内联样式确保不受 CSS 模块加载影响
  // 注意：不使用 -webkit-app-region，Tauri 2 会自动将按钮从 data-tauri-drag-region 中排除
  const btnBase: React.CSSProperties = {
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    padding: 0,
    margin: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    transition: 'background 0.15s',
    flexShrink: 0,
    position: 'relative',
    zIndex: 1,
  };

  return (
    <div
      data-tauri-drag-region="deep"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: `${width}px`,
        height: `${height}px`,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        // 跟随皮肤：使用主背景色渐变，与主窗口视觉风格保持一致
        background:
          'linear-gradient(180deg, var(--bg-secondary, #1a0f2e) 0%, var(--bg-primary, #0f061a) 100%)',
        borderRadius: 12,
        userSelect: 'none',
        cursor: 'grab',
      }}
    >
      {/* 进度条 */}
      <div
        style={{
          width: '100%',
          height: 3,
          background: 'var(--progress-bg, rgba(255, 255, 255, 0.15))',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: `${progress}%`,
            height: '100%',
            background:
              'linear-gradient(90deg, var(--accent, #8b5cf6), var(--accent-light, #a78bfa))',
            transition: 'width 0.3s linear',
          }}
        />
      </div>

      {/* 主体内容 */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          padding: '6px 10px',
          gap: 10,
          minWidth: 0,
          minHeight: 0,
        }}
      >
        {/* 左侧：旋转封面碟（QQ 观感，播放时旋转、暂停时停转） */}
        <div className={`${styles.disc}${state === 'Playing' ? ` ${styles.discSpin}` : ''}`}>
          {metadata?.coverArt ? (
            <img className={styles.discImg} src={metadata.coverArt} alt="" />
          ) : (
            '♪'
          )}
        </div>

        {/* 中部：悬停显示歌名/歌手/时间；离开显示单行歌词 */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          {hovered ? (
            <>
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--text-primary, #e0d4ff)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {title}
              </span>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--text-secondary, #a090c0)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {artist || '未知歌手'}
                </span>
                <span
                  style={{
                    fontSize: 10,
                    color: 'var(--text-tertiary, #8070a0)',
                    flexShrink: 0,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {formatTime(positionMs)} / {formatTime(durationMs)}
                </span>
              </span>
            </>
          ) : (
            <div
              className={styles.lyric}
              ref={lyricRef}
              data-scrolling={lyricScrolling || undefined}
              title={currentLyric || title}
            >
              <span className={styles.lyricText} data-text={idleText}>
                {idleText}
              </span>
            </div>
          )}
        </div>

        {/* 播放控制按钮：悬停淡入，离开淡出 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            flexShrink: 0,
            opacity: hovered ? 1 : 0,
            transition: 'opacity 0.2s ease',
            pointerEvents: hovered ? 'auto' : 'none',
          }}
        >
          <button
            style={{
              ...btnBase,
              width: 28,
              height: 28,
              fontSize: 13,
              color: 'var(--accent-light, #c4b5fd)',
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              playPrev();
            }}
            title="上一首"
            type="button"
          >
            <Icon name="prev" size={16} />
          </button>
          <button
            style={{
              ...btnBase,
              width: 30,
              height: 30,
              fontSize: 14,
              color: 'var(--accent-light, #c4b5fd)',
              borderRadius: '50%',
              background: 'rgba(var(--accent-rgb, 124, 58, 237), 0.2)',
              border: '1px solid rgba(var(--accent-rgb, 124, 58, 237), 0.3)',
            }}
            onClick={handlePlayPause}
            title="播放/暂停"
            type="button"
          >
            {state === 'Playing' ? <Icon name="pause" size={18} /> : <Icon name="play" size={18} />}
          </button>
          <button
            style={{
              ...btnBase,
              width: 28,
              height: 28,
              fontSize: 13,
              color: 'var(--accent-light, #c4b5fd)',
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              playNext();
            }}
            title="下一首"
            type="button"
          >
            <Icon name="next" size={16} />
          </button>
        </div>

        {/* 窗口控制按钮：悬停淡入，离开淡出 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            flexShrink: 0,
            opacity: hovered ? 1 : 0,
            transition: 'opacity 0.2s ease',
            pointerEvents: hovered ? 'auto' : 'none',
          }}
        >
          <button
            style={{
              ...btnBase,
              width: 24,
              height: 24,
              fontSize: 12,
              color: 'var(--text-secondary, #a090c0)',
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onExpand();
            }}
            title="展开"
            type="button"
          >
            <Icon name="miniExpand" size={14} />
          </button>
          <button
            style={{
              ...btnBase,
              width: 24,
              height: 24,
              fontSize: 12,
              color: 'var(--text-secondary, #a090c0)',
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              winRef.current.minimize();
            }}
            title="最小化"
            type="button"
          >
            <Icon name="minimize" size={14} />
          </button>
          <button
            style={{
              ...btnBase,
              width: 24,
              height: 24,
              fontSize: 12,
              color: 'var(--text-secondary, #a090c0)',
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              winRef.current.close();
            }}
            title="关闭"
            type="button"
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#E94560';
              e.currentTarget.style.color = '#fff';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = 'var(--text-secondary, #a090c0)';
            }}
          >
            <Icon name="close" size={10} />
          </button>
        </div>
      </div>
    </div>
  );
}
