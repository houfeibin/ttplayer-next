import { beforeEach, describe, expect, it } from "vitest";

/**
 * 回归：viz store 曾在 zustand creator 内、状态对象 return 之前调用
 * `get().mode`（此时 get() 为 undefined），导致模块加载期 TypeError，
 * 整个应用白屏。此测试保证模块可安全导入并正常工作。
 */
describe("viz store", () => {
	beforeEach(() => {
		window.localStorage.clear();
	});

	it("constructs safely and cycles modes", async () => {
		const { useVizStore } = await import("../viz");
		expect(useVizStore.getState().mode).toBe("spectrum");

		useVizStore.getState().cycle();
		expect(useVizStore.getState().mode).toBe("scope");

		useVizStore.getState().cycle();
		expect(useVizStore.getState().mode).toBe("off");

		useVizStore.getState().setMode("spectrum");
		expect(useVizStore.getState().mode).toBe("spectrum");
	});

	it("persists mode to localStorage", async () => {
		const { useVizStore } = await import("../viz");
		useVizStore.getState().setMode("scope");
		// zustand persist 的存储格式是 { state, version } 包装。
		const raw = JSON.parse(
			window.localStorage.getItem("ttplayer:viz-mode") ?? "{}",
		) as { state?: { mode?: string } };
		expect(raw.state?.mode).toBe("scope");
	});
});
