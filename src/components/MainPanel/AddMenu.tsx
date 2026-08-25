import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icon';
import { computeMenuPosition } from '@/utils/menuPosition';
import { menuItemHoverStyle, menuItemStyle } from '@/utils/menuStyles';
import styles from './MainPanel.module.css';

interface Props {
  open: boolean;
  onToggle: () => void;
  onOpenFile: () => void;
  onOpenFiles: () => void;
  onOpenFolder: () => void;
}

const MENU_WIDTH = 200; // minWidth: 180 + 余量
const MENU_ITEM_HEIGHT = 33; // padding 8px×2 + fontSize 13 + 行高
const MENU_ITEMS = 3;
const MENU_PADDING = 8;

/**
 * 「添加」按钮 + 下拉菜单（Portal 到 body 的 fixed 定位菜单）。
 * 位置计算使用共享的 computeMenuPosition：自动处理垂直翻转与水平裁剪，
 * 确保菜单在任何屏幕尺寸下都完整可见。
 */
export default function AddMenu({ open, onToggle, onOpenFile, onOpenFiles, onOpenFolder }: Props) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // 当菜单打开时，计算按钮在视口中的位置，供 fixed 定位的菜单使用。
  useEffect(() => {
    if (!open || !btnRef.current) {
      setPos(null);
      return;
    }
    const rect = btnRef.current.getBoundingClientRect();
    const menuHeight = MENU_ITEMS * MENU_ITEM_HEIGHT + MENU_PADDING;
    setPos(computeMenuPosition(rect, MENU_WIDTH, menuHeight));
  }, [open]);

  // 菜单打开时监听窗口尺寸变化，重新计算位置以避免遮挡。
  useEffect(() => {
    if (!open || !btnRef.current) return;
    const recompute = () => {
      if (!btnRef.current) return;
      const rect = btnRef.current.getBoundingClientRect();
      const menuHeight = MENU_ITEMS * MENU_ITEM_HEIGHT + MENU_PADDING;
      setPos(computeMenuPosition(rect, MENU_WIDTH, menuHeight));
    };
    window.addEventListener('resize', recompute);
    window.addEventListener('scroll', recompute, true);
    return () => {
      window.removeEventListener('resize', recompute);
      window.removeEventListener('scroll', recompute, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        className={`${styles.toolBtn} ${open ? styles.toolBtnActive : ''}`}
        onClick={onToggle}
        title="添加文件 / 文件夹"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        ＋ 添加 ▾
      </button>
      {open &&
        pos &&
        createPortal(
          <>
            <div style={{ position: 'fixed', inset: 0, zIndex: 9998 }} onClick={onToggle} />
            <div
              role="menu"
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                minWidth: 180,
                // 跟随皮肤/主题：使用 --bg-tertiary 作为菜单底色
                background: 'var(--bg-tertiary, rgba(30, 30, 46, 0.96))',
                backdropFilter: 'blur(8px)',
                border: '1px solid var(--border-color, rgba(255,255,255,0.1))',
                borderRadius: 10,
                padding: 4,
                boxShadow: '0 8px 30px rgba(0,0,0,0.4)',
                zIndex: 9999,
              }}
            >
              <button
                style={menuItemStyle}
                onMouseEnter={(e) => Object.assign(e.currentTarget.style, menuItemHoverStyle)}
                onMouseLeave={(e) => Object.assign(e.currentTarget.style, menuItemStyle)}
                onClick={() => {
                  onToggle();
                  onOpenFile();
                }}
                title="选择单个音频文件"
              >
                <span style={{ marginRight: 8 }}>
                  <Icon name="addFile" size={14} />
                </span>
                添加文件
              </button>
              <button
                style={menuItemStyle}
                onMouseEnter={(e) => Object.assign(e.currentTarget.style, menuItemHoverStyle)}
                onMouseLeave={(e) => Object.assign(e.currentTarget.style, menuItemStyle)}
                onClick={() => {
                  onToggle();
                  onOpenFiles();
                }}
                title="选择多个音频文件"
              >
                <span style={{ marginRight: 8 }}>
                  <Icon name="addFiles" size={14} />
                </span>
                添加多个文件
              </button>
              <button
                style={menuItemStyle}
                onMouseEnter={(e) => Object.assign(e.currentTarget.style, menuItemHoverStyle)}
                onMouseLeave={(e) => Object.assign(e.currentTarget.style, menuItemStyle)}
                onClick={() => {
                  onToggle();
                  onOpenFolder();
                }}
                title="选择文件夹（递归扫描）"
              >
                <span style={{ marginRight: 8 }}>
                  <Icon name="addFolder" size={14} />
                </span>
                添加文件夹
              </button>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
