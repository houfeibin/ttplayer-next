import { useEffect, useRef } from 'react';

interface SliderCss {
  track: string;
  fill: string;
  thumb: string;
}

interface Props {
  volume: number;
  onChange: (value: number) => void;
  css: SliderCss;
  ariaLabel?: string;
  min?: number;
  max?: number;
}

/**
 * 自定义音量滑条 —— 以指针事件取代原生 `<input type="range">`。
 *
 * 原生 range 的滑块在拖动时会“跳到鼠标光标处”并闪烁。为避免指针拖出滑块后
 * 元素上无法再收到 move/up 事件（某些 WebView 的 pointer capture 不可靠），
 * 本组件在按下时把 pointermove/pointerup 监听挂到 `window`，拖动期间全局跟踪
 * 指针，松开时用指针最终位置一次性落定，保证平滑、无跳变、无“回原位再闪现”。
 * 位置通过直接写 DOM 携带连续比例，不走 React 逐次重渲染。`css` 用于注入类名，
 * 供主界面与全屏模式复用。
 */
export default function VolumeSlider({
  volume,
  onChange,
  css,
  ariaLabel = '音量',
  min = 0,
  max = 100,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  // 拖动结束后的一段“稳定期”，用于屏蔽后端异步回执时把 store 音量短暂拉回旧值
  // （见 player.ts 播放状态每 tick 覆写 volume）而导致的滑块回弹闪动。
  const dragSettledAtRef = useRef(0);
  const SETTLE_MS = 400;

  // 用 ref 保存随渲染更新的回调/参数，window 监听只需注册一次且不产生闭包过期。
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const rangeRef = useRef({ min, max });
  rangeRef.current = { min, max };

  /** 直接写填充/滑块位置（percentage 0-100），绕过 React 重渲染，保证平滑。 */
  const applyPosition = (pct: number) => {
    const bounded = Math.max(0, Math.min(100, pct));
    if (fillRef.current) fillRef.current.style.width = `${bounded}%`;
    if (thumbRef.current) thumbRef.current.style.left = `${bounded}%`;
  };

  /** 依据指针水平位置计算连续百分比与取整后的数值，写入位置并回调。 */
  const moveTo = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const { min: lo, max: hi } = rangeRef.current;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    applyPosition(ratio * 100);
    const value = Math.min(hi, Math.max(lo, Math.round(lo + ratio * (hi - lo))));
    onChangeRef.current(value);
  };

  // 拖动期间挂到 window，保证指针拖出滑块仍能平滑跟随，松开时按最终位置落定。
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (draggingRef.current) moveTo(e.clientX);
    };
    const onUp = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      moveTo(e.clientX);
      draggingRef.current = false;
      dragSettledAtRef.current = Date.now();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  // 非拖动状态下，外部 volume 变化（键盘、其它控件、初始化）时同步滑块位置。
  // 但拖动结束后的“稳定期”内忽略 store 音量回写，防止后端滞后回执把滑块拉回原位。
  useEffect(() => {
    if (draggingRef.current) return;
    if (Date.now() - dragSettledAtRef.current < SETTLE_MS) return;
    applyPosition(((volume - min) / (max - min)) * 100);
  }, [volume, min, max]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // 阻止拖出时选中文本；开始一次新的拖动。
    e.preventDefault();
    draggingRef.current = true;
    dragSettledAtRef.current = 0;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    moveTo(e.clientX);
  };

  return (
    <div
      ref={trackRef}
      className={css.track}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={volume}
      aria-valuetext={`${volume}%`}
      onPointerDown={handlePointerDown}
      onKeyDown={(e) => {
        if (
          e.key !== 'ArrowUp' &&
          e.key !== 'ArrowDown' &&
          e.key !== 'ArrowLeft' &&
          e.key !== 'ArrowRight'
        )
          return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const delta = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : -step;
        const next = Math.min(max, Math.max(min, volume + delta));
        applyPosition(((next - min) / (max - min)) * 100);
        onChange(next);
      }}
    >
      <div ref={fillRef} className={css.fill} />
      <div ref={thumbRef} className={css.thumb} />
    </div>
  );
}
