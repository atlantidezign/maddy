<p align="center">
  <img src="docs/maddy-wordmark.png" alt="Maddy" width="320" />
</p>


<p align="center"><strong>INSANELY FAST MARKDOWN EDITOR</strong></p>

<p align="center">A fast, powerful desktop Markdown editor that also handles images well, including those referenced by relative paths.</p>

<p align="center">Tauri 2 (Rust) · React · TypeScript · Vite</p>

<p align="center">Author: Alessandro Di Michele · <a href="mailto:atlantidezign@gmail.com">atlantidezign@gmail.com</a> · <a href="https://github.com/atlantidezign/maddy">github.com/atlantidezign/maddy</a></p>

> Maddy is inspired by [Moji](https://github.com/alexishida/Moji) by Alex Ishida (MIT); it is an independent project and will keep diverging from it. See [docs/AUDIT.md](docs/AUDIT.md) for the architecture notes and feature status, and [docs/IMAGES.md](docs/IMAGES.md) for the image architecture.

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
</table>

## Relative images

Every local image is resolved against the **directory of the Markdown file that is open**, never the working directory or the WebView origin. With `docs/progetto/README.md` open, all of these work:

```md
![Locale](assets/img.png)
![Sottocartella](./assets/img.png)
![Cartella superiore](../shared/img.png)
![Due livelli sopra](../../images/img.png)
![Spazi e Unicode](../images/foto%20con%20spazi.jpg)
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

`tauri build` produces the native installers of the platform it runs on (cross-compiling the WebView stack is not supported), so each OS builds on its own runner; [.github/workflows/build.yml](.github/workflows/build.yml) does that for Windows (NSIS/MSI), macOS (universal DMG) and Linux (deb, rpm, AppImage), with optional signing:

| Platform | Output | Signing |
| --- | --- | --- |
| Windows | NSIS `.exe`, `.msi` | `TAURI_SIGNING_*` is for the updater only; Authenticode through `bundle.windows.signCommand` / certificate thumbprint |
| macOS | universal `.dmg`, `.app` | `APPLE_CERTIFICATE`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` (notarization is automatic when set) |
| Linux | `.deb`, `.rpm`, `.AppImage` | none required |

File association for `.md`/`.markdown` is declared in `src-tauri/tauri.conf.json` (`bundle.fileAssociations`). Opening files from the OS works through the command line (Windows/Linux), `RunEvent::Opened` (macOS) and the single-instance plugin (a second launch hands its files to the running window).

### Update checks

The release check (`check_for_update`) queries the GitHub releases API and is enabled by building with `MADDY_RELEASES_REPO=owner/name`; otherwise the update state is `unsupported`. In-place updates need `tauri-plugin-updater` and a signing key pair that the release owner must generate (`tauri signer generate`); this is deliberately not faked here.

## Tests

* **Rust** (`npm run test:rust`): `assets.rs` (the whole acceptance fixture, `../` chains, URL decoding, Unicode, backslashes, symlink policy, per-file grants with reference counting, Save As re-registration, unknown documents), `capabilities.rs`, `drafts.rs`, `settings.rs`, `update.rs`.
* **Vitest** (`npm test`): Markdown **and** raw-HTML images (also in tables) share one DOMPurify-time rewrite; attributes/table/`<br>`/`<sub>` intact; remote/data/blob/`//` untouched; malicious HTML (scripts, `onerror`, `javascript:`, pre-seeded private attributes) cannot execute; asset client dedup/cache/Save As invalidation; export inlining.
* **E2E** (`tests/e2e/run.sh`): builds the real app with the `e2e` feature, launches it (under `xvfb-run` when headless) with the fixture `README.md` and `chapters/chapter.md`, and runs `scenario.js` inside the actual WebView: images load through the asset protocol, the table/`<br>`/`<sub>` are intact, placeholders for missing/absolute/traversal references, malicious HTML does nothing, un-granted reads/writes/links are refused, an image nobody referenced is refused by the asset protocol, Save As, and PDF/PNG export in the WebView. The e2e feature and `VITE_E2E` hook never ship in release builds.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

MIT, see [LICENSE](LICENSE). Maddy is inspired by [Moji](https://github.com/alexishida/Moji) (© 2026 Alex Ishida, MIT), whose copyright notice is kept as the license requires.

## Fonts

The UI and preview use **Poppins** (SIL Open Font License 1.1), bundled locally through the `@fontsource/poppins` package (weights 400/500/600/700, latin subset); nothing is loaded from a CDN. The license is in `docs/POPPINS-OFL-LICENSE.txt`. Exports embed the same font files as base64.
