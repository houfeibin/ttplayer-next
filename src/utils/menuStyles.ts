import type { CSSProperties } from 'react';

export const menuItemStyle: CSSProperties = {
  display: 'block',
  width: '100%',
  textAlign: 'left',
  background: 'transparent',
  border: 'none',
  color: 'var(--text-primary, rgba(255,255,255,0.85))',
  fontSize: 13,
  padding: '8px 12px',
  borderRadius: 8,
  cursor: 'pointer',
  transition: 'background 0.15s, color 0.15s',
};

export const menuItemHoverStyle: CSSProperties = {
  background: 'rgba(var(--accent-rgb, 124, 108, 240), 0.12)',
  color: 'var(--accent-light, #C4B5FD)',
};

export const menuItemActiveStyle: CSSProperties = {
  background: 'rgba(var(--accent-rgb, 124, 108, 240), 0.18)',
  color: 'var(--accent-light, #C4B5FD)',
  fontWeight: 600,
};
