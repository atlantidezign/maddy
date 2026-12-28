# Security policy

## Reporting a vulnerability

Please **do not** open a public issue for a security problem. Email **atlantidezign@gmail.com** with:

- a description of the problem and its impact,
- steps to reproduce (a small Markdown file that triggers it is ideal),
- the Maddy version and your operating system.

You will get an acknowledgement as soon as possible, and we will work with you on a fix and on when to disclose it.

## Supported versions

Only the latest release receives security fixes.

## Security model

Maddy opens untrusted Markdown, so the design is defensive:

- **No file access from the UI.** The renderer (WebView) has no file-system permission. Reading, saving and exporting go through Rust commands, and only for paths the user granted: open dialog, drag and drop, OS file association or command line, recent files, and Save As.
- **Sanitized preview.** Markdown is rendered to HTML and sanitized with DOMPurify, so scripts, event handlers and dangerous URLs are removed. The page also runs under a restrictive Content Security Policy.
- **Local images are resolved per document.** Relative image references (Markdown and raw HTML `<img>`) are resolved against the folder of the open file by Rust. Absolute paths and `file:` URLs are refused, and the Tauri asset protocol starts with an empty scope: each resolved image file is authorized individually at runtime and revoked when no longer needed. Details in [docs/IMAGES.md](docs/IMAGES.md).
- **Links.** `http`, `https` and `mailto` open in the system browser. `file:` links open only inside the folder of an opened document and never for executable file types.
- **Updates.** Nothing is contacted at startup. *Check for updates* only reads release information. *Install* downloads the installer listed in the release's `latest.json` and installs it only if its minisign signature verifies against the public key embedded in the app (`plugins.updater.pubkey`); a file signed with another key is rejected. The private key stays with the release owner, outside the repository. The renderer has no updater permission: only the app's own `install_update` command can start an install, and only on a user click.

## Out of scope

Issues that need an attacker who already controls the user's machine or account, and the content of documents the user deliberately opens and edits.
