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

pub fn set_style(json: String) {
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
                Ok((stream, _)) => {
                    // each viewer (OBS, TikTok, a browser preview) gets its own thread
                    std::thread::spawn(move || {
                        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| handle(stream)));
                    });
                }
                // a new viewer only waits up to a tenth of a second; checking 67 times a second was waste
                Err(_) => std::thread::sleep(Duration::from_millis(100)),
            }
        }
    }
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

/// The Host header (minus port) must be this PC: 127.0.0.1, localhost, [::1] or localtest.me
/// (the name TikTok LIVE Studio accepts, which also points at 127.0.0.1).
static LIVE_STREAMS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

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
        // one open connection, ~30 updates a second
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
            std::thread::sleep(Duration::from_millis(33));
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
    use super::host_allowed;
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
