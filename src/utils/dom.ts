let _measureCanvas: HTMLCanvasElement | null = null;

export function getTextWidth(text: string, font: string): number {
  if (!_measureCanvas) _measureCanvas = document.createElement('canvas');
  const ctx = _measureCanvas.getContext('2d');
  if (!ctx) return text.length * 16;
  ctx.font = font;
  return Math.ceil(ctx.measureText(text).width);
}
