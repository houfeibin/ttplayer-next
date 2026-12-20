/** 图标 key 的唯一来源。新增按钮 = 在此追加枚举 + 在 icons.tsx 提供内置 symbol/兜底。 */
export type IconKey =
  // 播放控制
  | 'prev'
  | 'play'
  | 'pause'
  | 'next'
  | 'volume'
  // 工具/功能
  | 'equalizer'
  | 'settings'
  | 'library'
  | 'skin'
  | 'fullscreen'
  | 'mini'
  | 'miniExpand'
  | 'minimize'
  | 'close'
  // 播放模式
  | 'playModeOrder'
  | 'playModeLoop'
  | 'playModeShuffle'
  | 'playModeLoopOne'
  | 'playModeSingle'
  // 添加文件
  | 'addFile'
  | 'addFiles'
  | 'addFolder'
  // 装饰/功能类
  | 'search'
  | 'mic'
  | 'monitor'
  | 'tag'
  | 'folder'
  | 'trash'
  | 'file'
  | 'save'
  | 'image'
  | 'refresh'
  | 'lock'
  // 补充（docs/方案C 附录 A + docs/1.md）
  | 'music'
  | 'user'
  | 'info'
  | 'warning'
  | 'unlock'
  | 'up'
  | 'down'
  | 'playlist'
  | 'themeDark'
  | 'themeLight'
  | 'themeSystem'
  // 可视化（阶段 4.4）
  | 'scope'
  | 'eyeOff';

/**
 * 图标的来源描述（支持多格式，方案 C）。
 * - sprite: 引用内置/皮肤 Sprite 的 symbol id
 * - image:  外部图片文件（皮肤 PNG/SVG）
 * - glyph:  图标字体字符（预留）
 * - emoji:  Unicode 兜底
 */
export type IconSource =
  | { kind: 'sprite'; ref: string }
  | { kind: 'image'; src: string }
  | { kind: 'glyph'; font: string; code: string }
  | { kind: 'emoji'; value: string };

/** 默认回退顺序：sprite/id → emoji。 */
const DEFAULT_FALLBACK: Record<string, string> = {
  volume: '🔊',
  equalizer: '🎛',
  settings: '⚙️',
  library: '📚',
  skin: '🎨',
  fullscreen: '⛶',
  mini: '🔲',
  miniExpand: '↔',
  minimize: '─',
  close: '✕',
  search: '🔍',
  mic: '🎤',
  monitor: '🖥️',
  tag: '🏷️',
  folder: '📂',
  trash: '🗑',
  file: '📄',
  save: '💾',
  image: '🖼️',
  refresh: '🔄',
  lock: '🔒',
  music: '🎵',
  user: '👤',
  info: 'ℹ️',
  warning: '⚠️',
  unlock: '🔓',
  up: '↑',
  down: '↓',
  playlist: '📋',
  themeDark: '🌙',
  themeLight: '☀️',
  themeSystem: '💻',
  scope: '📈',
  eyeOff: '🚫',
};

/**
 * 解析某个 IconKey 在当前皮肤下的实际来源。
 * 阶段一仅支持内置；皮肤覆盖（image/glyph/sprite 映像）在阶段三经 store 注入。
 */
export function resolveIcon(
  name: IconKey,
  skinOverrides?: Partial<Record<IconKey, IconSource>>,
): IconSource {
  if (skinOverrides?.[name]) return skinOverrides[name]!;
  // 内置 Sprite 携带该 symbol → 用 sprite
  if (BUILTIN_SPRITE_KEYS.has(name)) return { kind: 'sprite', ref: `#ic-${name}` };
  // 否则 emoji 兜底
  return { kind: 'emoji', value: DEFAULT_FALLBACK[name] ?? '❓' };
}

/** 当前已被 Sprite 提供的内置图标集合（与 ICON_SYMBOLS 的 key 对应）。 */
const BUILTIN_SPRITE_KEYS = new Set<IconKey>([
  'prev',
  'play',
  'pause',
  'next',
  'volume',
  'equalizer',
  'settings',
  'minimize',
  'close',
  'playModeOrder',
  'playModeLoop',
  'playModeShuffle',
  'playModeLoopOne',
  'playModeSingle',
  'library',
  'skin',
  'fullscreen',
  'mini',
  'miniExpand',
  'addFile',
  'addFiles',
  'addFolder',
  'search',
  'mic',
  'monitor',
  'tag',
  'folder',
  'trash',
  'file',
  'save',
  'image',
  'refresh',
  'lock',
  'music',
  'user',
  'info',
  'warning',
  'unlock',
  'up',
  'down',
  'playlist',
  'themeDark',
  'themeLight',
  'themeSystem',
]);

export interface SkinIconConfigOverlay {
  icons?: Partial<Record<IconKey, IconSource>>;
  iconColor?: string;
}

/** 空覆盖（阶段一默认无皮肤图标覆盖）。 */
export const EMPTY_SKIN_ICONS: SkinIconConfigOverlay = {};
