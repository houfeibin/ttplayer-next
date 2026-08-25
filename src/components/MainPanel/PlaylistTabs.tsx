import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { usePlaylistStore } from '@/stores/playlist';
import { logWarn } from '@/utils/logger';
import { computeMenuPosition } from '@/utils/menuPosition';
import CreatePlaylistDialog from './CreatePlaylistDialog';
import styles from './PlaylistTabs.module.css';

export default function PlaylistTabs() {
  const { metas, activeIndex, switchPlaylist, deletePlaylist, renamePlaylist } = usePlaylistStore(
    useShallow((s) => ({
      metas: s.metas,
      activeIndex: s.activeIndex,
      switchPlaylist: s.switchPlaylist,
      deletePlaylist: s.deletePlaylist,
      renamePlaylist: s.renamePlaylist,
    })),
  );

  const [dialogState, setDialogState] = useState<
    | { open: false }
    | { open: true; mode: 'create' }
    | { open: true; mode: 'rename'; index: number; initialName: string }
  >({ open: false });

  // Per-tab "⋯" menu
  const [menuIndex, setMenuIndex] = useState<number | null>(null);
  const menuBtnRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  // Close the per-tab menu on Esc. Outside clicks are handled by the
  // transparent overlay rendered alongside the portaled menu.
  useEffect(() => {
    if (menuIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuIndex(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuIndex]);

  const handleSwitch = useCallback(
    async (index: number) => {
      if (index === activeIndex) return;
      try {
        await switchPlaylist(index);
      } catch (e) {
        logWarn('switchPlaylist', e);
      }
    },
    [activeIndex, switchPlaylist],
  );

  const handleCreate = useCallback(() => {
    setDialogState({ open: true, mode: 'create' });
  }, []);

  const handleRename = useCallback((index: number, initialName: string) => {
    setDialogState({ open: true, mode: 'rename', index, initialName });
    setMenuIndex(null);
  }, []);

  const handleDelete = useCallback(
    async (index: number) => {
      setMenuIndex(null);
      try {
        await deletePlaylist(index);
      } catch (e) {
        logWarn('deletePlaylist', e);
      }
    },
    [deletePlaylist],
  );

  const handleDialogSubmit = useCallback(
    async (name: string) => {
      try {
        if (dialogState.open && dialogState.mode === 'create') {
          await usePlaylistStore.getState().createPlaylist(name);
        } else if (dialogState.open && dialogState.mode === 'rename') {
          await renamePlaylist(dialogState.index, name);
        }
      } catch (e) {
        logWarn('playlist dialog submit', e);
      }
      setDialogState({ open: false });
    },
    [dialogState, renamePlaylist],
  );

  const handleMenuToggle = useCallback(
    (index: number) => {
      // 使用 ⋯ 按钮（key = index + 10000）的 rect 作为锚点，而非整个 tab 按钮。
      const btn = menuBtnRefs.current.get(index + 10000);
      if (!btn) return;
      if (menuIndex === index) {
        setMenuIndex(null);
        return;
      }
      const rect = btn.getBoundingClientRect();
      // 菜单 minWidth=120, 2 项 × 30px + 8px padding ≈ 68px 高。
      // 使用 computeMenuPosition 处理垂直翻转与水平裁剪，避免被视口边缘遮挡。
      setMenuPos(computeMenuPosition(rect, 130, 76));
      setMenuIndex(index);
    },
    [menuIndex],
  );

  // 菜单打开时监听窗口尺寸变化 / 滚动，重新计算位置以避免遮挡。
  // 重要：菜单虽用 position: fixed，但由于 .section 容器有 backdrop-filter，
  // fixed 会被降级为相对 .section 定位。通过 createPortal 提升到 document.body
  // 后，fixed 才真正相对于视口，此处监听才有意义。
  useEffect(() => {
    if (menuIndex === null) return;
    const btn = menuBtnRefs.current.get(menuIndex + 10000);
    if (!btn) return;
    const recompute = () => {
      const b = menuBtnRefs.current.get(menuIndex + 10000);
      if (!b) return;
      const rect = b.getBoundingClientRect();
      setMenuPos(computeMenuPosition(rect, 130, 76));
    };
    window.addEventListener('resize', recompute);
    window.addEventListener('scroll', recompute, true);
    return () => {
      window.removeEventListener('resize', recompute);
      window.removeEventListener('scroll', recompute, true);
    };
  }, [menuIndex]);

  // Keyboard nav: ←/→ to move between tabs when focus is inside the tablist.
  const handleTabKeyDown = useCallback(
    (e: React.KeyboardEvent, index: number) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const next = (index + 1) % metas.length;
        const nextBtn = menuBtnRefs.current.get(next);
        nextBtn?.focus();
        handleSwitch(next);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prev = (index - 1 + metas.length) % metas.length;
        const prevBtn = menuBtnRefs.current.get(prev);
        prevBtn?.focus();
        handleSwitch(prev);
      }
    },
    [metas.length, handleSwitch],
  );

  return (
    <div className={styles.tabs} role="tablist" aria-label="播放列表">
      {metas.map((m) => {
        const isActive = m.index === activeIndex;
        const isMenuOpen = menuIndex === m.index;
        return (
          <div key={m.index} className={`${styles.tab} ${isActive ? styles.tabActive : ''}`}>
            <button
              ref={(el) => {
                if (el) menuBtnRefs.current.set(m.index, el);
              }}
              className={styles.tabBtn}
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              onClick={() => handleSwitch(m.index)}
              onKeyDown={(e) => handleTabKeyDown(e, m.index)}
              title={`${m.name} (${m.item_count} 首)`}
              type="button"
            >
              <span className={styles.tabName}>{m.name}</span>
              <span className={styles.tabCount}>{m.item_count}</span>
            </button>
            <button
              ref={(el) => {
                if (el) menuBtnRefs.current.set(m.index + 10000, el);
              }}
              className={styles.tabMenuBtn}
              onClick={() => handleMenuToggle(m.index)}
              title="更多操作"
              aria-label={`${m.name} 更多操作`}
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              type="button"
            >
              ⋯
            </button>
            {isMenuOpen &&
              menuPos &&
              createPortal(
                <>
                  {/* 透明遮罩：捕获外部点击以关闭菜单 */}
                  <div
                    style={{ position: 'fixed', inset: 0, zIndex: 9998 }}
                    onClick={() => setMenuIndex(null)}
                  />
                  {/* 菜单本体：通过 createPortal 提升到 document.body，
                    避免 .section 容器的 backdrop-filter + overflow:hidden 导致
                    position:fixed 被降级为相对 .section 定位而被裁切。 */}
                  <div
                    className={styles.tabMenu}
                    role="menu"
                    style={{ top: menuPos.top, left: menuPos.left }}
                  >
                    <button
                      className={styles.menuItem}
                      onClick={() => handleRename(m.index, m.name)}
                      role="menuitem"
                      type="button"
                    >
                      重命名
                    </button>
                    <button
                      className={styles.menuItem}
                      onClick={() => handleDelete(m.index)}
                      disabled={metas.length <= 1}
                      role="menuitem"
                      type="button"
                    >
                      删除
                    </button>
                  </div>
                </>,
                document.body,
              )}
          </div>
        );
      })}
      <button
        className={styles.addTab}
        onClick={handleCreate}
        title="新建播放列表"
        aria-label="新建播放列表"
        type="button"
      >
        +
      </button>

      {dialogState.open && (
        <CreatePlaylistDialog
          mode={dialogState.mode}
          initialName={dialogState.mode === 'rename' ? dialogState.initialName : ''}
          onClose={() => setDialogState({ open: false })}
          onSubmit={handleDialogSubmit}
        />
      )}
    </div>
  );
}
