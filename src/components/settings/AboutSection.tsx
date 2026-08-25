import { APP_VERSION } from '@/version';
import { Icon } from '@/components/icon';
import styles from '../SettingsPanel.module.css';

/** 设置面板「关于」区块：应用信息（静态内容）。 */
export default function AboutSection() {
  return (
    <div className={styles.section}>
      <div className={styles.aboutContent}>
        <h3>
          <Icon name="music" size={18} />
          <span style={{ marginLeft: 6 }}>TTPlayer-Next</span>
        </h3>
        <p>版本 {APP_VERSION}</p>
        <p>基于 Tauri 2.0 + React 19 + Rust</p>
        <p>致敬千千静听 TTPlayer 5.7.9</p>
        <hr className={styles.divider} />
        <p className={styles.muted}>
          支持格式：FLAC / MP3 / AAC / APE / AC-3 / OGG / Opus / WAV / MOD / XM / S3M / IT
        </p>
      </div>
    </div>
  );
}
