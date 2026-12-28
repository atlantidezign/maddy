//! Maddy: Tauri 2 backend.
//!
//! Security model: the renderer holds no filesystem permission of its own (see
//! `capabilities/default.json`). Every file operation is one of the commands below, and each one
//! checks the path against `Capabilities` (paths a person or the OS supplied) before acting.
//! Local images additionally go through `assets::AssetRegistry`, which resolves a *reference*
//! relative to an *open document* and authorizes exactly that one file in the asset protocol.

mod assets;
mod capabilities;
mod drafts;
mod settings;
mod update;

use assets::{AssetRegistry, ScopeGrants};
use capabilities::{is_markdown, Capabilities};
use drafts::{AppendOutcome, Draft, DraftStore, Edit};
use serde_json::{json, Map, Value};
use settings::SettingsStore;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_updater::UpdaterExt;

const NORMAL_DOCUMENT_SIZE_LIMIT: u64 = 5 * 1024 * 1024;
const LARGE_DOCUMENT_SIZE_LIMIT: u64 = 20 * 1024 * 1024;
const SAMPLE_FILES: [&str; 17] = [
    "markdown-guide.en.md", "markdown-guide.en-GB.md", "markdown-guide.pt-BR.md", "markdown-guide.pt-PT.md",
    "markdown-guide.es.md", "markdown-guide.fr.md", "markdown-guide.de.md", "markdown-guide.it.md",
    "markdown-guide.nl.md", "markdown-guide.ar.md", "markdown-guide.hi.md", "markdown-guide.ja.md",
    "markdown-guide.zh.md", "markdown-guide.zh-TW.md", "markdown-guide.ru.md",
    "user-manual.en.md", "user-manual.it.md",
];
/// File types a clicked `file:` link must never launch.
const DANGEROUS_EXTENSIONS: [&str; 24] = [
    "exe", "com", "bat", "cmd", "msi", "scr", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "lnk", "jar",
    "sh", "command", "app", "desktop", "appimage", "dll", "reg", "hta", "pif",
];

struct TauriScope(AppHandle);

impl ScopeGrants for TauriScope {
    fn allow_file(&self, path: &Path) {
        // Authorizes this one file; never a directory, never a pattern.
        let _ = self.0.asset_protocol_scope().allow_file(path);
    }
    fn forbid_file(&self, path: &Path) {
        let _ = self.0.asset_protocol_scope().forbid_file(path);
    }
}

pub struct AppState {
    caps: Mutex<Capabilities>,
    registry: Mutex<AssetRegistry>,
    settings: Mutex<SettingsStore>,
    drafts: Mutex<DraftStore>,
    pending_sessions: Mutex<HashMap<String, Vec<PathBuf>>>,
    running_sessions: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pending_open: Mutex<Vec<PathBuf>>,
    renderer_ready: AtomicBool,
    force_quit: AtomicBool,
    pending_quit: AtomicBool,
    close_pending: AtomicBool,
    export_grant: Mutex<Option<PathBuf>>,
    /// Last known (mtime ns, size) of every document read or written, to detect outside edits.
    stamps: Mutex<HashMap<String, (u128, u64)>>,
    session_counter: AtomicU64,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn size_profile(size: u64) -> &'static str {
    if size <= NORMAL_DOCUMENT_SIZE_LIMIT {
        "normal"
    } else if size <= LARGE_DOCUMENT_SIZE_LIMIT {
        "large"
    } else {
        "very-large"
    }
}

fn path_string(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn metadata_of(path: &Path) -> Result<Value, String> {
    if !is_markdown(path) {
        return Err("unsupported".into());
    }
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("unsupported".into());
    }
    Ok(json!({ "path": path_string(path), "sizeBytes": meta.len(), "sizeProfile": size_profile(meta.len()) }))
}

fn disk_stamp(path: &Path) -> Option<(u128, u64)> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos();
    Some((modified, meta.len()))
}

fn record_stamp(state: &AppState, path: &Path) {
    if let Some(stamp) = disk_stamp(path) {
        lock(&state.stamps).insert(path_string(path), stamp);
    }
}

fn read_document(path: &Path) -> Value {
    if !is_markdown(path) {
        return json!({ "ok": false, "error": "unsupported" });
    }
    let result = (|| -> Result<Value, String> {
        let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
        if !meta.is_file() {
            return Err("unsupported".into());
        }
        let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
        let text = match String::from_utf8(bytes) {
            Ok(text) => text,
            Err(err) => String::from_utf8_lossy(err.as_bytes()).into_owned(),
        };
        let content = text.strip_prefix('\u{feff}').unwrap_or(&text).to_string();
        Ok(json!({ "ok": true, "path": path_string(path), "content": content, "sizeBytes": meta.len(), "sizeProfile": size_profile(meta.len()) }))
    })();
    result.unwrap_or_else(|error| json!({ "ok": false, "error": error }))
}

fn remember_dialog_directory(state: &AppState, path: &Path) {
    if let Some(dir) = path.parent() {
        let mut patch = Map::new();
        patch.insert("lastDialogDirectory".into(), json!(path_string(dir)));
        lock(&state.settings).update(&patch);
    }
}

fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !c.is_control())
        .collect();
    let cleaned = cleaned.trim().trim_end_matches('.').to_string();
    if cleaned.is_empty() {
        return cleaned;
    }
    let stem = cleaned.split('.').next().unwrap_or("").to_ascii_lowercase();
    let reserved = matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        || ((stem.starts_with("com") || stem.starts_with("lpt")) && stem.len() == 4 && stem.as_bytes()[3].is_ascii_digit());
    if reserved { format!("_{cleaned}") } else { cleaned }
}

fn suggested_markdown_name(value: Option<&str>) -> String {
    let name = sanitize_file_name(value.unwrap_or(""));
    if name.is_empty() {
        return "untitled.md".into();
    }
    if is_markdown(Path::new(&name)) { name } else { format!("{name}.md") }
}

fn emit_to_renderer<S: serde::Serialize + Clone>(app: &AppHandle, event: &str, payload: S) {
    let _ = app.emit(event, payload);
}

/// System tray / notification area icon: click shows the window; the menu offers Open, New
/// document and Quit. Quit goes through the same unsaved-changes guard as closing the window.
fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let open = MenuItemBuilder::with_id("tray-open", "Open Maddy").build(app)?;
    let new_doc = MenuItemBuilder::with_id("tray-new", "New document").build(app)?;
    let quit = MenuItemBuilder::with_id("tray-quit", "Quit Maddy").build(app)?;
    let menu = MenuBuilder::new(app).items(&[&open, &new_doc, &quit]).build()?;
    let mut builder = TrayIconBuilder::with_id("maddy-tray")
        .tooltip("Maddy")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-open" => reveal_main_window(app),
            "tray-new" => {
                reveal_main_window(app);
                emit_to_renderer(app, "tray-new-document", Value::Null);
            }
            "tray-quit" => {
                reveal_main_window(app);
                app.state::<AppState>().pending_quit.store(true, Ordering::SeqCst);
                request_close(app);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                reveal_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

fn reveal_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Single funnel for every open entry point that is not the renderer's own (association, CLI,
/// second instance). Only metadata is pushed; the renderer pulls the text with `read_path`.
fn open_document_path(app: &AppHandle, path: PathBuf) {
    let state = app.state::<AppState>();
    let Ok(metadata) = metadata_of(&path) else { return };
    lock(&state.caps).grant(&path);
    if state.renderer_ready.load(Ordering::SeqCst) {
        emit_to_renderer(app, "open-document", metadata);
    } else {
        lock(&state.pending_open).push(path);
    }
}

fn markdown_files_from_args<I: IntoIterator<Item = String>>(args: I) -> Vec<PathBuf> {
    args.into_iter()
        .filter(|a| !a.starts_with('-'))
        .map(PathBuf::from)
        .filter(|p| is_markdown(p) && p.is_file())
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Settings & drafts
// ---------------------------------------------------------------------------------------------

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> Result<Value, String> {
    Ok(lock(&state.settings).get())
}

#[tauri::command]
async fn set_settings(state: State<'_, AppState>, patch: Value) -> Result<Value, String> {
    let mut patch = patch.as_object().cloned().unwrap_or_default();
    // Never trust the renderer to name recent files: only paths a person/the OS granted survive.
    if let Some(Value::Array(list)) = patch.get("recentFiles").cloned() {
        let caps = lock(&state.caps);
        let kept: Vec<Value> = list.into_iter().filter(|v| v.as_str().map(|p| caps.allows(Path::new(p))).unwrap_or(false)).collect();
        patch.insert("recentFiles".into(), Value::Array(kept));
    }
    patch.remove("windowBounds"); // the window-state plugin owns window geometry
    Ok(lock(&state.settings).update(&patch))
}

#[tauri::command]
async fn get_drafts(state: State<'_, AppState>) -> Result<Vec<Draft>, String> {
    Ok(lock(&state.drafts).get_drafts())
}

#[tauri::command]
async fn save_draft(state: State<'_, AppState>, draft: Draft) -> Result<Value, String> {
    Ok(match lock(&state.drafts).save_draft(&draft) {
        Ok(()) => json!({ "ok": true }),
        Err(error) => json!({ "ok": false, "error": error }),
    })
}

#[tauri::command]
async fn append_draft_edits(state: State<'_, AppState>, id: String, batches: Vec<Vec<Edit>>, expected_length: usize) -> Result<Value, String> {
    Ok(match lock(&state.drafts).append_edits(&id, &batches, expected_length) {
        Ok(AppendOutcome::Appended) => json!({ "ok": true }),
        Ok(AppendOutcome::UnknownDraft) => json!({ "ok": false, "reason": "unknown-draft" }),
        Ok(AppendOutcome::OutOfSync) => json!({ "ok": false, "reason": "out-of-sync" }),
        Err(error) => json!({ "ok": false, "reason": "error", "error": error }),
    })
}

#[tauri::command]
async fn remove_draft(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    Ok(match lock(&state.drafts).remove_draft(&id) {
        Ok(()) => json!({ "ok": true }),
        Err(error) => json!({ "ok": false, "error": error }),
    })
}

// ---------------------------------------------------------------------------------------------
// Opening, reading, saving
// ---------------------------------------------------------------------------------------------

#[tauri::command]
async fn open_dialog(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let directory = lock(&state.settings).last_dialog_directory();
    let mut dialog = app.dialog().file().add_filter("Markdown", &["md", "markdown"]);
    if let Some(dir) = directory.filter(|d| d.is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    let Some(picked) = dialog.blocking_pick_files() else { return Ok(json!({ "ok": false, "canceled": true })) };
    let paths: Vec<PathBuf> = picked.into_iter().filter_map(|p| p.into_path().ok()).collect();
    if paths.is_empty() {
        return Ok(json!({ "ok": false, "canceled": true }));
    }
    remember_dialog_directory(&state, &paths[0]);
    let id = format!("open-{}", state.session_counter.fetch_add(1, Ordering::SeqCst));
    let total = paths.len();
    lock(&state.pending_sessions).insert(id.clone(), paths);
    Ok(json!({ "ok": true, "sessionId": id, "total": total }))
}

#[tauri::command]
async fn start_open_many(app: AppHandle, state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    let Some(paths) = lock(&state.pending_sessions).remove(&session_id) else { return Ok(()) };
    let canceled = Arc::new(AtomicBool::new(false));
    lock(&state.running_sessions).insert(session_id.clone(), canceled.clone());
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let total = paths.len();
        let mut errors: Vec<String> = Vec::new();
        for (index, path) in paths.iter().enumerate() {
            if canceled.load(Ordering::SeqCst) {
                break;
            }
            match metadata_of(path) {
                Ok(document) => {
                    lock(&state.caps).grant(path);
                    emit_to_renderer(&app, "open-many-progress", json!({ "sessionId": session_id, "completed": index + 1, "total": total, "document": document }));
                }
                Err(error) => {
                    errors.push(error.clone());
                    emit_to_renderer(&app, "open-many-progress", json!({ "sessionId": session_id, "completed": index + 1, "total": total, "error": error }));
                }
            }
        }
        lock(&state.running_sessions).remove(&session_id);
        emit_to_renderer(&app, "open-many-done", json!({ "sessionId": session_id, "canceled": canceled.load(Ordering::SeqCst), "errors": errors }));
    });
    Ok(())
}

#[tauri::command]
async fn cancel_open_many(state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    lock(&state.pending_sessions).remove(&session_id);
    if let Some(flag) = lock(&state.running_sessions).get(&session_id) {
        flag.store(true, Ordering::SeqCst);
    }
    Ok(())
}

#[tauri::command]
async fn authorize_dropped_path(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let path = PathBuf::from(path);
    if metadata_of(&path).is_err() {
        return Ok(String::new());
    }
    lock(&state.caps).grant(&path);
    Ok(path_string(&path))
}

#[tauri::command]
async fn read_path(state: State<'_, AppState>, path: String) -> Result<Value, String> {
    let path = PathBuf::from(path);
    // A renderer-supplied path never grants itself: a person or the OS must have supplied it first.
    if !lock(&state.caps).allows(&path) {
        return Ok(json!({ "ok": false, "error": "forbidden" }));
    }
    let result = read_document(&path);
    if result.get("ok").and_then(Value::as_bool) == Some(true) {
        record_stamp(&state, &path);
    }
    Ok(result)
}

/// Compares each document's file with what Maddy last read or wrote. Returns only the ones that
/// changed (`modified`) or vanished (`deleted`); nothing is read, nothing is overwritten.
#[tauri::command]
async fn check_external_changes(state: State<'_, AppState>, paths: Vec<String>) -> Result<Value, String> {
    let mut changes = Vec::new();
    for raw in paths.into_iter().take(500) {
        let path = PathBuf::from(&raw);
        if !lock(&state.caps).allows_write(&path) {
            continue;
        }
        let known = lock(&state.stamps).get(&path_string(&path)).copied();
        let Some(known) = known else { continue };
        match disk_stamp(&path) {
            None => changes.push(json!({ "path": raw, "status": "deleted" })),
            Some(now) if now != known => changes.push(json!({ "path": raw, "status": "modified" })),
            _ => {}
        }
    }
    Ok(Value::Array(changes))
}

/// The user chose to keep the in-memory version: adopt the file's current stamp so the next
/// save is no longer reported as a conflict (and, deliberately, overwrites).
#[tauri::command]
async fn acknowledge_external_change(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    if lock(&state.caps).allows_write(&path) {
        match disk_stamp(&path) {
            Some(stamp) => {
                lock(&state.stamps).insert(path_string(&path), stamp);
            }
            None => {
                lock(&state.stamps).remove(&path_string(&path));
            }
        }
    }
    Ok(())
}

#[tauri::command]
async fn read_sample(app: AppHandle, state: State<'_, AppState>, name: String) -> Result<Value, String> {
    if !SAMPLE_FILES.contains(&name.as_str()) {
        return Ok(json!({ "ok": false, "error": "unsupported" }));
    }
    let resolved = app
        .path()
        .resolve(format!("samples/{name}"), tauri::path::BaseDirectory::Resource)
        .ok()
        .filter(|p| p.is_file())
        .or_else(|| {
            // `tauri dev` / cargo run: fall back to the source tree.
            let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../samples").join(&name);
            dev.is_file().then_some(dev)
        });
    let Some(path) = resolved else { return Ok(json!({ "ok": false, "error": "File not found." })) };
    lock(&state.caps).grant_read_only(&path);
    Ok(read_document(&path))
}

#[tauri::command]
async fn save_file(state: State<'_, AppState>, path: String, content: String, force: Option<bool>) -> Result<Value, String> {
    let path = PathBuf::from(path);
    if !is_markdown(&path) {
        return Ok(json!({ "ok": false, "error": "unsupported" }));
    }
    if !lock(&state.caps).allows_write(&path) {
        return Ok(json!({ "ok": false, "error": "forbidden" }));
    }
    // Never overwrite a file that changed (or disappeared) outside Maddy without the user knowing.
    if force != Some(true) {
        let known = lock(&state.stamps).get(&path_string(&path)).copied();
        if let Some(known) = known {
            if disk_stamp(&path) != Some(known) {
                return Ok(json!({ "ok": false, "error": "conflict", "conflict": true }));
            }
        }
    }
    Ok(match std::fs::write(&path, content) {
        Ok(()) => {
            remember_dialog_directory(&state, &path);
            record_stamp(&state, &path);
            json!({ "ok": true, "path": path_string(&path) })
        }
        Err(error) => json!({ "ok": false, "error": error.to_string() }),
    })
}

#[tauri::command]
async fn save_file_as(app: AppHandle, state: State<'_, AppState>, content: String, suggested_name: Option<String>) -> Result<Value, String> {
    let file_name = suggested_markdown_name(suggested_name.as_deref());
    let directory = lock(&state.settings).last_dialog_directory();
    let mut dialog = app.dialog().file().add_filter("Markdown", &["md", "markdown"]).set_file_name(file_name);
    if let Some(dir) = directory.filter(|d| d.is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    let Some(picked) = dialog.blocking_save_file() else { return Ok(json!({ "ok": false, "canceled": true })) };
    let Ok(mut path) = picked.into_path() else { return Ok(json!({ "ok": false, "error": "unsupported" })) };
    if !is_markdown(&path) {
        let mut name = path.file_name().map(|n| n.to_os_string()).unwrap_or_default();
        name.push(".md");
        path.set_file_name(name);
    }
    remember_dialog_directory(&state, &path);
    lock(&state.caps).grant(&path);
    Ok(match std::fs::write(&path, content) {
        Ok(()) => {
            record_stamp(&state, &path);
            json!({ "ok": true, "path": path_string(&path) })
        }
        Err(error) => json!({ "ok": false, "error": error.to_string() }),
    })
}

fn local_link_target(state: &AppState, file_url: &str) -> Result<PathBuf, &'static str> {
    let url = url::Url::parse(file_url).map_err(|_| "unsupported")?;
    if url.scheme() != "file" {
        return Err("unsupported");
    }
    let path = url.to_file_path().map_err(|_| "unsupported")?;
    let canonical = dunce::canonicalize(&path).map_err(|_| "File not found.")?;
    if !canonical.is_file() {
        return Err("File not found.");
    }
    // Only inside the directory of a document the user opened.
    if !lock(&state.caps).directory_contains(&canonical) {
        return Err("forbidden");
    }
    let dangerous = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| DANGEROUS_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false);
    if dangerous {
        return Err("forbidden");
    }
    Ok(canonical)
}

#[tauri::command]
async fn open_local_path(app: AppHandle, state: State<'_, AppState>, file_url: String) -> Result<Value, String> {
    Ok(match local_link_target(&state, &file_url) {
        Ok(path) => match app.opener().open_path(path_string(&path), None::<&str>) {
            Ok(()) => json!({ "ok": true, "path": path_string(&path) }),
            Err(error) => json!({ "ok": false, "error": error.to_string() }),
        },
        Err(error) => json!({ "ok": false, "error": error }),
    })
}

#[tauri::command]
async fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|_| "unsupported".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https" | "mailto") {
        return Err("unsupported".into());
    }
    app.opener().open_url(parsed.as_str(), None::<&str>).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------------------------
// Attachments: pasted / dropped images are stored next to the document
// ---------------------------------------------------------------------------------------------

/// Validates the attachments folder: a plain relative path that stays inside the document folder.
fn attachments_dir_ok(dir: &str) -> bool {
    let trimmed = dir.trim();
    if trimmed.is_empty() || trimmed.len() > 120 || trimmed.contains(':') || trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return false;
    }
    trimmed.split(['/', '\\']).all(|part| !part.is_empty() && part != ".." && part != "." && !part.chars().any(|c| c.is_control() || "<>\"|?*".contains(c)))
}

fn attachment_stem(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(40)
        .collect();
    if cleaned.is_empty() { "image".into() } else { cleaned }
}

/// Picks a free `<dir>/<stem>[-n].<ext>` beside `document`, lets `write` create it and returns the
/// document-relative reference (forward slashes).
fn place_attachment(
    document: &Path,
    dir: &str,
    stem: &str,
    ext: &str,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<String, String> {
    let ext = ext.trim_start_matches('.').to_ascii_lowercase();
    if !assets::IMAGE_EXTENSIONS.contains(&ext.as_str()) {
        return Err("unsupported".into());
    }
    if !attachments_dir_ok(dir) {
        return Err("invalid folder".into());
    }
    let dir = dir.trim().replace('\\', "/");
    let folder = document.parent().ok_or("no folder")?.join(&dir);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let stem = attachment_stem(stem);
    let mut name = format!("{stem}.{ext}");
    let mut n = 1;
    while folder.join(&name).exists() {
        name = format!("{stem}-{n}.{ext}");
        n += 1;
        if n > 9999 {
            return Err("too many files".into());
        }
    }
    write(&folder.join(&name)).map_err(|e| e.to_string())?;
    Ok(format!("{}/{}", dir.trim_end_matches('/'), name))
}

/// Image files directly inside `<document folder>/<dir>`, as (name, bytes), sorted by name.
fn list_attachment_files(document: &Path, dir: &str) -> Result<Vec<(String, u64)>, String> {
    if !attachments_dir_ok(dir) {
        return Err("invalid folder".into());
    }
    let folder = document.parent().ok_or("no folder")?.join(dir.trim().replace('\\', "/"));
    let Ok(entries) = std::fs::read_dir(&folder) else { return Ok(Vec::new()) };
    let mut files: Vec<(String, u64)> = entries
        .flatten()
        .filter_map(|entry| {
            let meta = entry.metadata().ok()?;
            let path = entry.path();
            (meta.is_file() && assets::has_image_extension(&path)).then(|| (entry.file_name().to_string_lossy().into_owned(), meta.len()))
        })
        .collect();
    files.sort();
    Ok(files)
}

/// Deletes the named image files from the attachments folder; names must be plain file names.
fn delete_attachment_files(document: &Path, dir: &str, names: &[String]) -> Result<usize, String> {
    if !attachments_dir_ok(dir) {
        return Err("invalid folder".into());
    }
    let folder = document.parent().ok_or("no folder")?.join(dir.trim().replace('\\', "/"));
    let mut removed = 0;
    for name in names {
        if name.is_empty() || name.contains(['/', '\\']) || name == "." || name == ".." {
            continue;
        }
        let path = folder.join(name);
        if assets::has_image_extension(&path) && path.is_file() && std::fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

/// The image files in the attachments folder beside `doc_path` (the page compares them with the text).
#[tauri::command]
async fn list_attachments(state: State<'_, AppState>, doc_path: String, dir: String) -> Result<Value, String> {
    let doc = PathBuf::from(doc_path);
    if !lock(&state.caps).allows(&doc) {
        return Ok(json!({ "ok": false, "error": "forbidden" }));
    }
    Ok(match list_attachment_files(&doc, &dir) {
        Ok(files) => json!({ "ok": true, "files": files.into_iter().map(|(name, size)| json!({ "name": name, "size": size })).collect::<Vec<_>>() }),
        Err(error) => json!({ "ok": false, "error": error }),
    })
}

/// Deletes image files from the attachments folder beside `doc_path`; only after the person confirmed.
#[tauri::command]
async fn delete_attachments(state: State<'_, AppState>, doc_path: String, dir: String, names: Vec<String>) -> Result<Value, String> {
    let doc = PathBuf::from(doc_path);
    if !lock(&state.caps).allows_write(&doc) {
        return Ok(json!({ "ok": false, "error": "forbidden" }));
    }
    Ok(match delete_attachment_files(&doc, &dir, &names) {
        Ok(count) => json!({ "ok": true, "removed": count }),
        Err(error) => json!({ "ok": false, "error": error }),
    })
}

/// Raw body = image bytes; headers `x-doc-path`, `x-attachments-dir`, `x-image-ext`, `x-image-name` (all percent-encoded).
#[tauri::command]
async fn save_pasted_image(state: State<'_, AppState>, request: Request<'_>) -> Result<Value, String> {
    let header = |name: &str| -> Option<String> {
        let raw = request.headers().get(name)?.to_str().ok()?;
        percent_encoding::percent_decode_str(raw).decode_utf8().ok().map(|c| c.into_owned())
    };
    let (Some(doc), Some(dir), Some(ext)) = (header("x-doc-path"), header("x-attachments-dir"), header("x-image-ext")) else {
        return Ok(json!({ "ok": false, "error": "missing parameters" }));
    };
    let name = header("x-image-name").unwrap_or_default();
    let doc = PathBuf::from(doc);
    if !lock(&state.caps).allows(&doc) {
        return Ok(json!({ "ok": false, "error": "forbidden" }));
    }
    let InvokeBody::Raw(bytes) = request.body() else { return Ok(json!({ "ok": false, "error": "expected a binary body" })) };
    if bytes.is_empty() || bytes.len() as u64 > assets::MAX_IMAGE_BYTES {
        return Ok(json!({ "ok": false, "error": "invalid size" }));
    }
    Ok(match place_attachment(&doc, &dir, &name, &ext, |target| std::fs::write(target, bytes)) {
        Ok(reference) => json!({ "ok": true, "reference": reference }),
        Err(error) => json!({ "ok": false, "error": error }),
    })
}

/// Copies an image the person dropped on the window into the attachments folder of `doc_path`.
#[tauri::command]
async fn import_image(state: State<'_, AppState>, doc_path: String, source_path: String, dir: String) -> Result<Value, String> {
    let doc = PathBuf::from(doc_path);
    let source = PathBuf::from(source_path);
    // The drop grant (authorize_dropped_path) is what makes the source readable.
    if !lock(&state.caps).allows(&doc) || !lock(&state.caps).allows(&source) {
        return Ok(json!({ "ok": false, "error": "forbidden" }));
    }
    if !assets::has_image_extension(&source) {
        return Ok(json!({ "ok": false, "error": "unsupported" }));
    }
    match std::fs::metadata(&source) {
        Ok(m) if m.is_file() && m.len() <= assets::MAX_IMAGE_BYTES => {}
        _ => return Ok(json!({ "ok": false, "error": "invalid size" })),
    }
    let ext = source.extension().and_then(|e| e.to_str()).unwrap_or("").to_string();
    let stem = source.file_stem().and_then(|s| s.to_str()).unwrap_or("image").to_string();
    Ok(match place_attachment(&doc, &dir, &stem, &ext, |target| std::fs::copy(&source, target).map(|_| ())) {
        Ok(reference) => json!({ "ok": true, "reference": reference }),
        Err(error) => json!({ "ok": false, "error": error }),
    })
}

/// A relative link to another Markdown file: authorizes it (same folder rules as local links) so it can open in a tab.
#[tauri::command]
async fn authorize_linked_document(state: State<'_, AppState>, file_url: String) -> Result<Value, String> {
    Ok(match local_link_target(&state, &file_url) {
        Ok(path) => {
            let markdown = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| matches!(e.to_ascii_lowercase().as_str(), "md" | "markdown" | "mdown" | "mkd" | "txt"))
                .unwrap_or(false);
            if markdown {
                lock(&state.caps).grant(&path);
                json!({ "ok": true, "path": path_string(&path) })
            } else {
                json!({ "ok": false, "error": "unsupported" })
            }
        }
        Err(error) => json!({ "ok": false, "error": error }),
    })
}

// ---------------------------------------------------------------------------------------------
// Local images (Asset Protocol)
// ---------------------------------------------------------------------------------------------

#[derive(serde::Deserialize)]
struct DocumentRegistration {
    id: String,
    path: Option<String>,
}

#[tauri::command]
async fn sync_documents(app: AppHandle, state: State<'_, AppState>, documents: Vec<DocumentRegistration>) -> Result<(), String> {
    let open = documents.into_iter().map(|d| (d.id, d.path.map(PathBuf::from))).collect();
    let caps = lock(&state.caps);
    lock(&state.registry).sync(open, |path| caps.allows(path), &TauriScope(app));
    Ok(())
}

#[tauri::command]
async fn resolve_image(app: AppHandle, state: State<'_, AppState>, document_id: String, reference: String) -> Result<Value, String> {
    Ok(match lock(&state.registry).resolve(&document_id, &reference, &TauriScope(app)) {
        Ok(path) => json!({ "ok": true, "path": path_string(&path) }),
        Err(error) => json!({ "ok": false, "error": error.code() }),
    })
}

#[tauri::command]
async fn read_image_data_url(state: State<'_, AppState>, document_id: String, reference: String) -> Result<Value, String> {
    use base64::Engine;
    let resolved = lock(&state.registry).resolve_for_read(&document_id, &reference);
    Ok(match resolved {
        Ok(path) => {
            let too_large = std::fs::metadata(&path).map(|m| m.len() > assets::MAX_INLINE_IMAGE_BYTES).unwrap_or(true);
            if too_large {
                json!({ "ok": false, "error": assets::ResolveError::TooLarge.code() })
            } else {
                match std::fs::read(&path) {
                    Ok(bytes) => json!({ "ok": true, "dataUrl": format!("data:{};base64,{}", assets::mime_for(&path), base64::engine::general_purpose::STANDARD.encode(bytes)) }),
                    Err(_) => json!({ "ok": false, "error": assets::ResolveError::NotFound.code() }),
                }
            }
        }
        Err(error) => json!({ "ok": false, "error": error.code() }),
    })
}

// ---------------------------------------------------------------------------------------------
// Export destinations
// ---------------------------------------------------------------------------------------------

#[tauri::command]
async fn export_pick_path(app: AppHandle, state: State<'_, AppState>, format: String, base_name: String) -> Result<Value, String> {
    let (label, extension) = match format.as_str() {
        "html" => ("HTML", "html"),
        "pdf" => ("PDF", "pdf"),
        "png" => ("PNG", "png"),
        _ => return Ok(json!({ "ok": false, "error": "unsupported" })),
    };
    let stem = sanitize_file_name(&base_name);
    let stem = if stem.is_empty() { "document".to_string() } else { stem };
    let directory = lock(&state.settings).last_dialog_directory();
    let mut dialog = app.dialog().file().add_filter(label, &[extension]).set_file_name(format!("{stem}.{extension}"));
    if let Some(dir) = directory.filter(|d| d.is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    let Some(picked) = dialog.blocking_save_file() else { return Ok(json!({ "ok": false, "canceled": true })) };
    let Ok(mut path) = picked.into_path() else { return Ok(json!({ "ok": false, "error": "unsupported" })) };
    if path.extension().map(|e| e.to_ascii_lowercase() != extension).unwrap_or(true) {
        let mut name = path.file_name().map(|n| n.to_os_string()).unwrap_or_default();
        name.push(format!(".{extension}"));
        path.set_file_name(name);
    }
    remember_dialog_directory(&state, &path);
    *lock(&state.export_grant) = Some(path.clone());
    Ok(json!({ "ok": true, "path": path_string(&path) }))
}

/// Writes the raw request body to the single path the user picked with `export_pick_path`
/// (header `x-export-path`). The grant is consumed: one dialog, one write.
#[tauri::command]
async fn export_write_file(state: State<'_, AppState>, request: Request<'_>) -> Result<(), String> {
    let header = request
        .headers()
        .get("x-export-path")
        .and_then(|v| v.to_str().ok())
        .ok_or("missing export path")?;
    let decoded = percent_encoding::percent_decode_str(header).decode_utf8().map_err(|_| "invalid export path")?;
    let requested = PathBuf::from(decoded.as_ref());
    let granted = lock(&state.export_grant).take().ok_or("no export destination was chosen")?;
    if granted != requested {
        return Err("forbidden".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else { return Err("expected a binary body".into()) };
    std::fs::write(&granted, bytes).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------------------------

fn request_close(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.close_pending.swap(true, Ordering::SeqCst) {
        return;
    }
    emit_to_renderer(app, "request-close", Value::Null);
}

#[tauri::command]
async fn renderer_ready(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.renderer_ready.store(true, Ordering::SeqCst);
    // The window starts hidden (no grey frame at the wrong place); the first painted UI shows it.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.destroy();
    }
    let pending: Vec<PathBuf> = std::mem::take(&mut *lock(&state.pending_open));
    for path in pending {
        open_document_path(&app, path);
    }
    #[cfg(feature = "e2e")]
    e2e::on_renderer_ready(&app);
    Ok(())
}

#[tauri::command]
async fn request_quit(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.pending_quit.store(true, Ordering::SeqCst);
    request_close(&app);
    Ok(())
}

#[tauri::command]
async fn confirm_close(app: AppHandle, state: State<'_, AppState>, should_close: bool) -> Result<(), String> {
    state.close_pending.store(false, Ordering::SeqCst);
    if should_close {
        state.force_quit.store(true, Ordering::SeqCst);
        if state.pending_quit.swap(false, Ordering::SeqCst) {
            app.exit(0);
        } else if let Some(window) = app.get_webview_window("main") {
            let _ = window.close();
        }
    } else {
        state.pending_quit.store(false, Ordering::SeqCst);
    }
    Ok(())
}

#[tauri::command]
async fn get_update_state() -> Result<Value, String> {
    Ok(update::idle())
}

#[tauri::command]
async fn check_for_update(app: AppHandle) -> Result<Value, String> {
    let mut state = tauri::async_runtime::spawn_blocking(update::check).await.map_err(|e| e.to_string())?;
    state["canInstall"] = json!(update::install_blocker(&app).is_none());
    Ok(state)
}

/// Downloads the signed update announced by `latest.json` on the GitHub release, verifies its
/// signature against the public key in `tauri.conf.json`, installs it and restarts Maddy.
/// Progress goes to the renderer as `update-state` events; failures come back as an `error` state.
#[tauri::command]
async fn install_update(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    if let Some(reason) = update::install_blocker(&app) {
        return Ok(update::failure(&reason));
    }
    let current = update::current_version();
    let result: Result<(), String> = async {
        let endpoint = update::manifest_url().parse().map_err(|e: url::ParseError| e.to_string())?;
        let updater = app
            .updater_builder()
            .endpoints(vec![endpoint])
            .map_err(|e| e.to_string())?
            .build()
            .map_err(|e| e.to_string())?;
        let Some(found) = updater.check().await.map_err(|e| e.to_string())? else {
            return Err("No newer signed update is published yet (latest.json is missing or not newer).".into());
        };
        let version = found.version.clone();
        let progress_app = app.clone();
        let done_app = app.clone();
        let done_version = version.clone();
        let mut downloaded: u64 = 0;
        let mut last_percent: i64 = -1;
        found
            .download_and_install(
                move |chunk, total| {
                    downloaded += chunk as u64;
                    let percent = total.filter(|t| *t > 0).map(|t| ((downloaded as f64 / t as f64) * 100.0).min(100.0) as i64);
                    if percent.unwrap_or(-2) == last_percent { return; }
                    last_percent = percent.unwrap_or(-2);
                    let mut payload = json!({ "status": "downloading", "currentVersion": current, "version": version });
                    if let Some(p) = percent { payload["progress"] = json!(p); }
                    let _ = progress_app.emit("update-state", payload);
                },
                move || {
                    let _ = done_app.emit("update-state", json!({ "status": "installing", "currentVersion": current, "version": done_version }));
                },
            )
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    .await;
    match result {
        Ok(()) => {
            // Windows has already handed over to the installer and exited. Elsewhere restart now;
            // unsaved edits stay in the recovery drafts, so the close guard must not intercept.
            state.force_quit.store(true, Ordering::SeqCst);
            app.restart()
        }
        Err(error) => Ok(update::failure(&error)),
    }
}

#[cfg(feature = "e2e")]
mod e2e {
    //! Test harness compiled only with `--features e2e`: runs a script inside the real WebView
    //! (WebKitGTK / WebView2 / WKWebView) and collects its JSON report. Used by `tests/e2e`.
    use super::*;

    pub fn on_renderer_ready(app: &AppHandle) {
        let Ok(script_path) = std::env::var("MADDY_E2E_SCRIPT") else { return };
        let app = app.clone();
        std::thread::spawn(move || {
            let script = std::fs::read_to_string(script_path).unwrap_or_default();
            std::thread::sleep(std::time::Duration::from_millis(1500));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.eval(&script);
            }
        });
    }

    /// Simulates another program editing or deleting a file (bypasses Maddy's own stamp tracking).
    #[tauri::command]
    pub async fn e2e_write(path: String, content: String) -> Result<(), String> {
        std::fs::write(path, content).map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn e2e_remove(path: String) -> Result<(), String> {
        std::fs::remove_file(path).map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn e2e_report(app: AppHandle, report: Value) -> Result<(), String> {
        if let Ok(out) = std::env::var("MADDY_E2E_OUT") {
            std::fs::write(out, serde_json::to_string_pretty(&report).unwrap_or_default()).map_err(|e| e.to_string())?;
        }
        app.state::<AppState>().force_quit.store(true, Ordering::SeqCst);
        app.exit(0);
        Ok(())
    }
}

// ---------------------------------------------------------------------------------------------
// App wiring
// ---------------------------------------------------------------------------------------------

pub fn run() {
    let builder = tauri::Builder::default();

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // A second launch ("Open with Maddy"): hand its files to the running window.
            for path in markdown_files_from_args(argv.into_iter().skip(1)) {
                open_document_path(app, path);
            }
            reveal_main_window(app);
        }))
        .plugin(
            // Position and size come back while the window is still hidden; it is shown once the UI has painted.
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["splash"])
                .with_state_flags(tauri_plugin_window_state::StateFlags::all() - tauri_plugin_window_state::StateFlags::VISIBLE)
                .build(),
        );

    // Signed in-app updates (desktop only). Nothing is contacted until the person clicks Install.
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Splash: the app icon in a small borderless window until the main window is ready.
            #[cfg(not(feature = "e2e"))]
            {
                let _ = tauri::WebviewWindowBuilder::new(app, "splash", tauri::WebviewUrl::App("splash.html".into()))
                    .title("Maddy")
                    .inner_size(240.0, 240.0)
                    .center()
                    .decorations(false)
                    .resizable(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .background_color(tauri::window::Color(21, 16, 31, 255))
                    .build();
            }
            // Safety net: the window starts hidden and is shown when the UI is ready; never leave it hidden for good.
            {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(8));
                    if let Some(window) = handle.get_webview_window("main") {
                        if !window.is_visible().unwrap_or(true) {
                            let _ = window.show();
                        }
                    }
                    if let Some(splash) = handle.get_webview_window("splash") {
                        let _ = splash.destroy();
                    }
                });
            }
            let data_dir = std::env::var("MADDY_DATA_DIR")
                .ok()
                .filter(|_| cfg!(feature = "e2e"))
                .map(PathBuf::from)
                .unwrap_or_else(|| app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("maddy")));
            let _ = std::fs::create_dir_all(&data_dir);
            let locale = sys_locale::get_locale().unwrap_or_default();
            let settings = SettingsStore::load(data_dir.clone(), &locale);
            let mut caps = Capabilities::default();
            // Recent files are paths the user opened in an earlier session.
            for path in settings.recent_files() {
                if is_markdown(&path) {
                    caps.grant(&path);
                }
            }
            app.manage(AppState {
                caps: Mutex::new(caps),
                registry: Mutex::new(AssetRegistry::new()),
                settings: Mutex::new(settings),
                drafts: Mutex::new(DraftStore::new(data_dir)),
                pending_sessions: Mutex::new(HashMap::new()),
                running_sessions: Mutex::new(HashMap::new()),
                pending_open: Mutex::new(Vec::new()),
                renderer_ready: AtomicBool::new(false),
                force_quit: AtomicBool::new(false),
                pending_quit: AtomicBool::new(false),
                close_pending: AtomicBool::new(false),
                export_grant: Mutex::new(None),
                stamps: Mutex::new(HashMap::new()),
                session_counter: AtomicU64::new(1),
            });
            // Files passed on the command line / by a file association at launch.
            for path in markdown_files_from_args(std::env::args().skip(1)) {
                open_document_path(app.handle(), path);
            }
            if let Err(error) = setup_tray(app.handle()) {
                eprintln!("tray unavailable: {error}");
            }
            #[cfg(target_os = "macos")]
            {
                // macOS needs an application menu for Cmd+C/V/X/A to reach the WebView.
                if let Ok(menu) = tauri::menu::Menu::default(app.handle()) {
                    let _ = app.set_menu(menu);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Only the main window takes part in the unsaved-changes flow (not the startup splash).
            if window.label() != "main" { return; }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let state = app.state::<AppState>();
                if !state.force_quit.load(Ordering::SeqCst) {
                    api.prevent_close();
                    request_close(app);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_settings, set_settings, get_drafts, save_draft, append_draft_edits, remove_draft, open_dialog,
            start_open_many, cancel_open_many, authorize_dropped_path, read_path, read_sample, save_file, save_file_as,
            open_local_path, authorize_linked_document, list_attachments, delete_attachments, save_pasted_image, import_image, open_external, sync_documents, resolve_image, read_image_data_url, export_pick_path,
            export_write_file, check_external_changes, acknowledge_external_change, renderer_ready, request_quit, confirm_close, get_update_state, check_for_update, install_update,
            #[cfg(feature = "e2e")]
            e2e::e2e_report,
            #[cfg(feature = "e2e")]
            e2e::e2e_write,
            #[cfg(feature = "e2e")]
            e2e::e2e_remove
        ])
        .build(tauri::generate_context!())
        .expect("error while building Maddy");

    app.run(|app, event| match event {
        tauri::RunEvent::ExitRequested { api, code, .. } => {
            // A user-initiated quit (Cmd+Q, dock menu) goes through the unsaved-changes guard.
            let state = app.state::<AppState>();
            if code.is_none() && !state.force_quit.load(Ordering::SeqCst) {
                api.prevent_exit();
                state.pending_quit.store(true, Ordering::SeqCst);
                request_close(app);
            }
        }
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        tauri::RunEvent::Opened { urls } => {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    open_document_path(app, path);
                }
            }
            reveal_main_window(app);
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

        #[test]
    fn attachments_can_be_listed_and_only_plain_image_names_deleted() {
        let root = std::env::temp_dir().join(format!("maddy-att-del-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("assets")).unwrap();
        std::fs::write(root.join("assets/a.png"), b"a").unwrap();
        std::fs::write(root.join("assets/b.jpg"), b"bb").unwrap();
        std::fs::write(root.join("assets/notes.txt"), b"t").unwrap();
        std::fs::write(root.join("keep.png"), b"k").unwrap();
        let doc = root.join("note.md");
        let files = list_attachment_files(&doc, "assets").unwrap();
        assert_eq!(files, vec![("a.png".to_string(), 1), ("b.jpg".to_string(), 2)]);
        assert!(list_attachment_files(&doc, "../x").is_err());
        let names = vec!["a.png".to_string(), "../keep.png".to_string(), "notes.txt".to_string(), "missing.png".to_string()];
        assert_eq!(delete_attachment_files(&doc, "assets", &names).unwrap(), 1);
        assert!(!root.join("assets/a.png").exists());
        assert!(root.join("keep.png").exists() && root.join("assets/notes.txt").exists() && root.join("assets/b.jpg").exists());
        assert!(delete_attachment_files(&doc, "../assets", &names).is_err());
    }

    #[test]
    fn attachments_are_placed_beside_the_document_without_overwriting() {
        let root = std::env::temp_dir().join(format!("maddy-att-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let doc = root.join("note.md");
        let first = place_attachment(&doc, "assets", "My shot!", "PNG", |p| std::fs::write(p, b"a")).unwrap();
        let second = place_attachment(&doc, "assets", "My shot!", "png", |p| std::fs::write(p, b"b")).unwrap();
        assert_eq!(first, "assets/My-shot.png");
        assert_eq!(second, "assets/My-shot-1.png");
        assert_eq!(std::fs::read(root.join("assets/My-shot.png")).unwrap(), b"a");
        assert!(place_attachment(&doc, "../out", "x", "png", |_| Ok(())).is_err());
        assert!(place_attachment(&doc, "/abs", "x", "png", |_| Ok(())).is_err());
        assert!(place_attachment(&doc, "C:\\x", "x", "png", |_| Ok(())).is_err());
        assert!(place_attachment(&doc, "assets", "x", "exe", |_| Ok(())).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn disk_stamp_changes_when_a_file_is_edited_or_removed() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("note.md");
        assert_eq!(disk_stamp(&file), None);
        std::fs::write(&file, "one").unwrap();
        let first = disk_stamp(&file).unwrap();
        assert_eq!(disk_stamp(&file), Some(first));
        std::fs::write(&file, "one and more").unwrap();
        assert_ne!(disk_stamp(&file), Some(first));
        std::fs::remove_file(&file).unwrap();
        assert_eq!(disk_stamp(&file), None);
    }
}
