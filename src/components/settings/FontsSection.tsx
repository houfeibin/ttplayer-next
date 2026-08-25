import { open } from '@tauri-apps/plugin-dialog';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/icon';
import { useFontsStore } from '@/stores/fonts';
import { useLyricsStore } from '@/stores/lyrics';
import { applyLyricsPreset } from '@/utils/fonts';
import { logWarn } from '@/utils/logger';
import styles from '../SettingsPanel.module.css';
import { FONT_FAMILY_OPTIONS } from './constants';

interface SystemFont {
  label: string;
  value: string;
}

/**
 * 「字体」综合区块：统一管理所有字体设置。
 * - 来源目录管理 + 扫描（自定义文件字体来源）
 * - 全局界面字体：注入 `--font-body` 整体换肤界面正文
 * - 歌词字体：统一入口（系统/精选字体 + 自定义文件字体二合一），
 *   应用到主面板/全屏（lyrics store）与桌面歌词窗口
 */
export default function FontsSection() {
  const { avail, settings, scanning, scan, loadSettings, setGlobal, setLyrics } = useFontsStore();
  const lyricsFontFamily = useLyricsStore((s) => s.fontFamily);
  const [busy, setBusy] = useState(false);

  const globalSel = settings?.global_font ?? null;
  const lyricsSel = settings?.lyrics_font ?? null;

  // 系统已安装字体（queryLocalFonts 枚举，失败回退到精选列表）
  const [systemFonts, setSystemFonts] = useState<SystemFont[]>([]);
  const [fontsLoading, setFontsLoading] = useState(false);
  const [fontsLoadError, setFontsLoadError] = useState('');

  const refresh = async () => {
    await loadSettings();
    await scan();
  };

  /** 枚举系统已安装字体；失败回退到精选列表。 */
  const loadSystemFonts = async () => {
    setFontsLoading(true);
    setFontsLoadError('');
    try {
      const w = window as unknown as { queryLocalFonts?: () => Promise<Array<{ family: string }>> };
      if (typeof w.queryLocalFonts !== 'function') {
        setFontsLoadError('当前环境不支持系统字体枚举，已显示精选字体列表');
        return;
      }
      const fonts = await w.queryLocalFonts();
      const familyMap = new Map<string, string>();
      for (const f of fonts) {
        if (f.family && !familyMap.has(f.family)) {
          familyMap.set(f.family, `"${f.family}", sans-serif`);
        }
      }
      const opts = Array.from(familyMap.entries())
        .map(([family, value]) => ({ label: family, value }))
        .sort((a, b) => a.label.localeCompare(b.label, 'zh-Hans'));
      if (opts.length > 0) setSystemFonts(opts);
      else setFontsLoadError('未检测到系统字体，已显示精选字体列表');
    } catch (e: any) {
      logWarn('queryLocalFonts', e);
      setFontsLoadError('系统字体加载失败，已显示精选字体列表');
    } finally {
      setFontsLoading(false);
    }
  };

  // 首次挂载时加载系统字体（失败自动回退，不阻塞 UI）
  useEffect(() => {
    void loadSystemFonts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddDir = async () => {
    try {
      const dir = await open({ directory: true, multiple: false });
      if (!dir) return;
      setBusy(true);
      const { fontsAddSourceDir } = await import('@/utils/ipc');
      await fontsAddSourceDir(dir as string);
      await refresh();
    } catch (e) {
      logWarn('添加字体目录', e);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveDir = async (dir: string) => {
    const { fontsRemoveSourceDir } = await import('@/utils/ipc');
    await fontsRemoveSourceDir(dir);
    await refresh();
  };

  const handleReset = async () => {
    const { fontsReset } = await import('@/utils/ipc');
    setBusy(true);
    try {
      await fontsReset();
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  /** 选择全局界面字体：family 为 file: 前缀则走文件字体，否则系统/精选。 */
  const handleGlobalChange = async (raw: string) => {
    const family = raw.startsWith('file:') ? raw.slice(5) : null;
    await setGlobal(family);
    await refresh();
  };

  /**
   * 统一歌词字体入口：
   * - `file:<family>`：选择自定义文件字体 → 后端拷贝 + 应用
   * - 其他值（CSS 字符串）：选择系统/精选字体 → 直接写入 store + 桌面，
   *   并清除后端持久化的文件字体，避免重启后旧文件字体覆盖新选项
   */
  const handleLyricsChange = async (raw: string): Promise<void> => {
    if (raw.startsWith('file:')) {
      const family = raw.slice(5);
      await setLyrics(family);
    } else {
      // 清除后端文件字字体（lyrics_font → null），使统一入口以系统字体为准
      await setLyrics(null);
      // 直接将系统/精选字体系列写入 lyrics store 与桌面窗口
      await applyLyricsPreset(raw);
    }
    await refresh();
  };

  // 下拉回显判断：优先已选文件字体，否则按当前 store 值匹配系统/精选
  const globalCurrent = globalSel ? `file:${globalSel.family}` : '__none__';
  const lyricsCurrent = lyricsSel
    ? `file:${lyricsSel.family}`
    : lyricsFontFamily || FONT_FAMILY_OPTIONS[0].value;

  return (
    <>
      <hr className={styles.divider} />

      <div className={styles.row}>
        <label className={styles.label}>字体</label>
        <span className={styles.muted}>
          从指定文件夹 +
          系统字体目录读取字体文件，可设置全局界面字体与歌词字体。字体文件会被复制进应用数据目录持久化。
        </span>
      </div>

      {/* 扫描目录管理 */}
      <div className={styles.row}>
        <label className={styles.label}>来源目录</label>
        <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          {(settings?.source_dirs ?? []).map((dir) => (
            <span
              key={dir}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 8px',
                background: 'rgba(255,255,255,0.06)',
                borderRadius: 6,
                fontSize: 11,
                maxWidth: 220,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{dir}</span>
              <button
                onClick={() => handleRemoveDir(dir)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#f87171',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
                title="移除"
              >
                <Icon name="close" size={12} />
              </button>
            </span>
          ))}
          <button
            className={styles.skinCard}
            onClick={handleAddDir}
            disabled={busy}
            style={{ padding: '4px 10px', fontSize: 12 }}
          >
            + 添加文件夹
          </button>
          <button
            className={styles.skinCard}
            onClick={() => void refresh()}
            disabled={busy}
            style={{ padding: '4px 10px', fontSize: 12 }}
          >
            {scanning ? '扫描中…' : '重新扫描'}
          </button>
        </div>
      </div>

      {avail.length === 0 && !scanning && (
        <div className={styles.row}>
          <span className={styles.muted}>
            未扫描到字体文件，可添加字体文件夹后扫描，或直接使用下方系统/精选字体。
          </span>
        </div>
      )}

      {/* 全局界面字体 */}
      <div className={styles.row}>
        <label className={styles.label}>全局界面字体</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            className={styles.addServerInput}
            style={{ flex: '0 0 auto', minWidth: 200 }}
            value={globalCurrent}
            onChange={(e) => void handleGlobalChange(e.target.value)}
          >
            <option value="__none__">系统默认</option>
            {avail.map((f) => (
              <option key={f.family} value={`file:${f.family}`}>
                {f.family}（{f.ext}）
              </option>
            ))}
          </select>
          {globalSel && (
            <button
              className={styles.skinCard}
              onClick={() => void handleGlobalChange('__none__')}
              style={{ padding: '4px 10px', fontSize: 12 }}
            >
              恢复默认
            </button>
          )}
        </div>
      </div>

      {/* 统一歌词字体入口 */}
      <div className={styles.row}>
        <label className={styles.label}>歌词字体</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            className={styles.addServerInput}
            style={{ flex: '0 0 auto', minWidth: 220 }}
            value={lyricsCurrent}
            onChange={(e) => void handleLyricsChange(e.target.value)}
          >
            {systemFonts.length > 0 && (
              <optgroup label="系统字体">
                {systemFonts.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="精选字体">
              {FONT_FAMILY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            {avail.length > 0 && (
              <optgroup label="自定义文件字体">
                {avail.map((f) => (
                  <option key={f.family} value={`file:${f.family}`}>
                    {f.family}（{f.ext}）
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            className={styles.addServerBtn}
            onClick={() => void loadSystemFonts()}
            disabled={fontsLoading}
            title="重新扫描系统已安装字体"
            style={{ padding: '8px 12px', fontSize: 12 }}
          >
            {fontsLoading ? (
              '加载中...'
            ) : (
              <>
                <span style={{ marginRight: 5 }} aria-hidden="true">
                  <Icon name="refresh" size={12} />
                </span>
                刷新
              </>
            )}
          </button>
          {lyricsSel && (
            <button
              className={styles.skinCard}
              onClick={() => void handleLyricsChange(FONT_FAMILY_OPTIONS[0].value)}
              style={{ padding: '4px 10px', fontSize: 12 }}
            >
              恢复默认
            </button>
          )}
        </div>
      </div>
      {fontsLoadError && (
        <div className={styles.row}>
          <span className={styles.muted} style={{ color: 'var(--color-warning)' }}>
            {fontsLoadError}
          </span>
        </div>
      )}

      {(globalSel || lyricsSel) && (
        <div className={styles.row}>
          <button
            className={styles.skinCard}
            onClick={handleReset}
            disabled={busy}
            style={{ padding: '6px 12px', fontSize: 12 }}
          >
            重置全部自定义字体
          </button>
        </div>
      )}
    </>
  );
}
