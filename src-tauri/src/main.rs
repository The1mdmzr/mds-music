// Hide the console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod overlay;
mod media;
#[cfg(windows)]
mod spotify_window;

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

/// When true, the close button hides the window to the system tray instead of quitting.
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// True while a game or other app is running full screen in front (not Sonquell itself),
/// so the visualizer can pause and leave the GPU to the game.
#[tauri::command]
fn fullscreen_app_running() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::Shell::SHQueryUserNotificationState;
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
        let mut state = 0;
        if SHQueryUserNotificationState(&mut state) != 0 {
            return false;
        }
        // 2 = busy (full-screen app), 3 = full-screen Direct3D game, 4 = presentation mode
        if !(2..=4).contains(&state) {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
        pid != std::process::id()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// What Spotify on this PC is playing, read from Windows (no Spotify login needed).
#[tauri::command(async)]
fn media_state() -> Option<serde_json::Value> {
    media::state()
}

/// play/pause/next/prev/seek/shuffle/repeat through Windows' media controls.
#[tauri::command(async)]
fn media_control(action: String, value: Option<f64>) -> bool {
    media::control(action, value.unwrap_or(0.0))
}

#[tauri::command]
fn set_overlay(on: bool) -> u16 {
    overlay::ON.store(on, Ordering::Relaxed);
    overlay::PORT
}

#[tauri::command]
fn overlay_track(json: String) {
    // only accept real JSON so the overlay page never gets anything odd
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&json) {
        overlay::set_track(v.to_string());
    }
}

#[tauri::command]
fn overlay_style(json: String) {
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&json) {
        overlay::set_style(v.to_string());
    }
}

#[tauri::command]
fn overlay_active() -> bool {
    overlay::recently_polled()
}

static POPUP_COUNT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

/// "Now playing" card in the bottom-right corner. Never takes focus, can't be clicked,
/// and closes itself after a few seconds.
#[tauri::command(async)]
fn show_popup(app: AppHandle, json: String) -> Result<(), String> {
    let data: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    for (label, w) in app.webview_windows() {
        if label.starts_with("popup") {
            let _ = w.close();
        }
    }
    let (w, h) = (400.0, 120.0);
    let mon = app.primary_monitor().ok().flatten().ok_or("no monitor")?;
    let scale = mon.scale_factor();
    let (mx, my) = (mon.position().x as f64 / scale, mon.position().y as f64 / scale);
    let (mw, mh) = (mon.size().width as f64 / scale, mon.size().height as f64 / scale);
    let label = format!("popup{}", POPUP_COUNT.fetch_add(1, Ordering::Relaxed));
    let win = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("popup.html".into()))
        .title("Sonquell")
        .initialization_script(&format!("window.__POPUP__ = {};", data))
        .inner_size(w, h)
        .position(mx + mw - w - 12.0, my + mh - h - 60.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = win.set_ignore_cursor_events(true);
    show_no_activate(&win);
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(6500));
        let _ = win.close();
    });
    Ok(())
}

#[cfg(windows)]
fn show_no_activate(w: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
    match w.hwnd() {
        Ok(h) => unsafe {
            ShowWindow(h.0 as _, SW_SHOWNOACTIVATE);
        },
        Err(_) => {
            let _ = w.show();
        }
    }
}
#[cfg(not(windows))]
fn show_no_activate(w: &tauri::WebviewWindow) {
    let _ = w.show();
}

#[tauri::command]
fn set_close_to_tray(on: bool) {
    CLOSE_TO_TRAY.store(on, Ordering::Relaxed);
}
use std::time::{Duration, Instant};

/// Opens the Spotify login page in the default browser and waits for Spotify
/// to redirect back to http://127.0.0.1:8888/callback. Returns the query string
/// (code, state or error) so the UI can finish the PKCE login.
#[tauri::command(async)]
fn spotify_login(auth_url: String) -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:8888")
        .map_err(|e| format!("Port 8888 is in use, close whatever is using it and try again ({e})"))?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    open::that(&auth_url).map_err(|e| format!("Could not open the browser: {e}"))?;

    let deadline = Instant::now() + Duration::from_secs(300);
    loop {
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..n]);
                let path = request.split_whitespace().nth(1).unwrap_or("");

                if !path.starts_with("/callback") {
                    let _ = stream.write_all(
                        b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    );
                    continue;
                }

                let query = path.split_once('?').map(|(_, q)| q).unwrap_or("").to_string();
                let body = "<!doctype html><html><body style=\"background:#0e0c14;color:#fff;\
                    font-family:Segoe UI,sans-serif;display:grid;place-items:center;height:100vh;margin:0\">\
                    <div style=\"text-align:center\"><h2>Logged in</h2><p>You can close this tab and go back to Sonquell.</p></div>\
                    </body></html>";
                let _ = write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                return Ok(query);
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                if Instant::now() > deadline {
                    return Err("Login timed out".into());
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Launches the official Spotify app minimized so there is a device to play on.
#[tauri::command]
fn open_spotify() -> Result<(), String> {
    #[allow(unused_mut)]
    let mut launched = false;

    // Regular installer version: start it with --minimized.
    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let exe = std::path::Path::new(&appdata).join("Spotify").join("Spotify.exe");
            if exe.exists() {
                launched = std::process::Command::new(&exe).arg("--minimized").spawn().is_ok();
            }
        }
    }
    // Microsoft Store version (or anything else): open through the spotify: link.
    if !launched {
        open::that("spotify:").map_err(|e| e.to_string())?;
    }

    // Either way, minimize the window once it shows up (it can appear a few seconds late).
    #[cfg(windows)]
    std::thread::spawn(|| {
        let mut first_seen: Option<u32> = None;
        for tick in 0..60u32 {
            std::thread::sleep(Duration::from_millis(250));
            if spotify_window::minimize() > 0 && first_seen.is_none() {
                first_seen = Some(tick);
            }
            // keep checking ~2s after it first appears, in case Spotify re-shows itself while loading
            if matches!(first_seen, Some(seen) if tick - seen >= 8) {
                break;
            }
        }
    });

    Ok(())
}

/// Reads text from the clipboard so a copied Spotify link can be offered for playback.
#[tauri::command(async)]
fn read_clipboard() -> Option<String> {
    arboard::Clipboard::new().ok()?.get_text().ok()
}

/// Hides Spotify from the taskbar and Alt+Tab (it keeps playing), or brings it back.
#[tauri::command]
fn set_hide_spotify(on: bool) {
    #[cfg(windows)]
    spotify_window::set_hidden(on);
    #[cfg(not(windows))]
    let _ = on;
}

/// Hands a Spotify Jam / share link to the Spotify app. Only Spotify links are allowed through.
#[tauri::command]
fn open_spotify_link(url: String) -> Result<(), String> {
    let ok = url.starts_with("spotify:")
        || url.starts_with("https://open.spotify.com/")
        || url.starts_with("https://spotify.link/")
        || url.starts_with("https://developer.spotify.com/")
        || url == "https://www.spotify.com/account/apps/"
        || url == "http://127.0.0.1:8899/overlay"
        || url.starts_with("https://github.com/The1mdmzr/mds-music");
    if !ok || url.chars().any(|c| c.is_whitespace() || c == '"') {
        return Err("That isn't a Spotify link".into());
    }
    open::that(&url).map_err(|e| e.to_string())
}

/// Turns a Jam link (including spotify.link short links) into the Jam's session id,
/// so it can be opened straight in the Spotify app as spotify:socialsession:<id>.
#[tauri::command(async)]
fn resolve_jam(url: String) -> Result<String, String> {
    fn find_session(text: &str) -> Option<String> {
        let start = text.find("socialsession/")? + "socialsession/".len();
        let id: String = text[start..].chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').collect();
        (!id.is_empty()).then_some(id)
    }
    if let Some(id) = find_session(&url) {
        return Ok(id);
    }
    if !url.starts_with("https://spotify.link/") {
        return Err("That isn't a Jam link".into());
    }
    let agent = ureq::AgentBuilder::new().redirects(8).timeout(Duration::from_secs(10)).build();
    let resp = agent.get(&url).call().map_err(|e| format!("Couldn't open the link: {e}"))?;
    let final_url = resp.get_url().to_string();
    if let Some(id) = find_session(&final_url) {
        return Ok(id);
    }
    let body = resp.into_string().unwrap_or_default();
    find_session(&body).ok_or_else(|| "That link isn't a Jam".to_string())
}

// ---------------- updates (signed, from GitHub Releases) ----------------

#[derive(serde::Serialize)]
struct UpdateInfo {
    version: String,
    current: String,
    notes: Option<String>,
}

#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| UpdateInfo { version: u.version.clone(), current: u.current_version.clone(), notes: u.body.clone() }))
}

fn update_log(app: &AppHandle, line: &str) {
    if let Ok(dir) = app.path().app_log_dir() {
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("update.log")) {
            let when = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            let _ = writeln!(f, "[unix {when}] {line}");
        }
    }
}

/// Downloads the update (its signature is checked), saves the installer, opens it in a normal
/// visible window and closes the app so the installer can replace it.
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    let fail = |app: &AppHandle, msg: String| {
        update_log(app, &format!("FAILED: {msg}"));
        msg
    };
    let update = app
        .updater()
        .map_err(|e| fail(&app, e.to_string()))?
        .check()
        .await
        .map_err(|e| fail(&app, e.to_string()))?
        .ok_or("Already up to date")?;
    update_log(&app, &format!("update {} -> {}", update.current_version, update.version));

    let handle = app.clone();
    let mut received: usize = 0;
    let bytes = update
        .download(
            move |chunk, total| {
                received += chunk;
                let _ = handle.emit("update-progress", (received, total));
            },
            || {},
        )
        .await
        .map_err(|e| fail(&app, format!("download or signature check: {e}")))?;
    update_log(&app, &format!("downloaded {} bytes, signature OK", bytes.len()));

    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| fail(&app, e.to_string()))?
        .join("updates");
    let _ = std::fs::remove_dir_all(&dir); // old installers
    std::fs::create_dir_all(&dir).map_err(|e| fail(&app, e.to_string()))?;
    let installer = dir.join(format!("Sonquell {} setup.exe", update.version));
    std::fs::write(&installer, &bytes).map_err(|e| fail(&app, format!("saving installer: {e}")))?;
    update_log(&app, &format!("saved {}", installer.display()));

    #[cfg(windows)]
    spotify_window::restore_all();

    std::process::Command::new(&installer)
        .arg("/UPDATE")
        .spawn()
        .map_err(|e| fail(&app, format!("couldn't start the installer: {e}")))?;
    update_log(&app, "installer started, closing app");
    app.exit(0);
    Ok(())
}

/// While true (mini player), the window is pushed back to the top every second, so it stays
/// above other always-on-top windows too. Exclusive-fullscreen games still draw over everything.
static PINNED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn set_pinned(app: AppHandle, on: bool) {
    PINNED.store(on, Ordering::Relaxed);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_always_on_top(on);
    }
}

fn start_pin_keeper(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(1000));
        if !PINNED.load(Ordering::Relaxed) {
            continue;
        }
        #[cfg(windows)]
        if let Some(w) = app.get_webview_window("main") {
            if let Ok(h) = w.hwnd() {
                use windows_sys::Win32::UI::WindowsAndMessaging::{
                    SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                };
                unsafe {
                    SetWindowPos(h.0 as _, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                }
            }
        }
        #[cfg(not(windows))]
        let _ = &app;
    });
}

/// Start Sonquell with Windows (it starts hidden in the tray).
#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    let al = app.autolaunch();
    if on { al.enable() } else { al.disable() }.map_err(|e| e.to_string())?;
    al.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> bool {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().unwrap_or(false)
}

/// Presses a media key (play/pause, next, previous). The Spotify app obeys these on free
/// accounts too, which is how Free mode controls playback without Premium.
#[tauri::command]
fn media_key(key: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP};
        let vk: u8 = match key.as_str() {
            "playpause" => 0xB3,
            "next" => 0xB0,
            "prev" => 0xB1,
            _ => return Err("Unknown key".into()),
        };
        unsafe {
            keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY, 0);
            keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0);
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = key;
        Err("Media keys only work on Windows".into())
    }
}

/// Shows the Spotify app in front of everything (used for Jams and Free mode).
/// Starts Spotify first if it isn't running.
#[tauri::command]
fn show_spotify() -> Result<(), String> {
    #[cfg(windows)]
    {
        spotify_window::set_hidden(false);
        if spotify_window::bring_to_front() {
            return Ok(());
        }
        let mut launched = false;
        if let Ok(appdata) = std::env::var("APPDATA") {
            let exe = std::path::Path::new(&appdata).join("Spotify").join("Spotify.exe");
            if exe.exists() {
                launched = std::process::Command::new(&exe).spawn().is_ok();
            }
        }
        if !launched {
            open::that("spotify:").map_err(|e| e.to_string())?;
        }
        // its window shows up a few seconds after launch
        std::thread::spawn(|| {
            for _ in 0..40 {
                std::thread::sleep(Duration::from_millis(500));
                if spotify_window::bring_to_front() {
                    break;
                }
            }
        });
        Ok(())
    }
    #[cfg(not(windows))]
    {
        open::that("spotify:").map_err(|e| e.to_string())
    }
}

/// Turns the audio analysis on or off (off = no CPU used by the visualizer).
#[tauri::command]
fn set_audio_source(spotify_only: bool) {
    audio::SPOTIFY_ONLY.store(spotify_only, Ordering::Relaxed);
}

#[tauri::command]
fn audio_source_status() -> &'static str {
    audio::status()
}

#[tauri::command]
fn set_visualizer(on: bool) {
    audio::ENABLED.store(on, Ordering::Relaxed);
}

/// Writes any crash to %LOCALAPPDATA%\com.md.glassplayer\logs\crash.log so problems can be diagnosed.
fn install_crash_log(app: &tauri::App) {
    let Ok(dir) = app.path().app_log_dir() else { return };
    let _ = std::fs::create_dir_all(&dir);
    let file = dir.join("crash.log");
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let when = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let thread = std::thread::current().name().unwrap_or("unnamed").to_string();
        let line = format!("[unix {when}] thread '{thread}': {info}\n");
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&file) {
            let _ = f.write_all(line.as_bytes());
        }
        default_hook(info);
    }));
}

fn main() {
    tauri::Builder::default()
        // opening the app again (Start menu, desktop) just brings back the one already running
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--tray"]),
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            install_crash_log(app);
            start_pin_keeper(app.handle().clone());
            // started with Windows: stay in the tray until clicked
            if std::env::args().any(|a| a == "--tray") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            audio::start(app.handle().clone());
            overlay::start();
            #[cfg(windows)]
            spotify_window::start_watcher();

            // System tray icon: left-click opens the app, right-click shows controls.
            let show = MenuItem::with_id(app, "show", "Show Sonquell", true, None::<&str>)?;
            let play = MenuItem::with_id(app, "playpause", "Play / Pause", true, None::<&str>)?;
            let next = MenuItem::with_id(app, "next", "Next", true, None::<&str>)?;
            let prev = MenuItem::with_id(app, "prev", "Previous", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &play, &next, &prev, &sep, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("Sonquell")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main(app),
                    "quit" => app.exit(0),
                    other => {
                        let _ = app.emit("tray-action", other.to_string());
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // tell the page when Windows moves focus, so it can go light in the background
            if let WindowEvent::Focused(focused) = event {
                if window.label() == "main" {
                    let _ = window.emit("app-focus", *focused);
                }
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && CLOSE_TO_TRAY.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide(); // hidden windows leave the taskbar and Alt+Tab
                }
            }
        })
        .invoke_handler(tauri::generate_handler![spotify_login, open_spotify, set_visualizer, media_state, media_control, fullscreen_app_running, set_overlay, overlay_track, overlay_style, overlay_active, show_popup, set_audio_source, audio_source_status, read_clipboard, set_hide_spotify, set_close_to_tray, open_spotify_link, resolve_jam, app_version, check_update, install_update, media_key, set_pinned, show_spotify, set_autostart, get_autostart])
        .build(tauri::generate_context!())
        .expect("error while running Sonquell")
        .run(|_app, event| {
            // never leave Spotify invisible after Sonquell closes
            if let tauri::RunEvent::Exit = event {
                #[cfg(windows)]
                spotify_window::restore_all();
            }
        });
}
