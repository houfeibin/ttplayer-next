import { useEffect, useRef } from "react";
import { usePlayerStore } from "@/stores/player";
import { resolveColor } from "@/utils/colors";
import styles from "./Spectrum.module.css";

/** 波形纵向增益（采样值通常 ±0.3 内，放大以免波形贴中线） */
const GAIN = 2.2;
const MAX_DT = 100;

/**
 * 示波器（阶段 4.4）—— Canvas 渲染 128 点 PCM 波形。
 *
 * 与 Spectrum.tsx 同模式：rAF 循环内 `getState()` 非订阅读取（不触发
 * React 渲染），数据来自 20Hz 推送 payload 的 `scope` 字段（仅可视化
 * 开关开启且播放中由后端附加）。非播放状态淡出为中线后停止绘制。
 */
export default function Scope() {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		let raf = 0;
		let lastTs = 0;
		let width = 0;
		let height = 0;
		// 淡出包络：非播放时向 0 收敛，波形平滑归线
		let envelope = 1;
		let strokeColor = "#a78bfa";

		const resize = () => {
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const rect = canvas.getBoundingClientRect();
			width = Math.max(1, Math.round(rect.width * dpr));
			height = Math.max(1, Math.round(rect.height * dpr));
			canvas.width = width;
			canvas.height = height;
		};
		const rgb = resolveColor("var(--accent, #7c3aed)");
		strokeColor = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
		resize();
		const ro = new ResizeObserver(resize);
		ro.observe(canvas);

		const tick = (ts: number) => {
			const dt = lastTs ? Math.min(ts - lastTs, MAX_DT) : 16;
			lastTs = ts;

			const s = usePlayerStore.getState();
			const playing = s.state === "Playing";
			const data = s.scope;

			let active = false;
			ctx.clearRect(0, 0, width, height);
			if (playing && data.length > 1) {
				envelope = Math.min(1, envelope + dt / 200);
				// 是否有非零样本（全零/静音时跳过描线）
				for (let i = 0; i < data.length; i++) {
					if (Math.abs(data[i]) > 0.0005) {
						active = true;
						break;
					}
				}
				if (active && width > 0 && height > 0) {
					const mid = height / 2;
					ctx.beginPath();
					ctx.lineWidth = Math.max(1, Math.round(1.5 * (width / 600)));
					ctx.strokeStyle = strokeColor;
					ctx.lineJoin = "round";
					const n = data.length;
					for (let i = 0; i < n; i++) {
						const x = (i / (n - 1)) * width;
						const v = Math.max(-1, Math.min(1, data[i] * GAIN));
						const y = mid - v * (height / 2);
						if (i === 0) ctx.moveTo(x, y);
						else ctx.lineTo(x, y);
					}
					ctx.stroke();
				}
				raf = requestAnimationFrame(tick);
			} else if (envelope > 0.01) {
				// 淡出：重绘最后波形 × 递减包络，直至归线后停转
				envelope -= dt / 300;
				if (envelope <= 0) {
					envelope = 0;
				} else if (data.length > 1 && width > 0 && height > 0) {
					const n = data.length;
					const mid = height / 2;
					ctx.beginPath();
					ctx.lineWidth = Math.max(1, Math.round(1.5 * (width / 600)));
					ctx.strokeStyle = strokeColor;
					ctx.globalAlpha = envelope;
					for (let i = 0; i < n; i++) {
						const x = (i / (n - 1)) * width;
						const v = Math.max(-1, Math.min(1, data[i] * GAIN));
						const y = mid - v * (height / 2);
						if (i === 0) ctx.moveTo(x, y);
						else ctx.lineTo(x, y);
					}
					ctx.stroke();
					ctx.globalAlpha = 1;
				}
				raf = requestAnimationFrame(tick);
			} else {
				// 空闲：停止 rAF，等播放恢复时由订阅重启
				raf = 0;
			}
		};

		const start = () => {
			if (!raf) raf = requestAnimationFrame(tick);
		};
		const unsub = usePlayerStore.subscribe((s) => {
			if (s.state === "Playing") start();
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
