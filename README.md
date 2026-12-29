<p align="center">
  <img src="docs/maddy-wordmark.png" alt="Maddy" width="320" />
</p>


<p align="center">A fast, powerful desktop Markdown editor that also handles images well, including those referenced by relative paths.</p>

<p align="center">Tauri 2 (Rust) · React · TypeScript · Vite</p>

<p align="center">Author: Alessandro Di Michele · <a href="mailto:atlantidezign@gmail.com">atlantidezign@gmail.com</a> · <a href="https://github.com/atlantidezign/maddy">github.com/atlantidezign/maddy</a></p>

> Maddy is inspired by [Moji](https://github.com/alexishida/Moji) by Alex Ishida (MIT); it is an independent project and will keep diverging from it. See [docs/AUDIT.md](docs/AUDIT.md) for the architecture notes and feature status, and [docs/IMAGES.md](docs/IMAGES.md) for the image architecture.

## Highlights

- **Images that just work, even in raw HTML.** Relative paths are resolved against the open file, including `<img>` inside HTML blocks and tables. Paste or drop a picture and Maddy saves it beside the document and writes the relative link.
- **A Visual editor that never rewrites your file.** The document is drawn like the viewer and split into blocks. Double-click one to edit just that block; everything else stays byte for byte as written.
- **Safe external changes.** If another program edits or deletes an open file, Maddy notices, shows the differences and never overwrites silently.
- **Smart paste.** Rich text from a browser, Word or Docs becomes clean Markdown; spreadsheet cells become a table.
- **Command palette and your own shortcuts.** Every action is a command, searchable with `Ctrl+Shift+P` and rebindable in Settings.
- **Zen, Focus and Typewriter modes** for writing without distractions.
- **Presentation mode** (`F5`): the document becomes slides.
- **Export** to HTML, PDF and PNG with local images embedded.
- **Built-in user manual** in English and Italian, from the About page.
- **12 color themes (skins).** Pick the look of the whole app in Settings → General: *Default*, *Graphite*, *Ocean*, *Forest*, *Ember*, *Rose*, *Amethyst* (dark), and the light *Silver*, *Lavender*, *Sky*, *Mint* and *Prism*. See [Color themes](#color-themes).
- **In-app signed updates.** *About → Check for updates* finds a new release on GitHub and, with one click, downloads it, verifies its signature, installs it and restarts. Nothing is checked at startup. See [Updates](#update-checks-and-in-app-updates).

## Features

### Three ways to work

- **Preview**: read-only, the default when you open a file.
- **Visual editor** (pencil icon): double-click a block to edit it, **+** adds a block (paragraph, heading, list, task list, quote, table, code, Mermaid, formula, HTML, rule, front matter), **−** removes it, the arrows reorder. Text blocks use rich text (bold, italic, strike, code, links, headings, lists, quote); HTML, Mermaid, formulas and code open as source with a live preview; front matter opens as a form of fields (nested maps and multi-line values included, kept as written); tables open as a grid. Anything the rich editor could not reproduce faithfully opens as source, so meaning is never lost.
- **Code editor** (tag icon): plain Markdown with syntax highlighting, code folding, multi-cursor (`Ctrl+click`, `Alt+drag`, `Ctrl+D`) and optional spellcheck in the language you choose.
- Split view with synchronized scroll, outline with a minimap, search and replace, tabs, recovery of untitled documents.

### Writing tools

- **Formatting toolbar**: headings, bold, italic, strikethrough, code, links, images, lists, task lists, quotes, code blocks, rules, tables. Commands edit only the selected text.
- **Markdown tables**: insert, add or delete rows and columns, align, format; `Tab` / `Shift+Tab` move between cells. Raw HTML tables are never touched.
- **Clipboard**: copy the document or selection as Markdown, HTML or plain text; paste rich text as Markdown. Code blocks and plain-text sources paste unchanged.
- **Focus mode** (`Ctrl+Shift+D`), **typewriter mode** (`Ctrl+Shift+T`), **Zen mode** (`Ctrl+Shift+J`).
- **YAML front matter** shown collapsed in the preview and exports; the source is never changed.
- **Statistics** in the status bar: lines, words, characters, tokens, reading time, selection size.

### Images and links

- Paste a screenshot or drop image files: stored next to the document (folder configurable), relative reference written for you.
- Resize commands (25/50/75%/reset) keep the other attributes; the corner handle on an image resizes it from the preview too (from read-only Preview it switches to the Visual editor to apply the change); click any image in the preview to zoom and pan.
- **Delete unused attachments…** (palette) lists the images in the attachments folder that the document never mentions and deletes only those you confirm.
- Relative links to `.md` files open in a tab, with back and forward (`Alt+Left` / `Alt+Right`) and scrolling to the `#heading`.

### Safety

- **External changes**: unedited documents reload by themselves; with unsaved edits you choose to reload, keep your version or save as, with a "Show differences" view. Saving over a changed file always asks first.
- Local images are granted per file, never by wildcard; HTML is sanitized.

### Color themes

The look of the whole app is a setting, independent of the preview's light/dark toggle: **Settings → General → Color theme**. Twelve themes ship with Maddy:

| Dark | Light |
| --- | --- |
| *Default* (violet on dark), *Graphite* (greys instead of violet), *Ocean*, *Forest*, *Ember*, *Rose*, *Amethyst* (purple background, yellow/pink contrast) | *Silver*, *Lavender*, *Sky*, *Mint*, *Prism* (rainbow borders) |

The choice is saved and applied at startup, before the window is shown. The preview toggle adapts to each theme and light themes also get a light source editor.

### Present and share

- **Presentation mode** (`F5`): slides split at `---` (or at H1/H2), speaker notes (`N`) written as `<!-- notes: … -->`, three themes (`T`), fade or slide transitions (`X`).
- **Export** to HTML, PDF and PNG with local images embedded.
- Mermaid diagrams and KaTeX formulas, GitHub-style task lists, tables and footnotes.

## Screenshots

<p align="center">
  <img src="docs/screenshots/preview-images.png" alt="Relative images in the preview" width="760"><br>
  <sub>Local images resolved relative to the open document</sub>
</p>

<table>
<tr>
<td align="center" width="50%"><img src="docs/screenshots/welcome.png" alt="Welcome screen"><br><sub>Welcome screen</sub></td>
<td align="center" width="50%"><img src="docs/screenshots/main.png" alt="Preview"><br><sub>Preview</sub></td>
</tr>
<tr>
<td align="center" width="50%"><img src="docs/screenshots/editor.png" alt="Editor"><br><sub>Editor</sub></td>
<td align="center" width="50%"><img src="docs/screenshots/split.png" alt="Editor and preview side by side"><br><sub>Editor and preview side by side</sub></td>
</tr>
<tr>
<td align="center" width="50%"><img src="docs/screenshots/mermaid.png" alt="Mermaid diagrams"><br><sub>Mermaid diagrams</sub></td>
<td align="center" width="50%"><img src="docs/screenshots/export.png" alt="Export to PDF, HTML, PNG"><br><sub>Export to PDF, HTML, PNG</sub></td>
</tr>
<tr>
<td align="center" width="50%"><img src="docs/screenshots/visual.png" alt="Visual editor with one block open for editing"><br><sub>Visual editor: double-click a block to edit just that one</sub></td>
<td align="center" width="50%"><img src="docs/screenshots/palette.png" alt="Command palette"><br><sub>Command palette (<code>Ctrl+Shift+P</code>)</sub></td>
</tr>
<tr>
<td align="center" colspan="2"><img src="docs/screenshots/presentation.png" alt="Presentation mode" width="560"><br><sub>Presentation mode (<code>F5</code>): the document as slides</sub></td>
</tr>
</table>

## Relative images

Every local image is resolved against the **directory of the Markdown file that is open**, never the working directory or the WebView origin. With `docs/progetto/README.md` open, all of these work:

```md
![Local](assets/img.png)
![Subfolder](./assets/img.png)
![Parent folder](../shared/img.png)
![Two levels up](../../images/img.png)
![Spaces and Unicode](../images/photo%20with%20spaces.jpg)
```

and so does raw HTML, also nested in tables (attributes, alignment and captions are preserved):

```md
<table>
<tr>
<td align="center" width="150"><img src="assets/skin/capy/head.png" width="130" alt="Capy"><br><sub>Capy</sub></td>
</tr>
</table>
```

Remote (`http(s):`), `data:`, `blob:` and protocol-relative URLs are left alone. Missing or refused images show a placeholder and never block the preview. HTML/PDF/PNG exports embed the images.

## How it works

Maddy has two layers. The React UI never touches the disk: files, windows and the tray belong to the Rust core, and images come back to the UI through Tauri's asset protocol.

```mermaid
flowchart TD
  UI["UI: React + TypeScript<br/>editor · preview"]
  Core["Core: Rust, Tauri 2<br/>files · windows · tray"]
  FS[("File system")]
  UI -- "commands (invoke)" --> Core
  Core -- "events" --> UI
  Core <--> FS
  Core -. "asset protocol:<br/>one authorized file at a time" .-> UI
```

The path of a relative image, from the document to the preview:

```mermaid
flowchart TD
  A["Markdown ![]() or HTML img"] --> B["Sanitize + rewrite<br/>localImages.ts"]
  B --> C["Rust resolver<br/>assets.rs"]
  C -- "authorizes that single file" --> D["Asset protocol"]
  D --> E["Image in the preview"]
```

## Development

Requirements: Node.js `^20.19 || >=22.12`, a Rust toolchain (stable, ≥ 1.77) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) (on Linux: `libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev libssl-dev build-essential`).

```bash
npm install
npm run tauri:dev        # app with hot reload
npm run typecheck        # tsc
npm test                 # vitest (resolver, DOM rewriting, asset client, export inlining)
npm run test:rust        # cargo test (path resolution, symlinks, grants, drafts, settings…)
npm run verify           # all of the above
tests/e2e/run.sh         # end-to-end in the REAL Tauri WebView (see "Tests" below)
npm run dist             # tauri build: installers for the current OS
```

## Packaging

`tauri build` produces the native installers of the platform it runs on (cross-compiling the WebView stack is not supported), so build on each OS you want to ship for. There is no automated build in the repository: releases are built and published by hand. The outputs are:

| Platform | Output | Signing |
| --- | --- | --- |
| Windows | NSIS `.exe`, `.msi` | `TAURI_SIGNING_*` signs the update files (see below); Authenticode through `bundle.windows.signCommand` / certificate thumbprint |
| macOS | universal `.dmg`, `.app` | `APPLE_CERTIFICATE`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` (notarization is automatic when set) |
| Linux | `.deb`, `.rpm`, `.AppImage` | none required (only the AppImage can update itself in place) |

File association for `.md`/`.markdown` is declared in `src-tauri/tauri.conf.json` (`bundle.fileAssociations`). Opening files from the OS works through the command line (Windows/Linux), `RunEvent::Opened` (macOS) and the single-instance plugin (a second launch hands its files to the running window).

### Update checks and in-app updates

**Check for updates** (About) runs only when you ask: it queries the latest published release of [atlantidezign/maddy](https://github.com/atlantidezign/maddy/releases) on GitHub and compares it with the running version. It handles "no release yet", offline, up to date and new version available.

**In-app signed updates.** When a newer release exists and the build can install it, About and the update notice show **Install and restart**: Maddy downloads the installer listed in the release's `latest.json`, verifies its signature against the public key embedded in the app (`plugins.updater.pubkey`), installs it and restarts; unsaved edits come back from the recovery drafts. If installing is not possible, the usual *Update* button opens the release page. On Linux only the AppImage can update itself; GitHub releases are the only server involved, there is nothing else to host.

The signing keys are the release owner's. **Anyone who clones the project can create their own**:

```bash
keygen.cmd                       # Windows: runs `tauri signer generate`, stores the key in %USERPROFILE%\.tauri, writes the public key into tauri.conf.json
build.cmd                        # signed build + release\v<version>\ with the installers, .sig files and latest.json
```

On other systems: `npx tauri signer generate -w ~/.tauri/maddy.key`, `node scripts/set-pubkey.mjs ~/.tauri/maddy.key.pub`, then build with `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` set and `--config src-tauri/tauri.updater.conf.json`, and run `node scripts/make-latest-json.mjs`. The full guide (keys, GitHub release, secrets, how to test an update) is in [docs/UPDATES.md](docs/UPDATES.md). A build can point at another repository with `MADDY_RELEASES_REPO=owner/name`.

## Tests

* **Rust** (`npm run test:rust`): `assets.rs` (the whole acceptance fixture, `../` chains, URL decoding, Unicode, backslashes, symlink policy, per-file grants with reference counting, Save As re-registration, unknown documents), `capabilities.rs`, `drafts.rs`, `settings.rs` (including shortcuts and editor options), `update.rs`, and the disk stamps behind external-change detection.
* **Vitest** (`npm test`): Markdown **and** raw-HTML images (also in tables) share one DOMPurify-time rewrite; attributes/table/`<br>`/`<sub>` intact; remote/data/blob/`//` untouched; malicious HTML (scripts, `onerror`, `javascript:`, pre-seeded private attributes) cannot execute; asset client dedup/cache/Save As invalidation; export inlining; the command registry and shortcut matching; formatting, list and table commands on a real CodeMirror state (including HTML tables left untouched); paste and clipboard conversion; front matter.
* **E2E** (`tests/e2e/run.sh`): builds the real app with the `e2e` feature, launches it (under `xvfb-run` when headless) with the fixture `README.md` and `chapters/chapter.md`, and runs `scenario.js` inside the actual WebView: images load through the asset protocol, the table/`<br>`/`<sub>` are intact, placeholders for missing/absolute/traversal references, malicious HTML does nothing, un-granted reads/writes/links are refused, an image nobody referenced is refused by the asset protocol, Save As, and PDF/PNG export in the WebView. The e2e feature and `VITE_E2E` hook never ship in release builds.

## Roadmap

What is still missing is listed in [TODO.md](TODO.md); the reasoning behind the main design choices is in [docs/DECISIONS.md](docs/DECISIONS.md). In short: verification on Windows and macOS, performance checks of the Visual editor on very long documents, and multiple windows.

Maddy stays a focused desktop editor: no collaboration, accounts, cloud, publishing or AI.

## Contributing and security

See [CONTRIBUTING.md](docs/CONTRIBUTING.md) and [SECURITY.md](docs/SECURITY.md).

## License

MIT, see [LICENSE](LICENSE). Maddy is inspired by [Moji](https://github.com/alexishida/Moji) (© 2026 Alex Ishida, MIT), whose copyright notice is kept as the license requires.

## Fonts

The UI and preview use **Poppins** (SIL Open Font License 1.1), bundled locally through the `@fontsource/poppins` package (weights 400/500/600/700, latin subset); nothing is loaded from a CDN. The license is in `docs/POPPINS-OFL-LICENSE.txt`. Exports embed the same font files as base64.
