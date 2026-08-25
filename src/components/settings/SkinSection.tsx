import type { SkinInfo } from '@/utils/ipc';
import { Icon } from '@/components/icon';
import type { IconKey } from '@/components/icon';
import styles from '../SettingsPanel.module.css';

interface Props {
  themeMode: 'dark' | 'light' | 'system';
  onThemeChange: (mode: 'dark' | 'light' | 'system') => void;
  availableSkins: SkinInfo[];
  currentSkinId: string;
  onSkinChange: (id: string) => void;
}

const THEME_OPTIONS: { value: 'dark' | 'light' | 'system'; icon: IconKey; label: string }[] = [
  { value: 'dark', icon: 'themeDark', label: '深色' },
  { value: 'light', icon: 'themeLight', label: '浅色' },
  { value: 'system', icon: 'themeSystem', label: '跟随系统' },
];

/** 设置面板「外观」区块：主题模式 + 皮肤选择。 */
export default function SkinSection({
  themeMode,
  onThemeChange,
  availableSkins,
  currentSkinId,
  onSkinChange,
}: Props) {
  return (
    <div className={styles.section}>
      <div className={styles.row}>
        <label className={styles.label}>主题模式</label>
        <div style={{ display: 'flex', gap: 6 }}>
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              className={`${styles.skinCard} ${themeMode === opt.value ? styles.activeSkin : ''}`}
              onClick={() => onThemeChange(opt.value)}
              style={{ padding: '6px 10px', fontSize: 12 }}
            >
              <Icon name={opt.icon} size={14} />
              <span style={{ marginLeft: 5 }}>{opt.label}</span>
            </button>
          ))}
        </div>
      </div>
      <hr className={styles.divider} />
      <label className={styles.label}>皮肤</label>
      <div className={styles.skinGrid}>
        {availableSkins.map((skin) => (
          <button
            key={skin.id}
            className={`${styles.skinCard} ${skin.id === currentSkinId ? styles.activeSkin : ''}`}
            onClick={() => onSkinChange(skin.id)}
          >
            <span className={styles.skinName}>{skin.name}</span>
            <span className={styles.skinDesc}>{skin.description}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
