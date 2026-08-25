import styles from '../SettingsPanel.module.css';

interface Props {
  neteaseCookie: string;
  neteaseCookieMasked: string;
  qqCookie: string;
  qqCookieMasked: string;
  cookieSaving: boolean;
  cookieError: string;
  cookieSuccess: string;
  onCookieInputChange: (provider: string, value: string) => void;
  onSaveCookie: (provider: string) => void;
  onClearCookie: (provider: string) => void;
}

/** 设置面板「歌词」区块内：网易云 + QQ 音乐 Cookie 管理。 */
export default function CookieSection({
  neteaseCookie,
  neteaseCookieMasked,
  qqCookie,
  qqCookieMasked,
  cookieSaving,
  cookieError,
  cookieSuccess,
  onCookieInputChange,
  onSaveCookie,
  onClearCookie,
}: Props) {
  return (
    <>
      {/* ─── 网易云 Cookie ─── */}
      <div className={styles.row}>
        <label className={styles.label}>网易云 Cookie</label>
      </div>
      {neteaseCookieMasked && (
        <div className={styles.row}>
          <label className={styles.label}>当前 Cookie</label>
          <span className={styles.muted} style={{ fontFamily: 'monospace', userSelect: 'all' }}>
            {neteaseCookieMasked}
          </span>
        </div>
      )}
      <div className={styles.addServerRow}>
        <input
          className={styles.addServerInput}
          value={neteaseCookie}
          onChange={(e) => onCookieInputChange('netease', e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onSaveCookie('netease')}
          placeholder="如 MUSIC_U=xxx; __remember_me=true"
          disabled={cookieSaving}
          type="password"
          autoComplete="off"
        />
        <button
          className={styles.addServerBtn}
          onClick={() => onSaveCookie('netease')}
          disabled={cookieSaving || !neteaseCookie.trim()}
        >
          {cookieSaving ? '保存中...' : '保存'}
        </button>
        {neteaseCookieMasked && (
          <button
            className={styles.addServerBtn}
            onClick={() => onClearCookie('netease')}
            style={{ background: 'rgba(255,100,100,0.2)' }}
            disabled={cookieSaving}
          >
            清除
          </button>
        )}
      </div>

      {/* ─── QQ 音乐 Cookie ─── */}
      <div className={styles.row}>
        <label className={styles.label}>QQ 音乐 Cookie</label>
      </div>
      {qqCookieMasked && (
        <div className={styles.row}>
          <label className={styles.label}>当前 Cookie</label>
          <span className={styles.muted} style={{ fontFamily: 'monospace', userSelect: 'all' }}>
            {qqCookieMasked}
          </span>
        </div>
      )}
      <div className={styles.addServerRow}>
        <input
          className={styles.addServerInput}
          value={qqCookie}
          onChange={(e) => onCookieInputChange('qqmusic', e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onSaveCookie('qqmusic')}
          placeholder="如 qqmusic_key=xxx; uin=xxx"
          disabled={cookieSaving}
          type="password"
          autoComplete="off"
        />
        <button
          className={styles.addServerBtn}
          onClick={() => onSaveCookie('qqmusic')}
          disabled={cookieSaving || !qqCookie.trim()}
        >
          {cookieSaving ? '保存中...' : '保存'}
        </button>
        {qqCookieMasked && (
          <button
            className={styles.addServerBtn}
            onClick={() => onClearCookie('qqmusic')}
            style={{ background: 'rgba(255,100,100,0.2)' }}
            disabled={cookieSaving}
          >
            清除
          </button>
        )}
      </div>

      {cookieError && (
        <div className={styles.row}>
          <span style={{ color: 'var(--color-danger)', fontSize: 13 }}>{cookieError}</span>
        </div>
      )}
      {cookieSuccess && (
        <div className={styles.row}>
          <span style={{ color: 'var(--color-success)', fontSize: 13 }}>{cookieSuccess}</span>
        </div>
      )}
    </>
  );
}
