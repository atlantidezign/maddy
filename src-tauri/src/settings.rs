use serde_json::{json, Map, Value};
use std::fs;
use std::path::PathBuf;

pub const SUPPORTED_LANGUAGES: [&str; 15] = [
    "en", "en-GB", "pt-BR", "pt-PT", "es", "fr", "de", "it", "nl", "ar", "hi", "ja", "zh", "zh-TW", "ru",
];
pub const MAX_RECENT_FILES: usize = 3;

pub fn resolve_language(locale: &str) -> &'static str {
    let normalized = locale.replace('_', "-").to_lowercase();
    if normalized.is_empty() {
        return "en";
    }
    if let Some(exact) = SUPPORTED_LANGUAGES.iter().find(|l| l.to_lowercase() == normalized) {
        return exact;
    }
    if normalized == "zh-hant" || normalized.starts_with("zh-hant-") || normalized == "zh-tw" || normalized == "zh-hk" {
        return "zh-TW";
    }
    let base = normalized.split('-').next().unwrap_or("");
    SUPPORTED_LANGUAGES
        .iter()
        .find(|l| l.split('-').next().unwrap_or("").to_lowercase() == base)
        .copied()
        .unwrap_or("en")
}

/// Ids of the selectable app color themes (kept in sync with src/themes.ts).
const COLOR_THEMES: &[&str] = &[
    "default", "graphite", "ocean", "forest", "ember", "rose", "amethyst", "silver", "lavender", "sky", "mint", "prism",
];

fn bounded(value: Option<&Value>, fallback: f64, min: f64, max: f64) -> f64 {
    match value.and_then(Value::as_f64) {
        Some(v) if v.is_finite() => v.clamp(min, max),
        _ => fallback,
    }
}

fn defaults(locale: &str) -> Map<String, Value> {
    let Value::Object(map) = json!({
        "theme": "dark",
        "previewTheme": "dark",
        "colorTheme": "default",
        "language": resolve_language(locale),
        "previewFontFamily": "Poppins",
        "previewFontSize": 16,
        "editorFontSize": 14,
        "previewLineHeight": 1.7,
        "previewFluidWidth": false,
        "splitView": false,
        "splitRatio": 50,
        "previewWidth": 60,
        "autoSave": true,
        "spellcheck": true,
        "focusMode": false,
        "typewriterMode": false,
        "attachmentsDir": "assets",
        "outlineMinimap": true,
        "spellcheckLanguage": "",
        "editorStyle": "code",
        "shortcuts": {},
        "recentFiles": []
    }) else { unreachable!() };
    map
}

fn normalize_ratio(value: Option<&Value>, fallback: f64) -> f64 {
    match value.and_then(Value::as_f64) {
        Some(v) if v.is_finite() => v.clamp(20.0, 80.0).round(),
        _ => fallback,
    }
}

fn normalize_width(value: Option<&Value>, fallback: f64) -> f64 {
    match value.and_then(Value::as_f64) {
        Some(v) if v.is_finite() => (v.clamp(20.0, 100.0) / 5.0).round() * 5.0,
        _ => fallback,
    }
}

/// Validates every known field; unknown keys are dropped.
pub fn normalize(raw: &Map<String, Value>, base: &Map<String, Value>) -> Map<String, Value> {
    let mut out = base.clone();
    let pick_theme = |key: &str, out: &mut Map<String, Value>| {
        if let Some(v) = raw.get(key).and_then(Value::as_str) {
            if v == "light" || v == "dark" {
                out.insert(key.into(), json!(v));
            }
        }
    };
    out.insert("theme".into(), json!("dark"));
    pick_theme("previewTheme", &mut out);
    if let Some(v) = raw.get("colorTheme").and_then(Value::as_str) {
        if COLOR_THEMES.contains(&v) {
            out.insert("colorTheme".into(), json!(v));
        }
    }
    if let Some(lang) = raw.get("language").and_then(Value::as_str) {
        if SUPPORTED_LANGUAGES.contains(&lang) {
            out.insert("language".into(), json!(lang));
        }
    }
    if let Some(family) = raw.get("previewFontFamily").and_then(Value::as_str) {
        if family.len() <= 200 {
            out.insert("previewFontFamily".into(), json!(family));
        }
    }
    let b = |k: &str, fb: f64, lo: f64, hi: f64| bounded(raw.get(k), base.get(k).and_then(Value::as_f64).unwrap_or(fb), lo, hi);
    out.insert("previewFontSize".into(), json!(b("previewFontSize", 16.0, 12.0, 24.0)));
    out.insert("editorFontSize".into(), json!(b("editorFontSize", 14.0, 12.0, 24.0)));
    out.insert("previewLineHeight".into(), json!(b("previewLineHeight", 1.7, 1.2, 2.4)));
    for key in ["previewFluidWidth", "splitView", "autoSave", "spellcheck", "focusMode", "typewriterMode", "outlineMinimap"] {
        if let Some(v) = raw.get(key).and_then(Value::as_bool) {
            out.insert(key.into(), json!(v));
        }
    }
    out.insert("splitRatio".into(), json!(normalize_ratio(raw.get("splitRatio"), base.get("splitRatio").and_then(Value::as_f64).unwrap_or(50.0))));
    out.insert("previewWidth".into(), json!(normalize_width(raw.get("previewWidth"), base.get("previewWidth").and_then(Value::as_f64).unwrap_or(60.0))));
    if let Some(lang) = raw.get("spellcheckLanguage").and_then(Value::as_str) {
        // "" = follow the interface language; otherwise a BCP-47-ish tag such as "en-GB".
        if lang.len() <= 12 && lang.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            out.insert("spellcheckLanguage".into(), json!(lang));
        }
    }
    if let Some(style) = raw.get("editorStyle").and_then(Value::as_str) {
        if matches!(style, "code" | "visual") {
            out.insert("editorStyle".into(), json!(style));
        }
    }
    if let Some(dir) = raw.get("attachmentsDir").and_then(Value::as_str) {
        let dir = dir.trim();
        let ok = !dir.is_empty()
            && dir.len() <= 120
            && !dir.contains(':')
            && !dir.starts_with(['/', '\\'])
            && dir.split(['/', '\\']).all(|p| !p.is_empty() && p != ".." && p != ".");
        if ok {
            out.insert("attachmentsDir".into(), json!(dir));
        }
    }
    if let Some(map) = raw.get("shortcuts").and_then(Value::as_object) {
        // Command id -> accelerator ("" = unbound). Bounded so a corrupt file cannot bloat settings.
        let cleaned: Map<String, Value> = map
            .iter()
            .filter(|(id, v)| id.len() <= 64 && v.as_str().map(|a| a.len() <= 40).unwrap_or(false))
            .take(200)
            .map(|(id, v)| (id.clone(), v.clone()))
            .collect();
        out.insert("shortcuts".into(), Value::Object(cleaned));
    }
    if let Some(list) = raw.get("recentFiles").and_then(Value::as_array) {
        let mut seen: Vec<String> = Vec::new();
        for entry in list {
            if let Some(p) = entry.as_str() {
                if !p.is_empty() && !seen.iter().any(|s| s == p) {
                    seen.push(p.to_string());
                }
            }
            if seen.len() >= MAX_RECENT_FILES {
                break;
            }
        }
        out.insert("recentFiles".into(), json!(seen));
    }
    if let Some(dir) = raw.get("lastDialogDirectory").and_then(Value::as_str) {
        if !dir.is_empty() {
            out.insert("lastDialogDirectory".into(), json!(dir));
        }
    }
    out
}

pub struct SettingsStore {
    file: PathBuf,
    current: Map<String, Value>,
}

impl SettingsStore {
    pub fn load(dir: PathBuf, locale: &str) -> Self {
        let file = dir.join("settings.json");
        let base = defaults(locale);
        let current = fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())
            .and_then(|v| v.as_object().cloned())
            .map(|raw| normalize(&raw, &base))
            .unwrap_or(base);
        SettingsStore { file, current }
    }

    pub fn get(&self) -> Value {
        Value::Object(self.current.clone())
    }

    pub fn last_dialog_directory(&self) -> Option<PathBuf> {
        self.current.get("lastDialogDirectory").and_then(Value::as_str).map(PathBuf::from)
    }

    pub fn recent_files(&self) -> Vec<PathBuf> {
        self.current
            .get("recentFiles")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).map(PathBuf::from).collect())
            .unwrap_or_default()
    }

    pub fn update(&mut self, patch: &Map<String, Value>) -> Value {
        let mut merged = self.current.clone();
        for (k, v) in patch {
            merged.insert(k.clone(), v.clone());
        }
        let base = self.current.clone();
        self.current = normalize(&merged, &base);
        self.persist();
        self.get()
    }

    fn persist(&self) {
        let mut persisted = self.current.clone();
        persisted.remove("previewFluidWidth"); // per-session toggle
        if let Some(parent) = self.file.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let tmp = self.file.with_extension("json.tmp");
        if fs::write(&tmp, serde_json::to_string_pretty(&Value::Object(persisted)).unwrap_or_default()).is_ok() {
            if fs::rename(&tmp, &self.file).is_err() {
                let _ = fs::remove_file(&tmp);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn language_resolution() {
        assert_eq!(resolve_language("pt_BR"), "pt-BR");
        assert_eq!(resolve_language("it-IT"), "it");
        assert_eq!(resolve_language("zh-Hant"), "zh-TW");
        assert_eq!(resolve_language("xx"), "en");
        assert_eq!(resolve_language(""), "en");
    }

    #[test]
    fn patches_are_validated_and_persisted() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = SettingsStore::load(dir.path().to_path_buf(), "it-IT");
        assert_eq!(store.get()["language"], "it");
        let patch = json!({"previewFontSize": 999, "splitRatio": 3, "previewWidth": 63, "language": "klingon", "evil": 1, "recentFiles": ["a.md","a.md","b.md","c.md","d.md"]});
        let updated = store.update(patch.as_object().unwrap());
        assert_eq!(updated["previewFontSize"], 24.0);
        assert_eq!(updated["splitRatio"], 20.0);
        assert_eq!(updated["previewWidth"], 65.0);
        assert_eq!(updated["language"], "it");
        assert!(updated.get("evil").is_none());
        assert_eq!(updated["colorTheme"], "default");
        let themed = store.update(json!({"colorTheme": "ocean"}).as_object().unwrap());
        assert_eq!(themed["colorTheme"], "ocean");
        let bad = store.update(json!({"colorTheme": "nope"}).as_object().unwrap());
        assert_eq!(bad["colorTheme"], "ocean");
        assert_eq!(updated["recentFiles"].as_array().unwrap().len(), 3);
        let reloaded = SettingsStore::load(dir.path().to_path_buf(), "en");
        assert_eq!(reloaded.get()["previewFontSize"], 24.0);
    }

    #[test]
    fn new_editor_settings_have_defaults_and_are_validated() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = SettingsStore::load(dir.path().to_path_buf(), "en");
        let initial = store.get();
        assert_eq!(initial["spellcheck"], true);
        assert_eq!(initial["focusMode"], false);
        assert_eq!(initial["typewriterMode"], false);
        assert!(initial["shortcuts"].as_object().unwrap().is_empty());
        let long = "x".repeat(100);
        let patch = json!({
            "spellcheck": false,
            "focusMode": "yes",
            "shortcuts": { "file.save": "Mod+Alt+S", "file.new": "", "bad": 5, long.clone(): "Mod+X", "file.open": long }
        });
        let updated = store.update(patch.as_object().unwrap());
        assert_eq!(updated["spellcheck"], false);
        assert_eq!(updated["focusMode"], false);
        let shortcuts = updated["shortcuts"].as_object().unwrap();
        assert_eq!(shortcuts["file.save"], "Mod+Alt+S");
        assert_eq!(shortcuts["file.new"], "");
        assert_eq!(shortcuts.len(), 2);
    }
}
