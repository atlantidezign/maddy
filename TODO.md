# TODO

Only what is still missing. Design decisions worth remembering live in [docs/DECISIONS.md](docs/DECISIONS.md).

## High priority

1. **Test on Windows and macOS.** Everything so far has only been run on Linux: test suites, bundles, shortcuts, tray, native dialogs, pasting a screenshot, dragging files from Explorer, IME and screen readers in the Visual editor.
2. **Visual editor on very long documents.** A 7,500-block document took about 1.8 s to draw in a debug Linux build; measure in a release build on Windows and virtualize the block list if that is not enough.

3. **In-app signed updates.** Needs from the owner: generate a key pair with `tauri signer generate`, keep the private key and its password as secrets, publish the public key in `tauri.conf.json`, and attach the signed bundles and `latest.json` to each GitHub release. Then add `tauri-plugin-updater` and an *Install* button next to the update check.

## Low priority

4. **Front matter in the Visual editor:** nested maps and multi-line values are still edited as source.
5. **Multiple windows** (detach a tab into a new window).

## To check by hand

- Pasting from real Word and browser content.
- Images: names with parentheses and Unicode inserted by paste; a document saved to a new directory after attachments were added; the resize handle from the Preview of an editable document.
- Visual editor: edit, save and reopen a real document; table commands from the palette on a selected table.
- A very long document with outline, search, folding and synchronized scroll.
