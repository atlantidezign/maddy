//! Release check against the GitHub releases API.
//!
//! Enabled only when the build sets `MADDY_RELEASES_REPO=owner/name`; otherwise the state is
//! `unsupported`, which the UI already knows how to show. In-place installation would need
//! `tauri-plugin-updater` plus a signing key pair (see README), which belongs to the release owner.

use serde_json::{json, Value};

pub fn releases_repo() -> Option<&'static str> {
    option_env!("MADDY_RELEASES_REPO").filter(|r| r.contains('/'))
}

pub fn current_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

pub fn parse_version(text: &str) -> Option<Vec<u64>> {
    let trimmed = text.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next()?;
    let parts: Option<Vec<u64>> = core.split('.').map(|p| p.parse::<u64>().ok()).collect();
    parts.filter(|p| !p.is_empty())
}

pub fn is_newer(candidate: &str, current: &str) -> bool {
    match (parse_version(candidate), parse_version(current)) {
        (Some(mut a), Some(mut b)) => {
            let len = a.len().max(b.len());
            a.resize(len, 0);
            b.resize(len, 0);
            a > b
        }
        _ => false,
    }
}

pub fn unsupported() -> Value {
    json!({ "status": "unsupported", "currentVersion": current_version() })
}

pub fn unsupported_or_idle() -> Value {
    if releases_repo().is_some() {
        json!({ "status": "idle", "currentVersion": current_version() })
    } else {
        unsupported()
    }
}

pub fn check() -> Value {
    let Some(repo) = releases_repo() else { return unsupported() };
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let response = ureq::get(&url)
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "maddy-update-check")
        .timeout(std::time::Duration::from_secs(20))
        .call();
    match response {
        Ok(resp) => match resp.into_json::<Value>() {
            Ok(body) => {
                let tag = body.get("tag_name").and_then(Value::as_str).unwrap_or("");
                if is_newer(tag, current_version()) {
                    json!({ "status": "available", "currentVersion": current_version(), "version": tag.trim_start_matches('v') })
                } else {
                    json!({ "status": "up-to-date", "currentVersion": current_version(), "version": tag.trim_start_matches('v') })
                }
            }
            Err(e) => json!({ "status": "error", "currentVersion": current_version(), "error": e.to_string() }),
        },
        Err(e) => json!({ "status": "error", "currentVersion": current_version(), "error": e.to_string() }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_comparison() {
        assert!(is_newer("v1.0.8", "1.0.7"));
        assert!(is_newer("1.1", "1.0.9"));
        assert!(!is_newer("1.0.7", "1.0.7"));
        assert!(!is_newer("v1.0.6", "1.0.7"));
        assert!(!is_newer("garbage", "1.0.7"));
        assert!(is_newer("2.0.0-beta.1", "1.9.9"));
    }
}
