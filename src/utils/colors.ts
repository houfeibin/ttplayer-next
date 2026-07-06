export function resolveColor(expr: string): [number, number, number] {
  const el = document.createElement('div');
  el.style.color = expr;
  el.style.display = 'none';
  document.body.appendChild(el);
  const computed = getComputedStyle(el).color;
  document.body.removeChild(el);
  const m = computed.match(/(\d+(?:\.\d+)?)/g);
  if (m && m.length >= 3) {
    return [parseFloat(m[0]), parseFloat(m[1]), parseFloat(m[2])];
  }
  return [124, 108, 240];
}
