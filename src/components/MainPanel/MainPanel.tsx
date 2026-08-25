import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesktopLyrics } from '@/hooks/useDesktopLyrics';
import { useHotkeys } from '@/hooks/useHotkeys';
import { useLyricsLoader } from '@/hooks/useLyricsAutoLoad';
import { usePlaybackActions } from '@/hooks/usePlaybackActions';
import { usePlayerEvents } from '@/hooks/usePlayerEvents';
import { useTicker } from '@/hooks/useTicker';
import { Icon } from '@/components/icon';
import { usePlayerStore } from '@/stores/player';
import { type PlayMode, usePlaylistStore } from '@/stores/playlist';
import { playlistGetPlayMode, playlistSetPlayMode } from '@/utils/ipc';
import { logWarn } from '@/utils/logger';
import FilePropertiesDialog from '../FilePropertiesDialog';
import FullscreenPlayer from '../FullscreenPlayer/FullscreenPlayer';
import LibraryView from '../LibraryView/LibraryView';
import MiniMode from '../MiniMode';
import SettingsPanel from '../SettingsPanel';
import SkinSelector from '../SkinSelector';
import TagEditor from '../TagEditor';
import ControlsBar from './ControlsBar';
import Equalizer from './Equalizer';
import LyricsPanel from './LyricsPanel';
import styles from './MainPanel.module.css';
import PlaylistPanel from './PlaylistPanel';
import StatusBar from './StatusBar';
import TitleBar from './TitleBar';
import { MINI_H, MINI_W, useWindowMode } from './useWindowMode';

export default function MainPanel() {
  // ─── State ───
  // 使用精准 selector 订阅，避免订阅整个 player store：
  // positionMs/durationMs 每 50ms 更新，已被下沉到 ProgressBar 组件，
  // 这里只订阅低频字段，防止主界面每 50ms 全树重渲染。
  const state = usePlayerStore((s) => s.state);
  const volume = usePlayerStore((s) => s.volume);
  const currentFile = usePlayerStore((s) => s.currentFile);
  const metadata = usePlayerStore((s) => s.metadata);
  const channels = usePlayerStore((s) => s.channels);
  const { playMode, setPlayMode } = usePlaylistStore(
    useShallow((s) => ({ playMode: s.playMode, setPlayMode: s.setPlayMode })),
  );

  // 播放模式切换：更新本地 store 并持久化到后端。
  const handlePlayModeSelect = async (mode: PlayMode) => {
    setPlayMode(mode);
    try {
      await playlistSetPlayMode(mode);
    } catch (e) {
      logWarn('playlistSetPlayMode', e);
    }
  };

  // 启动时读取后端持久化的播放模式。
  useEffect(() => {
    playlistGetPlayMode()
      .then((m) => setPlayMode(m as PlayMode))
      .catch((err) => logWarn('播放模式读取', err));
  }, [setPlayMode]);

  // ─── Hooks ───
  usePlayerEvents();
  const { handlePlayPause, handleNext, handlePrev } = useHotkeys();
  const {
    dragFiles,
    setDragFiles,
    handleOpenFile,
    handleOpenFiles,
    handleOpenFolder,
    handleDrop,
    handleVolumeChange,
  } = usePlaybackActions();
  const { currentTicker } = useTicker();
  // 桌面歌词 hook 必须在 `if (miniMode) return` 之前调用：
  // 迷你模式下 LyricsPanel 会被卸载，若 hook 放在 LyricsPanel 中，
  // cleanup 会停止向桌面歌词窗口推送 lyrics-update，导致窗口冻结。
  // 提升到 MainPanel 后，迷你模式下 hook 保持活跃，桌面歌词持续更新。
  const { toggleDesktopLyrics, desktopLyricsActive } = useDesktopLyrics();
  // 歌词自动加载同样必须在 `if (miniMode) return` 之前调用：
  // 迷你模式下 LyricsPanel 卸载后，若文件切换时不重新加载歌词行，
  // lyrics store 仍保留上一首的 lines，桌面歌词会显示过时歌词。
  useLyricsLoader();

  // ─── 窗口模式（迷你 / 全屏 / 最大化 / 窗口控制）───
  const {
    miniMode,
    isFullscreen,
    enterFullscreen,
    exitFullscreen,
    enterMiniMode,
    exitMiniMode,
    handleMinimize,
    handleClose,
  } = useWindowMode();

  // ─── UI toggles ───
  const [showSettings, setShowSettings] = useState(false);
  const [showFileProps, setShowFileProps] = useState(false);
  const [showTagEditor, setShowTagEditor] = useState(false);
  const [showSkinSelector, setShowSkinSelector] = useState(false);
  const [showEqualizer, setShowEqualizer] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  // ─── Derived ───
  const fileName = currentFile ? (currentFile.split(/[/\\]/).pop() ?? currentFile) : null;
  const displayTitle = metadata?.title || fileName || 'TTPlayer-Next';
  const displayArtist = metadata?.artist || '';
  const audioBadge = channels
    ? channels === 2
      ? '立体声'
      : channels === 1
        ? '单声道'
        : `${channels}ch`
    : '';

  // 所有 hooks 必须在此 early return 之前调用完毕
  // 否则 React 会抛出 "Rendered fewer hooks than expected" 错误
  if (miniMode) return <MiniMode onExpand={exitMiniMode} width={MINI_W} height={MINI_H} />;

  if (isFullscreen) {
    return <FullscreenPlayer onExit={exitFullscreen} />;
  }

  if (showLibrary) {
    return <LibraryView onBack={() => setShowLibrary(false)} />;
  }

  return (
    <div
      className={styles.player}
      onDragOver={(e) => {
        e.preventDefault();
        setDragFiles(true);
      }}
      onDragLeave={() => setDragFiles(false)}
      onDrop={handleDrop}
    >
      {dragFiles && (
        <div className={styles.dragOverlay}>
          <span><Icon name="music" size={18} /> 拖入音频文件播放</span>
        </div>
      )}

      {/* ─── 标题栏 ─── */}
      <TitleBar
        onOpenSettings={() => setShowSettings(true)}
        onOpenLibrary={() => setShowLibrary(true)}
        onEnterMiniMode={enterMiniMode}
        onEnterFullscreen={enterFullscreen}
        onOpenSkinSelector={() => setShowSkinSelector(true)}
        onMinimize={handleMinimize}
        onClose={handleClose}
      />

      {/* ─── 主区域 ─── */}
      <div className={styles.mainVertical}>
        {/* 控制栏 */}
        <ControlsBar
          state={state}
          volume={volume}
          metadata={metadata}
          displayTitle={displayTitle}
          displayArtist={displayArtist}
          audioBadge={audioBadge}
          playMode={playMode}
          addMenuOpen={addMenuOpen}
          setAddMenuOpen={setAddMenuOpen}
          showEqualizer={showEqualizer}
          onVolumeChange={handleVolumeChange}
          onPrev={handlePrev}
          onPlayPause={handlePlayPause}
          onNext={handleNext}
          onToggleEqualizer={() => setShowEqualizer(!showEqualizer)}
          onPlayModeSelect={handlePlayModeSelect}
          onOpenFile={handleOpenFile}
          onOpenFiles={handleOpenFiles}
          onOpenFolder={handleOpenFolder}
        />

        {/* 分割区域：播放列表（上） + 歌词（下） */}
        <div className={styles.splitArea}>
          <PlaylistPanel />
          <LyricsPanel
            toggleDesktopLyrics={toggleDesktopLyrics}
            desktopLyricsActive={desktopLyricsActive}
          />
        </div>
      </div>

      {/* ─── 底部状态栏 ─── */}
      <StatusBar
        state={state}
        currentTicker={currentTicker}
        hasCurrentFile={!!currentFile}
        onOpenFileProps={() => setShowFileProps(true)}
        onOpenTagEditor={() => setShowTagEditor(true)}
        onOpenSettings={() => setShowSettings(true)}
      />

      {/* ─── EQ 浮层 ─── */}
      {showEqualizer && (
        <div className={styles.eqOverlay} onClick={(e) => e.stopPropagation()}>
          <Equalizer />
        </div>
      )}

      {/* ─── 模态框 ─── */}
      {showSkinSelector && (
        <div className={styles.modalOverlay} onClick={() => setShowSkinSelector(false)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <SkinSelector />
          </div>
        </div>
      )}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
      {showFileProps && currentFile && (
        <FilePropertiesDialog filePath={currentFile} onClose={() => setShowFileProps(false)} />
      )}
      {showTagEditor && currentFile && (
        <TagEditor filePath={currentFile} onClose={() => setShowTagEditor(false)} />
      )}
    </div>
  );
}
