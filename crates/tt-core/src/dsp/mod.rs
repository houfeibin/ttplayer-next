pub mod biquad;
pub mod crossfade;
pub mod equalizer;
pub mod fade;
pub mod replay_gain;
pub mod scope;
pub mod spectrum;
pub mod surround;

use crate::buffer::AudioBuffer;
pub use equalizer::EQ_CENTER_FREQS;
pub use equalizer::Equalizer;
pub use fade::FadeProcessor;
pub use fade::crossfade_mix;
pub use replay_gain::ReplayGainProcessor;
pub use scope::ScopeTap;
pub use surround::SurroundProcessor;

/// Audio DSP processor trait
pub trait AudioProcessor: Send + Sync {
    fn name(&self) -> &'static str;
    fn process(&mut self, buffer: &mut AudioBuffer) -> anyhow::Result<()>;
    fn reset(&mut self) {}
    fn set_sample_rate(&mut self, _rate: u32) {}
    fn set_channels(&mut self, _channels: u16) {}
    fn enabled(&self) -> bool {
        true
    }
    fn set_enabled(&mut self, _enabled: bool) {}
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any;
}

/// Simple volume + balance control (阶段 2.2).
///
/// Balance uses a linear pan law: it attenuates the opposite channel and
/// never amplifies, so the overall loudness shifts gently instead of
/// clipping. `pan` ∈ [-1.0, +1.0]; 0.0 = center (unity both channels).
pub struct VolumeProcessor {
    gain: f32,
    pan: f32,
}

impl VolumeProcessor {
    pub fn new() -> Self {
        Self {
            gain: 1.0,
            pan: 0.0,
        }
    }

    pub fn set_volume(&mut self, volume: f32) {
        self.gain = volume.clamp(0.0, 2.0);
    }

    pub fn volume(&self) -> f32 {
        self.gain
    }

    pub fn set_pan(&mut self, pan: f32) {
        self.pan = pan.clamp(-1.0, 1.0);
    }

    pub fn pan(&self) -> f32 {
        self.pan
    }

    /// Per-channel gain for the current pan (index 0 = front left, 1 = front
    /// right; channels beyond stereo are untouched).
    #[inline]
    fn channel_gain(&self, channel: usize) -> f32 {
        if self.pan < 0.0 {
            // Panning left: attenuate the right channel.
            if channel == 1 { 1.0 + self.pan } else { 1.0 }
        } else {
            // Panning right: attenuate the left channel.
            if channel == 0 { 1.0 - self.pan } else { 1.0 }
        }
    }
}

impl AudioProcessor for VolumeProcessor {
    fn name(&self) -> &'static str {
        "volume"
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }

    fn process(&mut self, buffer: &mut AudioBuffer) -> anyhow::Result<()> {
        let pan_active = self.pan.abs() > f32::EPSILON;
        if (self.gain - 1.0).abs() < f32::EPSILON && !pan_active {
            return Ok(());
        }
        for (idx, ch) in buffer.data.iter_mut().enumerate() {
            let cg = if pan_active {
                self.channel_gain(idx)
            } else {
                1.0
            };
            if cg == 1.0 {
                for sample in ch.iter_mut() {
                    *sample *= self.gain;
                }
            } else {
                for sample in ch.iter_mut() {
                    *sample *= self.gain * cg;
                }
            }
        }
        Ok(())
    }

    fn reset(&mut self) {
        self.gain = 1.0;
        self.pan = 0.0;
    }
}

/// DSP chain: ReplayGain → EQ → Volume → Surround → Fade
pub struct DspChain {
    processors: Vec<Box<dyn AudioProcessor>>,
}

impl DspChain {
    pub fn new(sample_rate: u32) -> Self {
        Self {
            processors: vec![
                Box::new(ReplayGainProcessor::new()),
                Box::new(Equalizer::new(sample_rate as f64)),
                Box::new(VolumeProcessor::new()),
                Box::new(SurroundProcessor::new()),
                Box::new(FadeProcessor::new()),
            ],
        }
    }

    pub fn process(&mut self, buffer: &mut AudioBuffer) -> anyhow::Result<()> {
        for proc in &mut self.processors {
            if proc.enabled() {
                proc.process(buffer)?;
            }
        }
        Ok(())
    }

    pub fn equalizer(&mut self) -> Option<&mut Equalizer> {
        self.processors
            .iter_mut()
            .find_map(|p| p.as_any_mut().downcast_mut::<Equalizer>())
    }

    pub fn replay_gain(&mut self) -> Option<&mut ReplayGainProcessor> {
        self.processors
            .iter_mut()
            .find_map(|p| p.as_any_mut().downcast_mut::<ReplayGainProcessor>())
    }

    pub fn surround_processor(&mut self) -> Option<&mut SurroundProcessor> {
        self.processors
            .iter_mut()
            .find_map(|p| p.as_any_mut().downcast_mut::<SurroundProcessor>())
    }

    pub fn fade_processor(&mut self) -> Option<&mut FadeProcessor> {
        self.processors
            .iter_mut()
            .find_map(|p| p.as_any_mut().downcast_mut::<FadeProcessor>())
    }

    pub fn volume_processor(&mut self) -> Option<&mut VolumeProcessor> {
        self.processors
            .iter_mut()
            .find_map(|p| p.as_any_mut().downcast_mut::<VolumeProcessor>())
    }

    pub fn set_sample_rate(&mut self, rate: u32) {
        for proc in &mut self.processors {
            proc.set_sample_rate(rate);
        }
    }

    pub fn set_channels(&mut self, channels: u16) {
        for proc in &mut self.processors {
            proc.set_channels(channels);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::buffer::AudioBuffer;

    fn filled_buffer(channels: u16, frames: usize, value: f32) -> AudioBuffer {
        let mut buf = AudioBuffer::new(channels, frames, 44100);
        for ch in buf.data.iter_mut() {
            ch.fill(value);
        }
        buf
    }

    #[test]
    fn volume_processor_scales_and_clamps() {
        let mut v = VolumeProcessor::new();
        assert_eq!(v.volume(), 1.0);

        v.set_volume(0.5);
        let mut buf = filled_buffer(2, 16, 0.8);
        v.process(&mut buf).unwrap();
        for ch in &buf.data {
            for &s in ch {
                assert!((s - 0.4).abs() < 1e-6);
            }
        }

        v.set_volume(5.0);
        assert_eq!(v.volume(), 2.0, "volume clamps to [0, 2]");
        v.set_volume(-1.0);
        assert_eq!(v.volume(), 0.0);
    }

    #[test]
    fn volume_one_is_passthrough() {
        let mut v = VolumeProcessor::new();
        let mut buf = filled_buffer(1, 8, 0.9);
        v.process(&mut buf).unwrap();
        for &s in &buf.data[0] {
            assert_eq!(s, 0.9);
        }
    }

    #[test]
    fn volume_reset_restores_unity() {
        let mut v = VolumeProcessor::new();
        v.set_volume(0.25);
        v.reset();
        assert_eq!(v.volume(), 1.0);
        assert_eq!(v.pan(), 0.0, "reset also recenters balance");
    }

    #[test]
    fn pan_attenuates_opposite_channel_never_amplifies() {
        let mut v = VolumeProcessor::new();

        // Full left: right channel silenced, left untouched.
        v.set_pan(-1.0);
        let mut buf = filled_buffer(2, 8, 0.5);
        v.process(&mut buf).unwrap();
        assert!(
            (buf.data[0][0] - 0.5).abs() < 1e-6,
            "left untouched at pan=-1"
        );
        assert_eq!(buf.data[1][0], 0.0, "right silenced at pan=-1");

        // Full right: mirrored.
        v.set_pan(1.0);
        let mut buf = filled_buffer(2, 8, 0.5);
        v.process(&mut buf).unwrap();
        assert_eq!(buf.data[0][0], 0.0, "left silenced at pan=+1");
        assert!((buf.data[1][0] - 0.5).abs() < 1e-6);

        // Half right: left at half gain, right untouched.
        v.set_pan(0.5);
        let mut buf = filled_buffer(2, 8, 0.5);
        v.process(&mut buf).unwrap();
        assert!((buf.data[0][0] - 0.25).abs() < 1e-6);
        assert!((buf.data[1][0] - 0.5).abs() < 1e-6);

        // Center is passthrough.
        v.set_pan(0.0);
        let mut buf = filled_buffer(2, 8, 0.5);
        v.process(&mut buf).unwrap();
        assert!((buf.data[0][0] - 0.5).abs() < 1e-6);
        assert!((buf.data[1][0] - 0.5).abs() < 1e-6);

        // Pan clamps.
        v.set_pan(5.0);
        assert_eq!(v.pan(), 1.0);
        v.set_pan(-5.0);
        assert_eq!(v.pan(), -1.0);

        // Channels beyond stereo are untouched by pan.
        v.set_pan(-1.0);
        let mut buf = filled_buffer(4, 8, 0.5);
        v.process(&mut buf).unwrap();
        assert_eq!(buf.data[2][0], 0.5, "channel 2 unaffected by pan");
        assert_eq!(buf.data[3][0], 0.5, "channel 3 unaffected by pan");
    }

    #[test]
    fn dsp_chain_has_all_processors() {
        let mut chain = DspChain::new(44100);
        assert!(chain.equalizer().is_some());
        assert!(chain.volume_processor().is_some());
        assert!(chain.replay_gain().is_some());
        assert!(chain.surround_processor().is_some());
        assert!(chain.fade_processor().is_some());
    }

    #[test]
    fn dsp_chain_process_runs_without_error() {
        let mut chain = DspChain::new(44100);
        let mut buf = filled_buffer(2, 512, 0.1);
        chain.process(&mut buf).unwrap();
    }

    #[test]
    fn dsp_chain_volume_halves_output() {
        // Two identical chains differing only in volume: output must scale by
        // exactly 0.5 at every sample (EQ transient cancels out).
        let mut chain_a = DspChain::new(44100);
        chain_a.volume_processor().unwrap().set_volume(1.0);
        let mut buf_a = filled_buffer(2, 2048, 0.4);
        chain_a.process(&mut buf_a).unwrap();

        let mut chain_b = DspChain::new(44100);
        chain_b.volume_processor().unwrap().set_volume(0.5);
        let mut buf_b = filled_buffer(2, 2048, 0.4);
        chain_b.process(&mut buf_b).unwrap();

        for i in (1024..2048).step_by(16) {
            for ch in 0..2 {
                assert!(
                    (buf_b.data[ch][i] - 0.5 * buf_a.data[ch][i]).abs() < 1e-4,
                    "volume 0.5 mismatch at ch{ch} sample {i}"
                );
            }
        }
    }

    #[test]
    fn dsp_chain_set_channels_propagates() {
        let mut chain = DspChain::new(44100);
        chain.set_channels(2);
        chain.set_sample_rate(48000);
        let mut buf = filled_buffer(2, 128, 0.2);
        chain.process(&mut buf).unwrap();
    }
}
