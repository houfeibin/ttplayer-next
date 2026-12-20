import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import { toast } from "@/stores/toast";
import { type HistoryEntry, historyClear, historyGetRecent } from "@/utils/ipc";
import { logWarn } from "@/utils/logger";
import styles from "../SettingsPanel.module.css";

function formatListened(ms: number): string {
	const totalSec = Math.round(ms / 1000);
	const min = Math.floor(totalSec / 60);
	const sec = totalSec % 60;
	return min > 0 ? `${min} 分 ${sec} 秒` : `${sec} 秒`;
}

function formatPlayedAt(epochMs: number): string {
	const d = new Date(epochMs);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 设置面板「历史」区块（阶段 4.2）：只读最近播放列表 + 清空按钮。 */
export default function HistorySection() {
	const [entries, setEntries] = useState<HistoryEntry[]>([]);
	const [confirming, setConfirming] = useState(false);

	useEffect(() => {
		historyGetRecent(200)
			.then(setEntries)
			.catch((e) => logWarn("historyGetRecent", e));
	}, []);

	const handleClear = useCallback(async () => {
		if (!confirming) {
			setConfirming(true);
			return;
		}
		try {
			await historyClear();
			setEntries([]);
			toast.info("播放历史已清空");
		} catch (e) {
			logWarn("historyClear", e);
			toast.warn("清空播放历史失败");
		} finally {
			setConfirming(false);
		}
	}, [confirming]);

	return (
		<div className={styles.section}>
			<div className={styles.row}>
				<span className={styles.label}>最近播放</span>
				<button
					type="button"
					className={styles.addServerBtn}
					onClick={() => void handleClear()}
				>
					{confirming ? "确认清空？" : "清空历史"}
				</button>
			</div>
			{entries.length === 0 ? (
				<div className={styles.row}>
					<span className={styles.muted}>
						暂无播放记录。播放进度超过曲目长度一半的歌曲会被记录（仅保存在本地）。
					</span>
				</div>
			) : (
				<div className={styles.historyList}>
					{entries.map((e) => (
						<div key={`${e.path}-${e.playedAt}`} className={styles.historyItem}>
							<span className={styles.historyTitle}>
								<span className={styles.historyIcon}>
									<Icon name="music" size={12} />
								</span>
								{e.title || e.path.split(/[/\\]/).pop() || e.path}
							</span>
							<span className={styles.historyArtist}>{e.artist || "—"}</span>
							<span className={styles.historyMeta}>
								{formatListened(e.durationListenedMs)}
							</span>
							<span className={styles.historyMeta}>
								{formatPlayedAt(e.playedAt)}
							</span>
						</div>
					))}
				</div>
			)}
			{confirming && (
				<div className={styles.row}>
					<span className={styles.muted}>
						再次点击"确认清空"将真正删除本地历史文件内容。
					</span>
				</div>
			)}
		</div>
	);
}
