# Contributing to Maddy

Thanks for your interest in Maddy, the insanely fast (and useful) Markdown editor. Bug reports, ideas and pull requests are welcome.

## Before you start

- Open an issue first for anything larger than a small fix, so we can agree on the direction.
- Security problems are **not** reported in public issues: see [SECURITY.md](SECURITY.md).

## Development setup

Requirements: Node.js 20.19+, a stable Rust toolchain, and the [Tauri 2 prerequisites](https://tauri.app/start/prerequisites/) for your platform (WebView2 on Windows, Xcode tools on macOS, WebKitGTK on Linux).

```bash
npm install
npm run tauri:dev      # or run.cmd on Windows
```

Build the installers for the current platform with `npm run tauri build` (or `build.cmd` on Windows).

## Checks

Run everything before opening a pull request:

```bash
npm run verify        # typecheck + vitest + cargo test
```

The end-to-end scenario (real WebView, Linux, needs `xvfb`) is `tests/e2e/run.sh`. Please add or update tests with your change: TypeScript tests live in `tests/`, Rust unit tests next to the code in `src-tauri/src/`.

## Guidelines

- Keep the renderer free of file-system access. Everything that touches the disk goes through a Rust command in `src-tauri/src/` and only for paths the user granted (open dialog, drag and drop, OS file association, recent files).
- Local images are handled in one place: the DOMPurify hook in `src/lib/localImages.ts` plus the Rust resolver in `src-tauri/src/assets.rs`. Read [docs/IMAGES.md](docs/IMAGES.md) before changing it; do not add other paths that load files.
- User-visible text goes in `src/locales/*.json`. Add keys to every locale (English is the reference).
- Keep changes focused, match the existing style (TypeScript strict, `cargo fmt`), and update `CHANGELOG.md` for user-visible changes.

## Building releases with your own update keys

In-app updates are signed. If you build your own releases from a fork, generate your own key pair (`keygen.cmd` or `tauri signer generate`) and follow [UPDATES.md](UPDATES.md); never commit a private key. A build without a key works as before, it just cannot install updates.

## Pull requests

1. Fork and create a branch from `main`.
2. Make the change with tests; run `npm run verify`.
3. Describe what changed and why, and mention the platforms you tested on.

By contributing you agree that your contribution is released under the project's [MIT license](../LICENSE).
