//! Reads what Spotify is playing from Windows' own media controls (the same info Windows shows in
//! its volume/media popup), and sends play/pause/skip/seek through them. No Spotify developer app,
//! login or rate limit involved, and it works on Free accounts.

use serde_json::Value;
#[cfg(windows)]
use serde_json::json;

#[cfg(windows)]
mod imp {
    use super::*;
    use std::sync::Mutex;
    use windows::core::Interface;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Media::MediaPlaybackAutoRepeatMode;
    use windows::Storage::Streams::{DataReader, IInputStream};

    // album art is only read again when the song changes
    static ART: Mutex<(String, String)> = Mutex::new((String::new(), String::new()));

    fn init() {
        unsafe {
            let _ = windows::Win32::System::WinRT::RoInitialize(windows::Win32::System::WinRT::RO_INIT_MULTITHREADED);
        }
    }

    fn spotify() -> windows::core::Result<Option<Session>> {
        let mgr = Manager::RequestAsync()?.join()?;
        let sessions = mgr.GetSessions()?;
        for i in 0..sessions.Size()? {
            let s = sessions.GetAt(i)?;
            if s.SourceAppUserModelId()?.to_string().to_lowercase().contains("spotify") {
                return Ok(Some(s));
            }
        }
        Ok(None)
    }

    fn b64(data: &[u8]) -> String {
        const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::with_capacity(data.len() * 4 / 3 + 4);
        for c in data.chunks(3) {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            out.push(T[(n >> 18) as usize & 63] as char);
            out.push(T[(n >> 12) as usize & 63] as char);
            out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
            out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
        }
        out
    }

    fn art(s: &Session, key: &str) -> String {
        if let Ok(a) = ART.lock() {
            if a.0 == key {
                return a.1.clone();
            }
        }
        let url = (|| -> windows::core::Result<String> {
            let props = s.TryGetMediaPropertiesAsync()?.join()?;
            let stream = props.Thumbnail()?.OpenReadAsync()?.join()?;
            let size = stream.Size()? as u32;
            let ctype = stream.ContentType().map(|c| c.to_string()).unwrap_or_default();
            let input: IInputStream = stream.cast()?;
            let reader = DataReader::CreateDataReader(&input)?;
            reader.LoadAsync(size)?.join()?;
            let mut buf = vec![0u8; size as usize];
            reader.ReadBytes(&mut buf)?;
            let ctype = if ctype.starts_with("image/") { ctype } else { "image/png".to_string() };
            Ok(format!("data:{};base64,{}", ctype, b64(&buf)))
        })()
        .unwrap_or_default();
        if let Ok(mut a) = ART.lock() {
            *a = (key.to_string(), url.clone());
        }
        url
    }

    fn now_ticks() -> i64 {
        // Windows time: 100 ns ticks since 1601
        let unix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
        (unix.as_nanos() / 100) as i64 + 116_444_736_000_000_000
    }

    pub fn state() -> Option<Value> {
        init();
        let s = spotify().ok()??;
        let props = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
        let title = props.Title().map(|t| t.to_string()).unwrap_or_default();
        if title.is_empty() {
            return None;
        }
        let artist = props.Artist().map(|t| t.to_string()).unwrap_or_default();
        let album = props.AlbumTitle().map(|t| t.to_string()).unwrap_or_default();
        let info = s.GetPlaybackInfo().ok()?;
        let playing = info.PlaybackStatus().ok() == Some(Status::Playing);
        let shuffle = info.IsShuffleActive().and_then(|r| r.Value()).unwrap_or(false);
        let repeat = match info.AutoRepeatMode().and_then(|r| r.Value()) {
            Ok(m) if m == MediaPlaybackAutoRepeatMode::Track => "track",
            Ok(m) if m == MediaPlaybackAutoRepeatMode::List => "context",
            _ => "off",
        };
        let tl = s.GetTimelineProperties().ok()?;
        let mut pos = tl.Position().map(|t| t.Duration).unwrap_or(0) / 10_000;
        let end = tl.EndTime().map(|t| t.Duration).unwrap_or(0) / 10_000;
        if playing {
            // Spotify only updates the position now and then; add the time since
            if let Ok(at) = tl.LastUpdatedTime() {
                let since = (now_ticks() - at.UniversalTime) / 10_000;
                if since > 0 && since < 6 * 3600 * 1000 {
                    pos += since;
                }
            }
        }
        let key = format!("{title}|{artist}|{album}");
        Some(json!({
            "title": title, "artist": artist, "album": album, "art": art(&s, &key),
            "playing": playing, "position": pos.clamp(0, end.max(0)), "duration": end,
            "shuffle": shuffle, "repeat": repeat,
        }))
    }

    pub fn control(action: &str, value: f64) -> bool {
        init();
        let Ok(Some(s)) = spotify() else { return false };
        let op = match action {
            "playpause" => s.TryTogglePlayPauseAsync(),
            "play" => s.TryPlayAsync(),
            "pause" => s.TryPauseAsync(),
            "next" => s.TrySkipNextAsync(),
            "prev" => s.TrySkipPreviousAsync(),
            "seek" => s.TryChangePlaybackPositionAsync((value * 10_000.0) as i64),
            "shuffle" => s.TryChangeShuffleActiveAsync(value > 0.5),
            "repeat" => s.TryChangeAutoRepeatModeAsync(match value as i32 {
                1 => MediaPlaybackAutoRepeatMode::List,
                2 => MediaPlaybackAutoRepeatMode::Track,
                _ => MediaPlaybackAutoRepeatMode::None,
            }),
            _ => return false,
        };
        op.and_then(|o| o.join()).unwrap_or(false)
    }
}

/// Runs on its own short-lived thread, since Windows' media APIs need their own setup per thread.
pub fn state() -> Option<Value> {
    #[cfg(windows)]
    {
        std::thread::spawn(|| std::panic::catch_unwind(imp::state).ok().flatten()).join().ok().flatten()
    }
    #[cfg(not(windows))]
    {
        None
    }
}

pub fn control(action: String, value: f64) -> bool {
    #[cfg(windows)]
    {
        std::thread::spawn(move || std::panic::catch_unwind(|| imp::control(&action, value)).unwrap_or(false)).join().unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        let _ = (action, value);
        false
    }
}
