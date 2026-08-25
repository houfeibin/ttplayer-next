import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icon';
import styles from './MainPanel.module.css';

interface Props {
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onEnterMiniMode: () => void;
  onEnterFullscreen: () => void;
  onOpenSkinSelector: () => void;
  onMinimize: () => void;
  onClose: () => void;
}

/** 标题栏：品牌区（可拖拽 + 右键菜单）+ 窗口控制按钮（固定尺寸窗口，无最大化）。 */
export default function TitleBar({
  onOpenSettings,
  onOpenLibrary,
  onEnterMiniMode,
  onEnterFullscreen,
  onOpenSkinSelector,
  onMinimize,
  onClose,
}: Props) {
  // 左上角品牌区右键上下文菜单
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const openMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY });
  }, []);

  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu, closeMenu]);

  const run = useCallback(
    (action: () => void) => {
      closeMenu();
      action();
    },
    [closeMenu],
  );

  return (
    <header className={styles.titlebar}>
      <div className={styles.titlebarLeft} data-tauri-drag-region onContextMenu={openMenu}>
        <span className={styles.titlebarIcon}><Icon name="music" size={16} /></span>
        <span className={styles.titlebarBrand}>
          千千静听
          <span className={styles.titlebarBrandSmall}>· Next</span>
        </span>
      </div>
      {menu && (
        <div
          ref={menuRef}
          className={styles.titlebarMenu}
          style={{ left: menu.x, top: menu.y }}
          role="menu"
        >
          <button type="button" role="menuitem" onClick={() => run(onOpenSettings)}>
            <span style={{ marginRight: 8 }}>
              <Icon name="settings" size={14} />
            </span>
            设置
          </button>
          <button type="button" role="menuitem" onClick={() => run(onOpenLibrary)}>
            <span style={{ marginRight: 8 }}>
              <Icon name="library" size={14} />
            </span>
            媒体库
          </button>
          <button type="button" role="menuitem" onClick={() => run(onOpenSkinSelector)}>
            <span style={{ marginRight: 8 }}>
              <Icon name="skin" size={14} />
            </span>
            皮肤
          </button>
          <button type="button" role="menuitem" onClick={() => run(() => void onEnterFullscreen())}>
            <span style={{ marginRight: 8 }}>
              <Icon name="fullscreen" size={14} />
            </span>
            全屏模式
          </button>
        </div>
      )}
      <div className={styles.titlebarActions}>
        <span className={styles.titlebarDivider} />
        <button
          className={styles.titlebarBtn}
          onClick={onEnterMiniMode}
          title="迷你模式"
          type="button"
        >
          <Icon name="mini" size={16} />
        </button>
        <button className={styles.titlebarBtn} onClick={onMinimize} title="最小化" type="button">
          <Icon name="minimize" size={14} />
        </button>
        <button
          className={`${styles.titlebarBtn} ${styles.titlebarCloseBtn}`}
          onClick={onClose}
          title="关闭"
          type="button"
        >
          <Icon name="close" size={14} />
        </button>
      </div>
    </header>
  );
}
