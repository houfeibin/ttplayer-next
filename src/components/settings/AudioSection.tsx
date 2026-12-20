import { useEffect, useState } from 'react';
import styles from '../SettingsPanel.module.css';
import { toast } from '@/stores/toast';
import {
  getCurrentOutputDevice,
  getOutputDevices,
  setOutputDevice,
} from '@/utils/ipc';

interface Props {
  volume: number;
  balance: number; // -1.0 .. +1.0
  crossfadeMs: number;
  onVolumeChange: (val: number) => void;
  onBalanceChange: (val: number) => void;
  onCrossfadeChange: (val: number) => void;
}

/** 格式化 balance 显示值：-1.0 → "L100"，0 → "居中"，+0.5 → "R50"。 */
function formatBalance(pan: number): string {
  if (Math.abs(pan) < 0.01) return '居中';
  const pct = Math.round(Math.abs(pan) * 100);
  return `${pan < 0 ? 'L' : 'R'}${pct}`;
}

/** 设置面板「音频」区块：主音量 + 平衡 + 输出设备 + 交叉淡入淡出。 */
export default function AudioSection({
  volume,
  balance,
  crossfadeMs,
  onVolumeChange,
  onBalanceChange,
  onCrossfadeChange,
}: Props) {
  const [devices, setDevices] = useState<string[]>([]);
  const [currentDevice, setCurrentDevice] = useState('');
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    getOutputDevices()
      .then(setDevices)
      .catch((e) => console.warn('[TTPlayer] list output devices failed', e));
    getCurrentOutputDevice()
      .then(setCurrentDevice)
      .catch((e) => console.warn('[TTPlayer] current output device failed', e));
  }, []);

  const handleDeviceChange = async (name: string) => {
    if (switching || name === currentDevice) return;
    setSwitching(true);
    try {
      await setOutputDevice(name);
      setCurrentDevice(name);
      toast.info(name === '' ? '已切换到系统默认输出设备' : `已切换到「${name}」`);
    } catch (e) {
      console.warn('[TTPlayer] switch output device failed', e);
      toast.error('切换输出设备失败');
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className={styles.section}>
      <div className={styles.row}>
        <label className={styles.label}>主音量</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={0}
            max={100}
            value={volume}
            onChange={(e) => onVolumeChange(parseInt(e.target.value))}
            className={styles.slider}
          />
          <span className={styles.value}>{volume}%</span>
        </div>
      </div>
      <div className={styles.row}>
        <label className={styles.label}>平衡</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={-100}
            max={100}
            step={5}
            value={Math.round(balance * 100)}
            onChange={(e) => onBalanceChange(parseInt(e.target.value) / 100)}
            className={styles.slider}
          />
          <span className={styles.value}>{formatBalance(balance)}</span>
        </div>
      </div>
      <div className={styles.row}>
        <label className={styles.label}>输出设备</label>
        <div className={styles.sliderRow}>
          <select
            value={currentDevice}
            disabled={switching || devices.length === 0}
            onChange={(e) => handleDeviceChange(e.target.value)}
            className={styles.slider}
            style={{ flex: 1, padding: '4px 8px' }}
          >
            <option value="">跟随系统默认</option>
            {devices.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className={styles.row}>
        <label className={styles.label}>交叉淡入淡出</label>
        <div className={styles.sliderRow}>
          <input
            type="range"
            min={0}
            max={10000}
            step={500}
            value={crossfadeMs}
            onChange={(e) => onCrossfadeChange(parseInt(e.target.value))}
            className={styles.slider}
          />
          <span className={styles.value}>{(crossfadeMs / 1000).toFixed(1)}s</span>
        </div>
      </div>
    </div>
  );
}
