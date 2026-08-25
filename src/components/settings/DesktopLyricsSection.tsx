import { Icon } from '@/components/icon';
import {
  DESKTOP_LYRICS_FONT_MAX,
  DESKTOP_LYRICS_FONT_MIN,
  DESKTOP_LYRICS_OPACITY_MAX,
  DESKTOP_LYRICS_OPACITY_MIN,
  type DesktopLyricsSettings,
} from '@/utils/ipc';
import styles from '../SettingsPanel.module.css';
import { FONT_COLOR_PRESETS } from './constants';

interface Props {
  desktopSettings: DesktopLyricsSettings;
  setDesktopSettings: (updater: (prev: DesktopLyricsSettings) => DesktopLyricsSettings) => void;
  updateDesktop: (patch: Partial<DesktopLyricsSettings>) => void;
  onFontSizeChange: (val: number) => void;
  onLockToggle: () => void;
  onOpacityChange: (val: number) => void;
  onReset: () => void;
  onFontColorBlur: (value: string) => void;
}

/** 设置面板「歌词」区块内：桌面歌词（字体 / 样式 / 颜色 / 位置 / 显示模式）。 */
export default function DesktopLyricsSection({
  desktopSettings,
  setDesktopSettings,
  updateDesktop,
  onFontSizeChange,
  onLockToggle,
  onOpacityChange,
  onReset,
  onFontColorBlur,
}: Props) {
  return (
    <>
      <hr className={styles.divider} />

      <div className={styles.row}>
        <label className={styles.label}>桌面歌词窗口</label>
        <span className={styles.muted}>
          字号、样式与颜色设置实时同步到桌面歌词窗口。字体系列请在「字体」区块统一管理。
        </span>
      </div>

      {/* 实时预览：反映当前所有字体设置 */}
      <div className={styles.row}>
        <label className={styles.label}>预览</label>
        <div
          style={{
            padding: '10px 14px',
            background: 'rgba(0,0,0,0.3)',
            borderRadius: 10,
            border: '1px solid rgba(255,255,255,0.08)',
            flex: 1,
            overflow: 'hidden',
          }}
        >
          <span
            style={{
              fontSize: Math.min(desktopSettings.font_size, 22),
              fontFamily: desktopSettings.font_family,
              fontWeight: desktopSettings.bold ? 700 : 400,
              fontStyle: desktopSettings.italic ? 'italic' : 'normal',
              color: desktopSettings.font_color,
              textShadow: `0 0 8px ${desktopSettings.font_color}66`,
              whiteSpace: 'nowrap',
            }}
          >
            示例歌词文本 Sample Lyrics
          </span>
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>字号</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={DESKTOP_LYRICS_FONT_MIN}
            max={DESKTOP_LYRICS_FONT_MAX}
            step={2}
            value={desktopSettings.font_size}
            onChange={(e) => onFontSizeChange(parseInt(e.target.value))}
            className={styles.slider}
          />
          <span className={styles.value}>{desktopSettings.font_size}px</span>
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>样式</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`${styles.skinCard} ${!desktopSettings.bold && !desktopSettings.italic ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ bold: false, italic: false })}
            style={{ padding: '6px 12px', fontSize: 12 }}
          >
            常规
          </button>
          <button
            className={`${styles.skinCard} ${desktopSettings.bold && !desktopSettings.italic ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ bold: true, italic: false })}
            style={{ padding: '6px 12px', fontSize: 12, fontWeight: 700 }}
          >
            粗体
          </button>
          <button
            className={`${styles.skinCard} ${!desktopSettings.bold && desktopSettings.italic ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ bold: false, italic: true })}
            style={{ padding: '6px 12px', fontSize: 12, fontStyle: 'italic' }}
          >
            斜体
          </button>
          <button
            className={`${styles.skinCard} ${desktopSettings.bold && desktopSettings.italic ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ bold: true, italic: true })}
            style={{
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 700,
              fontStyle: 'italic',
            }}
          >
            粗斜体
          </button>
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>颜色</label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="color"
            value={desktopSettings.font_color}
            onChange={(e) => updateDesktop({ font_color: e.target.value })}
            title="自定义颜色"
            style={{
              width: 32,
              height: 32,
              padding: 0,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
            }}
          />
          <input
            type="text"
            className={styles.addServerInput}
            style={{ flex: '0 0 auto', width: 90, fontFamily: 'monospace' }}
            value={desktopSettings.font_color}
            onChange={(e) => {
              const v = e.target.value;
              // 允许输入中临时不完整，失焦/Enter 时校验
              setDesktopSettings((prev) => ({ ...prev, font_color: v }));
            }}
            onBlur={(e) => onFontColorBlur(e.target.value)}
            maxLength={7}
          />
          <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {FONT_COLOR_PRESETS.map((c) => (
              <button
                key={c}
                onClick={() => updateDesktop({ font_color: c })}
                title={c}
                style={{
                  width: 20,
                  height: 20,
                  padding: 0,
                  borderRadius: '50%',
                  border:
                    desktopSettings.font_color.toLowerCase() === c.toLowerCase()
                      ? '2px solid #fff'
                      : '2px solid transparent',
                  background: c,
                  cursor: 'pointer',
                  boxShadow:
                    desktopSettings.font_color.toLowerCase() === c.toLowerCase()
                      ? '0 0 0 1px rgba(255,255,255,0.5)'
                      : 'none',
                  transition: 'border-color 0.15s',
                }}
              />
            ))}
          </span>
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>窗口位置</label>
        <button
          className={`${styles.skinCard} ${desktopSettings.locked ? styles.activeSkin : ''}`}
          onClick={onLockToggle}
          style={{ padding: '6px 12px', fontSize: 12 }}
          title={desktopSettings.locked ? '已锁定，窗口位置不可拖动' : '未锁定，可拖动窗口'}
        >
          <span style={{ marginRight: 5 }} aria-hidden="true">
            <Icon name="lock" size={12} />
          </span>
          {desktopSettings.locked ? '已锁定位置' : '可自由拖动'}
        </button>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>窗口不透明度</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={DESKTOP_LYRICS_OPACITY_MIN}
            max={DESKTOP_LYRICS_OPACITY_MAX}
            step={0.05}
            value={desktopSettings.opacity}
            onChange={(e) => onOpacityChange(parseFloat(e.target.value))}
            className={styles.slider}
          />
          <span className={styles.value}>{Math.round(desktopSettings.opacity * 100)}%</span>
        </div>
      </div>

      <hr className={styles.divider} />

      <div className={styles.row}>
        <label className={styles.label}>卡拉OK逐字</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`${styles.skinCard} ${desktopSettings.karaoke ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ karaoke: true })}
            style={{ padding: '6px 12px', fontSize: 12 }}
          >
            开启
          </button>
          <button
            className={`${styles.skinCard} ${!desktopSettings.karaoke ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ karaoke: false })}
            style={{ padding: '6px 12px', fontSize: 12 }}
          >
            关闭
          </button>
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>显示行数</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`${styles.skinCard} ${desktopSettings.line_count === 1 ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ line_count: 1 })}
            style={{ padding: '6px 12px', fontSize: 12 }}
          >
            单行
          </button>
          <button
            className={`${styles.skinCard} ${desktopSettings.line_count === 2 ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ line_count: 2 })}
            style={{ padding: '6px 12px', fontSize: 12 }}
          >
            双行
          </button>
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>显示方向</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`${styles.skinCard} ${desktopSettings.direction === 'horizontal' ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ direction: 'horizontal' })}
            style={{ padding: '6px 12px', fontSize: 12 }}
          >
            横向
          </button>
          <button
            className={`${styles.skinCard} ${desktopSettings.direction === 'vertical' ? styles.activeSkin : ''}`}
            onClick={() => updateDesktop({ direction: 'vertical' })}
            style={{ padding: '6px 12px', fontSize: 12 }}
          >
            竖向
          </button>
        </div>
      </div>

      <div className={styles.row}>
        <button
          className={styles.addServerBtn}
          onClick={onReset}
          title="恢复字号/字体/样式/颜色/锁定/卡拉OK/显示模式为默认"
        >
          <Icon name="refresh" size={13} /> 恢复默认
        </button>
      </div>
    </>
  );
}
