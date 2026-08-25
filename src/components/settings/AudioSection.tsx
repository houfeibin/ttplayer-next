import styles from '../SettingsPanel.module.css';

interface Props {
  volume: number;
  crossfadeMs: number;
  onVolumeChange: (val: number) => void;
  onCrossfadeChange: (val: number) => void;
}

/** 设置面板「音频」区块：主音量 + 交叉淡入淡出。 */
export default function AudioSection({
  volume,
  crossfadeMs,
  onVolumeChange,
  onCrossfadeChange,
}: Props) {
  return (
    <div className={styles.section}>
      <div className={styles.row}>
        <label className={styles.label}>主音量</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={0}
            max={100}
            value={volume}
            onChange={(e) => onVolumeChange(parseInt(e.target.value))}
            className={styles.slider}
          />
          <span className={styles.value}>{volume}%</span>
        </div>
      </div>
      <div className={styles.row}>
        <label className={styles.label}>交叉淡入淡出</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={0}
            max={10000}
            step={500}
            value={crossfadeMs}
            onChange={(e) => onCrossfadeChange(parseInt(e.target.value))}
            className={styles.slider}
          />
          <span className={styles.value}>{(crossfadeMs / 1000).toFixed(1)}s</span>
        </div>
      </div>
    </div>
  );
}
