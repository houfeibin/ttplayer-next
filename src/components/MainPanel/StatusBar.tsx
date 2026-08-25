import { Icon } from '@/components/icon';
import type { PlaybackState } from '@/stores/player';
import styles from './MainPanel.module.css';

interface Props {
  state: PlaybackState;
  currentTicker: string;
  hasCurrentFile: boolean;
  onOpenFileProps: () => void;
  onOpenTagEditor: () => void;
  onOpenSettings: () => void;
}

const STATE_TEXT: Record<string, string> = {
  Playing: '播放中',
  Paused: '已暂停',
  Stopped: '已停止',
  Idle: '就绪',
  Loading: '加载中',
};

/** 底部状态栏：播放状态 + 轮播信息 + 属性/标签/设置入口。 */
export default function StatusBar({
  state,
  currentTicker,
  hasCurrentFile,
  onOpenFileProps,
  onOpenTagEditor,
  onOpenSettings,
}: Props) {
  const stateText = STATE_TEXT[state] ?? state;

  const dotClass =
    state === 'Playing'
      ? styles.statusDot
      : state === 'Paused'
        ? `${styles.statusDot} ${styles.statusDotPaused}`
        : `${styles.statusDot} ${styles.statusDotIdle}`;

  return (
    <footer className={styles.statusbar}>
      <div className={styles.statusLeft}>
        <span>
          <span className={dotClass}></span>
          {stateText}
        </span>
        <span>{currentTicker}</span>
      </div>
      <div className={styles.statusRight}>
        {hasCurrentFile && (
          <button className={styles.statusTag} onClick={onOpenFileProps}>
            <Icon name="file" size={12} />
            <span style={{ marginLeft: 4 }}>属性</span>
          </button>
        )}
        {hasCurrentFile && (
          <button className={styles.statusTag} onClick={onOpenTagEditor}>
            <Icon name="tag" size={12} />
            <span style={{ marginLeft: 4 }}>标签</span>
          </button>
        )}
        <button className={styles.statusTag} onClick={onOpenSettings}>
          <Icon name="settings" size={12} />
          <span style={{ marginLeft: 4 }}>设置</span>
        </button>
      </div>
    </footer>
  );
}
