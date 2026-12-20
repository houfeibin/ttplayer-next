//! 示波器（阶段 4.4）：在输出回调处 tap 最新一帧 PCM（pre-volume，与频谱
//! 同一取样点），环形保存单声道混合，按需降采样为 128 点快照供事件推送。

use std::collections::VecDeque;

use parking_lot::Mutex;

/// Ring capacity in mono samples (~93 ms at 44.1 kHz) — enough for a smooth
/// 128-point waveform snapshot across a few callbacks.
const RING_CAPACITY: usize = 4096;

/// Lock-free-enough PCM tap for the audio callback: the callback pushes the
/// mono-mixed samples into a bounded ring under a `parking_lot` Mutex (the
/// same pattern the spectrum analyzer uses for its feed), while the push
/// thread takes occasional 128-point snapshots.
pub struct ScopeTap {
    ring: Mutex<VecDeque<f32>>,
}

impl ScopeTap {
    pub fn new() -> Self {
        Self {
            ring: Mutex::new(VecDeque::with_capacity(RING_CAPACITY)),
        }
    }

    /// Feed interleaved samples (any channel count; frames are mono-mixed by
    /// averaging). Called from the audio callback with the pre-volume scratch
    /// so the waveform is independent of the output gain.
    pub fn feed_interleaved(&self, data: &[f32], channels: usize) {
        if channels == 0 {
            return;
        }
        let mut ring = self.ring.lock();
        for frame in data.chunks(channels) {
            let mono = frame.iter().sum::<f32>() / frame.len() as f32;
            if ring.len() == RING_CAPACITY {
                ring.pop_front();
            }
            ring.push_back(mono);
        }
    }

    /// Snapshot the ring downsampled to `out_len` points (plan: 128).
    /// Returns zeros when nothing has been fed yet.
    pub fn snapshot(&self, out_len: usize) -> Vec<f32> {
        let ring = self.ring.lock();
        let n = ring.len();
        if n == 0 || out_len == 0 {
            return vec![0.0; out_len];
        }
        (0..out_len)
            .map(|i| {
                let idx = i * n / out_len;
                ring[idx]
            })
            .collect()
    }

    /// Empty the ring (e.g. on stop so a stale waveform isn't re-shown).
    pub fn clear(&self) {
        self.ring.lock().clear();
    }
}

impl Default for ScopeTap {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_downsamples_to_length() {
        let tap = ScopeTap::new();
        let data: Vec<f32> = (0..1000).map(|i| i as f32 * 0.001).collect();
        tap.feed_interleaved(&data, 2);
        let snap = tap.snapshot(128);
        assert_eq!(snap.len(), 128);
        assert!(snap.iter().all(|v| v.is_finite()));
        // Monotonic ramp → first point should be smaller than the last.
        assert!(snap[0] < snap[127]);
    }

    #[test]
    fn ring_keeps_only_latest_samples() {
        let tap = ScopeTap::new();
        // 2×capacity frames (4×capacity interleaved samples) → the ring must
        // evict the first half and hold only the newest frames.
        let data: Vec<f32> = (0..RING_CAPACITY * 4).map(|i| i as f32).collect();
        tap.feed_interleaved(&data, 2);
        let snap = tap.snapshot(4);
        // The ring holds the newest RING_CAPACITY frames; the first snapshot
        // point must be from the later half of the input.
        assert!(*snap.first().unwrap() > (RING_CAPACITY) as f32);
    }

    #[test]
    fn empty_snapshot_is_zeroed() {
        let tap = ScopeTap::new();
        assert_eq!(tap.snapshot(128), vec![0.0; 128]);
    }

    #[test]
    fn clear_resets() {
        let tap = ScopeTap::new();
        tap.feed_interleaved(&[0.5, -0.5, 0.5, -0.5], 2);
        tap.clear();
        assert_eq!(tap.snapshot(8), vec![0.0; 8]);
    }
}
