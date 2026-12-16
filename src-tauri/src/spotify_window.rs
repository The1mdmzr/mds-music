//! Windows only: minimizes or fully hides the official Spotify window (taskbar + Alt+Tab).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM};
use windows_sys::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetWindowTextW, IsWindow,
    BringWindowToTop, EnumWindows, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible, SetForegroundWindow,
    ShowWindow, SW_HIDE, SW_RESTORE, SW_SHOWMINNOACTIVE,
};

/// Which process ids are Spotify, so the 2-second watcher doesn't open every visible window's
/// process each time. "Is Spotify" is kept a minute, "isn't" only 10 seconds (ids get reused, and a
/// Spotify that just started mustn't stay unrecognised), and a process that couldn't be checked isn't kept.
static PID_CACHE: Mutex<Vec<(u32, bool, std::time::Instant)>> = Mutex::new(Vec::new());

unsafe fn is_spotify(hwnd: HWND) -> bool {
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, &mut pid);
    if pid == 0 {
        return false;
    }
    let mut cache = PID_CACHE.lock().unwrap_or_else(|p| p.into_inner());
    cache.retain(|(_, yes, at)| at.elapsed() < Duration::from_secs(if *yes { 60 } else { 10 }));
    if let Some(&(_, yes, _)) = cache.iter().find(|(p, _, _)| *p == pid) {
        return yes;
    }
    match process_is_spotify(pid) {
        Some(yes) => {
            cache.push((pid, yes, std::time::Instant::now()));
            yes
        }
        None => false,
    }
}

/// Some(true/false) once the process was looked at; None if Windows wouldn't say.
unsafe fn process_is_spotify(pid: u32) -> Option<bool> {
    let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
    if process.is_null() {
        return None;
    }
    let mut buf = [0u16; 1024];
    let mut len = buf.len() as u32;
    let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) != 0;
    CloseHandle(process);
    if !ok {
        return None;
    }
    Some(String::from_utf16_lossy(&buf[..len as usize]).to_ascii_lowercase().ends_with("\\spotify.exe"))
}

unsafe extern "system" fn on_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if IsWindowVisible(hwnd) != 0 && is_spotify(hwnd) {
        ShowWindow(hwnd, SW_SHOWMINNOACTIVE);
        *(lparam as *mut u32) += 1;
    }
    1
}

/// Minimizes every visible Spotify window. Returns how many were found.
pub fn minimize() -> u32 {
    let mut count = 0u32;
    unsafe {
        EnumWindows(Some(on_window), &mut count as *mut u32 as LPARAM);
    }
    count
}

/// When true, Spotify's windows are kept hidden (checked every 2 seconds, since Spotify can re-show itself).
pub static HIDE: AtomicBool = AtomicBool::new(false);
/// Windows we hid, so exactly those can be shown again.
static HIDDEN: Mutex<Vec<isize>> = Mutex::new(Vec::new());

unsafe extern "system" fn on_window_hide(hwnd: HWND, _: LPARAM) -> BOOL {
    if IsWindowVisible(hwnd) != 0 && is_spotify(hwnd) {
        ShowWindow(hwnd, SW_HIDE);
        if let Ok(mut list) = HIDDEN.lock().or_else(|p| Ok::<_, ()>(p.into_inner())) {
            if !list.contains(&(hwnd as isize)) {
                list.push(hwnd as isize);
            }
        }
    }
    1
}

pub fn hide_all() {
    unsafe {
        EnumWindows(Some(on_window_hide), 0);
    }
}

/// Brings back the windows we hid, minimized so they don't jump in front of you.
pub fn restore_all() {
    if let Ok(mut list) = HIDDEN.lock() {
        for h in list.drain(..) {
            unsafe {
                // a closed window's handle can be reused by another app's window; only show Spotify's
                if IsWindow(h as HWND) != 0 && is_spotify(h as HWND) {
                    ShowWindow(h as HWND, SW_SHOWMINNOACTIVE);
                }
            }
        }
    }
}

pub fn start_watcher() {
    std::thread::spawn(|| loop {
        if HIDE.load(Ordering::Relaxed) {
            let _ = std::panic::catch_unwind(hide_all);
        }
        std::thread::sleep(Duration::from_secs(2));
    });
}

pub fn set_hidden(on: bool) {
    HIDE.store(on, Ordering::Relaxed);
    if on {
        hide_all();
    } else {
        restore_all();
    }
}

unsafe extern "system" fn find_main(hwnd: HWND, lparam: LPARAM) -> BOOL {
    // Spotify's main window is the one with a title; helper windows have none
    if GetWindowTextLengthW(hwnd) > 0 && IsWindowVisible(hwnd) != 0 && is_spotify(hwnd) {
        *(lparam as *mut isize) = hwnd as isize;
        return 0; // stop searching
    }
    1
}

/// Restores Spotify's main window and puts it in front. Returns false if no window was found.
pub fn bring_to_front() -> bool {
    let mut found: isize = 0;
    unsafe {
        EnumWindows(Some(find_main), &mut found as *mut isize as LPARAM);
        if found == 0 {
            return false;
        }
        let h = found as HWND;
        ShowWindow(h, SW_RESTORE);
        BringWindowToTop(h);
        SetForegroundWindow(h);
    }
    true
}

unsafe extern "system" fn on_window_title(hwnd: HWND, lparam: LPARAM) -> BOOL {
    // cheap checks first: only Chromium-style windows with a title, then whether it's Spotify's
    let mut cls = [0u16; 64];
    let n = GetClassNameW(hwnd, cls.as_mut_ptr(), cls.len() as i32);
    if n <= 0 || !String::from_utf16_lossy(&cls[..n as usize]).starts_with("Chrome_WidgetWin") {
        return 1;
    }
    let mut buf = [0u16; 512];
    let len = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
    if len <= 0 || !is_spotify(hwnd) {
        return 1;
    }
    let out = &mut *(lparam as *mut Vec<String>);
    out.push(String::from_utf16_lossy(&buf[..len as usize]));
    1
}

/// The Spotify app's window titles ("Artist - Song" while playing, "Spotify Premium" when paused).
/// They change the moment the song does, long before Spotify's web API catches up, so Sonquell
/// watches them to know when to look. Works while the window is hidden too.
pub fn titles() -> String {
    let mut v: Vec<String> = Vec::new();
    unsafe {
        EnumWindows(Some(on_window_title), &mut v as *mut Vec<String> as LPARAM);
    }
    v.sort();
    v.join("\n")
}
