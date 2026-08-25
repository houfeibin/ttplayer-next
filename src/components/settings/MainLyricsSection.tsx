import type { LyricsTextAlign } from '@/stores/lyrics';
import styles from '../SettingsPanel.module.css';
import { LYRICS_TEXT_ALIGN_OPTIONS } from './constants';

interface Props {
  mainLyricsTextAlign: LyricsTextAlign;
  mainLyricsFontSize: number;
  mainLyricsLineHeight: number;
  setMainLyricsTextAlign: (v: LyricsTextAlign) => void;
  setMainLyricsFontSize: (v: number) => void;
  setMainLyricsLineHeight: (v: number) => void;
}

/** 设置面板「歌词」区块内：主界面歌词样式（字号 / 行高 / 对齐）。字体已由「字体」区块统一管理。 */
export default function MainLyricsSection({
  mainLyricsTextAlign,
  mainLyricsFontSize,
  mainLyricsLineHeight,
  setMainLyricsTextAlign,
  setMainLyricsFontSize,
  setMainLyricsLineHeight,
}: Props) {
  return (
    <>
      <hr className={styles.divider} />

      {/* ─── 主界面歌词样式 ─── */}
      <div className={styles.row}>
        <label className={styles.label}>主界面歌词样式</label>
        <span className={styles.muted}>
          字号、行高与对齐方式实时生效，同时应用于歌词列表整体布局与单行显示。字体请在「字体」区块统一设置。
        </span>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>字号</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={10}
            max={32}
            step={1}
            value={mainLyricsFontSize}
            onChange={(e) => setMainLyricsFontSize(parseInt(e.target.value))}
            className={styles.slider}
          />
          <span className={styles.value}>{mainLyricsFontSize}px</span>
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>行高</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={1.2}
            max={3.0}
            step={0.1}
            value={mainLyricsLineHeight}
            onChange={(e) => setMainLyricsLineHeight(parseFloat(e.target.value))}
            className={styles.slider}
          />
          <span className={styles.value}>{mainLyricsLineHeight.toFixed(1)}</span>
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label}>文字对齐</label>
        <div style={{ display: 'flex', gap: 6 }}>
          {LYRICS_TEXT_ALIGN_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              className={`${styles.skinCard} ${mainLyricsTextAlign === opt.value ? styles.activeSkin : ''}`}
              onClick={() => setMainLyricsTextAlign(opt.value)}
              style={{ padding: '6px 12px', fontSize: 12 }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}