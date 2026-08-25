import styles from '@/components/MainPanel/MainPanel.module.css';
import { usePlayerStore } from '@/stores/player';
import { seek } from '@/utils/ipc';
import { logWarn } from '@/utils/logger';

/**
 * 播放进度条 —— 独立组件承载高频字段订阅。
 *
 * 背景：`positionMs`/`durationMs` 每 50ms（20Hz）由后端推送更新。此前
 * MainPanel 无 selector 订阅整个 player store 且 usePlaybackActions 也
 * 订阅这两个字段，导致主界面根组件每 50ms 全树重渲染（顶部栏 + 歌词 +
 * 播放列表 + 控制栏），这是标准模式卡顿的主因。
 *
 * 本组件把这两个高频字段的订阅下沉到自身：只有进度条随播放进度重渲染，
 * 其余界面不再被 positionMs 波及。提供两种布局：
 *  - `main`       主界面（轨道在上、时间在下，含键盘 seek 与 aria）
 *  - `fullscreen` 全屏（时间-轨道-时间横向一行）
 */
export default function ProgressBar({ layout }: { layout: 'main' | 'fullscreen' }) {
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const setPosition = usePlayerStore((s) => s.setPosition);
  const setSeekingTo = usePlayerStore((s) => s.setSeekingTo);

  const progressPercent = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  const formatTime = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
  };

  const handleProgressClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (durationMs <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const targetMs = Math.round(((e.clientX - rect.left) / rect.width) * durationMs);
    // Optimistic update: immediately move the progress bar to the clicked
    // position and arm a seek guard. The guard filters stale position
    // updates from the backend's event-push thread (which may still report
    // the pre-seek position for a few 50ms ticks) so the bar never snaps
    // back to the old position before the backend confirms the seek.
    setPosition(targetMs);
    setSeekingTo({ target: targetMs, at: Date.now() });
    try {
      await seek(targetMs);
    } catch {
      setSeekingTo(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (durationMs <= 0) return;
    const delta = e.key === 'ArrowRight' ? 5000 : e.key === 'ArrowLeft' ? -5000 : 0;
    if (delta === 0) return;
    e.preventDefault();
    const target = Math.max(0, Math.min(durationMs, positionMs + delta));
    seek(target).catch((err) => logWarn('seek (keyboard)', err));
  };

  if (layout === 'fullscreen') {
    return (
      <div className="fs-progress-row">
        <span className="fs-time">{formatTime(positionMs)}</span>
        <div className="fs-progress-track" onClick={handleProgressClick}>
          <div className="fs-progress-fill" style={{ width: `${progressPercent}%` }} />
        </div>
        <span className="fs-time">{formatTime(durationMs)}</span>
      </div>
    );
  }

  return (
    <div className={styles.progressArea}>
      <div
        className={styles.progressTrack}
        onClick={handleProgressClick}
        onKeyDown={handleKeyDown}
        role="slider"
        tabIndex={0}
        aria-label="播放进度"
        aria-valuenow={Math.round(progressPercent)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${formatTime(positionMs)} / ${formatTime(durationMs)}`}
      >
        <div className={styles.progressFill} style={{ width: `${progressPercent}%` }} />
      </div>
      <div className={styles.progressTime}>
        <span className={styles.timeCurrent}>{formatTime(positionMs)}</span>
        <span>{formatTime(durationMs)}</span>
      </div>
    </div>
  );
}
