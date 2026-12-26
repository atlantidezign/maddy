# Changelog

All notable changes to this project will be documented in this file.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0]

First release of Maddy, inspired by [Moji](https://github.com/alexishida/Moji) by Alex Ishida (MIT).

### Added

- Tauri 2 (Rust) desktop app with a React/TypeScript/Vite frontend.
- Relative local images resolved against the directory of the open document, for Markdown `![](...)` **and** raw HTML `<img src>` (also inside tables), with any number of `../`, via the Tauri Asset Protocol with per-file runtime authorization.
- HTML, PDF and PNG export produced in the WebView (PDF = one JPEG per page).
- Violet visual identity, single-row icon-only toolbar, bundled Poppins font.
- Rust unit tests, vitest tests, a real-WebView end-to-end scenario and a GitHub Actions workflow for Windows/macOS/Linux bundles.
