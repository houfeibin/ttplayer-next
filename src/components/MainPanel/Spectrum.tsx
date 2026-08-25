import { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/stores/player';
import { resolveColor } from '@/utils/colors';
import styles from './Spectrum.module.css';

const BAR_COUNT = 32;
/** 柱间间隔（px，相对 CSS 像素） */
const BAR_GAP = 1;
/**
 * 上升/回落速度（每帧基准值，按实际帧间隔归一化，
 * 使上升/回落速度在不同刷新率（60/120Hz）下保持一致）。
 *
 * ATTACK：指数攻击系数。目标到达后快速爬升（约 45ms 到位），
 *         紧跟节拍，跟随感强。
 * FALL_SPEED：线性回落速度（单位/帧 @60Hz）。满高度柱约 100ms
 *             落到底，无指数衰减残留的长尾巴，视觉干脆利落。
 *
 * 旧实现用慢速指数 RELEASE=0.03 回落（半衰期约 380ms，尾部残留
 * 数百毫秒），被反馈为"过度平滑/延迟"；故改为恒定速度线性回落。
 */
const ATTACK = 0.8;
const FALL_SPEED = 0.16;
/** 单帧基准时长（ms），用于 dt 归一化 */
const FRAME_MS = 1000 / 60;
/** dt 上限：防止暂停/卡顿后首帧插值过冲 */
const MAX_DT = 100;
/** 认为柱已不可见的高度阈值 */
const EPS = 0.003;

/**
 * 频谱柱状图 —— Canvas 渲染版（性能优化）。
 *
 * 前两版问题：
 *  1. setInterval + setState + `transition: height`（更新周期<动画时长 → 永续动画，
 *     32 元素 layout/paint/composite）。
 *  2. rAF + 直接写 `style.transform`（已消除 React 重渲染，但每帧 32 次 DOM 样式
 *     写入仍触发 style recalc；32 个 div 构成 32 个合成层；单一 lerp 系数导致
 *     柱子上升/回落都拖沓，视觉上"运行缓慢"）。
 *
 * 本版（Canvas）：
 *  - 单 canvas 图层，每帧仅 32 次 `fillRect`（GPU 加速），零 DOM 写入、零样式重算、
 *    零 React 重渲染 → 主线程开销极小，易达 60fps。
 *  - 上升用 ATTACK（快）指数攻击，回落用恒定速度线性下降：响应灵敏、
 *    干脆利落无拖尾，符合频谱视觉设计。
 *  - ResizeObserver 跟随容器尺寸与 DPR，跨窗口/设备自适应。
 *  - 内置 FPS 监控（仅开发模式 console 输出 + window.__ttplayerSpectrumFps），
 *    用于性能前后对比。
 */
export default function Spectrum() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // 当前显示值（0..1），每帧向 target 逼近并绘制
  const currentRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  // 目标值（0..1），由 store 节流读取更新
  const targetRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));

  // 预计算每柱渐变色（静态，挂载后一次），避免每帧字符串分配
  const barColors = useRef<string[]>([]);
  useEffect(() => {
    const top = resolveColor('var(--spectrum-top, var(--accent-light, #C4B5FD))');
    const bottom = resolveColor('var(--spectrum-bottom, var(--accent, #7c3aed))');
    barColors.current = Array.from({ length: BAR_COUNT }, (_, i) => {
      const t = i / (BAR_COUNT - 1);
      const r = Math.round(bottom[0] + (top[0] - bottom[0]) * t);
      const g = Math.round(bottom[1] + (top[1] - bottom[1]) * t);
      const b = Math.round(bottom[2] + (top[2] - bottom[2]) * t);
      return `rgb(${r},${g},${b})`;
    });
  }, []);

  // rAF 渲染循环（仅挂载时启动一次）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let lastTs = 0;
    let anyActive = false;
    let cleared = true;
    let width = 0;
    let height = 0;

    // 自适应容器尺寸与 DPR（跨设备：不同缩放比下保持清晰且分辨率受控）
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width * dpr));
      height = Math.max(1, Math.round(rect.height * dpr));
      canvas.width = width;
      canvas.height = height;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // FPS 统计（仅开发模式，避免生产噪音）
    let frames = 0;
    let fpsSampleAt = 0;
    const fpsTimer = (ts: number) => {
      frames += 1;
      if (ts - fpsSampleAt >= 1000) {
        const fps = (frames * 1000) / Math.max(1, ts - fpsSampleAt);
        fpsSampleAt = ts;
        frames = 0;
        if (import.meta.env.DEV) {
          // eslint-disable-next-line no-console
          console.log(`[Spectrum] FPS: ${fps.toFixed(1)}`);
        }
        (window as unknown as { __ttplayerSpectrumFps?: number }).__ttplayerSpectrumFps = fps;
      }
    };

    const tick = (ts: number) => {
      fpsTimer(ts);
      // 实际帧间隔（用于基于时间的插值，跨刷新率速率一致）
      const dt = lastTs ? Math.min(ts - lastTs, MAX_DT) : FRAME_MS;
      lastTs = ts;

      let isPlaying = false;
      // 每帧读取 store（不再 50ms 对齐后端推送）。后端 20Hz 的频谱数据
      // 一到 store，下一帧即可被拾取，最坏拾取延迟从 ~50ms 降至 ~16ms，
      // 显著改善"响应速度"（柱子跟着节拍立刻起跳）。getState()+32 次
      // 数组读取开销可忽略。
      {
        const s = usePlayerStore.getState();
        const src = s.spectrum;
        const srcLen = src.length;
        isPlaying = s.state === 'Playing';
        const target = targetRef.current;
        for (let i = 0; i < BAR_COUNT; i++) {
          const t = i / BAR_COUNT;
          const srcIdx = Math.min(srcLen - 1, Math.floor(t * t * srcLen));
          const raw = src[srcIdx] || 0;
          const db = 20 * Math.log10(Math.max(raw, 1e-6));
          const norm = Math.max(0, (db + 60) / 60);
          // 非播放：目标归零 → current 自然淡出
          target[i] = isPlaying ? norm : 0;
        }
        // 判定是否有活跃柱（当前或目标非零），用于跳过绘制
        const cur = currentRef.current;
        anyActive = false;
        for (let i = 0; i < BAR_COUNT; i++) {
          if (cur[i] > EPS || target[i] > EPS) {
            anyActive = true;
            break;
          }
        }
      }

      // 单层绘制：清空 + 每柱 fillRect（合成器友好）
      if (anyActive && width > 0 && height > 0) {
        cleared = false;
        ctx.clearRect(0, 0, width, height);
        const cur = currentRef.current;
        const target = targetRef.current;
        const colors = barColors.current;
        const slotW = width / BAR_COUNT;
        const barW = Math.max(1, slotW - BAR_GAP);
        // 每帧基准系数按实际帧间隔归一化 → 60Hz 与 120Hz 下动画速度一致
        const dtNorm = dt / FRAME_MS;
        for (let i = 0; i < BAR_COUNT; i++) {
          const t = target[i];
          let v = cur[i];
          if (t > v) {
            // 上升：指数攻击（快），紧跟节拍
            const alpha = 1 - (1 - ATTACK) ** dtNorm;
            v += (t - v) * alpha;
          } else {
            // 回落：恒定速度线性下降 → 干脆利落、无拖尾
            v -= FALL_SPEED * dtNorm;
            if (v < t) v = t; // 落到目标即停，避免过冲振荡
          }
          if (v < 0) v = 0;
          cur[i] = v;
          if (v <= EPS) continue;
          const h = v * height;
          const x = i * slotW + BAR_GAP / 2;
          ctx.fillStyle = colors[i] || '#7c6cf0';
          ctx.fillRect(x, height - h, barW, h);
        }
      } else if (!cleared) {
        // 由活跃 → 不活跃：最后一次清空画布，之后空转零绘制
        cleared = true;
        ctx.clearRect(0, 0, width, height);
      }

      // 空闲（未播放且柱子已全部归零）时停止 rAF 循环，避免 60fps 空转
      // 持续占用 CPU/GPU。播放中即使出现短暂静音段也保持运行，以捕获
      // 下一批 20Hz 数据；停止后由下方 store 订阅在状态回到 Playing 时重启。
      if (anyActive || isPlaying) {
        raf = requestAnimationFrame(tick);
      } else {
        raf = 0;
      }
    };

    const start = () => {
      if (raf) return; // 已在运行
      raf = requestAnimationFrame(tick);
    };
    // 非响应式订阅：播放状态变为 Playing 时重启渲染循环
    // （zustand subscribe 不触发 React 渲染）
    const unsub = usePlayerStore.subscribe((s) => {
      if (s.state === 'Playing') start();
    });

    start();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      unsub();
      ro.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={styles.container} />;
}
