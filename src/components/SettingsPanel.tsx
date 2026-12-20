import { emitTo, listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/icon';
import { applySkin } from '@/components/SkinProvider';
import { useLyricsStore } from '@/stores/lyrics';
import { usePlayerStore } from '@/stores/player';
import { useSkinStore } from '@/stores/skin';
import { toast } from '@/stores/toast';
import {
  crossfadeGetDuration,
  crossfadeSetDuration,
  DESKTOP_LYRICS_FONT_MAX,
  DESKTOP_LYRICS_FONT_MIN,
  DESKTOP_LYRICS_OPACITY_DEFAULT,
  DESKTOP_LYRICS_OPACITY_MAX,
  DESKTOP_LYRICS_OPACITY_MIN,
  type DesktopLyricsSettings,
  desktopLyricsGet,
  desktopLyricsReset,
  desktopLyricsSet,
  setBalance as ipcSetBalance,
  setVolume as ipcSetVolume,
  lyricsGetCookie,
  lyricsSetCookie,
  themeGetMode,
  themeSetMode,
} from '@/utils/ipc';
import { logWarn } from '@/utils/logger';
import styles from './SettingsPanel.module.css';
import AboutSection from './settings/AboutSection';
import AudioSection from './settings/AudioSection';
import CookieSection from './settings/CookieSection';
import DesktopLyricsSection from './settings/DesktopLyricsSection';
import FontsSection from './settings/FontsSection';
import HistorySection from './settings/HistorySection';
import MainLyricsSection from './settings/MainLyricsSection';
import SkinSection from './settings/SkinSection';

interface Props {
  onClose: () => void;
}

type ThemeMode = 'dark' | 'light' | 'system';

export default function SettingsPanel({ onClose }: Props) {
  const volume = usePlayerStore((s) => s.volume);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const balance = usePlayerStore((s) => s.balance);
  const setBalance = usePlayerStore((s) => s.setBalance);
  const currentSkinId = useSkinStore((s) => s.currentSkinId);
  const availableSkins = useSkinStore((s) => s.availableSkins);

  const [crossfadeMs, setCrossfadeMs] = useState(3000);
  const [themeMode, setThemeMode] = useState<ThemeMode>('dark');
  const [activeTab, setActiveTab] = useState<'audio' | 'lyrics' | 'skin' | 'history' | 'about'>('audio');

  // Lyrics provider cookie state (NetEase + QQ Music)
  const [neteaseCookie, setNeteaseCookie] = useState('');
  const [neteaseCookieMasked, setNeteaseCookieMasked] = useState('');
  const [qqCookie, setQqCookie] = useState('');
  const [qqCookieMasked, setQqCookieMasked] = useState('');
  const [cookieSaving, setCookieSaving] = useState(false);
  const [cookieError, setCookieError] = useState('');
  const [cookieSuccess, setCookieSuccess] = useState('');

  // Desktop lyrics settings state (font family / size / style / color / lock / karaoke / display mode)
  const [desktopSettings, setDesktopSettings] = useState<DesktopLyricsSettings>({
    font_size: 28,
    locked: false,
    font_family: 'system-ui, sans-serif',
    bold: true,
    italic: false,
    font_color: '#a78bfa',
    karaoke: true,
    line_count: 1,
    direction: 'horizontal',
    opacity: DESKTOP_LYRICS_OPACITY_DEFAULT,
  });

  // 主界面歌词样式（来自 lyrics store，持久化到 localStorage）
  const mainLyricsTextAlign = useLyricsStore((s) => s.textAlign);
  const mainLyricsFontSize = useLyricsStore((s) => s.fontSize);
  const mainLyricsLineHeight = useLyricsStore((s) => s.lineHeight);
  const setMainLyricsTextAlign = useLyricsStore((s) => s.setTextAlign);
  const setMainLyricsFontSize = useLyricsStore((s) => s.setFontSize);
  const setMainLyricsLineHeight = useLyricsStore((s) => s.setLineHeight);

  useEffect(() => {
    crossfadeGetDuration()
      .then((ms) => setCrossfadeMs(ms))
      .catch((e) => logWarn('crossfadeGetDuration', e));
    // 阶段 2.1: backend fell back to the default output device (unplugged
    // device / stream failure) — inform the user.
    let unlisten: (() => void) | null = null;
    listen('output-device-fallback', () => {
      toast.warn('输出设备不可用，已切换到系统默认设备');
    }).then((fn) => (unlisten = fn)).catch(() => {});
    return () => { unlisten?.(); };
  }, []);

  useEffect(() => {
    Promise.all([
      lyricsGetCookie('netease').catch(() => ''),
      lyricsGetCookie('qqmusic').catch(() => ''),
    ])
      .then(([ne, qq]) => {
        if (ne) {
          setNeteaseCookie(ne);
          setNeteaseCookieMasked(ne.length > 12 ? `${ne.slice(0, 8)}****${ne.slice(-4)}` : '****');
        }
        if (qq) {
          setQqCookie(qq);
          setQqCookieMasked(qq.length > 12 ? `${qq.slice(0, 8)}****${qq.slice(-4)}` : '****');
        }
      })
      .catch((e) => logWarn('lyricsGetCookie', e));
  }, []);

  useEffect(() => {
    themeGetMode()
      .then((m) => setThemeMode(m as ThemeMode))
      .catch(() => setThemeMode('dark'));
  }, []);

  // 加载桌面歌词设置并监听变更（与桌面歌词窗口双向同步）
  useEffect(() => {
    desktopLyricsGet()
      .then(setDesktopSettings)
      .catch((e) => logWarn('desktopLyricsGet', e));
    const unlisten = listen<DesktopLyricsSettings>('desktop-lyrics-settings-changed', (event) => {
      setDesktopSettings(event.payload);
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  // 通用更新：乐观改本地 + 持久化（后端会广播回来以服务端为准）
  const updateDesktop = async (patch: Partial<DesktopLyricsSettings>) => {
    setDesktopSettings((prev) => ({ ...prev, ...patch }));
    await desktopLyricsSet(patch).catch((e) => logWarn('desktopLyricsSet', e));
  };

  const handleDesktopFontSize = (val: number) => {
    const clamped = Math.max(DESKTOP_LYRICS_FONT_MIN, Math.min(DESKTOP_LYRICS_FONT_MAX, val));
    void updateDesktop({ font_size: clamped });
  };

  const handleDesktopLockToggle = () => {
    void updateDesktop({ locked: !desktopSettings.locked });
  };

  const handleDesktopOpacity = (val: number) => {
    const clamped = Math.max(DESKTOP_LYRICS_OPACITY_MIN, Math.min(DESKTOP_LYRICS_OPACITY_MAX, val));
    void updateDesktop({ opacity: clamped });
  };

  const handleDesktopReset = async () => {
    await desktopLyricsReset().catch((e) => logWarn('desktopLyricsReset', e));
  };

  /** 颜色输入失焦校验：合法则保存，非法则回滚到服务端值（触发重读）。 */
  const handleDesktopFontColorBlur = (value: string) => {
    const v = value.trim();
    if (/^#[0-9A-Fa-f]{6}$/.test(v)) {
      void updateDesktop({ font_color: v });
    } else {
      desktopLyricsGet()
        .then(setDesktopSettings)
        .catch((err) => logWarn('桌面歌词设置读取', err));
    }
  };

  const handleVolumeChange = async (val: number) => {
    const clamped = Math.max(0, Math.min(100, val));
    setVolume(clamped);
    await ipcSetVolume(clamped);
  };

  // 阶段 2.2: balance slider — optimistic store update + backend IPC.
  const handleBalanceChange = async (val: number) => {
    setBalance(val);
    await ipcSetBalance(val).catch((e) => logWarn('balance_set', e));
  };

  const handleCrossfadeChange = async (val: number) => {
    setCrossfadeMs(val);
    await crossfadeSetDuration(val);
  };

  const handleSkinChange = async (skinId: string) => {
    await applySkin(skinId);
  };

  const handleThemeChange = async (m: ThemeMode) => {
    setThemeMode(m);
    await themeSetMode(m);
    const resolved =
      m === 'system'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : m;
    document.documentElement.setAttribute('data-theme', resolved);
    // Sync to desktop lyrics window
    void Promise.allSettled([emitTo('lyrics-desktop', 'theme-changed', { mode: m })])
      .then(() => console.log('[TTPlayer] theme-changed emitted, mode =', m))
      .catch((e: unknown) => console.error('[TTPlayer] theme-changed emit failed:', e));
  };

  // --- Lyrics provider cookie management ---
  const handleCookieInputChange = (provider: string, value: string) => {
    if (provider === 'netease') setNeteaseCookie(value);
    else setQqCookie(value);
    setCookieError('');
    setCookieSuccess('');
  };

  const handleSaveCookie = async (provider: string) => {
    setCookieError('');
    setCookieSuccess('');
    const value = (provider === 'netease' ? neteaseCookie : qqCookie).trim();
    if (!value) {
      setCookieError('Cookie 不能为空');
      return;
    }
    setCookieSaving(true);
    try {
      await lyricsSetCookie(provider, value);
      const masked = value.length > 12 ? `${value.slice(0, 8)}****${value.slice(-4)}` : '****';
      if (provider === 'netease') {
        setNeteaseCookie(value);
        setNeteaseCookieMasked(masked);
      } else {
        setQqCookie(value);
        setQqCookieMasked(masked);
      }
      setCookieSuccess(`${provider === 'netease' ? '网易云' : 'QQ 音乐'} Cookie 已保存并生效`);
      setTimeout(() => setCookieSuccess(''), 3000);
    } catch (e: any) {
      setCookieError(typeof e === 'string' ? e : (e?.message ?? '保存失败'));
    } finally {
      setCookieSaving(false);
    }
  };

  const handleClearCookie = async (provider: string) => {
    setCookieError('');
    setCookieSuccess('');
    try {
      await lyricsSetCookie(provider, '');
      if (provider === 'netease') {
        setNeteaseCookie('');
        setNeteaseCookieMasked('');
      } else {
        setQqCookie('');
        setQqCookieMasked('');
      }
      setCookieSuccess(`${provider === 'netease' ? '网易云' : 'QQ 音乐'} Cookie 已清除`);
      setTimeout(() => setCookieSuccess(''), 3000);
    } catch (e: any) {
      setCookieError(typeof e === 'string' ? e : (e?.message ?? '清除失败'));
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <span className={styles.title}>
            <span style={{ marginRight: 6 }}>
              <Icon name="settings" size={16} />
            </span>
            设置
          </span>
          <button className={styles.closeBtn} onClick={onClose}>
            <Icon name="close" size={14} />
          </button>
        </div>

        <div className={styles.body}>
          {/* 左侧导航菜单 */}
          <nav className={styles.sidebar}>
            <button
              className={`${styles.navItem} ${activeTab === 'audio' ? styles.activeNav : ''}`}
              onClick={() => setActiveTab('audio')}
            >
              <span className={styles.navIcon}>
                <Icon name="volume" size={15} />
              </span>
              <span className={styles.navText}>音频</span>
            </button>
            <button
              className={`${styles.navItem} ${activeTab === 'lyrics' ? styles.activeNav : ''}`}
              onClick={() => setActiveTab('lyrics')}
            >
              <span className={styles.navIcon}>
                <Icon name="mic" size={15} />
              </span>
              <span className={styles.navText}>歌词</span>
            </button>
            <button
              className={`${styles.navItem} ${activeTab === 'skin' ? styles.activeNav : ''}`}
              onClick={() => setActiveTab('skin')}
            >
              <span className={styles.navIcon}>
                <Icon name="skin" size={15} />
              </span>
              <span className={styles.navText}>外观</span>
            </button>
            <button
              className={`${styles.navItem} ${activeTab === 'history' ? styles.activeNav : ''}`}
              onClick={() => setActiveTab('history')}
            >
              <span className={styles.navIcon}><Icon name="playlist" size={15} /></span>
              <span className={styles.navText}>历史</span>
            </button>
            <button
              className={`${styles.navItem} ${activeTab === 'about' ? styles.activeNav : ''}`}
              onClick={() => setActiveTab('about')}
            >
              <span className={styles.navIcon}><Icon name="info" size={15} /></span>
              <span className={styles.navText}>关于</span>
            </button>
          </nav>

          {/* 右侧内容区（key 变更触发切换过渡动画） */}
          <div className={styles.content} key={activeTab}>
            {activeTab === 'audio' && (
              <AudioSection
                volume={volume}
                balance={balance}
                crossfadeMs={crossfadeMs}
                onVolumeChange={handleVolumeChange}
                onBalanceChange={handleBalanceChange}
                onCrossfadeChange={handleCrossfadeChange}
              />
            )}

            {activeTab === 'lyrics' && (
              <div className={styles.section}>
                <div className={styles.row}>
                  <label className={styles.label}>在线歌词服务</label>
                  <span className={styles.muted}>
                    支持网易云与 QQ 音乐双源搜索，填写 Cookie
                    可解锁更多歌词（含逐字歌词）。不填也可匿名搜索公共内容。
                  </span>
                </div>

                <CookieSection
                  neteaseCookie={neteaseCookie}
                  neteaseCookieMasked={neteaseCookieMasked}
                  qqCookie={qqCookie}
                  qqCookieMasked={qqCookieMasked}
                  cookieSaving={cookieSaving}
                  cookieError={cookieError}
                  cookieSuccess={cookieSuccess}
                  onCookieInputChange={handleCookieInputChange}
                  onSaveCookie={handleSaveCookie}
                  onClearCookie={handleClearCookie}
                />

                <div className={styles.row}>
                  <span className={styles.muted}>
                    登录 music.163.com 或 y.qq.com 后，从浏览器开发者工具（F12 → Application →
                    Cookies）复制完整 Cookie 字符串粘贴到上方。Cookie 保存在本地，仅用于歌词搜索。
                  </span>
                </div>

                <FontsSection />

                <MainLyricsSection
                  mainLyricsTextAlign={mainLyricsTextAlign}
                  mainLyricsFontSize={mainLyricsFontSize}
                  mainLyricsLineHeight={mainLyricsLineHeight}
                  setMainLyricsTextAlign={setMainLyricsTextAlign}
                  setMainLyricsFontSize={setMainLyricsFontSize}
                  setMainLyricsLineHeight={setMainLyricsLineHeight}
                />

                <DesktopLyricsSection
                  desktopSettings={desktopSettings}
                  setDesktopSettings={setDesktopSettings}
                  updateDesktop={updateDesktop}
                  onFontSizeChange={handleDesktopFontSize}
                  onLockToggle={handleDesktopLockToggle}
                  onOpacityChange={handleDesktopOpacity}
                  onReset={handleDesktopReset}
                  onFontColorBlur={handleDesktopFontColorBlur}
                />
              </div>
            )}

            {activeTab === 'skin' && (
              <SkinSection
                themeMode={themeMode}
                onThemeChange={handleThemeChange}
                availableSkins={availableSkins}
                currentSkinId={currentSkinId}
                onSkinChange={handleSkinChange}
              />
            )}

            {activeTab === 'history' && <HistorySection />}

            {activeTab === 'about' && <AboutSection />}
          </div>
        </div>
      </div>
    </div>
  );
}
