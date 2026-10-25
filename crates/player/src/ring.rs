use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};

/// Single-producer / single-consumer float ring. Slots are `AtomicU32` so the
/// hot path stays lock-free without `unsafe`.
pub struct SampleRing {
    buf: Box<[AtomicU32]>,
    cap: usize,
    write: AtomicUsize,
    read: AtomicUsize,
}

impl SampleRing {
    pub fn with_capacity(cap: usize) -> Self {
        let cap = cap.max(1);
        Self {
            buf: (0..cap)
                .map(|_| AtomicU32::new(0))
                .collect::<Vec<_>>()
                .into_boxed_slice(),
            cap,
            write: AtomicUsize::new(0),
            read: AtomicUsize::new(0),
        }
    }

    pub fn len(&self) -> usize {
        let write = self.write.load(Ordering::Acquire);
        let read = self.read.load(Ordering::Acquire);
        write.wrapping_sub(read).min(self.cap)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn free(&self) -> usize {
        self.cap.saturating_sub(self.len())
    }

    pub fn push(&self, samples: &[f32]) -> usize {
        let write = self.write.load(Ordering::Relaxed);
        let read = self.read.load(Ordering::Acquire);
        let filled = write.wrapping_sub(read).min(self.cap);
        let n = samples.len().min(self.cap - filled);
        for (i, sample) in samples.iter().copied().take(n).enumerate() {
            let idx = (write + i) % self.cap;
            self.buf[idx].store(sample.to_bits(), Ordering::Relaxed);
        }
        self.write.store(write.wrapping_add(n), Ordering::Release);
        n
    }

    pub fn pop(&self, out: &mut [f32]) -> usize {
        let read = self.read.load(Ordering::Relaxed);
        let write = self.write.load(Ordering::Acquire);
        let filled = write.wrapping_sub(read).min(self.cap);
        let n = out.len().min(filled);
        for (i, slot) in out.iter_mut().take(n).enumerate() {
            let idx = (read + i) % self.cap;
            *slot = f32::from_bits(self.buf[idx].load(Ordering::Relaxed));
        }
        self.read.store(read.wrapping_add(n), Ordering::Release);
        n
    }

    pub fn clear(&self) {
        let write = self.write.load(Ordering::Relaxed);
        self.read.store(write, Ordering::Release);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn push_pop_roundtrip() {
        let ring = SampleRing::with_capacity(8);
        assert_eq!(ring.push(&[1.0, 2.0, 3.0]), 3);
        let mut out = [0.0; 4];
        assert_eq!(ring.pop(&mut out), 3);
        assert_eq!(&out[..3], &[1.0, 2.0, 3.0]);
        assert!(ring.is_empty());
    }

    #[test]
    fn wraps_and_respects_capacity() {
        let ring = SampleRing::with_capacity(4);
        assert_eq!(ring.push(&[1.0, 2.0, 3.0, 4.0, 5.0]), 4);
        assert_eq!(ring.free(), 0);
        let mut out = [0.0; 2];
        assert_eq!(ring.pop(&mut out), 2);
        assert_eq!(out, [1.0, 2.0]);
        assert_eq!(ring.push(&[9.0, 8.0, 7.0]), 2);
        let mut rest = [0.0; 4];
        assert_eq!(ring.pop(&mut rest), 4);
        assert_eq!(&rest[..4], &[3.0, 4.0, 9.0, 8.0]);
    }

    #[test]
    fn clear_drops_queued_samples() {
        let ring = SampleRing::with_capacity(4);
        ring.push(&[1.0, 2.0]);
        ring.clear();
        assert!(ring.is_empty());
        ring.push(&[3.0]);
        let mut out = [0.0; 2];
        assert_eq!(ring.pop(&mut out), 1);
        assert_eq!(out[0], 3.0);
    }
}
