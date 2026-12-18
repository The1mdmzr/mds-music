//! Tiny local web server for the stream overlay (OBS browser source / TikTok LIVE Studio link).
//! Only listens on this PC (127.0.0.1 and ::1), so nothing outside it can reach it.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const PORT: u16 = 8899;
pub static ON: AtomicBool = AtomicBool::new(false);
static LAST_POLL: AtomicU64 = AtomicU64::new(0);
static TRACK: Mutex<(String, u64)> = Mutex::new((String::new(), 0));
static STYLE: Mutex<String> = Mutex::new(String::new());
pub static BANDS: Mutex<Vec<f32>> = Mutex::new(Vec::new());
const PAGE: &str = include_str!("../../src/overlay.html");

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// True while OBS / TikTok Studio is showing the overlay, so audio keeps being analysed.
pub fn recently_polled() -> bool {
    ON.load(Ordering::Relaxed) && now_ms().saturating_sub(LAST_POLL.load(Ordering::Relaxed)) < 3000
}

pub fn set_track(json: String) {
    let mut t = TRACK.lock().unwrap_or_else(|p| p.into_inner());
    *t = (json, now_ms());
}

/// Milliseconds between overlay updates: the "Overlay frame rate" setting (60 fps by default).
static FRAME_MS: AtomicU64 = AtomicU64::new(16);
pub fn frame_ms() -> u64 {
    FRAME_MS.load(Ordering::Relaxed)
}

pub fn set_style(json: String) {
    let fps30 = json.replace(' ', "").contains("\"fps\":30");
    FRAME_MS.store(if fps30 { 33 } else { 16 }, Ordering::Relaxed);
    *STYLE.lock().unwrap_or_else(|p| p.into_inner()) = json;
}

pub fn start() {
    // IPv4 and IPv6: names like localtest.me try ::1 first, and a missing IPv6 listener
    // makes every request wait for the fallback (that's what made the overlay choppy).
    for addr in ["127.0.0.1", "::1"] {
        std::thread::spawn(move || serve(addr));
    }
}

fn serve(addr: &'static str) {
    loop {
        if !ON.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(500));
            continue;
        }
        let listener = match TcpListener::bind((addr, PORT)) {
            Ok(l) => l,
            Err(_) => {
                std::thread::sleep(Duration::from_secs(3));
                continue;
            }
        };
        let _ = listener.set_nonblocking(true);
        while ON.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((stream, _)) => spawn_handler(stream),
                // a new viewer only waits up to a tenth of a second; checking 67 times a second was waste
                Err(_) => std::thread::sleep(Duration::from_millis(100)),
            }
        }
    }
}

/// Each viewer (OBS, TikTok, a browser preview) gets its own thread, up to a limit.
fn spawn_handler(stream: TcpStream) {
    if IN_FLIGHT.fetch_add(1, Ordering::SeqCst) >= MAX_IN_FLIGHT {
        IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
        return; // dropping the stream closes it
    }
    std::thread::spawn(move || {
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| handle(stream)));
        IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
    });
}

fn state_json() -> String {
    LAST_POLL.store(now_ms(), Ordering::Relaxed);
    let bands = BANDS.lock().unwrap_or_else(|p| p.into_inner()).clone();
    let (track, at) = TRACK.lock().unwrap_or_else(|p| p.into_inner()).clone();
    let track = if track.is_empty() { "null".to_string() } else { track };
    let style = STYLE.lock().unwrap_or_else(|p| p.into_inner()).clone();
    let style = if style.is_empty() { "null".to_string() } else { style };
    let bands: Vec<String> = bands.iter().map(|b| format!("{:.3}", b)).collect();
    format!(
        "{{\"track\":{},\"style\":{},\"age\":{},\"bands\":[{}]}}",
        track,
        style,
        now_ms().saturating_sub(at),
        bands.join(",")
    )
}

static LIVE_STREAMS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
/// Connections being handled right now; past this a flood is just dropped instead of piling up threads.
static IN_FLIGHT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
const MAX_IN_FLIGHT: usize = 64;

/// The Host header (minus port) must be this PC: 127.0.0.1, localhost, [::1] or localtest.me
/// (the name TikTok LIVE Studio accepts, which also points at 127.0.0.1).
fn host_allowed(req: &str) -> bool {
    let Some(host) = req.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.trim().eq_ignore_ascii_case("host").then(|| v.trim().to_ascii_lowercase())
    }) else {
        return false;
    };
    let name = if host.starts_with('[') {
        host.split(']').next().map(|h| format!("{h}]")).unwrap_or_default()
    } else {
        host.split(':').next().unwrap_or("").to_string()
    };
    matches!(name.as_str(), "127.0.0.1" | "localhost" | "[::1]" | "localtest.me")
}

fn handle(mut s: TcpStream) {
    let _ = s.set_nonblocking(false);
    let _ = s.set_nodelay(true);
    let _ = s.set_read_timeout(Some(Duration::from_millis(500)));
    // a viewer that stops reading can't hold this thread forever
    let _ = s.set_write_timeout(Some(Duration::from_secs(2)));
    let mut buf = [0u8; 2048];
    let n = s.read(&mut buf).unwrap_or(0);
    let req = String::from_utf8_lossy(&buf[..n]);
    let path = req.split_whitespace().nth(1).unwrap_or("/");
    let path = path.split('?').next().unwrap_or("/");

    // Only answer requests addressed to this PC by name. A web page that points its own domain at
    // 127.0.0.1 (DNS rebinding) sends its domain here, so it gets nothing.
    if !host_allowed(&req) {
        let _ = s.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return;
    }

    if path == "/events" {
        // a few viewers at most (OBS, TikTok, a preview); refuse a flood of connections
        if LIVE_STREAMS.fetch_add(1, Ordering::SeqCst) >= 8 {
            LIVE_STREAMS.fetch_sub(1, Ordering::SeqCst);
            let _ = s.write_all(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            return;
        }
        struct Done;
        impl Drop for Done {
            fn drop(&mut self) {
                LIVE_STREAMS.fetch_sub(1, Ordering::SeqCst);
            }
        }
        let _done = Done;
        // one open connection, 30 or 60 updates a second
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: keep-alive\r\n\r\n";
        if s.write_all(head.as_bytes()).is_err() {
            return;
        }
        let _ = s.set_write_timeout(Some(Duration::from_secs(2)));
        while ON.load(Ordering::Relaxed) {
            let msg = format!("data: {}\n\n", state_json());
            if s.write_all(msg.as_bytes()).is_err() || s.flush().is_err() {
                return;
            }
            std::thread::sleep(Duration::from_millis(frame_ms()));
        }
        return;
    }

    let (status, ctype, body) = match path {
        "/state" => ("200 OK", "application/json", state_json()),
        "/" | "/overlay" => ("200 OK", "text/html; charset=utf-8", PAGE.to_string()),
        _ => ("404 Not Found", "text/plain", "Not found".to_string()),
    };
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = s.write_all(head.as_bytes());
    let _ = s.write_all(body.as_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Throws broken, oversized, slow and hostile requests at the server, then checks it still
    /// answers a normal request correctly and hasn't leaked any connection slots.
    #[test]
    fn survives_garbage() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for c in listener.incoming().flatten() {
                spawn_handler(c);
            }
        });
        let send = |bytes: &[u8]| -> String {
            let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
            let _ = c.set_read_timeout(Some(Duration::from_secs(3)));
            let _ = c.write_all(bytes);
            let mut out = Vec::new();
            let _ = c.read_to_end(&mut out);
            String::from_utf8_lossy(&out).into_owned()
        };
        let big = vec![b'A'; 200_000];
        let mut seed: u64 = 0x1234_5678_9abc_def0;
        let mut rnd = || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed };
        let mut cases: Vec<Vec<u8>> = vec![
            b"".to_vec(),
            b"\r\n\r\n".to_vec(),
            b"GET".to_vec(),
            b"GET / HTTP/1.1\r\n\r\n".to_vec(),
            b"GET /overlay HTTP/1.1\r\nHost: evil.com\r\n\r\n".to_vec(),
            b"GET /../../etc/passwd HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n".to_vec(),
            b"GET /state HTTP/1.1\r\nHost: [::1\r\n\r\n".to_vec(),
            b"GET /state HTTP/1.1\r\nHost: :::::\r\n\r\n".to_vec(),
            b"POST /state HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 99999999\r\n\r\n".to_vec(),
            [b"GET /".as_slice(), &big, b" HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"].concat(),
            [b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nX: ".as_slice(), &big, b"\r\n\r\n"].concat(),
            vec![0xff, 0xfe, 0x00, 0xc3, 0x28, b'\n', 0xf0, 0x90],
        ];
        for _ in 0..300 {
            let len = (rnd() % 3000) as usize;
            cases.push((0..len).map(|_| (rnd() & 0xff) as u8).collect());
        }
        for c in &cases {
            let r = send(c);
            assert!(r.is_empty() || r.starts_with("HTTP/1.1 "), "odd reply: {}", &r[..r.len().min(80)]);
        }
        assert!(send(b"GET /overlay HTTP/1.1\r\nHost: evil.com\r\n\r\n").starts_with("HTTP/1.1 403"));
        // a flood of clients that connect and say nothing
        let idle: Vec<TcpStream> = (0..150).filter_map(|_| TcpStream::connect(("127.0.0.1", port)).ok()).collect();
        std::thread::sleep(Duration::from_millis(900));
        drop(idle);
        std::thread::sleep(Duration::from_millis(300));
        let ok = send(b"GET /state HTTP/1.1\r\nHost: 127.0.0.1:8899\r\n\r\n");
        assert!(ok.starts_with("HTTP/1.1 200"), "{ok}");
        assert!(ok.contains("\"bands\":["));
        let page = send(b"GET /overlay HTTP/1.1\r\nHost: localtest.me:8899\r\n\r\n");
        assert!(page.starts_with("HTTP/1.1 200") && page.contains("<html"));
        std::thread::sleep(Duration::from_millis(200));
        assert_eq!(IN_FLIGHT.load(Ordering::SeqCst), 0, "connection slots leaked");
        assert_eq!(LIVE_STREAMS.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn hosts() {
        assert!(host_allowed("GET / HTTP/1.1\r\nHost: 127.0.0.1:8899\r\n\r\n"));
        assert!(host_allowed("GET / HTTP/1.1\r\nhost: localtest.me:8899\r\n\r\n"));
        assert!(host_allowed("GET / HTTP/1.1\r\nHost: [::1]:8899\r\n\r\n"));
        assert!(host_allowed("GET / HTTP/1.1\r\nHost: LOCALHOST\r\n\r\n"));
        assert!(!host_allowed("GET / HTTP/1.1\r\nHost: evil-site.com:8899\r\n\r\n"));
        assert!(!host_allowed("GET / HTTP/1.1\r\nHost: localtest.me.evil.com\r\n\r\n"));
        assert!(!host_allowed("GET / HTTP/1.1\r\n\r\n"));
    }
}
