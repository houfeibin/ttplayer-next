import type { LyricsTextAlign } from '@/stores/lyrics';

/** 系统可用字体选项（值即 CSS font-family 字符串）。 */
export const FONT_FAMILY_OPTIONS: { label: string; value: string }[] = [
  { label: '系统默认', value: 'system-ui, sans-serif' },
  { label: '微软雅黑', value: '"Microsoft YaHei", sans-serif' },
  { label: '黑体', value: '"SimHei", sans-serif' },
  { label: '宋体', value: '"SimSun", serif' },
  { label: '楷体', value: '"KaiTi", serif' },
  { label: '仿宋', value: '"FangSong", serif' },
  { label: 'Arial', value: 'Arial, sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Courier New', value: '"Courier New", monospace' },
];

/** 字体颜色预设方案。 */
export const FONT_COLOR_PRESETS = [
  '#a78bfa',
  '#60a5fa',
  '#f87171',
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#ffffff',
  '#22d3ee',
];

/** 主界面歌词文字对齐方式选项。 */
export const LYRICS_TEXT_ALIGN_OPTIONS: { label: string; value: LyricsTextAlign }[] = [
  { label: '左对齐', value: 'left' },
  { label: '居中', value: 'center' },
  { label: '右对齐', value: 'right' },
];
