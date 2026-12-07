//! Tiny local web server for the stream overlay (OBS browser source / TikTok LIVE Studio link).
//! Only listens on 127.0.0.1, so nothing outside this PC can reach it.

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
    std::thread::spawn(|| loop {
        if !ON.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(500));
            continue;
        }
        let listener = match TcpListener::bind(("127.0.0.1", PORT)) {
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
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| handle(stream)));
                }
                Err(_) => std::thread::sleep(Duration::from_millis(15)),
            }
        }
    });
}

fn handle(mut s: TcpStream) {
    let _ = s.set_nonblocking(false);
    let _ = s.set_read_timeout(Some(Duration::from_millis(500)));
    let mut buf = [0u8; 2048];
    let n = s.read(&mut buf).unwrap_or(0);
    let req = String::from_utf8_lossy(&buf[..n]);
    let method = req.split_whitespace().next().unwrap_or("GET");
    if method == "OPTIONS" {
        // lets the https version of the overlay (for TikTok LIVE Studio) read from this PC
        let _ = s.write_all(b"HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Max-Age: 600\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return;
    }
    let path = req.split_whitespace().nth(1).unwrap_or("/");
    let path = path.split('?').next().unwrap_or("/");
    let (status, ctype, body) = match path {
        "/state" => {
            LAST_POLL.store(now_ms(), Ordering::Relaxed);
            let bands = BANDS.lock().unwrap_or_else(|p| p.into_inner()).clone();
            let (track, at) = TRACK.lock().unwrap_or_else(|p| p.into_inner()).clone();
            let track = if track.is_empty() { "null".to_string() } else { track };
            let style = STYLE.lock().unwrap_or_else(|p| p.into_inner()).clone();
            let style = if style.is_empty() { "null".to_string() } else { style };
            let bands: Vec<String> = bands.iter().map(|b| format!("{:.3}", b)).collect();
            (
                "200 OK",
                "application/json",
                format!(
                    "{{\"track\":{},\"style\":{},\"age\":{},\"bands\":[{}]}}",
                    track,
                    style,
                    now_ms().saturating_sub(at),
                    bands.join(",")
                ),
            )
        }
        "/" | "/overlay" => ("200 OK", "text/html; charset=utf-8", PAGE.to_string()),
        _ => ("404 Not Found", "text/plain", "Not found".to_string()),
    };
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Private-Network: true\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = s.write_all(head.as_bytes());
    let _ = s.write_all(body.as_bytes());
}
