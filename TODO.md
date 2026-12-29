# TODO

Only what is still missing. Design decisions worth remembering live in [docs/DECISIONS.md](docs/DECISIONS.md).

## To do

1. **Try the in-app update end to end.** The code and scripts are in place ([docs/UPDATES.md](docs/UPDATES.md)): publish a signed release, then a newer one, and install it from the older build (1.1.2 → 1.1.3). Not yet tried against a real GitHub release; macOS and the Linux AppImage path are untested.

## Very low priority / to evaluate

2. **Automate signed releases** with a GitHub Actions workflow (build on Windows, macOS and Linux with the `TAURI_SIGNING_PRIVATE_KEY` secrets and upload `latest.json`). Releases are built by hand, which is enough for now.
3. **Windows code signing (Authenticode)** so SmartScreen does not warn on the installer; independent of the update signature.

## To check

- **Test on Windows and macOS.** Everything so far has only been run on Linux: test suites, bundles, shortcuts, tray, native dialogs, pasting a screenshot, dragging files from Explorer, IME and screen readers in the Visual editor.
- **Test Visual editor on very long documents.** A 7,500-block document took about 1.8 s to draw in a debug Linux build; measure in a release build on Windows and virtualize the block list if that is not enough.

## To check by hand

- Pasting from real Word and browser content.
- Images: names with parentheses and Unicode inserted by paste; a document saved to a new directory after attachments were added; the resize handle from the Preview of an editable document.
- Visual editor: edit, save and reopen a real document; table commands from the palette on a selected table.
- A very long document with outline, search, folding and synchronized scroll.
