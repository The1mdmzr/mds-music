//! Captures what your PC is playing (WASAPI loopback on Windows), runs an FFT,
//! and sends frequency bands to the UI about 60 times a second.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use rustfft::{num_complex::Complex, FftPlanner};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub static ENABLED: AtomicBool = AtomicBool::new(true);
static STREAM_FAILED: AtomicBool = AtomicBool::new(false);

const N: usize = 2048;
const BANDS: usize = 48;

struct Ring {
    buf: Vec<f32>,
    pos: usize,
    rate: f32,
    last_write: Instant,
}

#[derive(Serialize, Clone)]
struct Spectrum {
    bands: Vec<f32>,
    bass: f32,
    mid: f32,
    high: f32,
    level: f32,
}

pub fn start(app: AppHandle) {
    let ring = Arc::new(Mutex::new(Ring {
        buf: vec![0.0; N],
        pos: 0,
        rate: 48_000.0,
        last_write: Instant::now(),
    }));
    let capture_ring = ring.clone();
    // If anything in here ever fails, restart it instead of taking the app down.
    std::thread::spawn(move || loop {
        let r = capture_ring.clone();
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || capture_loop(r)));
        std::thread::sleep(Duration::from_secs(2));
    });
    std::thread::spawn(move || loop {
        let (a, r) = (app.clone(), ring.clone());
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || analyze_loop(a, r)));
        std::thread::sleep(Duration::from_secs(1));
    });
}

/// Keeps a loopback stream open on the current default output device and
/// reopens it if the device changes (e.g. switching to headphones).
fn capture_loop(ring: Arc<Mutex<Ring>>) {
    loop {
        if !ENABLED.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(300));
            continue;
        }
        STREAM_FAILED.store(false, Ordering::Relaxed);
        match open_stream(ring.clone()) {
            Some((stream, name)) => {
                loop {
                    std::thread::sleep(Duration::from_secs(2));
                    let current = cpal::default_host()
                        .default_output_device()
                        .and_then(|d| d.name().ok());
                    if current.as_deref() != Some(name.as_str())
                        || STREAM_FAILED.load(Ordering::Relaxed)
                        || !ENABLED.load(Ordering::Relaxed)
                    {
                        break;
                    }
                }
                drop(stream);
            }
            None => std::thread::sleep(Duration::from_secs(3)),
        }
    }
}

fn push<T: Copy>(ring: &Mutex<Ring>, data: &[T], channels: usize, to_f32: fn(T) -> f32) {
    let mut r = ring.lock().unwrap_or_else(|p| p.into_inner());
    let channels = channels.max(1);
    for frame in data.chunks(channels) {
        let mono = frame.iter().map(|&s| to_f32(s)).sum::<f32>() / frame.len() as f32;
        let pos = r.pos;
        r.buf[pos] = mono;
        r.pos = (pos + 1) % N;
    }
    r.last_write = Instant::now();
}

fn open_stream(ring: Arc<Mutex<Ring>>) -> Option<(cpal::Stream, String)> {
    let host = cpal::default_host();
    let device = host.default_output_device()?;
    let name = device.name().ok()?;
    let config = device.default_output_config().ok()?;
    let channels = config.channels() as usize;
    let format = config.sample_format();
    if let Ok(mut r) = ring.lock() {
        r.rate = config.sample_rate().0 as f32;
    }
    let stream_config: cpal::StreamConfig = config.into();
    let on_error = |_e: cpal::StreamError| STREAM_FAILED.store(true, Ordering::Relaxed);

    // On Windows, an input stream on an output device is a loopback capture.
    let stream = match format {
        cpal::SampleFormat::F32 => device.build_input_stream(
            &stream_config,
            move |data: &[f32], _: &cpal::InputCallbackInfo| push(&ring, data, channels, |s| s),
            on_error,
            None,
        ),
        cpal::SampleFormat::I16 => device.build_input_stream(
            &stream_config,
            move |data: &[i16], _: &cpal::InputCallbackInfo| {
                push(&ring, data, channels, |s| s as f32 / 32768.0)
            },
            on_error,
            None,
        ),
        cpal::SampleFormat::I32 => device.build_input_stream(
            &stream_config,
            move |data: &[i32], _: &cpal::InputCallbackInfo| {
                push(&ring, data, channels, |s| s as f32 / 2_147_483_648.0)
            },
            on_error,
            None,
        ),
        _ => return None,
    }
    .ok()?;
    stream.play().ok()?;
    Some((stream, name))
}

fn analyze_loop(app: AppHandle, ring: Arc<Mutex<Ring>>) {
    let fft = FftPlanner::<f32>::new().plan_fft_forward(N);
    let window: Vec<f32> = (0..N)
        .map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (N - 1) as f32).cos())
        .collect();
    let mut samples = vec![0.0f32; N];
    let mut spectrum = vec![Complex::new(0.0f32, 0.0); N];
    let mut was_silent = false;

    loop {
        let frame_start = Instant::now();
        if !ENABLED.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(150));
            continue;
        }

        let (rate, stale) = {
            let r = ring.lock().unwrap_or_else(|p| p.into_inner());
            for i in 0..N {
                samples[i] = r.buf[(r.pos + i) % N];
            }
            // WASAPI sends nothing while the PC is silent, so old audio must not freeze on screen.
            (r.rate, r.last_write.elapsed() > Duration::from_millis(120))
        };

        if stale {
            if !was_silent {
                let _ = app.emit(
                    "spectrum",
                    Spectrum { bands: vec![0.0; BANDS], bass: 0.0, mid: 0.0, high: 0.0, level: 0.0 },
                );
                was_silent = true;
            }
            std::thread::sleep(Duration::from_millis(50));
            continue;
        }
        was_silent = false;

        let level = (samples.iter().map(|s| s * s).sum::<f32>() / N as f32).sqrt();
        for i in 0..N {
            spectrum[i] = Complex::new(samples[i] * window[i], 0.0);
        }
        fft.process(&mut spectrum);

        // Log-spaced bands from 30 Hz to 16 kHz, mapped to 0..1.
        let bin_hz = rate / N as f32;
        let (lo, hi) = (30.0f32, 16_000.0f32.min(rate / 2.0));
        let mut bands = vec![0.0f32; BANDS];
        let (mut bass, mut mid, mut high) = ((0.0, 0), (0.0, 0), (0.0, 0));
        for (b, band) in bands.iter_mut().enumerate() {
            let f0 = lo * (hi / lo).powf(b as f32 / BANDS as f32);
            let f1 = lo * (hi / lo).powf((b + 1) as f32 / BANDS as f32);
            let i0 = ((f0 / bin_hz) as usize).max(1);
            let i1 = ((f1 / bin_hz) as usize).max(i0 + 1).min(N / 2);
            let peak = spectrum[i0..i1].iter().map(|c| c.norm()).fold(0.0f32, f32::max);
            let db = 20.0 * (peak / (N as f32 / 4.0) + 1e-9).log10();
            let v = ((db + 70.0) / 60.0).clamp(0.0, 1.0);
            *band = v;
            let centre = (f0 + f1) / 2.0;
            let bucket = if centre < 150.0 { &mut bass } else if centre < 2_000.0 { &mut mid } else { &mut high };
            bucket.0 += v;
            bucket.1 += 1;
        }
        let avg = |(sum, n): (f32, i32)| if n > 0 { sum / n as f32 } else { 0.0 };

        let _ = app.emit(
            "spectrum",
            Spectrum { bands, bass: avg(bass), mid: avg(mid), high: avg(high), level: (level * 3.0).min(1.0) },
        );

        let spent = frame_start.elapsed();
        if spent < Duration::from_millis(16) {
            std::thread::sleep(Duration::from_millis(16) - spent);
        }
    }
}
