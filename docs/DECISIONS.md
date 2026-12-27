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
