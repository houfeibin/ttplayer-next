use super::AudioProcessor;
/// Fade in/out processor with optional crossfade support.
///
/// Operates on interleaved f32 samples in the AudioBuffer.
/// Uses cosine ramp (1-cos/2) for smooth, natural-sounding transitions.
///
/// State machine:
///   Off → FadeIn(frames) → Off
///   Playing → FadeOut(frames) → Off
///   Crossfade: overlap two AudioBuffers with complementary ramps
use crate::buffer::AudioBuffer;

// ── timing constants (samples @ 44100 Hz) ───────────────────

/// Default fade-in duration: 50ms = ~2205 samples at 44.1k
pub const FADE_IN_DURATION_SAMPLES: usize = 2205;

/// Default fade-out duration: 200ms = ~8820 samples at 44.1k (for stop/seek)
pub const FADE_OUT_DURATION_SAMPLES: usize = 8820;

/// Default crossfade duration: 2s = ~88200 samples at 44.1k (for track transitions)
pub const CROSSFADE_DURATION_SAMPLES: usize = 88200;

// ── fade state ──────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum FadeKind {
    Off,
    FadeIn,
    FadeOut,
}

#[derive(Debug, Clone, Copy)]
pub struct FadeState {
    pub kind: FadeKind,
    /// Total frames in this ramp
    pub total: usize,
    /// Frames already processed
    pub elapsed: usize,
}

impl FadeState {
    pub fn is_active(&self) -> bool {
        self.kind != FadeKind::Off
    }
    pub fn progress(&self) -> f32 {
        if self.total == 0 {
            1.0
        } else {
            (self.elapsed as f32 / self.total as f32).clamp(0.0, 1.0)
        }
    }
    pub fn ramp_up(&self) -> f32 {
        cosine_ramp_up(self.progress())
    }
    pub fn ramp_down(&self) -> f32 {
        cosine_ramp_down(self.progress())
    }
}

// ── cosine ramp helpers ─────────────────────────────────────

/// Cosine ease-in: 0→1, slow start, fast end
#[inline]
fn cosine_ramp_up(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    1.0 - (t * std::f32::consts::PI * 0.5).cos()
}

/// Cosine ease-out: 1→0, fast start, slow end
#[inline]
fn cosine_ramp_down(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    (t * std::f32::consts::PI * 0.5).cos()
}

// ── FadeProcessor ───────────────────────────────────────────

/// Handles fade-in, fade-out, and crossfade transitions.
/// Placed AFTER Volume in DspChain so RG+EQ+Volume are already applied.
pub struct FadeProcessor {
    /// Current fade (None = Off)
    state: Option<FadeState>,
    sample_rate: u32,
    channels: u16,
    enabled: bool,
}

impl FadeProcessor {
    pub fn new() -> Self {
        Self {
            state: None,
            sample_rate: 44100,
            channels: 2,
            enabled: true,
        }
    }

    /// Trigger fade-in (e.g. on track start)
    pub fn fade_in(&mut self, duration_ms: Option<u32>) {
        let ms = duration_ms.unwrap_or(50);
        let total = (self.sample_rate as u64 * ms as u64 / 1000) as usize * self.channels as usize;
        self.state = Some(FadeState {
            kind: FadeKind::FadeIn,
            total,
            elapsed: 0,
        });
    }

    /// Trigger fade-out (e.g. on stop/seek)
    pub fn fade_out(&mut self, duration_ms: Option<u32>) {
        let ms = duration_ms.unwrap_or(200);
        let total = (self.sample_rate as u64 * ms as u64 / 1000) as usize * self.channels as usize;
        self.state = Some(FadeState {
            kind: FadeKind::FadeOut,
            total,
            elapsed: 0,
        });
    }

    /// Whether a fade is currently in progress
    pub fn fading(&self) -> bool {
        self.state.as_ref().map(|s| s.is_active()).unwrap_or(false)
    }

    /// Cancel any active fade
    pub fn cancel(&mut self) {
        self.state = None;
    }
}

impl AudioProcessor for FadeProcessor {
    fn name(&self) -> &'static str {
        "fade"
    }
    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }

    fn process(&mut self, buffer: &mut AudioBuffer) -> anyhow::Result<()> {
        if !self.enabled {
            // Disabled fades are a strict passthrough — drop any pending fade.
            self.state = None;
            return Ok(());
        }
        let Some(ref mut state) = self.state else {
            return Ok(());
        };
        if !state.is_active() {
            return Ok(());
        }

        let total = state.total;
        let n_frames = buffer.frames;
        let n_channels = buffer.channels as usize;

        match state.kind {
            FadeKind::FadeIn => {
                for frame in 0..n_frames {
                    let sample_idx = state.elapsed + frame * n_channels;
                    if sample_idx >= total {
                        break;
                    }
                    let t = sample_idx as f32 / total as f32;
                    let gain = cosine_ramp_up(t);
                    for ch in 0..n_channels {
                        buffer.data[ch][frame] *= gain;
                    }
                }
            }
            FadeKind::FadeOut => {
                for frame in 0..n_frames {
                    let sample_idx = state.elapsed + frame * n_channels;
                    if sample_idx >= total {
                        // Zero samples past fade end
                        for ch in 0..n_channels {
                            buffer.data[ch][frame] = 0.0;
                        }
                        continue;
                    }
                    let t = sample_idx as f32 / total as f32;
                    let gain = cosine_ramp_down(t);
                    for ch in 0..n_channels {
                        buffer.data[ch][frame] *= gain;
                    }
                }
            }
            FadeKind::Off => {}
        }

        state.elapsed += n_frames * n_channels;
        if state.elapsed >= state.total {
            self.state = None;
        }
        Ok(())
    }

    fn reset(&mut self) {
        self.state = None;
    }

    fn set_sample_rate(&mut self, rate: u32) {
        self.sample_rate = rate;
    }
    fn set_channels(&mut self, ch: u16) {
        self.channels = ch;
    }

    fn enabled(&self) -> bool {
        self.enabled
    }
    fn set_enabled(&mut self, e: bool) {
        self.enabled = e;
    }
}

// ── crossfade utility (static, used externally) ─────────────

/// Mix two equal-length interleaved buffers with complementary cosine ramps.
/// `t` is the crossfade progress 0..1: at t=0.5 both signals at half power.
/// `dst` receives the mixed result; `src_a` is faded out, `src_b` is faded in.
pub fn crossfade_mix(dst: &mut [f32], src_a: &[f32], src_b: &[f32], t: f32) {
    let t = t.clamp(0.0, 1.0);
    let ramp_a = cosine_ramp_down(t);
    let ramp_b = cosine_ramp_up(t);
    for i in 0..dst.len() {
        let a = src_a.get(i).copied().unwrap_or(0.0);
        let b = src_b.get(i).copied().unwrap_or(0.0);
        dst[i] = a * ramp_a + b * ramp_b;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::buffer::AudioBuffer;

    fn constant_buffer(channels: u16, frames: usize, value: f32) -> AudioBuffer {
        let mut buf = AudioBuffer::new(channels, frames, 44100);
        for ch in buf.data.iter_mut() {
            ch.fill(value);
        }
        buf
    }

    #[test]
    fn cosine_ramps_hit_endpoints_and_midpoint() {
        assert_eq!(cosine_ramp_up(0.0), 0.0);
        assert!((cosine_ramp_up(1.0) - 1.0).abs() < 1e-6);
        assert!((cosine_ramp_down(0.0) - 1.0).abs() < 1e-6);
        assert!(
            (cosine_ramp_down(1.0) - 0.0).abs() < 1e-6,
            "f32 cos(π/2) is ~-4.4e-8"
        );

        // At the midpoint: ramp_up = 1 - cos(π/4) ≈ 0.293, ramp_down = cos(π/4) ≈ 0.707.
        let up_mid = 1.0 - (std::f32::consts::PI * 0.25).cos();
        let down_mid = (std::f32::consts::PI * 0.25).cos();
        assert!((cosine_ramp_up(0.5) - up_mid).abs() < 1e-6);
        assert!((cosine_ramp_down(0.5) - down_mid).abs() < 1e-6);
    }

    #[test]
    fn fade_in_ramps_from_silence_then_completes() {
        let mut p = FadeProcessor::new();
        p.set_sample_rate(1000);
        p.set_channels(1);
        p.fade_in(Some(2)); // 2-sample ramp @ 1 kHz mono
        let mut buf = constant_buffer(1, 2, 1.0);
        p.process(&mut buf).unwrap();

        // Sample 0 is at t=0 → gain 0; sample 1 at t=0.5 → gain ≈ 0.293.
        assert!((buf.data[0][0] - 0.0).abs() < 1e-6);
        let expected = 1.0 - (std::f32::consts::PI * 0.25).cos();
        assert!((buf.data[0][1] - expected).abs() < 1e-5);
        assert!(!p.fading(), "fade-in must complete after its duration");
    }

    #[test]
    fn fade_out_ramps_then_forces_silence() {
        let mut p = FadeProcessor::new();
        p.set_sample_rate(1000);
        p.set_channels(1);
        p.fade_out(Some(2)); // 2-sample ramp
        let mut buf = constant_buffer(1, 4, 1.0);
        p.process(&mut buf).unwrap();

        // First sample t=0 → unchanged; second t=0.5 → gain ≈ 0.707.
        assert!((buf.data[0][0] - 1.0).abs() < 1e-6);
        let expected = (std::f32::consts::PI * 0.25).cos();
        assert!((buf.data[0][1] - expected).abs() < 1e-5);
        // Samples past the fade end are forced to silence.
        assert_eq!(buf.data[0][2], 0.0);
        assert_eq!(buf.data[0][3], 0.0);
        assert!(!p.fading());
    }

    #[test]
    fn disabled_fade_is_passthrough() {
        let mut p = FadeProcessor::new();
        p.set_enabled(false);
        p.fade_in(Some(100));
        let mut buf = constant_buffer(2, 64, 0.5);
        p.process(&mut buf).unwrap();
        for ch in &buf.data {
            for &s in ch {
                assert_eq!(s, 0.5, "disabled fade must not modify audio");
            }
        }
    }

    #[test]
    fn cancel_aborts_active_fade() {
        let mut p = FadeProcessor::new();
        p.set_sample_rate(1000);
        p.set_channels(1);
        p.fade_in(Some(10));
        assert!(p.fading());
        p.cancel();
        assert!(!p.fading());
        let mut buf = constant_buffer(1, 4, 1.0);
        p.process(&mut buf).unwrap();
        for &s in &buf.data[0] {
            assert_eq!(s, 1.0, "cancelled fade must not modify audio");
        }
    }

    #[test]
    fn crossfade_mix_weights_sources() {
        let mut dst = [0.0f32; 4];

        // t=0 → pure source A; t=1 → pure source B.
        crossfade_mix(&mut dst, &[1.0f32; 4], &[0.0f32; 4], 0.0);
        assert!((dst[0] - 1.0).abs() < 1e-6, "t=0 must be all source A");
        crossfade_mix(&mut dst, &[1.0f32; 4], &[0.0f32; 4], 1.0);
        assert!((dst[0] - 0.0).abs() < 1e-6, "t=1 must be all source B");

        // At t=0.5 with both sources at unity, the ramps are complementary
        // (ramp_a + ramp_b = 1), so the mixed output is unity.
        crossfade_mix(&mut dst, &[1.0f32; 4], &[1.0f32; 4], 0.5);
        assert!(
            (dst[0] - 1.0).abs() < 1e-6,
            "complementary ramps must sum to 1"
        );
    }

    #[test]
    fn crossfade_mix_handles_short_dst() {
        // `dst` shorter than the sources: only dst.len() is written, no panic.
        let mut dst = [0.0f32; 2];
        crossfade_mix(&mut dst, &[1.0f32; 8], &[1.0f32; 8], 0.5);
        assert!(dst.iter().all(|&v| v > 0.0));
    }

    #[test]
    fn fade_state_progress_clamps() {
        let empty = FadeState {
            kind: FadeKind::FadeIn,
            total: 0,
            elapsed: 0,
        };
        assert_eq!(
            empty.progress(),
            1.0,
            "zero-total state is fully progressed"
        );
        let over = FadeState {
            kind: FadeKind::FadeIn,
            total: 10,
            elapsed: 20,
        };
        assert_eq!(over.progress(), 1.0);
        let fresh = FadeState {
            kind: FadeKind::FadeIn,
            total: 10,
            elapsed: 0,
        };
        assert_eq!(fresh.progress(), 0.0);
    }
}
