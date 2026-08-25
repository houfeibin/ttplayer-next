import { useCallback, useEffect, useState } from 'react';
import { Icon } from '@/components/icon';
import { applySkin } from '@/components/SkinProvider';
import { usePlayerStore } from '@/stores/player';
import { useSkinStore } from '@/stores/skin';
import Spectrum from '../MainPanel/Spectrum';
import FullscreenControls from './FullscreenControls';
import FullscreenLyrics from './FullscreenLyrics';
import './FullscreenPlayer.css';

const SKIN_COLORS: Record<string, string> = {
  default: '#7c3aed',
  'ttplayer-blue': '#4a8db7',
  green: '#22c55e',
  rose: '#e11d48',
};

interface FullscreenPlayerProps {
  onExit: () => void;
}

export default function FullscreenPlayer({ onExit }: FullscreenPlayerProps) {
  const state = usePlayerStore((s) => s.state);
  const metadata = usePlayerStore((s) => s.metadata);
  const { currentSkinId, availableSkins } = useSkinStore();
  const [showControls, setShowControls] = useState(true);
  const [showSkinSwitcher, setShowSkinSwitcher] = useState(false);

  const isPlaying = state === 'Playing';

  // ESC 退出全屏
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void onExit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onExit]);

  // 鼠标静止 3 秒后自动隐藏控制栏（暂停/空闲时不隐藏）
  useEffect(() => {
    let timer: number;
    const onMove = () => {
      setShowControls(true);
      clearTimeout(timer);
      if (isPlaying) {
        timer = window.setTimeout(() => setShowControls(false), 3000);
      }
    };
    window.addEventListener('mousemove', onMove);
    if (isPlaying) {
      timer = window.setTimeout(() => setShowControls(false), 3000);
    }
    return () => {
      window.removeEventListener('mousemove', onMove);
      clearTimeout(timer);
    };
  }, [isPlaying]);

  const handleSkinChange = useCallback(async (skinId: string) => {
    await applySkin(skinId);
    setShowSkinSwitcher(false);
  }, []);

  const hasCover = !!metadata?.coverArt;

  return (
    <div className={`fs-player${showControls ? ' fs-player-show-controls' : ''}`}>
      {/* 顶部浮层 */}
      <div className="fs-top-bar">
        <div className="fs-top-left">
          <button className="fs-top-btn" onClick={onExit} title="退出全屏" type="button">
            <span style={{ marginRight: 6 }}>
              <Icon name="close" size={16} />
            </span>
            退出全屏
          </button>
        </div>
        <div className="fs-skin-area">
          <button
            className="fs-top-btn"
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
        </div>
      </div>

      {/* 主区域 */}
      <div className="fs-main">
        {/* 左侧：专辑封面 + 歌曲信息 */}
        <div className="fs-album-section">
          {/* P1-2：阴影从旋转层(.fs-album-cover)移到静态包裹层(.fs-album-wrap)，
              避免 60px 大半径阴影随 rotate 每帧重光栅化。 */}
          <div className="fs-album-wrap">
            <div className={`fs-album-cover${isPlaying ? ' playing' : ''}`}>
              {hasCover ? (
                <img src={metadata.coverArt!} alt="cover" className="fs-album-img" />
              ) : (
                <span className="fs-album-placeholder">♪</span>
              )}
            </div>
          </div>
          <div className="fs-song-meta">
            <div className="fs-song-title">{metadata?.title || 'TTPlayer-Next'}</div>
            <div className="fs-song-artist">{metadata?.artist || ''}</div>
          </div>
        </div>

        {/* 右侧：歌词 */}
        <FullscreenLyrics />
      </div>

      {/* 频谱背景层：铺满全屏，作为低透明度背景纹理 */}
      <div className="fs-spectrum-bg">
        <Spectrum />
      </div>

      {/* 底部控制栏 */}
      <div className={`fs-controls-wrapper${showControls || !isPlaying ? ' visible' : ''}`}>
        <FullscreenControls onExit={onExit} />
      </div>
    </div>
  );
}
