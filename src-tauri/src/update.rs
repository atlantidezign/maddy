//! Release check against the GitHub releases API, plus the helpers of the signed in-app install.
//!
//! The check runs only when the person asks (About, "Check for updates"); nothing is sent at
//! startup. It compares the latest published release with the running version and links to its
//! page. The install (`install_update` in lib.rs) uses `tauri-plugin-updater` with the
//! `latest.json` attached to the GitHub release; the bundle signature is verified against the
//! public key in `tauri.conf.json` (`plugins.updater.pubkey`, see docs/UPDATES.md). A build can
//! point at another repository with `MADDY_RELEASES_REPO=owner/name`.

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

/// Where the updater reads the signed manifest: the `latest.json` asset of the newest release.
pub fn manifest_url() -> String {
    format!("https://github.com/{}/releases/latest/download/latest.json", releases_repo())
}

/// Public key configured for the updater (`plugins.updater.pubkey`); empty when none is set.
pub fn configured_pubkey(config: &Value) -> &str {
    config.get("pubkey").and_then(Value::as_str).map(str::trim).unwrap_or("")
}

/// Why an in-place install is not possible in this build, or `None` when it is.
pub fn install_blocker(app: &tauri::AppHandle) -> Option<String> {
    let plugin_config = app.config().plugins.0.get("updater").cloned().unwrap_or(Value::Null);
    if configured_pubkey(&plugin_config).is_empty() {
        return Some("This build has no update signing key (plugins.updater.pubkey in tauri.conf.json is empty).".into());
    }
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_none() {
        return Some("On Linux the in-app install works only for the AppImage; download the package from the release page.".into());
    }
    None
}

/// An `error` state carrying `message`.
pub fn failure(message: &str) -> Value {
    json!({ "status": "error", "currentVersion": current_version(), "error": message })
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
    fn manifest_points_at_the_release_asset() {
        assert!(manifest_url().starts_with("https://github.com/"));
        assert!(manifest_url().ends_with("/releases/latest/download/latest.json"));
    }

    #[test]
    fn pubkey_is_read_and_trimmed() {
        assert_eq!(configured_pubkey(&json!({ "pubkey": "  abc \n" })), "abc");
        assert_eq!(configured_pubkey(&json!({})), "");
        assert_eq!(configured_pubkey(&Value::Null), "");
        assert_eq!(failure("x")["status"], "error");
    }

    #[test]
    fn release_links_stay_on_the_repository() {
        let evil = json!({ "tag_name": "v9.0.0", "html_url": "https://evil.example/download" });
        let state = classify("atlantidezign/maddy", "1.1.0", 200, &evil);
        assert_eq!(state["url"], "https://github.com/atlantidezign/maddy/releases");
    }
}
