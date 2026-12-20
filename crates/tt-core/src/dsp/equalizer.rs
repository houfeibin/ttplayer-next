use super::AudioProcessor;
/// 10-band graphic equalizer with biquad IIR filters
///
/// ISO standard center frequencies: 31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz
use crate::buffer::AudioBuffer;
use crate::dsp::biquad::BiquadFilter;

const EQ_BAND_COUNT: usize = 10;

/// ISO 10-band center frequencies
pub const EQ_CENTER_FREQS: [f64; EQ_BAND_COUNT] = [
    31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

/// 10-band equalizer
pub struct Equalizer {
    bands: [BiquadFilter; EQ_BAND_COUNT],
    /// Gain per band in dB (-12 to +12)
    band_gains: [f64; EQ_BAND_COUNT],
    /// Preamp gain in dB (-12 to +12)
    preamp: f64,
    sample_rate: f64,
    channels: u16,
    enabled: bool,
}

impl Equalizer {
    pub fn new(sample_rate: f64) -> Self {
        let bands = std::array::from_fn(|i| {
            BiquadFilter::new_peaking(sample_rate, EQ_CENTER_FREQS[i], 0.7, 0.0)
        });
        Self {
            bands,
            band_gains: [0.0f64; EQ_BAND_COUNT],
            preamp: 0.0,
            sample_rate,
            // 0 = "unconfigured": first process() call reconciles against the
            // buffer's channel count and allocates per-band state.
            channels: 0,
            enabled: true,
        }
    }

    /// Set gain for a band (0..=9), dB range [-12.0, 12.0]
    pub fn set_band_gain(&mut self, band: usize, gain_db: f64) {
        let clamped = gain_db.clamp(-12.0, 12.0);
        self.band_gains[band] = clamped;
        self.bands[band].set_gain(clamped);
    }

    /// Get current gain for a band
    pub fn band_gain(&self, band: usize) -> f64 {
        self.band_gains[band]
    }

    /// Set preamp gain in dB
    pub fn set_preamp(&mut self, gain_db: f64) {
        self.preamp = gain_db.clamp(-12.0, 12.0);
    }

    pub fn preamp(&self) -> f64 {
        self.preamp
    }

    /// Reset all bands to flat (0 dB)
    pub fn reset(&mut self) {
        for i in 0..EQ_BAND_COUNT {
            self.set_band_gain(i, 0.0);
        }
        self.preamp = 0.0;
    }

    fn reconfigure_channels(&mut self, channels: u16) {
        self.channels = channels;
        for band in &mut self.bands {
            band.set_channels(channels);
        }
    }
}

impl AudioProcessor for Equalizer {
    fn name(&self) -> &'static str {
        "equalizer"
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }

    fn enabled(&self) -> bool {
        self.enabled
    }
    fn set_enabled(&mut self, en: bool) {
        self.enabled = en;
    }

    fn set_sample_rate(&mut self, rate: u32) {
        self.sample_rate = rate as f64;
        for band in &mut self.bands {
            band.set_sample_rate(rate as f64);
        }
    }

    fn set_channels(&mut self, channels: u16) {
        self.reconfigure_channels(channels);
    }

    fn process(&mut self, buffer: &mut AudioBuffer) -> anyhow::Result<()> {
        if !self.enabled {
            return Ok(());
        }

        // Ensure state matches buffer channel count
        let ch = buffer.channels as usize;
        if ch != self.channels as usize {
            self.reconfigure_channels(buffer.channels);
        }

        // Apply preamp (linear scale)
        let preamp_lin = f64::powf(10.0, self.preamp / 20.0) as f32;

        for (ci, channel) in buffer.data.iter_mut().enumerate() {
            for sample in channel.iter_mut() {
                let mut val = *sample;
                // Apply each band
                for band in &mut self.bands {
                    val = band.process_sample(ci, val);
                }
                *sample = val * preamp_lin;
            }
        }

        Ok(())
    }

    fn reset(&mut self) {
        self.bands.iter_mut().for_each(|b| b.reset_state());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::buffer::AudioBuffer;

    #[test]
    fn new_eq_has_ten_flat_bands() {
        let eq = Equalizer::new(44100.0);
        assert_eq!(EQ_CENTER_FREQS.len(), 10);
        for i in 0..10 {
            assert_eq!(eq.band_gain(i), 0.0);
        }
        assert_eq!(eq.preamp(), 0.0);
        assert!(eq.enabled());
    }

    #[test]
    fn set_band_gain_clamps_to_plus_minus_12_db() {
        let mut eq = Equalizer::new(44100.0);
        eq.set_band_gain(0, 20.0);
        eq.set_band_gain(1, -20.0);
        eq.set_band_gain(2, 5.0);
        assert_eq!(eq.band_gain(0), 12.0);
        assert_eq!(eq.band_gain(1), -12.0);
        assert_eq!(eq.band_gain(2), 5.0);
    }

    #[test]
    fn set_preamp_clamps_to_plus_minus_12_db() {
        let mut eq = Equalizer::new(44100.0);
        eq.set_preamp(30.0);
        assert_eq!(eq.preamp(), 12.0);
        eq.set_preamp(-30.0);
        assert_eq!(eq.preamp(), -12.0);
    }

    #[test]
    fn reset_clears_bands_and_preamp() {
        let mut eq = Equalizer::new(44100.0);
        eq.set_band_gain(3, 8.0);
        eq.set_band_gain(7, -5.0);
        eq.set_preamp(3.0);
        eq.reset();
        for i in 0..10 {
            assert_eq!(eq.band_gain(i), 0.0);
        }
        assert_eq!(eq.preamp(), 0.0);
    }

    #[test]
    fn disabled_eq_is_passthrough() {
        let mut eq = Equalizer::new(44100.0);
        eq.set_enabled(false);
        eq.set_band_gain(4, 12.0);
        eq.set_preamp(12.0);
        let mut buf = AudioBuffer::new(2, 128, 44100);
        for ch in &mut buf.data {
            ch.fill(0.25);
        }
        eq.process(&mut buf).unwrap();
        for ch in &buf.data {
            for &s in ch {
                assert_eq!(s, 0.25, "disabled EQ must not modify audio");
            }
        }
    }

    #[test]
    fn preamp_scales_linearly_per_sample() {
        // Preamp multiplies AFTER the band chain, so for any input the ratio
        // between two preamp settings is exactly their linear gain ratio —
        // including the filter transient. This makes the assertion exact.
        let input: Vec<f32> = (0..128).map(|i| 0.1 * (i as f32).sin() + 0.2).collect();

        let mut eq_flat = Equalizer::new(44100.0);
        eq_flat.set_preamp(0.0);
        let mut buf_a = AudioBuffer::new(1, 128, 44100);
        buf_a.data[0].copy_from_slice(&input);
        eq_flat.process(&mut buf_a).unwrap();

        let mut eq_minus6 = Equalizer::new(44100.0);
        eq_minus6.set_preamp(-6.02);
        let mut buf_b = AudioBuffer::new(1, 128, 44100);
        buf_b.data[0].copy_from_slice(&input);
        eq_minus6.process(&mut buf_b).unwrap();

        let ratio = 10.0_f32.powf(-6.02 / 20.0);
        for i in 0..128 {
            assert!(
                (buf_b.data[0][i] - ratio * buf_a.data[0][i]).abs() < 1e-4,
                "preamp ratio mismatch at sample {i}"
            );
        }
    }

    #[test]
    fn flat_eq_is_passthrough_after_settling() {
        // All 10 bands at 0 dB → each is an all-pass (verified in biquad tests).
        // After the slowest band (31 Hz) settles, output must match input.
        let mut eq = Equalizer::new(44100.0);
        let mut buf = AudioBuffer::new(2, 4096, 44100);
        for (i, ch) in buf.data.iter_mut().enumerate() {
            for (j, s) in ch.iter_mut().enumerate() {
                *s = (i as f32 + 1.0) * ((j as f32 * 0.05).sin());
            }
        }
        let original = buf.clone();
        eq.process(&mut buf).unwrap();
        for (ci, ch) in buf.data.iter().enumerate() {
            for j in (2048..4096).step_by(8) {
                let diff = (ch[j] - original.data[ci][j]).abs();
                assert!(diff < 0.02, "flat EQ deviated at ch{ci} sample {j}: {diff}");
            }
        }
    }

    #[test]
    fn process_reconfigures_channel_count() {
        let mut eq = Equalizer::new(44100.0);
        eq.set_channels(2);
        let mut buf = AudioBuffer::new(3, 64, 44100); // jump to 3ch mid-stream
        for ch in &mut buf.data {
            ch.fill(0.1);
        }
        eq.process(&mut buf).unwrap();
        assert_eq!(eq.channels, 3);
    }
}
