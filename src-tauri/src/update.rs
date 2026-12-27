//! Release check against the GitHub releases API.
//!
//! Runs only when the person asks (About, "Check for updates"); nothing is sent at startup. It
//! compares the latest published release with the running version and links to its page. There is
//! no in-place install: that would need `tauri-plugin-updater` and a signing key pair, which the
//! release owner has to generate (see TODO.md). A build can point at another repository with
//! `MADDY_RELEASES_REPO=owner/name`.

use serde_json::{json, Value};

const DEFAULT_RELEASES_REPO: &str = "atlantidezign/maddy";

pub fn releases_repo() -> &'static str {
    option_env!("MADDY_RELEASES_REPO").filter(|r| r.contains('/')).unwrap_or(DEFAULT_RELEASES_REPO)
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

pub fn idle() -> Value {
    json!({ "status": "idle", "currentVersion": current_version() })
}

/// Turns one GitHub API answer into the state shown in the UI.
pub fn classify(repo: &str, current: &str, status: u16, body: &Value) -> Value {
    let base = |status: &str| json!({ "status": status, "currentVersion": current });
    match status {
        200 => {
            let tag = body.get("tag_name").and_then(Value::as_str).unwrap_or("");
            if parse_version(tag).is_none() {
                let mut state = base("error");
                state["error"] = json!("The latest release has no valid version number.");
                return state;
            }
            let version = tag.trim().trim_start_matches(['v', 'V']);
            let page = body
                .get("html_url")
                .and_then(Value::as_str)
                .filter(|u| u.starts_with(&format!("https://github.com/{repo}/")))
                .map(str::to_string)
                .unwrap_or_else(|| format!("https://github.com/{repo}/releases"));
            let mut state = base(if is_newer(tag, current) { "available" } else { "up-to-date" });
            state["version"] = json!(version);
            state["url"] = json!(page);
            state
        }
        // No published release yet (drafts and pre-releases do not count).
        404 => base("none"),
        403 | 429 => {
            let mut state = base("error");
            state["error"] = json!("GitHub is limiting requests right now. Try again in a few minutes.");
            state
        }
        other => {
            let mut state = base("error");
            state["error"] = json!(format!("GitHub answered with HTTP {other}."));
            state
        }
    }
}

pub fn check() -> Value {
    let repo = releases_repo();
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let response = ureq::get(&url)
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "maddy-update-check")
        .timeout(std::time::Duration::from_secs(20))
        .call();
    match response {
        Ok(resp) => {
            let status = resp.status();
            match resp.into_json::<Value>() {
                Ok(body) => classify(repo, current_version(), status, &body),
                Err(_) => {
                    let mut state = idle();
                    state["status"] = json!("error");
                    state["error"] = json!("GitHub sent an answer that could not be read.");
                    state
                }
            }
        }
        Err(ureq::Error::Status(status, resp)) => {
            let body = resp.into_json::<Value>().unwrap_or(Value::Null);
            classify(repo, current_version(), status, &body)
        }
        // No connection, DNS failure, timeout: the person is offline or GitHub is unreachable.
        Err(_) => json!({ "status": "offline", "currentVersion": current_version() }),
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

    #[test]
    fn answers_become_states() {
        let repo = "atlantidezign/maddy";
        let newer = json!({ "tag_name": "v1.2.0", "html_url": "https://github.com/atlantidezign/maddy/releases/tag/v1.2.0" });
        let state = classify(repo, "1.1.0", 200, &newer);
        assert_eq!(state["status"], "available");
        assert_eq!(state["version"], "1.2.0");
        assert_eq!(state["url"], "https://github.com/atlantidezign/maddy/releases/tag/v1.2.0");
        assert_eq!(classify(repo, "1.1.0", 200, &json!({ "tag_name": "v1.1.0" }))["status"], "up-to-date");
        assert_eq!(classify(repo, "1.1.0", 200, &json!({ "tag_name": "v1.0.0" }))["status"], "up-to-date");
        assert_eq!(classify(repo, "1.1.0", 404, &Value::Null)["status"], "none");
        assert_eq!(classify(repo, "1.1.0", 403, &Value::Null)["status"], "error");
        assert_eq!(classify(repo, "1.1.0", 500, &Value::Null)["status"], "error");
        assert_eq!(classify(repo, "1.1.0", 200, &json!({ "tag_name": "nightly" }))["status"], "error");
    }

    #[test]
    fn release_links_stay_on_the_repository() {
        let evil = json!({ "tag_name": "v9.0.0", "html_url": "https://evil.example/download" });
        let state = classify("atlantidezign/maddy", "1.1.0", 200, &evil);
        assert_eq!(state["url"], "https://github.com/atlantidezign/maddy/releases");
    }
}
