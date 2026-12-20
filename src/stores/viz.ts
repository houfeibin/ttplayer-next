import { create } from "zustand";
import { persist } from "zustand/middleware";
import { scopeSetEnabled } from "@/utils/ipc";
import { logWarn } from "@/utils/logger";

/** 主界面可视化三态（阶段 4.4）：频谱 / 示波器 / 关闭。 */
export type VizMode = "spectrum" | "scope" | "off";

interface VizState {
	mode: VizMode;
	setMode: (mode: VizMode) => void;
	/** 循环切换：spectrum → scope → off → spectrum */
	cycle: () => void;
}

/**
 * 通知后端 scope payload 开关（fire-and-forget）。
 * 模块级函数 —— 严禁在 zustand creator 内 `get().xxx` 后调用：
 * creator 执行时 store 状态尚未建立，get() 返回 undefined，
 * 曾导致模块加载期 TypeError → 整个应用白屏。
 */
function syncBackend(mode: VizMode): void {
	try {
		void scopeSetEnabled(mode === "scope").catch((e) =>
			logWarn("scopeSetEnabled", e),
		);
	} catch (e) {
		// 非 Tauri 环境（纯浏览器）invoke 会同步抛错 —— 吞掉，不影响 UI。
		logWarn("scopeSetEnabled", e);
	}
}

/**
 * 可视化模式（持久化到 localStorage）。
 *
 * 切到 scope 时通知后端开启 scope payload 字段；切走时关闭 —— 保证
 * V1 验收项（关闭后 payload 不含 scope）。
 */
export const useVizStore = create<VizState>()(
	persist(
		(set, get) => ({
			mode: "spectrum" as VizMode,
			setMode: (mode) => {
				set({ mode });
				syncBackend(mode);
			},
			cycle: () => {
				const order: VizMode[] = ["spectrum", "scope", "off"];
				const next = order[(order.indexOf(get().mode) + 1) % order.length];
				set({ mode: next });
				syncBackend(next);
			},
		}),
		{
			name: "ttplayer:viz-mode",
			partialize: (s) => ({ mode: s.mode }),
			// persist 恢复完成后按恢复值同步后端开关：恢复后仍是 scope 才开启，
			// 其余情况显式下发关闭，保证后端状态与前端一致。
			onRehydrateStorage: () => (state) => {
				if (state) syncBackend(state.mode);
			},
		},
	),
);
