import { useCallback, useState } from 'react';
import { Icon } from '@/components/icon';
import { applySkin } from '@/components/SkinProvider';
import { useHotkeys } from '@/hooks/useHotkeys';
import { usePlaybackActions } from '@/hooks/usePlaybackActions';
import { usePlayerStore } from '@/stores/player';
import { useSkinStore } from '@/stores/skin';
import ProgressBar from '../ProgressBar';
import VolumeSlider from '../VolumeSlider';

const SKIN_COLORS: Record<string, string> = {
  default: '#7c3aed',
  'ttplayer-blue': '#4a8db7',
  green: '#22c55e',
  rose: '#e11d48',
};

interface FullscreenControlsProps {
  onExit: () => void;
}

export default function FullscreenControls({ onExit }: FullscreenControlsProps) {
  const state = usePlayerStore((s) => s.state);
  const volume = usePlayerStore((s) => s.volume);
  const { currentSkinId, availableSkins } = useSkinStore();
  const { handleVolumeChange } = usePlaybackActions();
  const { handlePlayPause, handlePrev, handleNext } = useHotkeys();
  const [showSkinSwitcher, setShowSkinSwitcher] = useState(false);

  const handleSkinChange = useCallback(async (skinId: string) => {
    await applySkin(skinId);
    setShowSkinSwitcher(false);
  }, []);

  const isIdle = state === 'Idle';

  return (
    <div className="fs-controls">
      <ProgressBar layout="fullscreen" />

      <div className="fs-buttons-row">
        <div className="fs-buttons-left">
          <button
            className="fs-btn"
            onClick={handlePrev}
            title="上一首"
            disabled={isIdle}
            type="button"
          >
            <Icon name="prev" size={22} />
          </button>
          <button
            className="fs-btn fs-btn-play"
            onClick={handlePlayPause}
            title="播放/暂停"
            disabled={isIdle}
            type="button"
          >
            <Icon name={state === 'Playing' ? 'pause' : 'play'} size={24} />
          </button>
          <button
            className="fs-btn"
            onClick={handleNext}
            title="下一首"
            disabled={isIdle}
            type="button"
          >
            <Icon name="next" size={22} />
          </button>
        </div>

        <div className="fs-buttons-right">
          <div className="fs-volume">
            <Icon name="volume" size={16} className="fs-vol-icon" />
            <VolumeSlider
              volume={volume}
              onChange={handleVolumeChange}
              css={{ track: 'fs-vol-slider', fill: 'fs-vol-fill', thumb: 'fs-vol-thumb' }}
              ariaLabel="音量"
            />
          </div>

          <button
            className="fs-btn fs-btn-skin"
            onClick={() => setShowSkinSwitcher((v) => !v)}
            title="皮肤切换"
            type="button"
          >
            <Icon name="skin" size={18} />
          </button>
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

          <button className="fs-btn fs-btn-exit" onClick={onExit} title="退出全屏" type="button">
            <Icon name="fullscreen" size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
