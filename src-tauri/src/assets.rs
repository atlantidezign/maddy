//! Resolution and authorization of local images.
//!
//! The renderer never sends a filesystem path. It sends the *id* of an open document and the image
//! reference exactly as written in the Markdown (`../shared/logo.png`, `assets/a%20b.png`, …).
//! This module:
//!
//!  1. checks the document is registered (open) and has a path on disk;
//!  2. resolves the reference against the document's directory (`..` chains of any depth, URL
//!     decoding, Windows separators, query/fragment stripping), purely lexically;
//!  3. canonicalizes the result (symlinks followed), requires an existing *regular file* whose
//!     canonical name has a supported image extension, and applies a size limit;
//!  4. authorizes that single file in the asset-protocol scope (`allow_file`), reference-counted
//!     per document so that closing/re-saving one document never breaks an image still shown by
//!     another.
//!
//! Policy decisions (documented, deliberate):
//!  - absolute paths, `file:` URLs and drive paths are refused: only references *relative to the
//!    document* are supported;
//!  - symlinks are followed, but the *target* must itself be a regular file with an image extension,
//!    so a `logo.png -> /etc/passwd` link is refused;
//!  - there is no allow-list of directories: `../../x.png` may leave the document's tree (that is the
//!    feature), but the grant is always the one resolved file, never a directory.

use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};

pub const IMAGE_EXTENSIONS: [&str; 9] = ["avif", "bmp", "gif", "ico", "jpeg", "jpg", "png", "svg", "webp"];
/// Largest image the backend authorizes or inlines.
pub const MAX_IMAGE_BYTES: u64 = 64 * 1024 * 1024;
/// Largest image that is inlined as a data URL (HTML export).
pub const MAX_INLINE_IMAGE_BYTES: u64 = 25 * 1024 * 1024;
/// Upper bound of simultaneous grants held for a single document.
pub const MAX_GRANTS_PER_DOCUMENT: usize = 2_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ResolveError {
    DocumentNotRegistered,
    DocumentUnsaved,
    EmptyReference,
    InvalidReference,
    AbsolutePathNotAllowed,
    NotFound,
    NotAFile,
    UnsupportedType,
    TooLarge,
    TooManyImages,
}

impl ResolveError {
    pub fn code(&self) -> &'static str {
        match self {
            ResolveError::DocumentNotRegistered => "document-not-open",
            ResolveError::DocumentUnsaved => "document-not-saved",
            ResolveError::EmptyReference => "empty-reference",
            ResolveError::InvalidReference => "invalid-reference",
            ResolveError::AbsolutePathNotAllowed => "absolute-path-not-allowed",
            ResolveError::NotFound => "not-found",
            ResolveError::NotAFile => "not-a-file",
            ResolveError::UnsupportedType => "unsupported-type",
            ResolveError::TooLarge => "too-large",
            ResolveError::TooManyImages => "too-many-images",
        }
    }
}

/// Where single-file grants go. The real implementation forwards to Tauri's asset-protocol scope.
pub trait ScopeGrants {
    fn allow_file(&self, path: &Path);
    fn forbid_file(&self, path: &Path);
}

pub fn has_image_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| IMAGE_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn is_windows_drive_path(reference: &str) -> bool {
    let bytes = reference.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Turns the authored reference into candidate relative paths (`/`-separated), most likely first:
/// the percent-decoded form, then the literal form (for file names that really contain `%`).
pub fn reference_candidates(reference: &str) -> Result<Vec<String>, ResolveError> {
    let trimmed = reference.trim();
    if trimmed.is_empty() {
        return Err(ResolveError::EmptyReference);
    }
    if trimmed.contains('\0') {
        return Err(ResolveError::InvalidReference);
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("file:") || trimmed.starts_with('/') || trimmed.starts_with('\\') || is_windows_drive_path(trimmed) {
        return Err(ResolveError::AbsolutePathNotAllowed);
    }
    // A URL scheme (http:, data:, …) is never a local reference.
    if let Some(colon) = trimmed.find(':') {
        let scheme = &trimmed[..colon];
        if !scheme.is_empty()
            && scheme.chars().next().map(|c| c.is_ascii_alphabetic()).unwrap_or(false)
            && scheme.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'))
            && !trimmed[..colon].contains('/')
            && !trimmed[..colon].contains('\\')
        {
            return Err(ResolveError::InvalidReference);
        }
    }
    // Strip `#fragment` then `?query`.
    let without_fragment = trimmed.split('#').next().unwrap_or("");
    let without_query = without_fragment.split('?').next().unwrap_or("");
    if without_query.is_empty() {
        return Err(ResolveError::EmptyReference);
    }
    let mut candidates = Vec::with_capacity(2);
    let decoded = percent_encoding::percent_decode_str(without_query)
        .decode_utf8()
        .map_err(|_| ResolveError::InvalidReference)?
        .into_owned();
    for text in [decoded, without_query.to_string()] {
        if text.contains('\0') {
            return Err(ResolveError::InvalidReference);
        }
        let normalized = text.replace('\\', "/");
        // A decoded reference may reveal a path that is absolute after all (`%2Fetc/x.png`).
        if normalized.starts_with('/') || is_windows_drive_path(&normalized) {
            return Err(ResolveError::AbsolutePathNotAllowed);
        }
        if !candidates.contains(&normalized) {
            candidates.push(normalized);
        }
    }
    Ok(candidates)
}

/// Joins `relative` onto `base_dir` lexically: `.` is dropped, `..` removes one component (never
/// climbing above the root), everything else is appended.
pub fn lexical_join(base_dir: &Path, relative: &str) -> PathBuf {
    let mut result = base_dir.to_path_buf();
    for part in relative.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                // `pop` refuses to go above the root/prefix, which is the behaviour we want.
                let has_normal_tail = matches!(result.components().next_back(), Some(Component::Normal(_)));
                if has_normal_tail {
                    result.pop();
                }
            }
            other => result.push(other),
        }
    }
    result
}

/// Resolves `reference` relative to the directory of `document_path` and validates the target.
/// Returns the canonical path of a regular, supported, reasonably small image file.
pub fn resolve_image_path(document_path: &Path, reference: &str) -> Result<PathBuf, ResolveError> {
    let base_dir = document_path.parent().ok_or(ResolveError::DocumentUnsaved)?;
    let mut last_error = ResolveError::NotFound;
    for candidate in reference_candidates(reference)? {
        let joined = lexical_join(base_dir, &candidate);
        match validate_image_file(&joined) {
            Ok(path) => return Ok(path),
            Err(ResolveError::NotFound) => {}
            Err(other) => last_error = other,
        }
    }
    Err(last_error)
}

/// Canonicalizes (symlinks followed) and checks type/size of the file.
pub fn validate_image_file(path: &Path) -> Result<PathBuf, ResolveError> {
    if !has_image_extension(path) {
        // Check before touching the disk so that non-images never reveal whether they exist.
        return Err(ResolveError::UnsupportedType);
    }
    let canonical = dunce::canonicalize(path).map_err(|_| ResolveError::NotFound)?;
    let metadata = std::fs::metadata(&canonical).map_err(|_| ResolveError::NotFound)?;
    if !metadata.is_file() {
        return Err(ResolveError::NotAFile);
    }
    // The symlink target must be an image too.
    if !has_image_extension(&canonical) {
        return Err(ResolveError::UnsupportedType);
    }
    if metadata.len() > MAX_IMAGE_BYTES {
        return Err(ResolveError::TooLarge);
    }
    Ok(canonical)
}

pub fn mime_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("avif") => "image/avif",
        Some("bmp") => "image/bmp",
        Some("gif") => "image/gif",
        Some("ico") => "image/x-icon",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("svg") => "image/svg+xml",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    }
}

#[derive(Default)]
pub struct AssetRegistry {
    /// document id -> path of the document on disk.
    documents: HashMap<String, PathBuf>,
    /// image file -> ids of the documents currently using it.
    grants: HashMap<PathBuf, HashSet<String>>,
    /// document id -> image files granted on its behalf.
    by_document: HashMap<String, HashSet<PathBuf>>,
}

impl AssetRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    #[cfg(test)]
    pub fn grant_count(&self) -> usize {
        self.grants.len()
    }

    /// Declares the full list of open documents. Entries whose id vanished, or whose path changed
    /// (Save As), lose their grants; a document without a path (untitled) has none to give.
    /// `is_known` is the capability check: only paths the user opened or saved may be registered.
    pub fn sync(
        &mut self,
        open: Vec<(String, Option<PathBuf>)>,
        is_known: impl Fn(&Path) -> bool,
        scope: &dyn ScopeGrants,
    ) {
        let next: HashMap<String, Option<PathBuf>> = open.into_iter().collect();
        let stale: Vec<String> = self
            .documents
            .iter()
            .filter(|(id, path)| match next.get(*id) {
                Some(Some(new_path)) => new_path != *path,
                _ => true,
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in stale {
            self.revoke_document(&id, scope);
            self.documents.remove(&id);
        }
        for (id, path) in next {
            if self.documents.contains_key(&id) {
                continue;
            }
            if let Some(path) = path {
                if is_known(&path) {
                    self.documents.insert(id, path);
                }
            }
        }
    }

    fn revoke_document(&mut self, id: &str, scope: &dyn ScopeGrants) {
        if let Some(files) = self.by_document.remove(id) {
            for file in files {
                if let Some(users) = self.grants.get_mut(&file) {
                    users.remove(id);
                    if users.is_empty() {
                        self.grants.remove(&file);
                        scope.forbid_file(&file);
                    }
                }
            }
        }
    }

    /// Resolves and authorizes one image for one document. Returns the canonical file path.
    pub fn resolve(&mut self, id: &str, reference: &str, scope: &dyn ScopeGrants) -> Result<PathBuf, ResolveError> {
        let document = self.documents.get(id).ok_or(ResolveError::DocumentNotRegistered)?.clone();
        let file = resolve_image_path(&document, reference)?;
        self.authorize(id, &file, scope)?;
        Ok(file)
    }

    /// Resolves an image for reading by the backend itself (no scope grant needed).
    pub fn resolve_for_read(&self, id: &str, reference: &str) -> Result<PathBuf, ResolveError> {
        let document = self.documents.get(id).ok_or(ResolveError::DocumentNotRegistered)?;
        resolve_image_path(document, reference)
    }

    fn authorize(&mut self, id: &str, file: &Path, scope: &dyn ScopeGrants) -> Result<(), ResolveError> {
        let owned = self.by_document.entry(id.to_string()).or_default();
        if !owned.contains(file) {
            if owned.len() >= MAX_GRANTS_PER_DOCUMENT {
                return Err(ResolveError::TooManyImages);
            }
            owned.insert(file.to_path_buf());
        }
        let users = self.grants.entry(file.to_path_buf()).or_default();
        if users.is_empty() {
            scope.allow_file(file);
        }
        users.insert(id.to_string());
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::fs;

    #[derive(Default)]
    struct FakeScope {
        allowed: RefCell<Vec<PathBuf>>,
        forbidden: RefCell<Vec<PathBuf>>,
    }
    impl ScopeGrants for FakeScope {
        fn allow_file(&self, path: &Path) {
            self.allowed.borrow_mut().push(path.to_path_buf());
        }
        fn forbid_file(&self, path: &Path) {
            self.forbidden.borrow_mut().push(path.to_path_buf());
        }
    }

    /// Builds the acceptance fixture from the specification.
    fn fixture() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        for file in [
            "shared/logo.png",
            "project/assets/skin/capy/head.png",
            "images/foto con spazi.jpg",
            "project/assets/àccènti/日本語.png",
        ] {
            let path = root.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, b"\x89PNG fake").unwrap();
        }
        fs::create_dir_all(root.join("project/chapters")).unwrap();
        fs::write(root.join("project/README.md"), "# readme").unwrap();
        fs::write(root.join("project/chapters/chapter.md"), "# chapter").unwrap();
        (dir, root)
    }

    #[test]
    fn resolves_the_acceptance_fixture_from_readme() {
        let (_guard, root) = fixture();
        let readme = root.join("project/README.md");
        let expect = |reference: &str, target: &str| {
            assert_eq!(resolve_image_path(&readme, reference).unwrap(), root.join(target), "{reference}");
        };
        expect("assets/skin/capy/head.png", "project/assets/skin/capy/head.png");
        expect("./assets/skin/capy/head.png", "project/assets/skin/capy/head.png");
        expect("../shared/logo.png", "shared/logo.png");
        expect("../images/foto%20con%20spazi.jpg", "images/foto con spazi.jpg");
        expect("../images/foto con spazi.jpg", "images/foto con spazi.jpg");
        expect("assets\\skin\\capy\\head.png", "project/assets/skin/capy/head.png");
        expect("assets/skin/capy/head.png?raw=1#frag", "project/assets/skin/capy/head.png");
        expect("assets/%C3%A0cc%C3%A8nti/%E6%97%A5%E6%9C%AC%E8%AA%9E.png", "project/assets/àccènti/日本語.png");
        expect("assets/àccènti/日本語.png", "project/assets/àccènti/日本語.png");
    }

    #[test]
    fn resolves_from_nested_chapter_with_multiple_parent_hops() {
        let (_guard, root) = fixture();
        let chapter = root.join("project/chapters/chapter.md");
        assert_eq!(
            resolve_image_path(&chapter, "../assets/skin/capy/head.png").unwrap(),
            root.join("project/assets/skin/capy/head.png")
        );
        assert_eq!(resolve_image_path(&chapter, "../../shared/logo.png").unwrap(), root.join("shared/logo.png"));
        assert_eq!(
            resolve_image_path(&chapter, "../../images/foto%20con%20spazi.jpg").unwrap(),
            root.join("images/foto con spazi.jpg")
        );
        // Interleaved ./ and redundant hops.
        assert_eq!(resolve_image_path(&chapter, "./../chapters/../../shared/./logo.png").unwrap(), root.join("shared/logo.png"));
    }

    #[test]
    fn reports_missing_and_invalid_references() {
        let (_guard, root) = fixture();
        let readme = root.join("project/README.md");
        assert_eq!(resolve_image_path(&readme, "nope.png"), Err(ResolveError::NotFound));
        assert_eq!(resolve_image_path(&readme, ""), Err(ResolveError::EmptyReference));
        assert_eq!(resolve_image_path(&readme, "#top"), Err(ResolveError::EmptyReference));
        assert_eq!(resolve_image_path(&readme, "/etc/passwd"), Err(ResolveError::AbsolutePathNotAllowed));
        assert_eq!(resolve_image_path(&readme, "C:\\Windows\\x.png"), Err(ResolveError::AbsolutePathNotAllowed));
        assert_eq!(resolve_image_path(&readme, "file:///etc/hosts.png"), Err(ResolveError::AbsolutePathNotAllowed));
        assert_eq!(resolve_image_path(&readme, "%2Fetc%2Fx.png"), Err(ResolveError::AbsolutePathNotAllowed));
        assert_eq!(resolve_image_path(&readme, "https://x.test/a.png"), Err(ResolveError::InvalidReference));
        assert_eq!(resolve_image_path(&readme, "data:image/png;base64,AAAA"), Err(ResolveError::InvalidReference));
        assert_eq!(resolve_image_path(&readme, "a\0.png"), Err(ResolveError::InvalidReference));
        assert_eq!(resolve_image_path(&readme, "%FF.png"), Err(ResolveError::InvalidReference));
    }

    #[test]
    fn refuses_non_images_directories_and_climbing_past_the_root() {
        let (_guard, root) = fixture();
        let readme = root.join("project/README.md");
        // The Markdown file itself exists but is not an image: refused before anything is revealed.
        assert_eq!(resolve_image_path(&readme, "README.md"), Err(ResolveError::UnsupportedType));
        assert_eq!(resolve_image_path(&readme, "../../../../../../../../../../etc/passwd"), Err(ResolveError::UnsupportedType));
        // A directory named like an image is not a file.
        fs::create_dir_all(root.join("project/dir.png")).unwrap();
        assert_eq!(resolve_image_path(&readme, "dir.png"), Err(ResolveError::NotAFile));
        // Far more hops than directories never panics and just fails to find the file.
        assert_eq!(resolve_image_path(&readme, &"../".repeat(200).add("x.png")), Err(ResolveError::NotFound));
    }

    trait Add {
        fn add(self, tail: &str) -> String;
    }
    impl Add for String {
        fn add(mut self, tail: &str) -> String {
            self.push_str(tail);
            self
        }
    }

    #[cfg(unix)]
    #[test]
    fn symlink_policy_requires_an_image_target() {
        use std::os::unix::fs::symlink;
        let (_guard, root) = fixture();
        let readme = root.join("project/README.md");
        fs::write(root.join("secret.txt"), "secret").unwrap();
        symlink(root.join("secret.txt"), root.join("project/evil.png")).unwrap();
        assert_eq!(resolve_image_path(&readme, "evil.png"), Err(ResolveError::UnsupportedType));
        symlink(root.join("shared/logo.png"), root.join("project/good.png")).unwrap();
        // The canonical (target) path is what gets authorized, not the link.
        assert_eq!(resolve_image_path(&readme, "good.png").unwrap(), root.join("shared/logo.png"));
        // A dangling link is just "not found".
        symlink(root.join("gone.png"), root.join("project/dangling.png")).unwrap();
        assert_eq!(resolve_image_path(&readme, "dangling.png"), Err(ResolveError::NotFound));
    }

    #[test]
    fn registry_grants_single_files_and_refcounts_them() {
        let (_guard, root) = fixture();
        let scope = FakeScope::default();
        let readme = root.join("project/README.md");
        let chapter = root.join("project/chapters/chapter.md");
        let mut registry = AssetRegistry::new();
        registry.sync(
            vec![("a".into(), Some(readme.clone())), ("b".into(), Some(chapter.clone())), ("untitled".into(), None)],
            |_| true,
            &scope,
        );
        // Unknown / unsaved documents cannot resolve anything.
        assert_eq!(registry.resolve("zzz", "x.png", &scope), Err(ResolveError::DocumentNotRegistered));
        assert_eq!(registry.resolve("untitled", "x.png", &scope), Err(ResolveError::DocumentNotRegistered));

        let logo_a = registry.resolve("a", "../shared/logo.png", &scope).unwrap();
        let logo_b = registry.resolve("b", "../../shared/logo.png", &scope).unwrap();
        assert_eq!(logo_a, logo_b);
        assert_eq!(scope.allowed.borrow().len(), 1, "the same file is authorized once");
        assert_eq!(scope.allowed.borrow()[0], root.join("shared/logo.png"));
        // Only that file: no directory, no ancestor, nothing else.
        assert!(scope.allowed.borrow().iter().all(|p| p.is_file()));

        // Closing document `a` keeps the grant alive for `b`.
        registry.sync(vec![("b".into(), Some(chapter.clone()))], |_| true, &scope);
        assert!(scope.forbidden.borrow().is_empty());
        // Closing `b` revokes it.
        registry.sync(vec![], |_| true, &scope);
        assert_eq!(scope.forbidden.borrow().as_slice(), &[root.join("shared/logo.png")]);
        assert_eq!(registry.grant_count(), 0);
    }

    #[test]
    fn save_as_re_registers_the_document_and_revokes_old_grants() {
        let (_guard, root) = fixture();
        let scope = FakeScope::default();
        let mut registry = AssetRegistry::new();
        registry.sync(vec![("a".into(), Some(root.join("project/README.md")))], |_| true, &scope);
        registry.resolve("a", "assets/skin/capy/head.png", &scope).unwrap();
        // Same id, different directory: the old directory no longer applies.
        fs::write(root.join("images/moved.md"), "x").unwrap();
        registry.sync(vec![("a".into(), Some(root.join("images/moved.md")))], |_| true, &scope);
        assert_eq!(scope.forbidden.borrow().len(), 1);
        assert_eq!(registry.resolve("a", "assets/skin/capy/head.png", &scope), Err(ResolveError::NotFound));
        assert_eq!(
            registry.resolve("a", "foto con spazi.jpg", &scope).unwrap(),
            root.join("images/foto con spazi.jpg")
        );
    }

    #[test]
    fn unknown_paths_cannot_be_registered() {
        let (_guard, root) = fixture();
        let scope = FakeScope::default();
        let mut registry = AssetRegistry::new();
        // The renderer claims a document path the user never opened: refused by the capability check.
        registry.sync(vec![("evil".into(), Some(root.join("project/README.md")))], |_| false, &scope);
        assert_eq!(registry.resolve("evil", "../shared/logo.png", &scope), Err(ResolveError::DocumentNotRegistered));
        assert!(scope.allowed.borrow().is_empty());
    }

    #[test]
    fn bounds_the_number_of_grants_per_document() {
        let (_guard, root) = fixture();
        let scope = FakeScope::default();
        let mut registry = AssetRegistry::new();
        registry.sync(vec![("a".into(), Some(root.join("project/README.md")))], |_| true, &scope);
        for i in 0..MAX_GRANTS_PER_DOCUMENT {
            registry.by_document.entry("a".into()).or_default().insert(PathBuf::from(format!("/fake/{i}.png")));
        }
        assert_eq!(registry.resolve("a", "../shared/logo.png", &scope), Err(ResolveError::TooManyImages));
    }

    #[test]
    fn mime_types() {
        assert_eq!(mime_for(Path::new("a.PNG")), "image/png");
        assert_eq!(mime_for(Path::new("a.jpeg")), "image/jpeg");
        assert_eq!(mime_for(Path::new("a.svg")), "image/svg+xml");
    }
}
