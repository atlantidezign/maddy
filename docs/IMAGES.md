# Local images: architecture

```
Markdown ──markdown-it──▶ HTML (raw <img> kept as-is) ──Worker──▶ DOMPurify (renderer)
                                                              │  hook "afterSanitizeAttributes"
                                                              ▼
                          every <img src> : local ? park original in data-local-src, src = 1×1 gif
                                                              │
Preview (IntersectionObserver, 3 at a time, lazy) ◀───────────┘
   │ resolveLocalImage(documentId, getAttribute("data-local-src"))   [dedup + LRU cache]
   ▼
invoke("resolve_image", { documentId, reference })      ◀── renderer sends NO absolute path
   ▼
Rust AssetRegistry
   1. document id registered? (sync_documents from the open tabs; paths must already be granted)
   2. reference → candidates (percent-decoded, then literal), `\` → `/`, strip ?query/#fragment,
      refuse absolute / file: / drive paths / schemes / NUL
   3. lexical join with the document's directory (`..` of any depth, never above the root)
   4. dunce::canonicalize (symlinks followed; Windows without \\?\), must be a regular file,
      canonical name must have an image extension, size ≤ 64 MB
   5. scope.allow_file(<that one file>)   — reference-counted per document
   6. returns the canonical path → convertFileSrc(path) → asset://localhost/… (http://asset.localhost on Windows)
```

* **One choke point.** `rewriteImageElement` (`src/lib/localImages.ts`) runs inside DOMPurify for every `<img>` produced by Markdown *or* raw HTML (`html_inline`, `html_block`, nested in `<table>`, `<div>`, …). It reads `getAttribute('src')` (never `img.src`), uses DOM APIs only, and leaves `alt`, `width`, `height`, `align`, `loading`, `decoding`, classes and the rest untouched. Authors cannot pre-seed the private `data-local-src` / `data-asset-state` attributes.
* **Not touched:** `http:`, `https:`, `data:`, `blob:`, protocol-relative `//…`, other schemes.
* **Errors** (`not-found`, `unsupported-type`, `absolute-path-not-allowed`, `too-large`, …) turn into a placeholder with the reference and reason in its `title`; the preview is never blocked, and failures are not cached.
* **Several documents / Save As.** Resolutions are keyed by document id. When a document's path changes, `syncDocumentRegistry` drops its cache and the backend revokes its grants; files still used by another document stay authorized (reference counting).
* **Authorization.** `tauri.conf.json` enables the asset protocol with an **empty scope**; files are added one by one at runtime (`asset_protocol_scope().allow_file`) and removed with `forbid_file`. No directory, home or ancestor is ever allowed. The e2e test checks that an image no document referenced is refused by the protocol itself.
* **Symlinks:** followed, and the *target* must be a regular image file (a `logo.png → /etc/passwd` link is refused). **`../` traversal:** allowed by design (that is the feature) but only ever yields a granted *image file*, never a directory or other file type.
* **Export:** `inlineLocalImages` reads the same references through `read_image_data_url` (same resolver) and embeds them as `data:` URLs.
* Tauri ≥ 2.13 was used; `allow_file` / `forbid_file` / `convertFileSrc` were verified on that version (Linux). Windows serves assets from `http://asset.localhost`, which the CSP in `src/index.html` allows.
