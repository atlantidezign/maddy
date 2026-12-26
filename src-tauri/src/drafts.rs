//! Recovery drafts (untitled documents) on disk.
//!
//! Layout under the app data directory, one snapshot + journal per draft:
//!   drafts/manifest.json   { "version": 2, "drafts": [{ "id", "title" }] }
//!   drafts/<id>.md         snapshot (readable by hand)
//!   drafts/<id>.journal    edits appended since the snapshot, one JSON array per line
//!
//! Edit offsets are UTF-16 code units, because they come from CodeMirror / JavaScript strings.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;

const MAX_TITLE_CHARS: usize = 512;
const MAX_EDITS_PER_ENTRY: usize = 5_000;
const COMPACT_JOURNAL_BYTES: u64 = 256 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Draft {
    pub id: String,
    pub title: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Edit {
    pub from: usize,
    pub to: usize,
    pub insert: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum AppendOutcome {
    Appended,
    UnknownDraft,
    OutOfSync,
}

#[derive(Serialize, Deserialize, Default)]
struct Manifest {
    version: u32,
    drafts: Vec<ManifestEntry>,
}

#[derive(Serialize, Deserialize, Clone)]
struct ManifestEntry {
    id: String,
    title: String,
}

pub fn is_draft_id(id: &str) -> bool {
    id.starts_with("draft-") && id.len() <= 128 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

pub struct DraftStore {
    dir: PathBuf,
    titles: Vec<ManifestEntry>,
    /// UTF-16 contents, kept in memory so an edit costs O(edit), not O(document).
    contents: HashMap<String, Vec<u16>>,
    loaded: bool,
}

impl DraftStore {
    pub fn new(app_data: PathBuf) -> Self {
        DraftStore { dir: app_data.join("drafts"), titles: Vec::new(), contents: HashMap::new(), loaded: false }
    }

    fn manifest_path(&self) -> PathBuf {
        self.dir.join("manifest.json")
    }
    fn snapshot_path(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.md"))
    }
    fn journal_path(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.journal"))
    }

    fn write_manifest(&self) -> Result<(), String> {
        fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let manifest = Manifest { version: 2, drafts: self.titles.clone() };
        let tmp = self.dir.join("manifest.json.tmp");
        fs::write(&tmp, serde_json::to_string(&manifest).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        fs::rename(&tmp, self.manifest_path()).map_err(|e| e.to_string())
    }

    fn ensure_loaded(&mut self) {
        if self.loaded {
            return;
        }
        self.loaded = true;
        let manifest: Manifest = fs::read_to_string(self.manifest_path())
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        for entry in manifest.drafts {
            if !is_draft_id(&entry.id) {
                continue;
            }
            let Ok(snapshot) = fs::read_to_string(self.snapshot_path(&entry.id)) else { continue };
            let mut content: Vec<u16> = snapshot.strip_prefix('\u{feff}').unwrap_or(&snapshot).encode_utf16().collect();
            if let Ok(journal) = fs::read_to_string(self.journal_path(&entry.id)) {
                for line in journal.lines().filter(|l| !l.is_empty()) {
                    let Ok(edits) = serde_json::from_str::<Vec<Edit>>(line) else { break };
                    match apply_edits(&content, &edits) {
                        Some(next) => content = next,
                        None => break,
                    }
                }
            }
            self.contents.insert(entry.id.clone(), content);
            self.titles.push(entry);
        }
    }

    pub fn get_drafts(&mut self) -> Vec<Draft> {
        self.ensure_loaded();
        self.titles
            .iter()
            .filter_map(|entry| {
                self.contents.get(&entry.id).map(|c| Draft {
                    id: entry.id.clone(),
                    title: entry.title.clone(),
                    content: String::from_utf16_lossy(c),
                })
            })
            .collect()
    }

    pub fn save_draft(&mut self, draft: &Draft) -> Result<(), String> {
        self.ensure_loaded();
        if !is_draft_id(&draft.id) {
            return Err("invalid-draft".into());
        }
        let title: String = draft.title.chars().take(MAX_TITLE_CHARS).collect();
        fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        fs::write(self.snapshot_path(&draft.id), &draft.content).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(self.journal_path(&draft.id));
        self.contents.insert(draft.id.clone(), draft.content.encode_utf16().collect());
        match self.titles.iter_mut().find(|e| e.id == draft.id) {
            Some(entry) => entry.title = title,
            None => self.titles.push(ManifestEntry { id: draft.id.clone(), title }),
        }
        self.write_manifest()
    }

    pub fn append_edits(&mut self, id: &str, batches: &[Vec<Edit>], expected_length: usize) -> Result<AppendOutcome, String> {
        self.ensure_loaded();
        if !is_draft_id(id) {
            return Err("invalid-draft".into());
        }
        let total: usize = batches.iter().map(Vec::len).sum();
        if batches.len() > MAX_EDITS_PER_ENTRY || total > MAX_EDITS_PER_ENTRY {
            return Err("invalid-draft".into());
        }
        let Some(current) = self.contents.get(id) else { return Ok(AppendOutcome::UnknownDraft) };
        if current.len() != expected_length {
            return Ok(AppendOutcome::OutOfSync);
        }
        let mut next = current.clone();
        for edits in batches {
            match apply_edits(&next, edits) {
                Some(applied) => next = applied,
                None => return Ok(AppendOutcome::OutOfSync),
            }
        }
        let mut journal = OpenOptions::new().create(true).append(true).open(self.journal_path(id)).map_err(|e| e.to_string())?;
        for edits in batches {
            writeln!(journal, "{}", serde_json::to_string(edits).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        }
        drop(journal);
        self.contents.insert(id.to_string(), next);
        let size = fs::metadata(self.journal_path(id)).map(|m| m.len()).unwrap_or(0);
        if size > COMPACT_JOURNAL_BYTES {
            // Fold the journal into the snapshot, bounding both its size and the work done at startup.
            let text = String::from_utf16_lossy(&self.contents[id]);
            fs::write(self.snapshot_path(id), text).map_err(|e| e.to_string())?;
            let _ = fs::remove_file(self.journal_path(id));
        }
        Ok(AppendOutcome::Appended)
    }

    pub fn remove_draft(&mut self, id: &str) -> Result<(), String> {
        self.ensure_loaded();
        if !is_draft_id(id) {
            return Err("invalid-draft".into());
        }
        self.contents.remove(id);
        self.titles.retain(|e| e.id != id);
        let _ = fs::remove_file(self.snapshot_path(id));
        let _ = fs::remove_file(self.journal_path(id));
        self.write_manifest()
    }
}

/// Applies ascending, non-overlapping splices expressed in UTF-16 units.
fn apply_edits(base: &[u16], edits: &[Edit]) -> Option<Vec<u16>> {
    let mut out = Vec::with_capacity(base.len());
    let mut cursor = 0usize;
    for edit in edits {
        if edit.from < cursor || edit.to < edit.from || edit.to > base.len() {
            return None;
        }
        out.extend_from_slice(&base[cursor..edit.from]);
        out.extend(edit.insert.encode_utf16());
        cursor = edit.to;
    }
    out.extend_from_slice(&base[cursor..]);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edit(from: usize, to: usize, insert: &str) -> Edit {
        Edit { from, to, insert: insert.into() }
    }

    #[test]
    fn save_append_reload_roundtrip_with_utf16_offsets() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = DraftStore::new(dir.path().to_path_buf());
        store.save_draft(&Draft { id: "draft-1".into(), title: "Bozza".into(), content: "a😀b".into() }).unwrap();
        // 😀 is two UTF-16 units: replace "b" (offset 3..4).
        let outcome = store.append_edits("draft-1", &[vec![edit(3, 4, "ß")], vec![edit(0, 0, ">")]], 4).unwrap();
        assert_eq!(outcome, AppendOutcome::Appended);
        assert_eq!(store.get_drafts()[0].content, ">a😀ß");

        let mut reloaded = DraftStore::new(dir.path().to_path_buf());
        let drafts = reloaded.get_drafts();
        assert_eq!(drafts.len(), 1);
        assert_eq!(drafts[0].content, ">a😀ß");
        assert_eq!(drafts[0].title, "Bozza");
    }

    #[test]
    fn rejects_out_of_sync_unknown_and_invalid() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = DraftStore::new(dir.path().to_path_buf());
        assert_eq!(store.append_edits("draft-x", &[], 0).unwrap(), AppendOutcome::UnknownDraft);
        store.save_draft(&Draft { id: "draft-x".into(), title: "t".into(), content: "abc".into() }).unwrap();
        assert_eq!(store.append_edits("draft-x", &[vec![edit(0, 0, "z")]], 99).unwrap(), AppendOutcome::OutOfSync);
        assert_eq!(store.append_edits("draft-x", &[vec![edit(5, 6, "z")]], 3).unwrap(), AppendOutcome::OutOfSync);
        assert!(store.save_draft(&Draft { id: "../evil".into(), title: "".into(), content: "".into() }).is_err());
    }

    #[test]
    fn remove_deletes_files() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = DraftStore::new(dir.path().to_path_buf());
        store.save_draft(&Draft { id: "draft-r".into(), title: "t".into(), content: "abc".into() }).unwrap();
        store.append_edits("draft-r", &[vec![edit(0, 0, "z")]], 3).unwrap();
        store.remove_draft("draft-r").unwrap();
        assert!(store.get_drafts().is_empty());
        assert!(!dir.path().join("drafts/draft-r.md").exists());
        assert!(!dir.path().join("drafts/draft-r.journal").exists());
    }
}
