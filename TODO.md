# TODO

Only what is still missing. Design decisions worth remembering live in [docs/DECISIONS.md](docs/DECISIONS.md).

## To do

1. **Try the in-app update end to end.** The code and scripts are in place ([docs/UPDATES.md](docs/UPDATES.md)): generate your key pair with `keygen.cmd`, commit the public key, publish a signed release with `latest.json`, then publish a newer one and install it from an older build. Not yet tried against a real GitHub release; macOS and the Linux AppImage path are untested.
2. **Optional: automate signed releases** with a GitHub Actions workflow (build on Windows, macOS and Linux with the `TAURI_SIGNING_PRIVATE_KEY` secrets and upload `latest.json`). Releases are still built by hand.
3. **Optional: Windows code signing (Authenticode)** so SmartScreen does not warn on the installer; independent of the update signature.

## Low priority

4. **Front matter in the Visual editor:** nested maps and multi-line values are still edited as source.

## To check

- **Test on Windows and macOS.** Everything so far has only been run on Linux: test suites, bundles, shortcuts, tray, native dialogs, pasting a screenshot, dragging files from Explorer, IME and screen readers in the Visual editor.
- **Test Visual editor on very long documents.** A 7,500-block document took about 1.8 s to draw in a debug Linux build; measure in a release build on Windows and virtualize the block list if that is not enough.

## To check by hand

- Pasting from real Word and browser content.
- Images: names with parentheses and Unicode inserted by paste; a document saved to a new directory after attachments were added; the resize handle from the Preview of an editable document.
- Visual editor: edit, save and reopen a real document; table commands from the palette on a selected table.
- A very long document with outline, search, folding and synchronized scroll.
