use rustfft::num_complex::Complex;
use rustfft::FftPlanner;

pub const SPECTRUM_BINS: usize = 48;
pub const WAVE_POINTS: usize = 128;
pub const FFT_SIZE: usize = 2048;

#[derive(Debug, Clone)]
pub struct VisFrame {
    pub spectrum: Vec<f32>,
    pub peaks: Vec<f32>,
    pub waveform: Vec<f32>,
    pub peak_l: f32,
    pub peak_r: f32,
}

impl Default for VisFrame {
    fn default() -> Self {
        Self {
            spectrum: vec![0.0; SPECTRUM_BINS],
            peaks: vec![0.0; SPECTRUM_BINS],
            waveform: vec![0.0; WAVE_POINTS],
            peak_l: 0.0,
            peak_r: 0.0,
        }
    }
}

pub struct Visualizer {
    planner: FftPlanner<f32>,
    window: Vec<f32>,
    spectrum: Vec<f32>,
    peaks: Vec<f32>,
    waveform: Vec<f32>,
    peak_l: f32,
    peak_r: f32,
}

impl Visualizer {
    pub fn new() -> Self {
        let mut window = vec![0.0; FFT_SIZE];
        let denom = (FFT_SIZE - 1) as f32;
        for (i, slot) in window.iter_mut().enumerate() {
            *slot = 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / denom).cos();
        }
        Self {
            planner: FftPlanner::new(),
            window,
            spectrum: vec![0.0; SPECTRUM_BINS],
            peaks: vec![0.0; SPECTRUM_BINS],
            waveform: vec![0.0; WAVE_POINTS],
            peak_l: 0.0,
            peak_r: 0.0,
        }
    }

    pub fn reset(&mut self) {
        self.spectrum.fill(0.0);
        self.peaks.fill(0.0);
        self.waveform.fill(0.0);
        self.peak_l = 0.0;
        self.peak_r = 0.0;
    }

    pub fn decay(&mut self, amount: f32) {
        let amount = amount.clamp(0.0, 1.0);
        for value in self.spectrum.iter_mut() {
            *value *= amount;
        }
        for value in self.peaks.iter_mut() {
            *value *= amount;
        }
        for value in self.waveform.iter_mut() {
            *value *= amount;
        }
        self.peak_l *= amount;
        self.peak_r *= amount;
    }

    pub fn analyze(&mut self, interleaved: &[f32], channels: u32, sample_rate: u32) -> VisFrame {
        let channels = channels.max(1) as usize;
        let frames = interleaved.len() / channels;
        if frames == 0 || sample_rate == 0 {
            self.decay(0.88);
            return self.frame();
        }

        let mut mono = Vec::with_capacity(frames);
        let mut peak_l = 0.0f32;
        let mut peak_r = 0.0f32;
        for i in 0..frames {
            let left = interleaved[i * channels];
            let right = if channels > 1 {
                interleaved[i * channels + 1]
            } else {
                left
            };
            peak_l = peak_l.max(left.abs());
            peak_r = peak_r.max(right.abs());
            mono.push((left + right) * 0.5);
        }
        self.peak_l = self.peak_l.max(peak_l) * 0.92 + peak_l * 0.08;
        self.peak_r = self.peak_r.max(peak_r) * 0.92 + peak_r * 0.08;
        if peak_l > self.peak_l {
            self.peak_l = peak_l;
        }
        if peak_r > self.peak_r {
            self.peak_r = peak_r;
        }

        self.waveform = downsample_wave(&mono);

        if mono.len() >= FFT_SIZE {
            let start = mono.len() - FFT_SIZE;
            self.spectrum = log_spectrum(&mut self.planner, &self.window, &mono[start..], sample_rate);
        } else if !mono.is_empty() {
            let mut padded = vec![0.0; FFT_SIZE];
            padded[FFT_SIZE - mono.len()..].copy_from_slice(&mono);
            self.spectrum = log_spectrum(&mut self.planner, &self.window, &padded, sample_rate);
        }

        for (peak, value) in self.peaks.iter_mut().zip(self.spectrum.iter()) {
            if *value > *peak {
                *peak = *value;
            } else {
                *peak *= 0.94;
            }
        }

        self.frame()
    }

    pub fn frame(&self) -> VisFrame {
        VisFrame {
            spectrum: self.spectrum.clone(),
            peaks: self.peaks.clone(),
            waveform: self.waveform.clone(),
            peak_l: self.peak_l.clamp(0.0, 1.0),
            peak_r: self.peak_r.clamp(0.0, 1.0),
        }
    }
}

fn downsample_wave(mono: &[f32]) -> Vec<f32> {
    let mut out = vec![0.0; WAVE_POINTS];
    if mono.is_empty() {
        return out;
    }
    let bucket = mono.len() as f32 / WAVE_POINTS as f32;
    for (i, slot) in out.iter_mut().enumerate() {
        let start = ((i as f32) * bucket) as usize;
        if start >= mono.len() {
            *slot = 0.0;
            continue;
        }
        let end = (((i + 1) as f32) * bucket) as usize;
        let end = end.min(mono.len()).max(start + 1).min(mono.len());
        let mut peak = 0.0f32;
        let mut signed = 0.0f32;
        for sample in &mono[start..end] {
            if sample.abs() >= peak {
                peak = sample.abs();
                signed = *sample;
            }
        }
        *slot = signed.clamp(-1.0, 1.0);
    }
    out
}

fn log_spectrum(planner: &mut FftPlanner<f32>, window: &[f32], samples: &[f32], sample_rate: u32) -> Vec<f32> {
    if samples.len() != FFT_SIZE {
        return vec![0.0; SPECTRUM_BINS];
    }
    let fft = planner.plan_fft_forward(FFT_SIZE);
    let mut buf: Vec<Complex<f32>> = samples
        .iter()
        .zip(window.iter())
        .map(|(sample, w)| Complex {
            re: sample * w,
            im: 0.0,
        })
        .collect();
    fft.process(&mut buf);

    let nyquist = sample_rate as f32 / 2.0;
    let min_f = 40.0f32.min(nyquist / 4.0).max(20.0);
    let max_f = nyquist.max(min_f * 2.0);
    let half = FFT_SIZE / 2;
    let mut mags = vec![0.0f32; half];
    for (i, slot) in mags.iter_mut().enumerate() {
        *slot = buf[i].norm() / FFT_SIZE as f32;
    }

    let mut spectrum = vec![0.0f32; SPECTRUM_BINS];
    for i in 0..SPECTRUM_BINS {
        let t0 = i as f32 / SPECTRUM_BINS as f32;
        let t1 = (i + 1) as f32 / SPECTRUM_BINS as f32;
        let f0 = min_f * (max_f / min_f).powf(t0);
        let f1 = min_f * (max_f / min_f).powf(t1);
        let lo = freq_to_bin(f0, sample_rate).max(1);
        let hi = freq_to_bin(f1, sample_rate).max(lo + 1).min(half);
        let mut sum = 0.0;
        for mag in &mags[lo..hi] {
            sum += *mag;
        }
        let mean = sum / (hi - lo) as f32;
        let db = 20.0 * (mean + 1e-10).log10();
        spectrum[i] = ((db + 72.0) / 72.0).clamp(0.0, 1.0).powf(0.62);
    }
    spectrum
}

fn freq_to_bin(freq: f32, sample_rate: u32) -> usize {
    let nyquist = sample_rate as f32 / 2.0;
    let f = freq.clamp(0.0, nyquist);
    ((f / nyquist) * (FFT_SIZE / 2) as f32) as usize
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(freq: f64, sample_rate: u32, frames: usize) -> Vec<f32> {
        (0..frames)
            .map(|i| {
                (2.0 * std::f64::consts::PI * freq * i as f64 / sample_rate as f64).sin() as f32 * 0.6
            })
            .collect()
    }

    #[test]
    fn higher_tone_peaks_further_right() {
        let mut vis = Visualizer::new();
        let low = vis.analyze(&sine(120.0, 44100, FFT_SIZE * 2), 1, 44100);
        let mut vis = Visualizer::new();
        let high = vis.analyze(&sine(6000.0, 44100, FFT_SIZE * 2), 1, 44100);
        let low_bin = argmax(&low.spectrum);
        let high_bin = argmax(&high.spectrum);
        assert!(
            high_bin > low_bin,
            "low={low_bin} high={high_bin} low_spec={:?} high_spec={:?}",
            low.spectrum,
            high.spectrum
        );
        assert!(low.peak_l > 0.2);
    }

    fn argmax(values: &[f32]) -> usize {
        values
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.partial_cmp(b.1).unwrap())
            .map(|(i, _)| i)
            .unwrap_or(0)
    }
}
