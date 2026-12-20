use super::AudioProcessor;
/// ReplayGain processor: applies track/album gain during decoding.
///
/// ReplayGain stores gain as dB relative to a reference level of 89 dB SPL.
/// Conversion: linear_gain = 10^(gain_dB / 20)
///
/// This sits as the FIRST processor in the DSP chain (before EQ and volume),
/// so subsequent EQ bands still see the normalized signal.
use crate::buffer::AudioBuffer;

/// Apply ReplayGain if available. Ignores if gain is near 0 dB.
pub struct ReplayGainProcessor {
    linear_gain: f32,
    gain_db: f32,
    enabled: bool,
}

impl ReplayGainProcessor {
    pub fn new() -> Self {
        Self {
            linear_gain: 1.0,
            gain_db: 0.0,
            enabled: false,
        }
    }

    /// Set gain from a ReplayGainInfo, preferring track_gain over album_gain
    pub fn set_from_rg(&mut self, rg: &tt_common::ReplayGainInfo) {
        self.gain_db = if rg.track_gain.abs() > 0.01 {
            rg.track_gain as f32
        } else if rg.album_gain.abs() > 0.01 {
            rg.album_gain as f32
        } else {
            0.0
        };
        self.linear_gain = 10.0_f32.powf(self.gain_db / 20.0);
        self.enabled = self.gain_db.abs() > 0.01;
    }

    /// Direct dB gain set
    pub fn set_gain_db(&mut self, db: f32) {
        self.gain_db = db;
        self.linear_gain = 10.0_f32.powf(db / 20.0);
        self.enabled = db.abs() > 0.01;
    }

    pub fn gain_db(&self) -> f32 {
        self.gain_db
    }
}

impl AudioProcessor for ReplayGainProcessor {
    fn name(&self) -> &'static str {
        "replay_gain"
    }
    fn process(&mut self, buffer: &mut AudioBuffer) -> anyhow::Result<()> {
        if !self.enabled {
            return Ok(());
        }
        for ch in buffer.data.iter_mut() {
            for sample in ch.iter_mut() {
                *sample *= self.linear_gain;
            }
        }
        Ok(())
    }
    fn reset(&mut self) {
        self.linear_gain = 1.0;
        self.gain_db = 0.0;
        self.enabled = false;
    }
    fn enabled(&self) -> bool {
        self.enabled
    }
    fn set_enabled(&mut self, e: bool) {
        self.enabled = e;
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::buffer::AudioBuffer;
    use tt_common::ReplayGainInfo;

    fn filled_buffer(channels: u16, frames: usize, value: f32) -> AudioBuffer {
        let mut buf = AudioBuffer::new(channels, frames, 44100);
        for ch in buf.data.iter_mut() {
            ch.fill(value);
        }
        buf
    }

    #[test]
    fn new_processor_is_disabled_flat() {
        let p = ReplayGainProcessor::new();
        assert!(!p.enabled());
        assert_eq!(p.gain_db(), 0.0);
    }

    #[test]
    fn zero_gain_stays_disabled() {
        let mut p = ReplayGainProcessor::new();
        p.set_gain_db(0.0);
        assert!(!p.enabled());
        assert_eq!(p.gain_db(), 0.0);
    }

    #[test]
    fn positive_gain_boosts_signal() {
        let mut p = ReplayGainProcessor::new();
        p.set_gain_db(6.02); // ≈ ×2 linear
        assert!(p.enabled());
        let mut buf = filled_buffer(2, 32, 0.25);
        p.process(&mut buf).unwrap();
        let expected = 0.25 * 10.0_f32.powf(6.02 / 20.0);
        for ch in &buf.data {
            for &s in ch {
                assert!((s - expected).abs() < 1e-4, "boosted sample {s}");
            }
        }
    }

    #[test]
    fn negative_gain_attenuates_signal() {
        let mut p = ReplayGainProcessor::new();
        p.set_gain_db(-6.02);
        let mut buf = filled_buffer(1, 16, 0.5);
        p.process(&mut buf).unwrap();
        let expected = 0.5 * 10.0_f32.powf(-6.02 / 20.0);
        for &s in &buf.data[0] {
            assert!((s - expected).abs() < 1e-4);
        }
    }

    #[test]
    fn disabled_processor_is_passthrough() {
        let mut p = ReplayGainProcessor::new();
        p.set_enabled(false);
        let mut buf = filled_buffer(2, 16, 0.7);
        p.process(&mut buf).unwrap();
        for ch in &buf.data {
            for &s in ch {
                assert_eq!(s, 0.7, "disabled ReplayGain must not modify audio");
            }
        }
    }

    #[test]
    fn set_from_rg_prefers_track_gain() {
        let mut p = ReplayGainProcessor::new();
        let rg = ReplayGainInfo {
            track_gain: -3.0,
            track_peak: 1.0,
            album_gain: -6.0,
            album_peak: 1.0,
        };
        p.set_from_rg(&rg);
        assert_eq!(p.gain_db(), -3.0);
        assert!(p.enabled());
    }

    #[test]
    fn set_from_rg_falls_back_to_album_gain() {
        let mut p = ReplayGainProcessor::new();
        let rg = ReplayGainInfo {
            track_gain: 0.0,
            track_peak: 1.0,
            album_gain: -6.0,
            album_peak: 1.0,
        };
        p.set_from_rg(&rg);
        assert_eq!(p.gain_db(), -6.0);
    }

    #[test]
    fn set_from_rg_disables_when_both_zero() {
        let mut p = ReplayGainProcessor::new();
        let rg = ReplayGainInfo {
            track_gain: 0.0,
            track_peak: 0.0,
            album_gain: 0.0,
            album_peak: 0.0,
        };
        p.set_from_rg(&rg);
        assert!(!p.enabled());
    }

    #[test]
    fn set_from_rg_treats_tiny_gain_as_zero() {
        // |gain| <= 0.01 dB is treated as "no gain" (rounding noise guard).
        let mut p = ReplayGainProcessor::new();
        let rg = ReplayGainInfo {
            track_gain: 0.005,
            track_peak: 1.0,
            album_gain: -6.0,
            album_peak: 1.0,
        };
        p.set_from_rg(&rg);
        // Track gain below threshold → falls through to album gain.
        assert_eq!(p.gain_db(), -6.0);
    }

    #[test]
    fn reset_restores_flat_state() {
        let mut p = ReplayGainProcessor::new();
        p.set_gain_db(5.0);
        p.reset();
        assert!(!p.enabled());
        assert_eq!(p.gain_db(), 0.0);
    }
}
