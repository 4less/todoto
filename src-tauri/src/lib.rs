// Thin desktop/Android shell around the web app. All app logic — storage in
// IndexedDB and GitHub sync — lives in the frontend (src/lib/backend/idb.ts),
// so the browser and the native app behave identically. The native pieces
// are clipboard image access, which webviews can't do reliably on Wayland,
// and opening a linked file with the system's default app.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};

// Read an image from the system clipboard and return it as a base64-encoded PNG.
// Returns None if the clipboard contains no image.
#[tauri::command]
fn read_clipboard_image() -> Result<Option<String>, String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    match cb.get_image() {
        Ok(img) => {
            let mut png: Vec<u8> = Vec::new();
            let mut enc = png::Encoder::new(std::io::Cursor::new(&mut png), img.width as u32, img.height as u32);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            let mut w = enc.write_header().map_err(|e| e.to_string())?;
            w.write_image_data(&img.bytes).map_err(|e| e.to_string())?;
            drop(w);
            Ok(Some(B64.encode(&png)))
        }
        Err(_) => Ok(None),
    }
}

// Open a linked file (a path stored on a todo, never a copy) with the system's
// default app. Fails with a readable reason when the path isn't on this machine.
#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    if !std::path::Path::new(&path).exists() {
        return Err("Not found on this computer".into());
    }
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    {
        #[cfg(target_os = "linux")]
        let program = "xdg-open";
        #[cfg(target_os = "macos")]
        let program = "open";
        #[cfg(target_os = "windows")]
        let program = "explorer";
        let mut child = std::process::Command::new(program)
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
        // Reap the launcher so it doesn't linger as a zombie.
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        Err("Linked files open only in the desktop app".into())
    }
}

// Whether a dropped path is a folder, so it can be shown and stored as one.
#[tauri::command]
fn is_dir(path: String) -> bool {
    std::path::Path::new(&path).is_dir()
}

// The apps that can open a linked file, as (desktop id, display name), for the
// "Open with" menu. Linux only: the list comes from the desktop's own MIME
// registry (xdg-mime + gio). Elsewhere it is empty and the menu hides itself.
#[tauri::command]
fn open_with_apps(path: String) -> Result<Vec<(String, String)>, String> {
    if !std::path::Path::new(&path).exists() {
        return Err("Not found on this computer".into());
    }
    #[cfg(target_os = "linux")]
    {
        use std::process::Command;
        let out = Command::new("xdg-mime").args(["query", "filetype", &path]).output().map_err(|e| e.to_string())?;
        let mime = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if mime.is_empty() {
            return Ok(vec![]);
        }
        let out = Command::new("gio").args(["mime", &mime]).output().map_err(|e| e.to_string())?;
        let mut apps: Vec<(String, String)> = Vec::new();
        // Section titles are localized, so only the indented `*.desktop` lines are read.
        for line in String::from_utf8_lossy(&out.stdout).lines() {
            let id = line.trim();
            if !line.starts_with('\t') || !id.ends_with(".desktop") || apps.iter().any(|(a, _)| a == id) {
                continue;
            }
            let name = desktop_app_name(id).unwrap_or_else(|| id.trim_end_matches(".desktop").to_string());
            apps.push((id.to_string(), name));
        }
        Ok(apps)
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(vec![])
    }
}

// The `Name=` of a desktop entry, looked up in the standard application folders.
#[cfg(target_os = "linux")]
fn desktop_app_name(id: &str) -> Option<String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let mut dirs = vec![std::env::var("XDG_DATA_HOME").unwrap_or_else(|_| format!("{home}/.local/share"))];
    let system = std::env::var("XDG_DATA_DIRS").unwrap_or_else(|_| "/usr/local/share:/usr/share".into());
    dirs.extend(system.split(':').map(String::from));
    dirs.push(format!("{home}/.local/share/flatpak/exports/share"));
    dirs.push("/var/lib/flatpak/exports/share".into());
    dirs.push("/var/lib/snapd/desktop".into());
    for dir in dirs {
        let Ok(text) = std::fs::read_to_string(format!("{dir}/applications/{id}")) else { continue };
        let mut in_entry = false;
        for line in text.lines() {
            if line.starts_with('[') {
                in_entry = line.trim() == "[Desktop Entry]";
            } else if in_entry {
                if let Some(name) = line.strip_prefix("Name=") {
                    return Some(name.trim().to_string());
                }
            }
        }
    }
    None
}

// Open a linked file with one of the apps from `open_with_apps`.
#[tauri::command]
fn open_with(path: String, app: String) -> Result<(), String> {
    if !std::path::Path::new(&path).exists() {
        return Err("Not found on this computer".into());
    }
    #[cfg(target_os = "linux")]
    {
        if !app.ends_with(".desktop") || app.contains('/') || app.starts_with('-') {
            return Err("Unknown app".into());
        }
        let mut child = std::process::Command::new("gtk-launch")
            .arg(&app)
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Err("Open with is available on Linux only".into())
    }
}

// ── Encrypted copies of linked files ─────────────────────────────────────────
// The frontend encrypts and uploads (src/lib/vault.ts); the shell only reads
// and writes the plain file on disk, which a webview cannot do.

// Largest file an encrypted copy is kept of. Every update stores a full new
// copy in the repo's history, so this is deliberately modest.
const VAULT_MAX_BYTES: u64 = 25 * 1024 * 1024;

// Size and modification time (ms since the epoch) of a file; None if it is
// not a regular file on this computer.
#[tauri::command]
fn file_info(path: String) -> Option<(u64, u64)> {
    let meta = std::fs::metadata(&path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Some((meta.len(), mtime))
}

// A file's bytes, base64-encoded.
#[tauri::command]
fn read_file_b64(path: String) -> Result<String, String> {
    let meta = std::fs::metadata(&path).map_err(|_| "Not found on this computer".to_string())?;
    if !meta.is_file() {
        return Err("Only files can be kept as an encrypted copy, not folders".into());
    }
    if meta.len() > VAULT_MAX_BYTES {
        return Err("File is larger than 25 MB".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(B64.encode(bytes))
}

// Writes a file from base64 data, creating its folder if needed. The data goes
// to a temporary file first, so a failed write never leaves a half-written file.
#[tauri::command]
fn write_file_b64(path: String, data: String) -> Result<(), String> {
    let target = std::path::Path::new(&path);
    if !target.is_absolute() {
        return Err("Not an absolute path".into());
    }
    if target.is_dir() {
        return Err("A folder is in the way".into());
    }
    let bytes = B64.decode(data.as_bytes()).map_err(|e| e.to_string())?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Cannot create the folder: {e}"))?;
    }
    let tmp = target.with_extension(format!(
        "{}todoto-tmp",
        target.extension().map(|e| format!("{}.", e.to_string_lossy())).unwrap_or_default()
    ));
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, target).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![read_clipboard_image, open_path, is_dir, open_with_apps, open_with, file_info, read_file_b64, write_file_b64])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
