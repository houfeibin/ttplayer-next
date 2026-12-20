/// IIR Biquad filter (Direct Form I)
///
/// Transfer function:
///   H(z) = (b0 + b1*z^-1 + b2*z^-2) / (1 + a1*z^-1 + a2*z^-2)
///
/// Supports: peaking EQ, low-shelf, high-shelf, low-pass, high-pass
#[derive(Debug, Clone)]
pub struct BiquadFilter {
    // Coefficients
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,

    // State (per channel, allocated lazily)
    x1: Vec<f64>,
    x2: Vec<f64>,
    y1: Vec<f64>,
    y2: Vec<f64>,

    filter_type: BiquadType,
    freq: f64, // Hz
    q: f64,
    gain_db: f64, // dB (peaking/shelf only)
    sample_rate: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum BiquadType {
    Peaking,
    LowShelf,
    HighShelf,
    LowPass,
    HighPass,
}

impl BiquadFilter {
    /// Create a peaking EQ filter (default: flat)
    pub fn new_peaking(sample_rate: f64, freq: f64, q: f64, gain_db: f64) -> Self {
        let mut f = Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            x1: vec![],
            x2: vec![],
            y1: vec![],
            y2: vec![],
            filter_type: BiquadType::Peaking,
            freq,
            q,
            gain_db,
            sample_rate,
        };
        f.recalc();
        f
    }

    pub fn new_low_shelf(sample_rate: f64, freq: f64, q: f64, gain_db: f64) -> Self {
        let mut f = Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            x1: vec![],
            x2: vec![],
            y1: vec![],
            y2: vec![],
            filter_type: BiquadType::LowShelf,
            freq,
            q,
            gain_db,
            sample_rate,
        };
        f.recalc();
        f
    }

    pub fn new_high_shelf(sample_rate: f64, freq: f64, q: f64, gain_db: f64) -> Self {
        let mut f = Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            x1: vec![],
            x2: vec![],
            y1: vec![],
            y2: vec![],
            filter_type: BiquadType::HighShelf,
            freq,
            q,
            gain_db,
            sample_rate,
        };
        f.recalc();
        f
    }

    /// Recalculate coefficients from freq, Q, gain
    pub fn recalc(&mut self) {
        self.recalc_impl();
    }

    fn recalc_impl(&mut self) {
        let f = self.freq;
        let q = self.q.max(0.1);
        let g = self.gain_db;

        // Guard: no-op if freq is outside valid range
        if f <= 1.0 || f >= self.sample_rate * 0.49 {
            self.b0 = 1.0;
            self.b1 = 0.0;
            self.b2 = 0.0;
            self.a1 = 0.0;
            self.a2 = 0.0;
            return;
        }

        let w0 = 2.0 * std::f64::consts::PI * f / self.sample_rate;
        let alpha = w0.sin() / (2.0 * q);

        match self.filter_type {
            BiquadType::Peaking => {
                let a = f64::powf(10.0, g / 40.0); // sqrt of linear gain
                let a_alpha = a * alpha;
                let a_alpha_inv = alpha / a;

                self.b0 = 1.0 + a_alpha;
                self.b1 = -2.0 * w0.cos();
                self.b2 = 1.0 - a_alpha;
                self.a1 = -2.0 * w0.cos();
                self.a2 = 1.0 - a_alpha_inv;

                // Normalize
                let a0 = 1.0 + a_alpha_inv;
                self.b0 /= a0;
                self.b1 /= a0;
                self.b2 /= a0;
                self.a1 = -2.0 * w0.cos() / a0;
                self.a2 = (1.0 - a_alpha_inv) / a0;
            }
            BiquadType::LowShelf => {
                let a = f64::powf(10.0, g / 40.0);
                let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;

                self.b0 = a * ((a + 1.0) - (a - 1.0) * w0.cos() + two_sqrt_a_alpha);
                self.b1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * w0.cos());
                self.b2 = a * ((a + 1.0) - (a - 1.0) * w0.cos() - two_sqrt_a_alpha);
                self.a1 = -2.0 * ((a - 1.0) + (a + 1.0) * w0.cos());
                self.a2 = (a + 1.0) + (a - 1.0) * w0.cos() - two_sqrt_a_alpha;

                let a0 = (a + 1.0) + (a - 1.0) * w0.cos() + two_sqrt_a_alpha;
                self.b0 /= a0;
                self.b1 /= a0;
                self.b2 /= a0;
                self.a1 = -2.0 * ((a - 1.0) + (a + 1.0) * w0.cos()) / a0;
                self.a2 = ((a + 1.0) + (a - 1.0) * w0.cos() - two_sqrt_a_alpha) / a0;
            }
            BiquadType::HighShelf => {
                let a = f64::powf(10.0, g / 40.0);
                let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;

                self.b0 = a * ((a + 1.0) + (a - 1.0) * w0.cos() + two_sqrt_a_alpha);
                self.b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * w0.cos());
                self.b2 = a * ((a + 1.0) + (a - 1.0) * w0.cos() - two_sqrt_a_alpha);
                self.a1 = 2.0 * ((a - 1.0) - (a + 1.0) * w0.cos());
                self.a2 = (a + 1.0) - (a - 1.0) * w0.cos() - two_sqrt_a_alpha;

                let a0 = (a + 1.0) - (a - 1.0) * w0.cos() + two_sqrt_a_alpha;
                self.b0 /= a0;
                self.b1 /= a0;
                self.b2 /= a0;
                self.a1 = 2.0 * ((a - 1.0) - (a + 1.0) * w0.cos()) / a0;
                self.a2 = ((a + 1.0) - (a - 1.0) * w0.cos() - two_sqrt_a_alpha) / a0;
            }
            BiquadType::LowPass => {
                self.b0 = (1.0 - w0.cos()) / 2.0;
                self.b1 = 1.0 - w0.cos();
                self.b2 = (1.0 - w0.cos()) / 2.0;
                self.a1 = -2.0 * w0.cos();
                self.a2 = 1.0 - alpha;

                let a0 = 1.0 + alpha;
                self.b0 /= a0;
                self.b1 /= a0;
                self.b2 /= a0;
                self.a1 = -2.0 * w0.cos() / a0;
                self.a2 = (1.0 - alpha) / a0;
            }
            BiquadType::HighPass => {
                self.b0 = (1.0 + w0.cos()) / 2.0;
                self.b1 = -(1.0 + w0.cos());
                self.b2 = (1.0 + w0.cos()) / 2.0;
                self.a1 = -2.0 * w0.cos();
                self.a2 = 1.0 - alpha;

                let a0 = 1.0 + alpha;
                self.b0 /= a0;
                self.b1 /= a0;
                self.b2 /= a0;
                self.a1 = -2.0 * w0.cos() / a0;
                self.a2 = (1.0 - alpha) / a0;
            }
        }
    }

    /// Process one sample for one channel (Direct Form I)
    #[inline]
    pub fn process_sample(&mut self, ch: usize, input: f32) -> f32 {
        let x0 = input as f64;
        let y0 = self.b0 * x0 + self.b1 * self.x1[ch] + self.b2 * self.x2[ch]
            - self.a1 * self.y1[ch]
            - self.a2 * self.y2[ch];

        self.x2[ch] = self.x1[ch];
        self.x1[ch] = x0;
        self.y2[ch] = self.y1[ch];
        self.y1[ch] = y0;

        y0 as f32
    }

    /// Ensure state buffers match channel count
    pub fn set_channels(&mut self, channels: u16) {
        let ch = channels as usize;
        if self.x1.len() != ch {
            self.x1 = vec![0.0f64; ch];
            self.x2 = vec![0.0f64; ch];
            self.y1 = vec![0.0f64; ch];
            self.y2 = vec![0.0f64; ch];
        }
    }

    pub fn reset_state(&mut self) {
        for v in &mut self.x1 {
            *v = 0.0;
        }
        for v in &mut self.x2 {
            *v = 0.0;
        }
        for v in &mut self.y1 {
            *v = 0.0;
        }
        for v in &mut self.y2 {
            *v = 0.0;
        }
    }

    pub fn set_freq(&mut self, freq: f64) {
        self.freq = freq;
        self.recalc();
    }
    pub fn set_q(&mut self, q: f64) {
        self.q = q;
        self.recalc();
    }
    pub fn set_gain(&mut self, gain_db: f64) {
        self.gain_db = gain_db;
        self.recalc();
    }
    pub fn set_sample_rate(&mut self, sr: f64) {
        self.sample_rate = sr;
        self.recalc();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db_to_lin(db: f64) -> f64 {
        10.0_f64.powf(db / 20.0)
    }

    /// Compute the magnitude response |H(e^{jw})| at `freq` Hz from the
    /// current coefficients, by direct evaluation of the transfer function.
    fn magnitude_at(f: &BiquadFilter, freq: f64) -> f64 {
        let w = 2.0 * std::f64::consts::PI * freq / f.sample_rate;
        let (c1, s1) = (w.cos(), w.sin());
        let (c2, s2) = ((2.0 * w).cos(), (2.0 * w).sin());

        let num_re = f.b0 + f.b1 * c1 + f.b2 * c2;
        let num_im = -f.b1 * s1 - f.b2 * s2;
        let den_re = 1.0 + f.a1 * c1 + f.a2 * c2;
        let den_im = -f.a1 * s1 - f.a2 * s2;

        (num_re * num_re + num_im * num_im).sqrt() / (den_re * den_re + den_im * den_im).sqrt()
    }

    #[test]
    fn peaking_zero_gain_is_flat() {
        let f = BiquadFilter::new_peaking(44100.0, 1000.0, 0.7, 0.0);
        for freq in [20.0, 1000.0, 10000.0] {
            let mag = magnitude_at(&f, freq);
            assert!(
                (mag - 1.0).abs() < 1e-3,
                "0 dB peaking not flat at {freq} Hz: {mag}"
            );
        }
    }

    #[test]
    fn peaking_gain_matches_center_boost() {
        let f = BiquadFilter::new_peaking(44100.0, 1000.0, 0.7, 6.0);
        let center = magnitude_at(&f, 1000.0);
        assert!(
            (center - db_to_lin(6.0)).abs() < 0.1,
            "peaking center gain {center}, expected ~{}",
            db_to_lin(6.0)
        );
        // Away from the center the peaking filter approaches unity gain.
        let low = magnitude_at(&f, 30.0);
        assert!((low - 1.0).abs() < 0.05, "DC-side gain {low}");
    }

    #[test]
    fn peaking_cut_matches_center_attenuation() {
        let f = BiquadFilter::new_peaking(44100.0, 1000.0, 0.7, -6.0);
        let center = magnitude_at(&f, 1000.0);
        assert!(
            (center - db_to_lin(-6.0)).abs() < 0.1,
            "peaking center gain {center}, expected ~{}",
            db_to_lin(-6.0)
        );
    }

    #[test]
    fn low_shelf_boosts_bass_and_leaves_treble() {
        let f = BiquadFilter::new_low_shelf(44100.0, 300.0, 0.707, 6.0);
        let low = magnitude_at(&f, 50.0);
        let high = magnitude_at(&f, 10000.0);
        assert!(
            (low - db_to_lin(6.0)).abs() < 0.1,
            "bass gain {low}, expected ~{}",
            db_to_lin(6.0)
        );
        assert!((high - 1.0).abs() < 0.1, "treble gain {high}");
    }

    #[test]
    fn high_shelf_boosts_treble_and_leaves_bass() {
        let f = BiquadFilter::new_high_shelf(44100.0, 3000.0, 0.707, 6.0);
        let low = magnitude_at(&f, 50.0);
        let high = magnitude_at(&f, 12000.0);
        assert!((low - 1.0).abs() < 0.1, "bass gain {low}");
        assert!(
            (high - db_to_lin(6.0)).abs() < 0.1,
            "treble gain {high}, expected ~{}",
            db_to_lin(6.0)
        );
    }

    #[test]
    fn invalid_frequency_guard_degrades_to_passthrough() {
        // freq <= 1.0 is outside the valid range → coefficients must be passthrough.
        let mut f = BiquadFilter::new_peaking(44100.0, 0.5, 0.7, 6.0);
        f.recalc();
        assert_eq!(f.b0, 1.0);
        assert_eq!(f.b1, 0.0);
        assert_eq!(f.b2, 0.0);
        assert_eq!(f.a1, 0.0);
        assert_eq!(f.a2, 0.0);

        f.set_channels(1);
        let out: Vec<f32> = (0..8).map(|_| f.process_sample(0, 0.5)).collect();
        assert!(
            out.iter().all(|&y| (y - 0.5).abs() < 1e-6),
            "passthrough deviated: {out:?}"
        );
    }

    #[test]
    fn frequency_response_is_consistent_across_sample_rates() {
        // A 1 kHz 6 dB peaking filter must produce the same *frequency*
        // response regardless of the host sample rate: the magnitude at
        // 1 kHz is +6 dB and at DC is unity for 44.1/48/96 kHz alike.
        for sr in [44100.0f64, 48000.0, 96000.0] {
            let f = BiquadFilter::new_peaking(sr, 1000.0, 0.7, 6.0);
            let center = magnitude_at(&f, 1000.0);
            assert!(
                (center - db_to_lin(6.0)).abs() < 0.1,
                "sample rate {sr}: center gain {center}"
            );
            let low = magnitude_at(&f, 30.0);
            assert!(
                (low - 1.0).abs() < 0.05,
                "sample rate {sr}: DC-side gain {low}"
            );
        }
    }

    #[test]
    fn process_sample_reaches_steady_state_for_dc() {
        // A 0 dB peaking filter is a pure passthrough for DC (magnitude 1.0);
        // after the settling transient the output must equal the input.
        let mut f = BiquadFilter::new_peaking(48000.0, 2000.0, 0.7, 0.0);
        f.set_channels(1);
        let mut last = 0.0f32;
        for _ in 0..512 {
            last = f.process_sample(0, 0.75);
        }
        assert!(
            (last - 0.75).abs() < 1e-3,
            "steady-state DC deviated: {last}"
        );
    }

    #[test]
    fn reset_state_zeroes_filter_state() {
        let mut f = BiquadFilter::new_peaking(44100.0, 1000.0, 0.7, 6.0);
        f.set_channels(2);
        for _ in 0..16 {
            let _ = f.process_sample(0, 1.0);
            let _ = f.process_sample(1, -1.0);
        }
        assert!(
            f.x1.iter().any(|&v| v != 0.0) && f.y1.iter().any(|&v| v != 0.0),
            "precondition: state should be nonzero"
        );
        f.reset_state();
        assert!(f.x1.iter().all(|&v| v == 0.0));
        assert!(f.x2.iter().all(|&v| v == 0.0));
        assert!(f.y1.iter().all(|&v| v == 0.0));
        assert!(f.y2.iter().all(|&v| v == 0.0));
    }

    #[test]
    fn set_channels_allocates_per_channel_state() {
        let mut f = BiquadFilter::new_peaking(44100.0, 1000.0, 0.7, 0.0);
        f.set_channels(2);
        assert_eq!(f.x1.len(), 2);
        // Each channel processes independently.
        let out0 = f.process_sample(0, 0.1);
        let out1 = f.process_sample(1, -0.1);
        assert_eq!(out0, out1.abs()); // symmetric input → symmetric (passthrough) output
    }
}
