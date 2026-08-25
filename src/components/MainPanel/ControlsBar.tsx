import { Icon } from '@/components/icon';
import type { PlaybackState, SongMetadata } from '@/stores/player';
import type { PlayMode } from '@/stores/playlist';
import ProgressBar from '../ProgressBar';
import VolumeSlider from '../VolumeSlider';
import AddMenu from './AddMenu';
import styles from './MainPanel.module.css';
import PlayModeMenu from './PlayModeMenu';
import SongInfo from './SongInfo';

interface Props {
  state: PlaybackState;
  volume: number;
  metadata: SongMetadata | null;
  displayTitle: string;
  displayArtist: string;
  audioBadge: string;
  playMode: PlayMode;
  addMenuOpen: boolean;
  setAddMenuOpen: (open: boolean) => void;
  showEqualizer: boolean;
  onVolumeChange: (value: number) => void;
  onPrev: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onToggleEqualizer: () => void;
  onPlayModeSelect: (mode: PlayMode) => void;
  onOpenFile: () => void;
  onOpenFiles: () => void;
  onOpenFolder: () => void;
}

/**
 * 卡片式控制栏（两行紧凑布局）。
 *
 * 第一行：封面+歌曲信息（左） | 音量（右）
 * 第二行：进度条（全宽）
 * 第三行：  ▶/⏸  ⏭ 居中 + 工具按钮
 */
export default function ControlsBar({
  state,
  volume,
  metadata,
  displayTitle,
  displayArtist,
  audioBadge,
  playMode,
  addMenuOpen,
  setAddMenuOpen,
  showEqualizer,
  onVolumeChange,
  onPrev,
  onPlayPause,
  onNext,
  onToggleEqualizer,
  onPlayModeSelect,
  onOpenFile,
  onOpenFiles,
  onOpenFolder,
}: Props) {
  return (
    <div className={styles.controlsCard}>
      {/* 第一行：歌曲信息 + 音量 */}
      <div className={styles.cardTopRow}>
        <SongInfo
          metadata={metadata}
          displayTitle={displayTitle}
          displayArtist={displayArtist}
          audioBadge={audioBadge}
        />
        <div className={styles.volWrap}>
          <Icon name="volume" size={14} className={styles.volIcon} />
          <VolumeSlider
            volume={volume}
            onChange={onVolumeChange}
            css={{
              track: styles.volSlider,
              fill: styles.volFill,
              thumb: styles.volThumb,
            }}
          />
        </div>
      </div>

      {/* 第二行：进度条全宽 */}
      <div className={styles.cardProgressRow}>
        <ProgressBar layout="main" />
      </div>

      {/* 第三行：播放控制 + 工具按钮 */}
      <div className={styles.cardBottomRow}>
        <div className={styles.controls}>
          <button
            className={styles.ctrlBtn}
            onClick={onPrev}
            title="上一首"
            aria-label="上一首"
            disabled={state === 'Idle'}
          >
            <Icon name="prev" size={18} />
          </button>
          <button
            className={`${styles.ctrlBtn} ${styles.btnPlay}`}
            onClick={onPlayPause}
            title="播放/暂停"
            aria-label={state === 'Playing' ? '暂停' : '播放'}
            disabled={state === 'Idle'}
          >
            <Icon name={state === 'Playing' ? 'pause' : 'play'} size={18} />
          </button>
          <button
            className={styles.ctrlBtn}
            onClick={onNext}
            title="下一首"
            aria-label="下一首"
            disabled={state === 'Idle'}
          >
            <Icon name="next" size={18} />
          </button>
        </div>

        <div className={styles.tools}>
          <PlayModeMenu
            playMode={playMode}
            onSelect={onPlayModeSelect}
            className={styles.toolBtn}
            activeClassName={styles.toolBtnActive}
          />
          <AddMenu
            open={addMenuOpen}
            onToggle={() => setAddMenuOpen(!addMenuOpen)}
            onOpenFile={onOpenFile}
            onOpenFiles={onOpenFiles}
            onOpenFolder={onOpenFolder}
          />
          <button
            className={`${styles.toolBtn} ${showEqualizer ? styles.toolBtnActive : ''}`}
            onClick={onToggleEqualizer}
            title="均衡器"
          >
            <Icon name="equalizer" size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
