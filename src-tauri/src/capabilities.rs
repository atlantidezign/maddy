//! What the renderer may touch on disk.
//!
//! A path is granted only where a person or the operating system supplied it: the open dialog,
//! the save dialog, the command line, a file association, a drop, the recent-files list. Anything
//! arriving over IPC is checked against this record instead of being trusted for its extension.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

pub const MARKDOWN_EXTENSIONS: [&str; 2] = ["md", "markdown"];

pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| MARKDOWN_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Stable key for comparing paths (case-insensitive on Windows / macOS volumes is not assumed
/// on macOS, only on Windows).
fn key(path: &Path) -> PathBuf {
    let absolute = if path.is_absolute() { path.to_path_buf() } else { std::env::current_dir().map(|d| d.join(path)).unwrap_or_else(|_| path.to_path_buf()) };
    // Lexical normalization of `.`/`..` so `a/../b.md` and `b.md` agree.
    let mut out = PathBuf::new();
    for component in absolute.components() {
        use std::path::Component::*;
        match component {
            CurDir => {}
            ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    if cfg!(windows) {
        PathBuf::from(out.to_string_lossy().to_lowercase())
    } else {
        out
    }
}

#[derive(Default)]
pub struct Capabilities {
    writable: HashSet<PathBuf>,
    read_only: HashSet<PathBuf>,
    /// Directories of granted documents: the only places a clicked local link may open files from.
    directories: HashSet<PathBuf>,
}

impl Capabilities {
    pub fn grant(&mut self, path: &Path) {
        self.writable.insert(key(path));
        if let Some(parent) = path.parent() {
            self.directories.insert(key(parent));
        }
    }

    /// Packaged guides: readable (and their directory usable for relative images) but never writable.
    pub fn grant_read_only(&mut self, path: &Path) {
        self.read_only.insert(key(path));
        if let Some(parent) = path.parent() {
            self.directories.insert(key(parent));
        }
    }

    pub fn allows(&self, path: &Path) -> bool {
        self.writable.contains(&key(path)) || self.read_only.contains(&key(path))
    }

    pub fn allows_write(&self, path: &Path) -> bool {
        self.writable.contains(&key(path))
    }

    /// True when `canonical` sits inside the directory of any granted document.
    pub fn directory_contains(&self, canonical: &Path) -> bool {
        let candidate = key(canonical);
        self.directories.iter().any(|dir| {
            let dir = dunce::canonicalize(dir).unwrap_or_else(|_| dir.clone());
            candidate.starts_with(key(&dir))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grants_are_exact_and_normalized() {
        let mut caps = Capabilities::default();
        caps.grant(Path::new("/docs/a/readme.md"));
        assert!(caps.allows(Path::new("/docs/a/readme.md")));
        assert!(caps.allows(Path::new("/docs/a/../a/./readme.md")));
        assert!(!caps.allows(Path::new("/docs/a/other.md")));
        assert!(caps.allows_write(Path::new("/docs/a/readme.md")));
    }

    #[test]
    fn packaged_guides_are_never_writable() {
        let mut caps = Capabilities::default();
        caps.grant_read_only(Path::new("/app/samples/guide.md"));
        assert!(caps.allows(Path::new("/app/samples/guide.md")));
        assert!(!caps.allows_write(Path::new("/app/samples/guide.md")));
    }

    #[test]
    fn markdown_extension_check() {
        assert!(is_markdown(Path::new("a.MD")));
        assert!(is_markdown(Path::new("a.markdown")));
        assert!(!is_markdown(Path::new("a.txt")));
        assert!(!is_markdown(Path::new("md")));
    }
}
