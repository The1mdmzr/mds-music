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
/// Milliseconds between spectrum updates sent to the app: matches the visualizer's frame rate,
/// so nothing is worked out (or sent) that the screen would never show.
pub static FRAME_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(16);
/// Listen to the Spotify app only (Windows 10 2004+), instead of everything the PC plays.
pub static SPOTIFY_ONLY: AtomicBool = AtomicBool::new(true);
/// 0 = all PC audio, 1 = Spotify only, 2 = Spotify only wanted but not available (fell back)
static SOURCE: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

/// Capture runs while the app shows a visualizer, or while the stream overlay is on screen.
fn active() -> bool {
    ENABLED.load(Ordering::Relaxed) || crate::overlay::recently_polled()
}

pub fn status() -> &'static str {
    match SOURCE.load(Ordering::Relaxed) {
        1 => "spotify",
        2 => "fallback",
        _ => "all",
    }
}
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
    /// 1.0 on the frame a hit is detected, else 0.0
    kick: f32,
    snare: f32,
    hat: f32,
}

/// Spots sudden jumps in energy (drum hits) by comparing each frame to its recent average.
struct Onset {
    mean: f32,
    var: f32,
    last: Instant,
    gap: Duration,
}
impl Onset {
    fn new(gap_ms: u64) -> Self {
        Onset { mean: 0.0, var: 0.0, last: Instant::now(), gap: Duration::from_millis(gap_ms) }
    }
    fn hit(&mut self, flux: f32) -> f32 {
        let threshold = self.mean + 1.6 * self.var.sqrt() + 0.004;
        let hit = flux > threshold && self.last.elapsed() > self.gap;
        let d = flux - self.mean;
        self.mean += d * 0.06;
        self.var = (self.var + d * d * 0.06) * 0.97;
        if hit {
            self.last = Instant::now();
            1.0
        } else {
            0.0
        }
    }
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
    let mut app_failed_at: Option<Instant> = None;
    loop {
        if !active() {
            std::thread::sleep(Duration::from_millis(300));
            continue;
        }
        if SPOTIFY_ONLY.load(Ordering::Relaxed)
            && app_failed_at.map_or(true, |t| t.elapsed() > Duration::from_secs(60))
            && run_spotify_capture(&ring, &mut app_failed_at)
        {
            continue;
        }
        SOURCE.store(if SPOTIFY_ONLY.load(Ordering::Relaxed) { 2 } else { 0 }, Ordering::Relaxed);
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
                        || !active()
                        || (app_failed_at.map_or(true, |t| t.elapsed() > Duration::from_secs(60)) && spotify_mode_ready())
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

/// Captures Spotify only while it's running. Returns false if Spotify isn't running.
#[cfg(windows)]
fn run_spotify_capture(ring: &Arc<Mutex<Ring>>, failed_at: &mut Option<Instant>) -> bool {
    let Some(pid) = spotify_root_pid() else { return false };
    SOURCE.store(1, Ordering::Relaxed);
    *failed_at = match app_loopback(pid, ring) {
        Ok(()) => None,
        Err(_) => Some(Instant::now()),
    };
    true
}
#[cfg(not(windows))]
fn run_spotify_capture(_ring: &Arc<Mutex<Ring>>, _failed_at: &mut Option<Instant>) -> bool {
    false
}

/// True when "Spotify only" is on and Spotify is running, so the all-audio stream should hand over.
fn spotify_mode_ready() -> bool {
    #[cfg(windows)]
    {
        SPOTIFY_ONLY.load(Ordering::Relaxed) && spotify_root_pid().is_some()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// The main Spotify.exe (the one whose parent isn't Spotify). Capturing it with
/// include_tree also covers the child process that actually plays the audio.
#[cfg(windows)]
fn spotify_root_pid() -> Option<u32> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    let mut found: Vec<(u32, u32)> = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snap, &mut e) != 0 {
            loop {
                let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                let name = String::from_utf16_lossy(&e.szExeFile[..len]);
                if name.eq_ignore_ascii_case("spotify.exe") {
                    found.push((e.th32ProcessID, e.th32ParentProcessID));
                }
                if Process32NextW(snap, &mut e) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
    }
    let pids: Vec<u32> = found.iter().map(|f| f.0).collect();
    found.iter().find(|(_, parent)| !pids.contains(parent)).map(|f| f.0)
}

/// Captures only Spotify's audio (process loopback). Returns when the mode is switched,
/// capture is turned off, or Spotify restarts.
#[cfg(windows)]
fn app_loopback(pid: u32, ring: &Arc<Mutex<Ring>>) -> Result<(), wasapi::WasapiError> {
    use std::collections::VecDeque;
    use wasapi::{AudioClient, Direction, SampleType, StreamMode, WaveFormat};
    let _ = wasapi::initialize_mta();
    let format = WaveFormat::new(32, 32, SampleType::Float, 48_000, 2, None);
    let mut client = AudioClient::new_application_loopback_client(pid, true)?;
    client.initialize_client(
        &format,
        Direction::Capture,
        StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 0 },
        None,
    )?;
    let event = client.set_get_eventhandle()?;
    let capture = client.get_audiocaptureclient()?;
    if let Ok(mut r) = ring.lock() {
        r.rate = 48_000.0;
    }
    client.start_stream()?;
    let mut queue: VecDeque<u8> = VecDeque::new();
    let mut samples: Vec<f32> = Vec::new();
    let mut checked = Instant::now();
    let result = loop {
        if !active() || !SPOTIFY_ONLY.load(Ordering::Relaxed) {
            break Ok(());
        }
        if checked.elapsed() > Duration::from_secs(3) {
            checked = Instant::now();
            if spotify_root_pid() != Some(pid) {
                break Ok(());
            }
        }
        // Times out while Spotify is paused; that's fine.
        let _ = event.wait_for_event(250);
        loop {
            match capture.get_next_packet_size() {
                Ok(Some(n)) if n > 0 => {
                    if let Err(e) = capture.read_from_device_to_deque(&mut queue) {
                        return Err(e);
                    }
                }
                Ok(_) => break,
                Err(e) => return Err(e),
            }
        }
        let usable = queue.len() - queue.len() % 8;
        if usable > 0 {
            samples.clear();
            let bytes: Vec<u8> = queue.drain(..usable).collect();
            samples.extend(bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])));
            push(ring, &samples, 2, |s| s);
        }
    };
    let _ = client.stop_stream();
    result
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
    // Each band tracks its own loudest and quietest recent level, so quiet instruments
    // still move and loud ones don't just sit at the top.
    let mut band_hi = vec![0.5f32; BANDS];
    let mut band_lo = vec![0.0f32; BANDS];
    let mut prev_mag = vec![0.0f32; N / 2];
    let (mut kick_on, mut snare_on, mut hat_on) = (Onset::new(140), Onset::new(110), Onset::new(70));

    loop {
        let frame_start = Instant::now();
        if !active() {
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
                if let Ok(mut b) = crate::overlay::BANDS.lock() {
                    b.clear();
                    b.resize(BANDS, 0.0);
                }
                let _ = app.emit(
                    "spectrum",
                    Spectrum { bands: vec![0.0; BANDS], bass: 0.0, mid: 0.0, high: 0.0, level: 0.0, kick: 0.0, snare: 0.0, hat: 0.0 },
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

        // Spectral flux per drum range: how much new energy appeared since last frame.
        let bin_hz = rate / N as f32;
        let bin = |hz: f32| ((hz / bin_hz) as usize).clamp(1, N / 2 - 1);
        let (k0, k1, s0, s1, h0, h1) = (bin(40.0), bin(140.0), bin(1_500.0), bin(5_000.0), bin(7_000.0), bin(15_000.0));
        let (mut fk, mut fs, mut fh) = (0.0f32, 0.0f32, 0.0f32);
        for i in 1..N / 2 {
            let m = spectrum[i].norm() / (N as f32 / 4.0);
            let rise = (m - prev_mag[i]).max(0.0);
            prev_mag[i] = m;
            if i >= k0 && i < k1 { fk += rise; } else if i >= s0 && i < s1 { fs += rise; } else if i >= h0 && i < h1 { fh += rise; }
        }
        let kick = kick_on.hit(fk);
        let snare = snare_on.hit(fs / ((s1 - s0) as f32).sqrt());
        let hat = hat_on.hit(fh / ((h1 - h0) as f32).sqrt());

        // Log-spaced bands from 30 Hz to 16 kHz, mapped to 0..1.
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
            let raw = ((db + 70.0) / 60.0).clamp(0.0, 1.0);
            // follow the band's own range: jump up fast, fall back slowly
            band_hi[b] = if raw > band_hi[b] { raw } else { (band_hi[b] * 0.997).max(0.2) };
            band_lo[b] = if raw < band_lo[b] { raw } else { band_lo[b] + (raw - band_lo[b]) * 0.002 };
            let span = (band_hi[b] - band_lo[b]).max(0.3);
            let norm = ((raw - band_lo[b]) / span).clamp(0.0, 1.0);
            // mostly the real level, with a little of the band's own range for detail
            let v = (norm * 0.35 + raw * 0.65).powf(1.6) * 0.9;
            *band = v;
            let centre = (f0 + f1) / 2.0;
            let bucket = if centre < 150.0 { &mut bass } else if centre < 2_000.0 { &mut mid } else { &mut high };
            bucket.0 += v;
            bucket.1 += 1;
        }
        let avg = |(sum, n): (f32, i32)| if n > 0 { sum / n as f32 } else { 0.0 };

        if let Ok(mut b) = crate::overlay::BANDS.lock() {
            b.clone_from(&bands);
        }
        let _ = app.emit(
            "spectrum",
            Spectrum { bands, bass: avg(bass), mid: avg(mid), high: avg(high), level: (level * 3.0).min(1.0), kick, snare, hat },
        );

        // the stream overlay wants ~30 a second even while the app itself is slowed down
        let mut every = FRAME_MS.load(Ordering::Relaxed).clamp(16, 100);
        if crate::overlay::recently_polled() {
            every = every.min(crate::overlay::frame_ms()); // the stream overlay's own frame rate
        }
        let spent = frame_start.elapsed();
        if spent < Duration::from_millis(every) {
            std::thread::sleep(Duration::from_millis(every) - spent);
        }
    }
}
