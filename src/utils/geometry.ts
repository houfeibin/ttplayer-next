export interface WindowGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

const GEOMETRY_KEY = 'ttplayer:desktop-lyrics-geometry';
const GEOMETRY_KEY_H = 'ttplayer:desktop-lyrics-geometry-horizontal';
const GEOMETRY_KEY_V = 'ttplayer:desktop-lyrics-geometry-vertical';

export function loadDirectionalGeometry(
  direction: 'horizontal' | 'vertical',
): WindowGeometry | null {
  const key = direction === 'vertical' ? GEOMETRY_KEY_V : GEOMETRY_KEY_H;
  try {
    const raw = localStorage.getItem(key) ?? localStorage.getItem(GEOMETRY_KEY);
    if (!raw) return null;
    const g = JSON.parse(raw);
    if (
      typeof g.x === 'number' &&
      typeof g.y === 'number' &&
      typeof g.width === 'number' &&
      typeof g.height === 'number'
    ) {
      return g as WindowGeometry;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function saveDirectionalGeometry(
  direction: 'horizontal' | 'vertical',
  g: WindowGeometry,
): void {
  const key = direction === 'vertical' ? GEOMETRY_KEY_V : GEOMETRY_KEY_H;
  try {
    localStorage.setItem(key, JSON.stringify(g));
  } catch {
    /* ignore */
  }
}
