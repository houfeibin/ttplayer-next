import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useRef } from 'react';
import { usePlayerStore } from '@/stores/player';
import { usePlaylistStore } from '@/stores/playlist';
import { playNext, playPrev, removeTrack, setVolume, stop, togglePlayPause } from '@/utils/ipc';
import { logWarn } from '@/utils/logger';

/**
 * Handles tray actions, global hotkeys, and in-app keyboard shortcuts:
 * play_pause, next, prev, stop, volume_up, volume_down.
 * In-app: Space (play/pause), ArrowRight/ArrowLeft (next/prev),
 * Delete/Backspace (remove current track).
 */
export function useHotkeys() {
  const state = usePlayerStore((s) => s.state);
  const volume = usePlayerStore((s) => s.volume);
  const storeSetVolume = usePlayerStore((s) => s.setVolume);

  // Track playlist currentIndex via ref so handleRemoveCurrent can be a
  // stable (empty-dep) callback — avoids re-creating the keydown listener
  // on every track change.
  const currentIndex = usePlaylistStore((s) => s.currentIndex);
  const removeItem = usePlaylistStore((s) => s.removeItem);
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const removeItemRef = useRef(removeItem);
  removeItemRef.current = removeItem;

  const handlePlayPause = useCallback(async () => {
    if (state === 'Idle' || state === 'Stopped') return;
    await togglePlayPause();
  }, [state]);

  const handleStop = useCallback(async () => {
    await stop();
  }, []);
  const handleNext = useCallback(async () => {
    await playNext();
  }, []);
  const handlePrev = useCallback(async () => {
    await playPrev();
  }, []);

  const handleRemoveCurrent = useCallback(async () => {
    const idx = currentIndexRef.current;
    if (idx < 0) return;
    removeItemRef.current(idx);
    try {
      await removeTrack(idx);
    } catch (e) {
      logWarn('removeTrack (keyboard)', e);
    }
  }, []);

  useEffect(() => {
    const handleAction = (action: string) => {
      switch (action) {
        case 'play_pause':
          handlePlayPause();
          break;
        case 'next':
          handleNext();
          break;
        case 'prev':
          handlePrev();
          break;
        case 'stop':
          handleStop();
          break;
        case 'volume_up':
          storeSetVolume(Math.min(100, volume + 5));
          setVolume(Math.min(100, volume + 5));
          break;
        case 'volume_down':
          storeSetVolume(Math.max(0, volume - 5));
          setVolume(Math.max(0, volume - 5));
          break;
      }
    };
    const u1 = listen<string>('tray-action', (e) => handleAction(e.payload));
    const u2 = listen<string>('global-hotkey', (e) => handleAction(e.payload));
    return () => {
      u1.then((fn) => fn());
      u2.then((fn) => fn());
    };
  }, [handlePlayPause, handleNext, handlePrev, handleStop, volume, storeSetVolume]);

  // In-app keyboard shortcuts (Space / ← / → / Delete).
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Don't intercept when typing in inputs or editable regions.
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable ||
        target.getAttribute('role') === 'combobox'
      ) {
        return;
      }
      // Don't intercept while a modal dialog is open (it has its own key
      // handling, e.g. Esc/Enter in CreatePlaylistDialog).
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      // Don't intercept when a dnd-kit sortable item is focused and would
      // pick up the drag via Space — let KeyboardSensor handle it.
      if (target.getAttribute('aria-roledescription') === 'sortable') return;

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          void handlePlayPause();
          break;
        case 'ArrowRight':
          e.preventDefault();
          void handleNext();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          void handlePrev();
          break;
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          void handleRemoveCurrent();
          break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handlePlayPause, handleNext, handlePrev, handleRemoveCurrent]);

  return { handlePlayPause, handleStop, handleNext, handlePrev, handleRemoveCurrent };
}
