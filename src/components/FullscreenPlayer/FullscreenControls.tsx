import { useState, useCallback } from 'react';
import { usePlayerStore } from '@/stores/player';
import { useSkinStore } from '@/stores/skin';
import { usePlaybackActions } from '@/hooks/usePlaybackActions';
import { useHotkeys } from '@/hooks/useHotkeys';
import { applySkin } from '@/components/SkinProvider';

const SKIN_COLORS: Record<string, string> = {
  'default': '#7c3aed',
  'ttplayer-blue': '#4a8db7',
  'green': '#22c55e',
  'rose': '#e11d48',
};

interface FullscreenControlsProps {
  onExit: () => void;
}

export default function FullscreenControls({ onExit }: FullscreenControlsProps) {
  const state = usePlayerStore((s) => s.state);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const volume = usePlayerStore((s) => s.volume);
  const { currentSkinId, availableSkins } = useSkinStore();
  const { handleProgressClick, handleVolumeChange, formatTime, progressPercent } = usePlaybackActions();
  const { handlePlayPause, handlePrev, handleNext } = useHotkeys();
  const [showSkinSwitcher, setShowSkinSwitcher] = useState(false);

  const handleSkinChange = useCallback(async (skinId: string) => {
    await applySkin(skinId);
    setShowSkinSwitcher(false);
  }, []);

  const isIdle = state === 'Idle';

  return (
    <div className="fs-controls">
      <div className="fs-progress-row">
        <span className="fs-time">{formatTime(positionMs)}</span>
        <div className="fs-progress-track" onClick={handleProgressClick}>
          <div className="fs-progress-fill" style={{ width: `${progressPercent}%` }} />
        </div>
        <span className="fs-time">{formatTime(durationMs)}</span>
      </div>

      <div className="fs-buttons-row">
        <div className="fs-buttons-left">
          <button className="fs-btn" onClick={handlePrev} title="上一首" disabled={isIdle} type="button">⏮</button>
          <button className="fs-btn fs-btn-play" onClick={handlePlayPause} title="播放/暂停" disabled={isIdle} type="button">
            {state === 'Playing' ? (
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
            ) : (
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M7 5 L17 12 L7 19 Z" />
              </svg>
            )}
          </button>
          <button className="fs-btn" onClick={handleNext} title="下一首" disabled={isIdle} type="button">⏭</button>
        </div>

        <div className="fs-buttons-right">
          <div className="fs-volume">
            <span className="fs-vol-icon">🔊</span>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={handleVolumeChange}
              className="fs-vol-slider"
              style={{ ['--vol-pct' as string]: `${volume}%` }}
            />
          </div>

          <button className="fs-btn fs-btn-skin" onClick={() => setShowSkinSwitcher((v) => !v)} title="皮肤切换" type="button">🎨</button>
          {showSkinSwitcher && (
            <div className="fs-skin-switcher">
              {availableSkins.map((skin) => (
                <button
                  key={skin.id}
                  className={`fs-skin-dot${skin.id === currentSkinId ? ' fs-skin-dot-active' : ''}`}
                  style={{ background: SKIN_COLORS[skin.id] || '#888' }}
                  onClick={() => handleSkinChange(skin.id)}
                  title={skin.name}
                  type="button"
                />
              ))}
            </div>
          )}

          <button className="fs-btn fs-btn-exit" onClick={onExit} title="退出全屏" type="button">⛶</button>
        </div>
      </div>
    </div>
  );
}
