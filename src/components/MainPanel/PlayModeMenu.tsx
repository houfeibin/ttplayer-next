import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconKey } from '@/components/icon';
import type { PlayMode } from '@/stores/playlist';
import { computeMenuPosition } from '@/utils/menuPosition';
import { menuItemActiveStyle, menuItemHoverStyle, menuItemStyle } from '@/utils/menuStyles';
import styles from './PlaylistPanel.module.css';

const PLAY_MODES: { value: PlayMode; label: string; icon: IconKey }[] = [
  { value: 'sequential', label: '顺序播放', icon: 'playModeOrder' },
  { value: 'loop', label: '列表循环', icon: 'playModeLoop' },
  { value: 'loop_one', label: '单曲循环', icon: 'playModeLoopOne' },
  { value: 'random', label: '随机播放', icon: 'playModeShuffle' },
  { value: 'single', label: '播完停止', icon: 'playModeSingle' },
];

const MENU_MIN_WIDTH = 160;
const MENU_ITEM_HEIGHT = 36;
const MENU_PADDING = 8;

interface Props {
  playMode: PlayMode;
  onSelect: (mode: PlayMode) => void;
  className?: string;
  activeClassName?: string;
}

/** 播放列表播放模式下拉菜单（按钮 + Portal 菜单，含位置自适应计算）。 */
export default function PlayModeMenu({ playMode, onSelect, className, activeClassName }: Props) {
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeBtnRef = useRef<HTMLButtonElement>(null);
  const [modeMenuPos, setModeMenuPos] = useState<{ top: number; left: number } | null>(null);

  // 当前播放模式的展示信息
  const currentMode = PLAY_MODES.find((m) => m.value === playMode) ?? PLAY_MODES[0];

  // 当菜单打开时，计算按钮在视口中的位置，供 fixed 定位的菜单使用。
  // 使用共享的 computeMenuPosition 工具：自动处理垂直翻转（空间不足时向上）
  // 与水平裁剪（右侧空间不足时左移），确保菜单在任何屏幕尺寸下都完整可见。
  useEffect(() => {
    if (!modeMenuOpen || !modeBtnRef.current) {
      setModeMenuPos(null);
      return;
    }
    const rect = modeBtnRef.current.getBoundingClientRect();
    const menuHeight = PLAY_MODES.length * MENU_ITEM_HEIGHT + MENU_PADDING;
    setModeMenuPos(computeMenuPosition(rect, MENU_MIN_WIDTH, menuHeight));
  }, [modeMenuOpen]);

  // 菜单打开时监听窗口尺寸变化，重新计算位置以避免遮挡。
  useEffect(() => {
    if (!modeMenuOpen || !modeBtnRef.current) return;
    const recompute = () => {
      if (!modeBtnRef.current) return;
      const rect = modeBtnRef.current.getBoundingClientRect();
      const menuHeight = PLAY_MODES.length * MENU_ITEM_HEIGHT + MENU_PADDING;
      setModeMenuPos(computeMenuPosition(rect, MENU_MIN_WIDTH, menuHeight));
    };
    window.addEventListener('resize', recompute);
    window.addEventListener('scroll', recompute, true);
    return () => {
      window.removeEventListener('resize', recompute);
      window.removeEventListener('scroll', recompute, true);
    };
  }, [modeMenuOpen]);

  const handleSelect = useCallback(
    (mode: PlayMode) => {
      setModeMenuOpen(false);
      onSelect(mode);
    },
    [onSelect],
  );

  return (
    <>
      <button
        ref={modeBtnRef}
        className={
          className
            ? `${className}${modeMenuOpen ? ' ' + activeClassName : ''}`
            : `${styles.modeSelect} ${modeMenuOpen ? styles.modeSelectActive : ''}`
        }
        onClick={() => setModeMenuOpen((v) => !v)}
        title="播放模式"
        aria-haspopup="menu"
        aria-expanded={modeMenuOpen}
        type="button"
      >
        <Icon name={currentMode.icon} size={13} /> {currentMode.label} ▾
      </button>
      {modeMenuOpen &&
        modeMenuPos &&
        createPortal(
          <>
            <div
              style={{ position: 'fixed', inset: 0, zIndex: 9998 }}
              onClick={() => setModeMenuOpen(false)}
            />
            <div
              role="menu"
              style={{
                position: 'fixed',
                top: modeMenuPos.top,
                left: modeMenuPos.left,
                minWidth: 140,
                background: 'var(--bg-tertiary, rgba(30, 30, 46, 0.96))',
                backdropFilter: 'blur(8px)',
                border: '1px solid var(--border-color, rgba(255,255,255,0.1))',
                borderRadius: 10,
                padding: 4,
                boxShadow: '0 8px 30px rgba(0,0,0,0.4)',
                zIndex: 9999,
              }}
            >
              {PLAY_MODES.map((m) => {
                const isActive = m.value === playMode;
                const baseStyle = isActive
                  ? { ...menuItemStyle, ...menuItemActiveStyle }
                  : menuItemStyle;
                return (
                  <button
                    key={m.value}
                    style={baseStyle}
                    onMouseEnter={(e) => {
                      if (!isActive) Object.assign(e.currentTarget.style, menuItemHoverStyle);
                    }}
                    onMouseLeave={(e) => {
                      Object.assign(e.currentTarget.style, baseStyle);
                    }}
                    onClick={() => handleSelect(m.value)}
                    title={m.label}
                    type="button"
                  >
                    <span style={{ marginRight: 8 }}>
                      <Icon name={m.icon} size={14} />
                    </span>
                    {m.label}
                  </button>
                );
              })}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
