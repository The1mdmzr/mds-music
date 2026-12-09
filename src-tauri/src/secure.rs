//! Keeps the Spotify login encrypted on disk with Windows' own protection (DPAPI), so only this
//! Windows account on this PC can read it. Spotify's Developer Terms require tokens to be
//! encrypted at rest.

use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("bad name".into());
    }
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("secure");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(format!("{name}.bin")))
}

#[cfg(windows)]
fn protect(data: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
    let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
    let ok = unsafe {
        if encrypt {
            CryptProtectData(&input, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        } else {
            CryptUnprotectData(&input, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        }
    };
    if ok == 0 || out.pbData.is_null() {
        return Err("Windows couldn't encrypt/decrypt the login".into());
    }
    let bytes = unsafe { std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec() };
    unsafe {
        LocalFree(out.pbData as _);
    }
    Ok(bytes)
}

#[cfg(not(windows))]
fn protect(data: &[u8], _encrypt: bool) -> Result<Vec<u8>, String> {
    Ok(data.to_vec())
}

#[tauri::command]
pub fn secure_save(app: AppHandle, name: String, value: String) -> Result<(), String> {
    let enc = protect(value.as_bytes(), true)?;
    std::fs::write(path(&app, &name)?, enc).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secure_load(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let p = path(&app, &name)?;
    let Ok(enc) = std::fs::read(&p) else { return Ok(None) };
    match protect(&enc, false) {
        Ok(bytes) => Ok(String::from_utf8(bytes).ok()),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
pub fn secure_delete(app: AppHandle, name: String) -> Result<(), String> {
    let p = path(&app, &name)?;
    let _ = std::fs::remove_file(p);
    Ok(())
}
