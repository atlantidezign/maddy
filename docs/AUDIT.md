# Architecture notes

Maddy is inspired by [Moji](https://github.com/alexishida/Moji) by Alex Ishida (MIT). These notes record how Maddy's Tauri architecture replaces the Electron-based design it started from, and which features are covered.

## What Electron did, and what replaced it

| Electron piece (upstream) | Role | Tauri 2 replacement here |
| --- | --- | --- |
| `electron/main.ts` window, lifecycle, `second-instance`, `open-file`, argv | window, single instance, OS/CLI open | `src-tauri/src/lib.rs`: `tauri-plugin-single-instance`, argv at launch, `RunEvent::Opened` (macOS), close guard via `CloseRequested` / `ExitRequested`, `tauri-plugin-window-state` |
| `preload.ts` + `contextBridge` (`window.api`) | typed IPC surface | `src/native/api.ts` (same interface) implemented by `src/native/tauriApi.ts` with `invoke`/`listen`; the React code is unchanged |
| `ipcMain.handle` + sender check | IPC | `#[tauri::command]`s; the renderer has **no** fs/shell permission (`capabilities/default.json`), only these commands |
| `FileCapabilities` | which paths the renderer may touch | `capabilities.rs` (same model: only paths from dialog / OS / CLI / drop / save-as / recents) |
| `dialog.showOpenDialog / showSaveDialog` | dialogs | `tauri-plugin-dialog`, called from Rust |
| `shell.openExternal / openPath` | links | `tauri-plugin-opener`, http/https/mailto only; `file:` links only inside opened documents' directories and never executables |
| `settings.ts` (`userData/settings.json`) | preferences | `settings.rs`, same fields and bounds |
| `draftStore.ts`, `draftJournal.ts`, `draftCapacity.ts` | untitled-document recovery | `drafts.rs`: manifest + snapshot + JSON-lines journal (UTF-16 offsets), compaction at 256 KB |
| custom `*-asset://` protocol, `assetPaths.ts`, `assetCache.ts` | local images | **Asset Protocol + `convertFileSrc`**, see `docs/IMAGES.md` |
| `export.ts` (`printToPDF`, `capturePage`, worker PNG encoder) | HTML/PDF/PNG | `src/native/exporter.ts` + `raster.ts` + `pdf.ts` in the WebView, destination chosen/written by `export_pick_path` / `export_write_file` |
| `updater.ts` (electron-updater) | update check | `update.rs` release check against the GitHub releases (on demand) |
| `electron-builder.yml` | packaging | `tauri.conf.json` `bundle` (built by hand with `tauri build` on each OS) |
| `benchmark.ts`, `scripts/*benchmark*`, `performance.ts` | Electron-specific benchmarking | removed (renderer metrics in `lib/performanceMetrics.ts` are kept) |

Reused unchanged: React/TS components, CodeMirror 6 editor, markdown-it + plugins, highlight.js, KaTeX (texmath), Mermaid, DOMPurify, i18next (15 locales), the markdown Web Worker, preview virtualization, split-scroll, search/replace, outline, themes, styles.

## Behaviour found in the code that mattered for images

* Upstream rewrote **only the markdown-it `image` token** (`markdownCore.ts`). Raw HTML `<img>` goes through `html_inline`/`html_block`, so it was never resolved: that is the limitation Maddy removes.
* The Electron-era design authorized a custom protocol **per document directory** (`FileCapabilities.assetDirectories`), so `../` references could never leave the directory of an opened file.
* DOMPurify ran in the renderer (`markdown.ts`) after the worker, which is the one place every generated `<img>` passes through: the new resolver hooks there.

## Parity table

| Area | Status |
| --- | --- |
| Open / save / save as, multi-select open with progress and cancel, duplicates, recents, dirty state, close confirmation | ✅ ported (Rust commands; UI unchanged) |
| Drag & drop | ✅ via Tauri drag-drop events (paths, authorized by Rust) |
| File association, OS/CLI open, single instance | ✅ configured and implemented; exercised on Linux (CLI) only here |
| Tabs, outline, search/replace, CodeMirror editor, shortcuts, split view + scroll sync + persisted prefs | ✅ unchanged code |
| Markdown preview: tables, tasks, footnotes, KaTeX, highlighting, emoji, raw HTML (sanitized) | ✅ unchanged code |
| Mermaid + image viewer/zoom + PNG diagram export | ✅ (diagram PNG is written via `export_pick_path`/`export_write_file`) |
| **Relative local images, Markdown and raw HTML, `../` any depth, any OS** | ✅ new; Rust unit tests, vitest, and real-WebView e2e (Linux/WebKitGTK) |
| Recovery: untitled drafts, autosave journal, restore after restart | ✅ ported (Rust unit tests) |
| Export HTML | ✅ self-contained (images, KaTeX fonts, Inter embedded) |
| Export PDF / PNG | ⚠️ different technique, see below |
| Settings, language (OS detection), themes, fonts, reading width | ✅ |
| macOS menu for clipboard shortcuts | ✅ default Tauri menu; Quit goes through the unsaved-changes guard |
| Update check and in-app update | ✅ opt-in GitHub release check; signed in-place install through `tauri-plugin-updater` (needs the owner's signing key, see [UPDATES.md](UPDATES.md)); Linux: AppImage only |
| Installers | ⚠️ configured for Windows/macOS/Linux; only the Linux `.deb` was built here |
| Window bounds in `settings.json` | ⚠️ replaced by `tauri-plugin-window-state` |
| Streaming of large files over `MessagePort` | ⚠️ replaced by one `invoke` returning the text; the preview still parses in a worker and virtualizes above 20 MB |
| Benchmarks / performance report | ⚠️ main-process side removed; `getPerformanceReport` returns an empty report |

### PDF/PNG without `printToPDF`

Chromium's `webContents.printToPDF` has no portable counterpart across WKWebView, WebView2 and WebKitGTK. Options evaluated:

1. `window.print()` / `webview.print()`: opens the OS print dialog; no progress, cancellation or file control. Rejected as the default.
2. Native per-OS PDF (WebKitGTK `PrintOperation`, WebView2 `PrintToPdf`, WKWebView `createPDF`): vector output, but three platform-specific unsafe code paths, two of which cannot be built or tested here. Left as a future improvement.
3. **Implemented:** the export HTML is laid out in a sandboxed off-screen iframe (no scripts) and drawn in slices through an SVG `<foreignObject>` onto a canvas; PNG stitches the slices, PDF embeds one JPEG per page (own minimal PDF writer, `pdf.ts`). Verified in the real WebKitGTK WebView (`tests/e2e`). Caveats: PDF text is not selectable and a page break can cut a line; PNG is limited to ~120 Mpx (taller documents are refused with a message suggesting PDF); the `foreignObject` technique relies on the SVG being a `data:` URL, because WebKit taints canvases drawn from `blob:` SVGs (this was measured, not assumed: see `probe_foreignObject_*` in the e2e report). WebView2 and WKWebView were not run here.

## Known limits

* Only Linux/WebKitGTK was executed. Windows and macOS code paths compile conditionally but were not run: they need a manual test on those systems (see TODO.md).
* Images: absolute paths and `file:` URLs are refused (relative-to-document only); `srcset` on local images is dropped; images over 64 MB (25 MB for export inlining) are refused.
* Mermaid diagrams that embed local images by path are not specially handled.
