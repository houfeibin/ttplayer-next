import { Icon } from "@/components/icon";
import { useVizStore, type VizMode } from "@/stores/viz";
import Scope from "./Scope";
import Spectrum from "./Spectrum";
import styles from "./Visualization.module.css";

const MODE_ICON: Record<VizMode, "equalizer" | "scope" | "eyeOff"> = {
	spectrum: "equalizer",
	scope: "scope",
	off: "eyeOff",
};

const MODE_LABEL: Record<VizMode, string> = {
	spectrum: "频谱",
	scope: "示波器",
	off: "关闭",
};

/**
 * 主界面可视化（阶段 4.4）：频谱 / 示波器 / 关闭 三态。
 *
 * 右下角小按钮循环切换（持久化到 localStorage；切到示波器时通知后端
 * 开启 scope payload 字段，切走即关闭）。off 时不渲染任何画布。
 */
export default function Visualization() {
	const mode = useVizStore((s) => s.mode);
	const cycle = useVizStore((s) => s.cycle);

	return (
		<div className={styles.wrap}>
			{mode === "spectrum" && <Spectrum />}
			{mode === "scope" && <Scope />}
			<button
				type="button"
				className={styles.switcher}
				onClick={cycle}
				title={`可视化: ${MODE_LABEL[mode]}（点击切换 频谱 → 示波器 → 关闭）`}
				aria-label={`切换可视化，当前 ${MODE_LABEL[mode]}`}
			>
				<Icon name={MODE_ICON[mode]} size={12} />
			</button>
		</div>
	);
}
