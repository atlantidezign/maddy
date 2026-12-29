# Maddy user manual

Maddy is a fast Markdown editor. It opens files quickly, shows them as a finished page, lets you edit them either block by block or as plain text, and never changes parts of a file you did not touch.

On macOS read **Cmd** where this manual says **Ctrl**.

## Contents

1. Getting started
2. The three ways to work
3. The Visual editor
4. The Code editor
5. Images
6. Links between documents
7. Tables
8. Search and replace
9. Outline and tabs
10. Writing modes
11. Clipboard
12. When a file changes on disk
13. Presentation mode
14. Export
15. Commands, shortcuts and settings

## 1. Getting started

- **New document**: `Ctrl+N`. **Open**: `Ctrl+O`, or drag a `.md` file onto the window. **Save**: `Ctrl+S`; **Save as**: `Ctrl+Shift+S`.
- Several files can be open at once, each in its own tab. `Ctrl+Tab` and `Ctrl+Shift+Tab` move between tabs, `Ctrl+W` closes the current one.
- Files you open start in **Preview** (read-only). Switch to an editor to change them.
- Untitled documents are kept as drafts: if you close the app by accident, they come back at the next start.
- The footer shows lines, words, characters, tokens and reading time, and the size of the current selection. The **Markdown Guide** link in the footer opens a reference of the syntax.

## 2. The three ways to work

The second group of buttons in the top bar switches between them:

| Button | Mode | Use it to |
| --- | --- | --- |
| Eye | **Preview** | Read. Nothing can be changed by accident. |
| Pencil | **Visual editor** | Edit a document that looks like the finished page. |
| `</>` | **Code editor** | Edit the Markdown text directly. |

`Ctrl+E` toggles between Preview and the editor you used last. The download button exports the document (see Export).

## 3. The Visual editor

The document is drawn as in Preview, split into **blocks**: a paragraph, a heading, a list, a table, a code block and so on.

- **Double-click** a block to edit it. Press `Ctrl+Enter`, click **Done** or click elsewhere to confirm; `Esc` cancels.
- Hover a block to see its side buttons: **+** adds a block below (paragraph, headings, lists, task list, quote, table, code, Mermaid diagram, formula, image, HTML, rule), **−** deletes it, **↑** and **↓** move it.
- Text blocks open in **rich text**: bold, italic, strikethrough, inline code, links, headings, lists and quotes, with a small toolbar and the usual shortcuts.
- **Tables** open as a grid: type in cells, add or delete rows and columns, set column alignment.
- **HTML, Mermaid diagrams, formulas, code and definitions** open as source text with a live preview underneath.
- **Front matter** (the YAML header between `---` lines) opens as a form of fields. Fields with several values take one value per line. Nested fields and multi-line values (for example `author:` with indented keys below it, or a text written with `|`) show as an indented text area under the field: edit them with the same indentation; the **⋮** button adds or removes it. *Edit as source* switches to plain text.
- Text that rich editing could not reproduce faithfully (for example inline HTML or footnotes) opens as clean Markdown source, so its meaning never changes.
- Click a task checkbox to tick it without opening the block.
- Formatting shortcuts (such as `Ctrl+B`) work while the focus is on the blocks or inside a block being edited, not inside the front matter fields or the source boxes.
- Search highlights matches in the blocks; **Focus mode** fades every block but the active one; **Typewriter mode** keeps the active block in the middle of the screen.
- The formatting commands of the palette work in the Visual editor too: while a block is open they apply to the selection, otherwise they apply to the selected block.

The key promise: **only the block you edit is rewritten** in the file. Everything else stays byte for byte as it was, including comments, reference links and raw HTML. A block you edit is written in Maddy's standard style (for example bullets as `-`).

## 4. The Code editor

Plain Markdown with syntax highlighting.

- **Formatting toolbar** (above the editor) and shortcuts: bold `Ctrl+B`, italic `Ctrl+I`, strikethrough `Ctrl+Shift+X`, code `Ctrl+Shift+M`, link `Ctrl+K`, image `Ctrl+Shift+I`, headings `Ctrl+1`/`2`/`3`, bullets `Ctrl+L`, numbers `Ctrl+Shift+7`, tasks `Ctrl+Shift+L`, quote `Ctrl+Shift+9`, code block `Ctrl+Shift+K`. Commands only change the selected text.
- **Folding**: fold headings and blocks with the arrows in the gutter.
- **Multiple cursors**: `Ctrl+click`, `Alt+drag` for a rectangle, `Ctrl+D` for the next occurrence of the selected word.
- **Spellcheck** can be turned on in Settings, with its own language.
- **Split view** (`Ctrl+\`) shows the editor and the preview side by side with synchronized scrolling.

## 5. Images

- Local images are found **relative to the file you have open**: `![Logo](assets/logo.png)`, `./img.png`, `../shared/img.png` all work, also in raw HTML (`<img src="...">`) and inside HTML tables.
- **Paste** a screenshot or **drop** image files in the editor: Maddy saves them next to the document, in an `assets` folder (configurable in Settings), and writes the relative link.
- Resize an image with the palette commands *Image width 25%*, *Image width 50%*, *Image width 75%* and *Image: original size*. In the Code editor the caret must be on the image's line; in the Visual editor, select the block that holds the image first (it resizes that block's first image). Other attributes are kept. In the split preview you can also drag the handle on the image.
- The handle at the corner of an image also resizes it from Preview (Maddy switches to the Visual editor to apply the change).
- *Delete unused attachments…* (palette) lists the images in the attachments folder that this document never mentions; you pick which to delete and confirm. Other documents may use the same files, so check before confirming.
- Click an image in Preview to zoom; scroll or drag to pan.
- If a file is missing, a placeholder is shown; the document still opens.

## 6. Links between documents

A link to another Markdown file, such as `[Chapter 2](chapter2.md)` or `[Setup](docs/setup.md#install)`, opens that file in a tab, scrolling to the heading after `#`. Use `Alt+Left` and `Alt+Right` to go back and forward. Web links open in your browser.

## 7. Tables

- Insert a table with the palette (*Insert table*), the toolbar, or the **+** button of the Visual editor.
- The other table commands (*Insert row above/below*, *Insert column left/right*, *Delete row*, *Delete column*, *Align column left/center/right*, *Format table*) appear in the palette only when a table is selected: in the Code editor put the caret inside the table; in the Visual editor click the table block once. In the Visual editor they act on the whole table: rows and columns are added or removed at the end, and alignment applies to every column.
- In the Code editor, `Tab` and `Shift+Tab` move between cells; `Tab` in the last cell adds a row.
- For cell-by-cell work in the Visual editor, double-click the table to open the grid editor described above.
- HTML tables are never modified.

## 8. Search and replace

`Ctrl+F` focuses the search box in the top bar and highlights matches; `F3` / `Shift+F3` (or `Ctrl+G` / `Ctrl+Shift+G`) go to the next or previous one. `Ctrl+H` shows the replace field, with *replace* and *replace all*. The counter shows how many matches there are.

## 9. Outline and tabs

The outline (button in the right group of the top bar) lists headings; click one to jump to it. A small **minimap** along the edge shows where the headings are in a long document, with dots for tables, code or diagrams, and images. The width of the page, the font size and the light or dark page theme are set from the same group of buttons.

## 10. Writing modes

- **Focus mode** (`Ctrl+Shift+D`): dims everything but the part you are writing.
- **Typewriter mode** (`Ctrl+Shift+T`): the line you are writing stays at the vertical center.
- **Zen mode** (`Ctrl+Shift+J`): hides the toolbars and panels; press `Esc` or the same shortcut to come back.
- **Fullscreen**: `F11`.

## 11. Clipboard

- Copy the document or the selection as **Markdown**, **HTML** or **plain text** from the palette.
- **Smart paste**: rich text copied from a browser, Word or Google Docs becomes clean Markdown; cells copied from a spreadsheet become a table. Pasting inside a code block, or plain text that already looks like code, is left untouched.

## 12. When a file changes on disk

If another program edits or deletes a file you have open, Maddy notices:

- If you had no unsaved changes, the document reloads by itself.
- If you did, a dialog lets you **reload**, **keep your version** or **save as** a new file, and **Show differences** displays what changed line by line.
- Saving over a file that changed meanwhile always asks first.

## 13. Presentation mode

`F5` turns the document into slides, split at `---` lines (or at H1/H2 headings when there are none). Use the arrow keys (or `Space`, `PageUp`/`PageDown`) to move, `Home` and `End` to jump to the first and last slide, `T` to change the theme (dark, light, high contrast), `N` to show the speaker notes, `X` to change the transition (fade, slide, none) and `Esc` to leave. Notes are written in the document as an HTML comment inside the slide: `<!-- notes: remind them about the budget -->`; the audience never sees them.

## 14. Export

Use the export button or the palette: **PDF** (`Ctrl+Shift+E`), **HTML** and **PNG**. Local images are embedded, so the result can be shared as a single file.

## 15. Commands, shortcuts and settings

- **Command palette**: `Ctrl+Shift+P`, or the command icon in the right-hand group of the top bar. Type a few letters of what you want to do (in the language of the app), move with the arrows and press `Enter`. The palette lists only the commands that can run right now: for example the formatting and table commands need an editor and a document you can edit, so they do not appear while you are in Preview or looking at the guide, and the table commands need a selected table.
- **Shortcuts**: Settings, *Shortcuts* lets you change any key combination.
- **Settings** (gear icon): language, fonts and sizes, page width, **color theme**, auto-save, images folder, spellcheck language, outline minimap and more.
- **Color themes (skins)**: Settings → General → *Color theme* changes the look of the whole app. Dark: *Default*, *Graphite*, *Ocean*, *Forest*, *Ember*, *Rose*, *Amethyst*; light: *Silver*, *Lavender*, *Sky*, *Mint*, *Prism*. The choice is remembered; the light/dark switch of the preview (page theme) is separate and follows the theme.
- **Info** (the *i* icon): version, author, update check and this manual.
- **Checking for updates**: in Info, click *Check for updates*. Maddy asks GitHub for the latest published release only when you click (nothing is checked at startup) and tells you whether you are up to date, whether a new version exists (with a button that opens its page), whether no release has been published yet, or whether GitHub could not be reached.
- **Installing updates**: when a new version exists and this copy of Maddy can install it, Info and the notice at the bottom show **Install and restart**. Maddy downloads the new version from its GitHub release, checks its digital signature, installs it and restarts by itself; unsaved changes come back from the recovery drafts. If installing is not possible (for example on Linux outside the AppImage), the *Update* button opens the release page instead. Nothing is downloaded until you click.

## Good to know

- Maddy never changes the parts of a file you did not edit, and it asks before overwriting anything.
- Local images are opened only for the documents you open, one file at a time.
- If something does not look right, check that the Visual editor is not showing a block as source on purpose: that is how Maddy keeps the meaning of your text intact.
