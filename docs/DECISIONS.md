# Project decisions

Short notes on choices worth remembering.

## Scope

Maddy is a fast, reliable desktop Markdown editor, not a general word processor or a knowledge-management platform. Out of scope: collaboration, accounts, cloud, online workspaces, publishing, AI.

Local images are resolved relative to the open file (`./`, `../`, `../../`), also from raw HTML and inside HTML tables, and the source is never changed where the user did not edit it.

## Visual editor: blocks, not a WYSIWYG library

The Visual editor shows the document as the viewer draws it, split into blocks; a double-click edits one block. The Markdown file stays the only model, and an edit rewrites only its own block.

Whole-document WYSIWYG libraries were tried against a complex document and the project README and rejected: remark-based editors rewrite the file on load (bullets, setext headings, emphasis style, table padding, hard breaks), ProseMirror/Tiptap lose front matter and restructure HTML, and footnotes, reference links and `$$` formulas break. The block approach reassembles the original byte for byte when nothing is edited.

Text a rich-text block could not reproduce exactly (inline HTML, footnote references, inline math) opens as clean source instead of being approximated. An edited block is written in Maddy's standard style (for example `-` bullets).

## Rejected features

- **Vim mode**: not needed for the target use.
- **Built-in SVG drawing**: Maddy is not a painter.
- **Personal spellcheck dictionary**: the system spellchecker cannot be extended and its own "add to dictionary" already exists; bundling dictionaries costs too much for the value.

## Stack

No stack changes to copy competitors' features: everything is built with CodeMirror 6 and its extensions (plus ProseMirror inside single Visual blocks).

## In-app updates

Updates use `tauri-plugin-updater` with GitHub releases as the only server (`latest.json` attached to the release), so there is nothing to host. The install runs from a Rust command (`install_update`) instead of the plugin's JavaScript API: the renderer gets no updater permission and the bundle does not grow with a JS package. The signing keys belong to whoever builds the releases; the public key lives in `tauri.conf.json`, the private key never in the repository. `bundle.createUpdaterArtifacts` is kept in a separate overlay (`src-tauri/tauri.updater.conf.json`) that only signed builds pass to `tauri build`, so a clone without keys still builds. The existing GitHub API check stays as the way to see whether a release exists; the install is offered only when the build has a public key (and, on Linux, runs as an AppImage). Step by step: [UPDATES.md](UPDATES.md).
