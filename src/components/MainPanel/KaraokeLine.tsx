import { useLyricsStore } from '@/stores/lyrics';
import type { LrcLine } from '@/utils/ipc';
import styles from './LyricsPanel.module.css';

/**
 * Karaoke 逐字播放行 —— QQ 音乐式渐变填充。
 *
 * 视觉与 QQ 音乐一致：当前行的文字整体从左到右被高亮填充，
 * 用两层文字（灰底 + 高亮层）+ clip-path 裁切实现，简洁可靠：
 * - 底层全文保持未唱色；
 * - 高亮层在主色上叠辉光，clip-path 按行进度从左到右逐字暴露；
 * - CSS transition 在两次 store 更新（~50ms）之间平滑推进，无逐帧状态机。
 *
 * 无粒子、无位移、无逐字独立 DOM 状态，性能和可维护性最高。
 */
export function KaraokeLine({ line }: { line: LrcLine }) {
  // line.progress 为当前行 0-1 进度；下沉到本组件订阅，
  // 避免父面板每次进度更新整行重渲染。
  const progress = useLyricsStore((s) => s.progress);

  // 进度钳制到 [0,1]；(1-p)*100 为右侧未填充百分比
  const p = Math.max(0, Math.min(1, progress));
  const right = ((1 - p) * 100).toFixed(2);

  return (
    <span
      className={styles.karaokeLine}
      style={{ '--karaoke-fill-right': `${right}%` } as React.CSSProperties}
    >
      <span className={styles.karaokeLineBase}>{line.text || '♪ ♪ ♪'}</span>
      <span className={styles.karaokeLineShine}>{line.text || '♪ ♪ ♪'}</span>
    </span>
  );
}