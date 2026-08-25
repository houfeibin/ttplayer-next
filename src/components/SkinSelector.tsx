import { useEffect, useState } from 'react';
import { Icon } from '@/components/icon';
import type { IconKey } from '@/components/icon';
import { applySkin } from '@/components/SkinProvider';
import { useSkinStore } from '@/stores/skin';
import {
  skinDelete,
  skinGetDir,
  skinList,
  skinOpenDir,
  themeGetMode,
  themeSetMode,
} from '@/utils/ipc';
import { logWarn } from '@/utils/logger';
import styles from './SkinSelector.module.css';

const SKIN_COLORS: Record<string, string> = {
  default: '#7c3aed',
  'ttplayer-blue': '#4a8db7',
  green: '#22c55e',
  rose: '#e11d48',
};

const THEME_OPTIONS = [
  { value: 'dark', icon: 'themeDark' as const, label: '深色' },
  { value: 'light', icon: 'themeLight' as const, label: '浅色' },
  { value: 'system', icon: 'themeSystem' as const, label: '跟随系统' },
] as const;

type ThemeMode = (typeof THEME_OPTIONS)[number]['value'];

export default function SkinSelector() {
  const currentSkinId = useSkinStore((s) => s.currentSkinId);
  const setAvailableSkins = useSkinStore((s) => s.setAvailableSkins);
  const availableSkins = useSkinStore((s) => s.availableSkins);
  const loading = useSkinStore((s) => s.loading);
  const [switching, setSwitching] = useState<string | null>(null);
  const [skinDir, setSkinDir] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>('dark');

  useEffect(() => {
    skinGetDir()
      .then(setSkinDir)
      .catch((err) => logWarn('皮肤目录获取', err));
  }, []);

  // 读取主题模式 && 应用主题（等价于 ThemeProvider 的原子态）
  useEffect(() => {
    themeGetMode()
      .then((raw) => {
        const mode: ThemeMode = raw === 'light' || raw === 'system' ? raw : 'dark';
        setThemeMode(mode);
        applyThemeAttr(mode);
      })
      .catch(() => applyThemeAttr('dark'));
  }, []);

  /** 将主题模式实际写入 <html data-theme>（system 时解析为实际深浅色）。 */
  const applyThemeAttr = (mode: ThemeMode) => {
    const resolved =
      mode === 'system'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : mode;
    document.documentElement.setAttribute('data-theme', resolved);
  };

  const handleThemeChange = async (mode: ThemeMode) => {
    setThemeMode(mode);
    applyThemeAttr(mode);
    await themeSetMode(mode).catch((err) => logWarn('主题模式设置', err));
  };

  const refreshList = async () => {
    try {
      const skins = await skinList();
      setAvailableSkins(skins);
    } catch {
      /* ignore */
    }
  };

  const handleApply = async (skinId: string) => {
    if (skinId === currentSkinId || switching) return;
    setSwitching(skinId);
    try {
      await applySkin(skinId);
    } finally {
      setSwitching(null);
    }
  };

  const handleDelete = async (e: React.MouseEvent, skinId: string) => {
    e.stopPropagation();
    if (deleting) return;
    if (
      !confirm(
        `确定要删除皮肤「${availableSkins.find((s) => s.id === skinId)?.name ?? skinId}」吗？`,
      )
    )
      return;
    setDeleting(skinId);
    try {
      await skinDelete(skinId);
      await refreshList();
      // If we deleted the current skin, switch to default
      if (skinId === currentSkinId) {
        await applySkin('default');
      }
    } catch (err) {
      alert(`删除失败: ${err}`);
    } finally {
      setDeleting(null);
    }
  };

  const handleOpenDir = async () => {
    try {
      await skinOpenDir();
    } catch (err) {
      alert(`无法打开文件夹: ${err}`);
    }
  };

  return (
    <div className={styles.container}>
      <h3 className={styles.title}>
        <span style={{ marginRight: 6 }}>
          <Icon name="skin" size={16} />
        </span>
        皮肤
      </h3>
      <div className={styles.themeBar}>
        <span className={styles.themeLabel}>主题模式</span>
        <div className={styles.themeOptions}>
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`${styles.themeOption} ${themeMode === opt.value ? styles.themeOptionActive : ''}`}
              onClick={() => handleThemeChange(opt.value)}
            >
              <Icon name={opt.icon} size={14} />
              <span style={{ marginLeft: 5 }}>{opt.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className={styles.grid}>
        {availableSkins.map((skin) => {
          const isActive = skin.id === currentSkinId;
          const isSwitching = switching === skin.id;
          const isDeleting = deleting === skin.id;
          const accentColor = SKIN_COLORS[skin.id] || '#888';
          const canDelete = skin.id !== 'default';

          return (
            <button
              key={skin.id}
              className={`${styles.card} ${isActive ? styles.active : ''}`}
              onClick={() => handleApply(skin.id)}
              disabled={isSwitching || loading || isDeleting}
              style={{ '--skin-accent': accentColor } as React.CSSProperties}
            >
              <div className={styles.preview}>
                <div className={styles.previewBar} />
                <div className={styles.previewDot} />
              </div>
              <div className={styles.info}>
                <span className={styles.name}>
                  {isSwitching ? '切换中...' : isDeleting ? '删除中...' : skin.name}
                </span>
                <span className={styles.desc}>{skin.description}</span>
              </div>
              {isActive && <span className={styles.badge}>✓</span>}
              {skin.hasImages && (
                <span className={styles.imgBadge}>
                  <Icon name="image" size={12} />
                </span>
              )}
              {canDelete && (
                <span
                  className={styles.deleteBtn}
                  onClick={(e) => handleDelete(e, skin.id)}
                  title="删除皮肤"
                >
                  <Icon name="close" size={12} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {skinDir && (
        <div className={styles.dirHint}>
          <span className={styles.dirLabel}>
            <span style={{ marginRight: 4 }}>
              <Icon name="folder" size={13} />
            </span>
            皮肤文件夹:
          </span>
          <code className={styles.dirPath} title={skinDir}>
            {skinDir}
          </code>
          <button className={styles.openDirBtn} onClick={handleOpenDir} type="button">
            打开
          </button>
        </div>
      )}
    </div>
  );
}
