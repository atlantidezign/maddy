# Changelog

All notable changes to this project will be documented in this file.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.3]

Front matter in the Visual editor, a tidier About box, and the first update to test the in-app updater from 1.1.2.

### Added

- **Front matter: nested maps and multi-line values in the Visual editor.** Fields with nested keys, block scalars (`|`, `>`), multi-line values, anchors or lists of maps used to open as raw source. They now show in the form: the part below the key is an indented text area (the **⋮** button adds or removes it), kept exactly as written, together with comments and blank lines. Only text that is not a list of `key: value` entries still opens as source.

### Changed

- **New Maddy branding.** New logo (white plate with the MADDY lettering and a purple panel with the "MADLY GOOD MARKDOWN VIEWER & EDITOR" tagline) and a new symbol (the M with eyes and arrow). The wordmark is a single image with its own background, so it reads the same on every dark and light theme (the light-theme darkening of the Welcome logo is gone). The old "INSANELY FAST (AND USEFUL)" claim is replaced by the new tagline (About box, README, package and installer descriptions). New GitHub social preview image (`docs/repository-open-graph.png`). New application, installer, tray and splash icons (all sizes, `.ico` and `.icns` included), About logo and README header.
- About: removed the "Application" label above the name.

## [1.1.2]

### Added

- **In-app signed updates.** About → *Check for updates* now offers **Install and restart** when a newer release exists: Maddy downloads the signed installer from the GitHub release (`latest.json`, no other server), verifies its signature against the public key in `tauri.conf.json`, installs it and restarts. The update notice shows progress and the existing check keeps working. Linux: AppImage only. New `keygen.cmd` (creates your signing key pair and writes the public key), a signed `build.cmd` (also prepares `release\v<version>\` with `latest.json`), `scripts/make-latest-json.mjs`, `scripts/set-pubkey.mjs` and the guide [docs/UPDATES.md](UPDATES.md). Without a key the build is unchanged. New strings in all 15 languages.

- **App color themes**, selectable in Settings → General (independent of the preview light/dark toggle): *Default* (the existing violet on dark), *Graphite* (same look with greys instead of violet), *Ocean*, *Forest*, *Ember*, *Rose* and the extreme *Amethyst* (Maddy-purple background, yellow/pink contrast) on dark, and the light themes *Silver*, *Lavender*, *Sky*, *Mint* and *Prism* (rainbow borders). The choice is saved and applied at startup. The preview light/dark toggle adapts to each theme, and light themes also get a light source editor. Maddy images and icons are unchanged (only the white wordmark on the Welcome screen is darkened on light themes).

## [1.1.1]

Startup polish and a working update check.

### Fixed

- Startup: the window now opens hidden, gets its saved position and size, and is shown once the first screen has painted (with a dark background), so there is no grey flash at a different place on the desktop. While it waits, a small borderless splash (240 × 240 px) with the app icon is shown in the middle of the screen and closed when the main window appears. A safety timer shows the window after 8 seconds even if the interface fails to start.
- **Update check** works out of the box: it asks the GitHub releases of `atlantidezign/maddy` (only when you click *Check for updates*) and reports no release yet, offline, up to date, or a new version with a link to its page. Before, it was disabled unless the build set `MADDY_RELEASES_REPO`, which is why About said updates were unavailable.
- About: the blocks keep their height and the window scrolls, so the author box is never cut and the update check is always reachable.

### Changed

- `LICENSE` is in the repository root so GitHub recognises it. The GitHub Actions build workflow was removed: releases are built by hand.
- Manuals: palette, tables, images and update check documented; the *Image width* commands work in the Visual editor.

## [1.1.0]

Foundations, tools, images and links.

### Added

- Detection of external changes to open files, with a reload / keep / save-as dialog, and saves that refuse to overwrite a changed file without asking.
- Central command registry: command palette (`Ctrl+Shift+P`) and customizable keyboard shortcuts.
- Formatting toolbar and editor commands (headings, inline styles, lists, quotes, code blocks, links, images, rules).
- Markdown table tools: insert, rows and columns, alignment, formatting, `Tab` navigation, spreadsheet paste.
- Copy as Markdown, HTML or plain text; smart paste of rich text as Markdown.
- Focus, typewriter and Zen modes; code folding; multi-cursor; optional spellcheck.
- YAML front matter rendered as a collapsed block in the preview and exports.
- Status bar: characters, reading time and selection size.
- Images from the clipboard and from drag and drop are saved as files in a folder next to the document (default `assets`, configurable in Settings) and inserted with the correct relative reference. Existing names are never overwritten.
- Image resize commands (25%, 50%, 75%, original size) that edit only the width and keep every other attribute; a Markdown image becomes an `<img>` tag with its alt and title preserved.
- Relative links to other Markdown files open in a Maddy tab, with back and forward (`Alt+Left` / `Alt+Right` outside the editor, or the command palette).
- The image viewer (zoom, pan, minimap) opens for any image in the preview.
- **Visual editor**, a third way to edit next to Preview and the Code editor: the document is drawn like the viewer and split into blocks. Double-click a block to edit only that one; + inserts a block (paragraph, heading, list, task list, quote, table, code, Mermaid, formula, HTML, rule, front matter), − removes it and the arrows reorder it. Text blocks use a rich-text editor (bold, italic, strike, code, links, headings, lists, quote; reference links open as ordinary links); HTML, Mermaid, formulas, code, front matter and any text the rich editor could not reproduce faithfully open as clean source with a live preview; tables open as a grid with add/remove row and column and alignment. The Markdown file is the only model: untouched blocks, front matter, comments, reference definitions and footnotes stay byte for byte, and an edit rewrites only its own block. The editor button is now the Code editor (tag icon); Visual takes the pencil. New dependencies: ProseMirror packages (run `npm install`).
- Visual editor completions: palette formatting commands (on the open block, or on the selected one), search highlights with navigation, Focus and Typewriter modes, and front matter as a key/value form (flat fields and lists; anything richer stays source).
- **User manual** in English and Italian (other languages show the English one), opened from the About page.
- Images: the resize handle also works from the Preview of a writable document (it switches to the Visual editor and applies the change); new palette command *Delete unused attachments…* with a list and a confirmation before anything is deleted (Rust `list_attachments` / `delete_attachments`, plain image file names only, inside the attachments folder).
- Visual editor: the *Image width* palette commands work on the selected block.
- Visual editor: scrolling is synchronized with the split preview, formatting and table shortcuts work with the focus on the blocks (table commands act on the selected table: rows and columns at the end, alignment on every column), and the block list is memoized so long documents scroll smoothly.
- Presentation: fade or slide transitions (`X`), speaker notes (`<!-- notes: … -->`, shown with `N`) and three themes (`T`).
- Outline minimap also marks tables, code/diagram blocks and images.
- The tagline is now "INSANELY FAST (AND USEFUL) MARKDOWN EDITOR".
- Top bar: the view controls (outline, split, width, font size, theme) and the application controls (settings, commands, about) are now two separate groups.
- Outline minimap along the editor edge.
- Drag handle to resize an image in the split preview (writes a percentage width into the source).
- Links to `file.md#heading` scroll to that heading after opening.
- External changes dialog can show the differences between your text and the file on disk.
- Spellcheck language can differ from the interface language.
- Presentation mode (`F5`) splits the document into slides at `---` or at H1/H2 headings.
- Command to insert a YAML front matter block.
- Tests for the Visual editor round trip, image tools, slides, line diff and front matter insertion.

### Fixed

- The Markdown guide, like every document you open, now opens in the read-only preview (it used to open in the editor with a forced split view).

- Rust, vitest and end-to-end tests for the attachment folder, the link authorization and the image tools.

## [1.0.0]

First release of Maddy, inspired by [Moji](https://github.com/alexishida/Moji) by Alex Ishida (MIT).

### Added

- Tauri 2 (Rust) desktop app with a React/TypeScript/Vite frontend.
- Relative local images resolved against the directory of the open document, for Markdown `![](...)` **and** raw HTML `<img src>` (also inside tables), with any number of `../`, via the Tauri Asset Protocol with per-file runtime authorization.
- HTML, PDF and PNG export produced in the WebView (PDF = one JPEG per page).
- Violet visual identity, single-row icon-only toolbar, bundled Poppins font.
- Rust unit tests, vitest tests, a real-WebView end-to-end scenario.
