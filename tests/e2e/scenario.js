// Runs INSIDE the real WebView (WebKitGTK on Linux) of the built Maddy app, started by tests/e2e/run.sh with
// the fixture documents on its command line. Reports a JSON document through the e2e_report command.
;(async () => {
  // `renderer_ready` can be called more than once (the app effect re-runs): run the scenario once.
  if (window.__e2eStarted) return
  window.__e2eStarted = true
  const report = { checks: [], errors: [] }
  window.addEventListener('error', (e) => report.errors.push('window error: ' + e.message))
  window.addEventListener('unhandledrejection', (e) => report.errors.push('rejection: ' + (e.reason && e.reason.message || e.reason)))
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const check = (name, ok, detail) => report.checks.push({ name, ok: Boolean(ok), detail })
  const invoke = window.__TAURI_INTERNALS__.invoke
  async function waitFor(fn, timeout = 15000, step = 100) {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      try { const v = fn(); if (v) return v } catch { /* keep waiting */ }
      await sleep(step)
    }
    return null
  }
  const settled = () => {
    const imgs = Array.from(document.querySelectorAll('.markdown-body img[data-local-src]'))
    return imgs.length > 0 && imgs.every((i) => i.getAttribute('data-asset-state') === 'loaded' || i.getAttribute('data-asset-state') === 'error') ? imgs : null
  }
  const describeImages = () =>
    Array.from(document.querySelectorAll('.markdown-body img')).map((i) => ({
      ref: i.getAttribute('data-local-src'),
      alt: i.getAttribute('alt'),
      state: i.getAttribute('data-asset-state'),
      width: i.getAttribute('width'),
      natural: i.naturalWidth,
      scheme: (i.currentSrc || i.src).split(':')[0],
      src: i.getAttribute('src').slice(0, 60)
    }))

  try {
    {
      // Probe: is a foreignObject-rendered canvas readable in this WebView?
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><foreignObject width="50" height="50"><div xmlns="http://www.w3.org/1999/xhtml" style="background:red;width:50px;height:50px">x</div></foreignObject></svg>'
      for (const [label, url] of [['data', 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)], ['blob', URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))]]) {
        const res = await new Promise((resolve) => { const i = new Image(); i.onload = () => { try { const c = document.createElement('canvas'); c.width = 50; c.height = 50; c.getContext('2d').drawImage(i, 0, 0); c.toDataURL(); resolve('readable') } catch (e) { resolve('tainted: ' + e.name) } }; i.onerror = () => resolve('load error'); i.src = url })
        report['probe_foreignObject_' + label] = res
      }
    }
    const tabs = await waitFor(() => { const t = document.querySelectorAll('.document-tab__label'); return t.length >= 2 ? Array.from(t) : null })
    check('two documents opened from the command line', tabs && tabs.length === 2, tabs && tabs.map((t) => t.textContent))
    const byTitle = (title) => tabs.find((t) => t.textContent.includes(title))

    // ---- README.md ------------------------------------------------------------------------
    byTitle('README').click()
    await waitFor(() => document.querySelector('.markdown-body h1') && document.querySelector('.markdown-body h1').textContent === 'Fixture README')
    const readmeImgs = await waitFor(() => { const i = settled(); return i && i.length >= 10 ? i : null }, 20000)
    await sleep(400)
    const readme = describeImages()
    report.readme = readme
    const ok = (ref) => readme.filter((i) => i.ref === ref)
    const loaded = (ref) => ok(ref).length > 0 && ok(ref).every((i) => i.state === 'loaded' && i.natural > 0)
    check('README: images settled', readmeImgs)
    check('README: assets/skin/capy/head.png (Markdown + HTML raw in table)', ok('assets/skin/capy/head.png').length === 3 && loaded('assets/skin/capy/head.png'), ok('assets/skin/capy/head.png'))
    check('README: ./assets/... loads', loaded('./assets/skin/capy/head.png'))
    check('README: ../shared/logo.png loads', loaded('../shared/logo.png'))
    check('README: ../images/foto%20con%20spazi.jpg loads', loaded('../images/foto%20con%20spazi.jpg'))
    check('README: raw <img src="../images/foto con spazi.jpg"> loads', loaded('../images/foto con spazi.jpg'))
    check('README: unicode path loads (angle-bracket form)', readme.some((i) => i.alt === 'Unicode' && i.state === 'loaded' && i.natural > 0), readme.filter((i) => i.alt === 'Unicode'))
    check('README: unicode path loads (percent-encoded form)', readme.some((i) => i.alt === 'UnicodeEncoded' && i.state === 'loaded' && i.natural > 0), readme.filter((i) => i.alt === 'UnicodeEncoded'))
    check('README: Windows separators in raw <img> load', readme.some((i) => i.alt === 'backslashes' && i.state === 'loaded' && i.natural > 0))
    check('README: missing image -> handled placeholder', readme.some((i) => i.alt === 'Missing' && i.state === 'error'))
    check('README: absolute path refused -> placeholder', readme.some((i) => i.alt === 'Absolute path not allowed' && i.state === 'error'))
    check('README: ../ traversal to a non-image refused', readme.some((i) => i.alt === 'traversal' && i.state === 'error'))
    const remote = readme.find((i) => i.alt === 'Remote')
    check('README: remote URL untouched', remote && remote.ref === null && remote.src.startsWith('https://example.invalid'), remote)
    const dataImg = readme.find((i) => i.alt === 'data')
    check('README: data: URL untouched', dataImg && dataImg.ref === null && dataImg.src.startsWith('data:image/gif'))
    check('README: image scheme is the asset protocol', readme.filter((i) => i.state === 'loaded').every((i) => /^(asset|http)$/.test(i.scheme)), readme.filter((i) => i.state === 'loaded').map((i) => i.scheme))
    // table, alignment, widths and caption are intact
    const td = document.querySelector('.markdown-body table td')
    check('README: raw HTML table intact (align, width, <br>, <sub>)', td && td.getAttribute('align') === 'center' && td.getAttribute('width') === '150' && td.querySelector('br') && td.querySelector('sub') && td.querySelector('sub').textContent === 'Capy' && td.querySelector('img').getAttribute('width') === '130')
    const visible = td && td.querySelector('img').getBoundingClientRect()
    check('README: table image is visible and honours its width attribute (capped by the 150px cell)', visible && visible.width >= 100 && visible.width <= 130, visible && visible.width)
    // malicious HTML
    check('malicious HTML: <script> removed and onerror not executed', !document.querySelector('.markdown-body script') && window.__pwned === undefined && !document.querySelector('.markdown-body [onerror]'))

    // ---- chapter.md (different directory) ----------------------------------------------------
    byTitle('chapter').click()
    await waitFor(() => document.querySelector('.markdown-body h1') && document.querySelector('.markdown-body h1').textContent === 'Chapter')
    await waitFor(settled, 20000)
    await sleep(400)
    const chapter = describeImages()
    report.chapter = chapter
    const cl = (ref) => chapter.filter((i) => i.ref === ref)
    check('chapter: ../assets/skin/capy/head.png (Markdown + raw HTML)', cl('../assets/skin/capy/head.png').length === 2 && cl('../assets/skin/capy/head.png').every((i) => i.state === 'loaded' && i.natural > 0), cl('../assets/skin/capy/head.png'))
    check('chapter: ../../shared/logo.png', cl('../../shared/logo.png').length === 1 && cl('../../shared/logo.png')[0].state === 'loaded' && cl('../../shared/logo.png')[0].natural > 0)

    // ---- the same relative name resolves against the OTHER directory per document -------------------
    // (`assets/...` exists next to README.md but not next to chapter.md.)
    const sameName = await invoke('resolve_image', { documentId: (await invoke('get_settings')) && 'x-none', reference: 'assets/skin/capy/head.png' })
    check('resolve for an unregistered document id is refused', sameName.ok === false && sameName.error === 'document-not-open', sameName)

    // ---- security: renderer cannot read or write arbitrary paths -----------------------------------
    const secretPath = report.secretPath = window.__E2E_SECRET__ || ''
    const r1 = await window.api.readPath('/etc/hostname')
    check('readPath of an un-granted file is forbidden', r1.ok === false, r1)
    const md = await window.api.readPath(document.title && '/tmp/not-opened.md')
    check('readPath of an un-granted .md is forbidden', md.ok === false, md)
    const w1 = await window.api.save('/tmp/maddy-e2e-should-not-exist.md', 'x')
    check('save to an un-granted path is forbidden', w1.ok === false && w1.error === 'forbidden', w1)
    const l1 = await window.api.openLocalPath('file:///etc/passwd')
    check('openLocalPath outside any document directory is forbidden', l1.ok === false, l1)
    const l2 = await window.api.openLocalPath('https://example.com')
    check('openLocalPath with a non-file URL is refused', l2.ok === false, l2)
    const regs = await invoke('sync_documents', { documents: [{ id: 'evil', path: '/etc/hostname.md' }] }).then(() => invoke('resolve_image', { documentId: 'evil', reference: '../secret.png' }))
    check('registering a path nobody granted does not give image access', regs.ok === false, regs)
    // The secret image exists next to the fixture, is never referenced and never authorized: the asset protocol must refuse it.
    const secretUrl = window.__TAURI_INTERNALS__.convertFileSrc(window.__E2E_SECRET__)
    const secretLoads = await new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(true); i.onerror = () => resolve(false); i.src = secretUrl; setTimeout(() => resolve(false), 5000) })
    check('asset protocol refuses an image that no document referenced', secretLoads === false, secretUrl)
    // ---- same document id, two directories: what "Save As" does -------------------------------------------
    {
      const fixtureDir = window.__E2E_SECRET__.replace(/[\\/]secret\.png$/, '')
      const sep = window.__E2E_SECRET__.includes('\\') ? '\\' : '/'
      const readmePath = [fixtureDir, 'project', 'README.md'].join(sep)
      const chapterPath = [fixtureDir, 'project', 'chapters', 'chapter.md'].join(sep)
      const before = await invoke('sync_documents', { documents: [{ id: 'sa', path: readmePath }] }).then(() => invoke('resolve_image', { documentId: 'sa', reference: 'assets/skin/capy/head.png' }))
      check('Save As: before, `assets/...` resolves next to README.md', before.ok === true, before)
      const after = await invoke('sync_documents', { documents: [{ id: 'sa', path: chapterPath }] }).then(() => invoke('resolve_image', { documentId: 'sa', reference: 'assets/skin/capy/head.png' }))
      check('Save As: after moving to chapters/, the same reference no longer resolves (new directory is used)', after.ok === false && after.error === 'not-found', after)
      const rel = await invoke('resolve_image', { documentId: 'sa', reference: '../assets/skin/capy/head.png' })
      check('Save As: and the new relative reference does', rel.ok === true, rel)
      await invoke('sync_documents', { documents: [] })
    }
    // Restore real registrations for the remaining checks.
    byTitle('README').click(); await sleep(500)

    // ---- export: the same pipeline in the real WebView ------------------------------------------------
    const e2e = await waitFor(() => window.__maddyE2E, 5000)
    if (e2e) {
      const html = e2e.buildStandaloneHtml('<h1>Export</h1><p>hello <b>world</b> ∑</p><table><tr><td><img src="' + 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' + '" width="40"></td></tr></table>', 'light', 'Export test', { fontFamily: 'Inter', fontSize: 16, lineHeight: 1.7 })
      const progress = []
      const pdf = await e2e.renderExport({ format: 'pdf', pageSize: 'A4', pageOrientation: 'portrait', html, baseName: 'x' }, (p) => progress.push(p.phase), () => false)
      const head = new TextDecoder().decode(pdf.data.slice(0, 8))
      const tail = new TextDecoder().decode(pdf.data.slice(-6))
      check('export PDF: valid header/trailer, non-trivial size', head.startsWith('%PDF-1.4') && tail.includes('%%EOF') && pdf.data.length > 2000, { head, len: pdf.data.length })
      report.pdfBase64 = btoa(String.fromCharCode(...pdf.data.slice(0, 400000)))
      const png = await e2e.renderExport({ format: 'png', pageSize: 'A4', pageOrientation: 'portrait', html, baseName: 'x' }, () => {}, () => false)
      check('export PNG: PNG signature and size', png.data[0] === 0x89 && png.data[1] === 0x50 && png.data.length > 2000, png.data.length)
      report.pngBase64 = btoa(String.fromCharCode(...png.data.slice(0, 400000)))
      check('export reports phases', progress.includes('render') && progress.includes('capture'), progress)
      let canceled = false
      try { await e2e.renderExport({ format: 'png', pageSize: 'A4', pageOrientation: 'portrait', html, baseName: 'x' }, () => {}, () => true) } catch (e) { canceled = /cancel/i.test(e.message) }
      check('export can be canceled', canceled)
    } else {
      check('e2e export hook present (build with VITE_E2E=1)', false)
    }
    {
      // Opening documents always lands in the read-only preview, never in an editor.
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const activeView = () => document.querySelector('[role="tab"][aria-selected="true"]')
      const previewLabel = document.querySelectorAll('[role="tab"]')[0]?.getAttribute('aria-label')
      const modeOf = () => (activeView()?.getAttribute('aria-label') === previewLabel ? 'preview' : 'editor')
      check('open: a document opened from the command line shows the preview', modeOf() === 'preview' && !!activeView(), { mode: modeOf(), previewLabel })
      const guide = document.querySelector('.statusbar__link')
      if (guide) {
        guide.click()
        await sleep(1500)
        check('open: the Markdown guide opens in preview, not in the editor', modeOf() === 'preview', modeOf())
        check('open: the guide does not leave the editor tab selected', activeView()?.getAttribute('aria-label') === previewLabel, activeView()?.getAttribute('aria-label'))
      } else {
        check('open: guide button present', false)
      }
    }
    {
      // Presentation mode opens on F5 and closes on Escape; the Visual editor button switches the editor flavour.
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5', bubbles: true }))
      await sleep(600)
      check('presentation: F5 opens the slide show', !!document.querySelector('.presentation__slide'))
      check('presentation: slides change with a transition', !!document.querySelector('.presentation__slide--fade'))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await sleep(300)
      check('presentation: Escape closes it', !document.querySelector('.presentation'))
      const visual = document.querySelectorAll('[role="tab"]')[1]
      visual.click()
      await sleep(2500)
      check('visual: the Visual editor draws the document as blocks', !!document.querySelector('.visual-editor') && document.querySelectorAll('.vblock').length > 2, document.querySelectorAll('.vblock').length)
      check('visual: the code editor is hidden meanwhile', !!document.querySelector('.editor-pane[hidden]'))
      const para = document.querySelector('.vblock--paragraph .vblock__view') || document.querySelector('.vblock--heading .vblock__view')
      para?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
      await sleep(1500)
      // Split view with the Visual editor: scrolling the blocks scrolls the preview beside them.
      if (!document.querySelector('.split__pane--preview')) window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', ctrlKey: true, bubbles: true }))
      await sleep(1500)
      const visualPane = document.querySelector('.visual-editor')
      const previewPane = document.querySelector('.split__pane--preview .pane') || document.querySelector('.split__pane--preview')
      if (visualPane && previewPane) {
        visualPane.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, bubbles: true }))
        visualPane.scrollTop = (visualPane.scrollHeight - visualPane.clientHeight) * 0.5
        await sleep(1200)
        check('visual: scrolling the blocks scrolls the split preview', previewPane.scrollTop > 50, [visualPane.scrollTop, previewPane.scrollTop])
      } else check('visual: split preview is available beside the blocks', false, [!!visualPane, !!previewPane])
      if (document.querySelector('.split__pane--preview')) window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', ctrlKey: true, bubbles: true }))
      await sleep(600)
      // The open document here is the read-only guide, so editing must stay closed.
      check('visual: a read-only document is never opened for editing', document.querySelectorAll('.vblock--editing').length === 0 && !document.querySelector('.vedit'))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      document.querySelector('.vedit')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await sleep(400)
      const manual = await window.api.readSample('user-manual.it.md')
      check('manual: the packaged user manual opens', manual.ok === true && /Manuale utente/.test(manual.content || ''), manual.error)
      // A fresh untitled document is editable: add a block with the empty-document menu, edit it, remove it.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }))
      await sleep(1500)
      document.querySelector('.vempty__menu button')?.click()
      await sleep(1200)
      check('visual: adding a block opens it for editing', document.querySelectorAll('.vblock--editing').length === 1 && !!document.querySelector('.vedit'))
      const prose = document.querySelector('.vedit .ProseMirror')
      check('visual: the new block is edited as rich text', !!prose)
      document.querySelector('.vedit')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
      await sleep(600)
      check('visual: the block is saved into the document', document.querySelectorAll('.vblock').length === 1 && /Text/.test(document.querySelector('.vblock__view')?.textContent || ''), document.querySelector('.visual-editor')?.textContent)
      document.querySelector('.vblock__gutter button[aria-label][title]:nth-of-type(2)')?.click()
      await sleep(600)
      check('visual: the minus button removes the block', document.querySelectorAll('.vblock').length === 0)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, bubbles: true }))
      await sleep(800)
      document.querySelectorAll('[role="tab"]')[0].click()
      await sleep(400)
    }
    {
      // Images and links: pasted pictures become files beside the document; links open Markdown in tabs.
      const sep = window.__E2E_SECRET__.includes('\\') ? '\\' : '/'
      const root = window.__E2E_SECRET__.replace(/[\\/]secret\.png$/, '')
      const doc = [root, 'project', 'chapters', 'chapter.md'].join(sep)
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
      await window.api.readPath(doc)
      const p1 = await window.api.savePastedImage(doc, 'assets-pasted', 'png', 'shot', png)
      check('paste: the image is stored beside the document', p1.ok === true && p1.reference === 'assets-pasted/shot.png', p1)
      const p2 = await window.api.savePastedImage(doc, 'assets-pasted', 'png', 'shot', png)
      check('paste: a second image never overwrites the first', p2.ok === true && p2.reference === 'assets-pasted/shot-1.png', p2)
      const p3 = await window.api.savePastedImage(doc, '../escape', 'png', 'x', png)
      check('paste: a folder outside the document directory is refused', p3.ok === false, p3)
      const listed = await window.api.listAttachments(doc, 'assets-pasted')
      check('attachments: the images folder is listed', listed.ok === true && (listed.files || []).map((f) => f.name).sort().join() === 'shot-1.png,shot.png', listed)
      const removed = await window.api.deleteAttachments(doc, 'assets-pasted', ['shot-1.png', '../chapter.md', 'nope.png'])
      const after = await window.api.listAttachments(doc, 'assets-pasted')
      check('attachments: only the chosen image is deleted', removed.ok === true && removed.removed === 1 && (after.files || []).map((f) => f.name).join() === 'shot.png', [removed, after])
      check('attachments: a folder outside the document directory is refused', (await window.api.listAttachments(doc, '../x')).ok === false)
      const p4 = await window.api.savePastedImage(doc, 'assets-pasted', 'exe', 'x', png)
      check('paste: non-image extensions are refused', p4.ok === false, p4)
      const p5 = await window.api.savePastedImage([root, 'never-opened.md'].join(sep), 'assets', 'png', 'x', png)
      check('paste: a document nobody opened is forbidden', p5.ok === false && p5.error === 'forbidden', p5)
      const toUrl = (path) => 'file://' + path.split(sep).map(encodeURIComponent).join('/')
      const l1 = await window.api.authorizeLinkedDocument(toUrl([root, 'project', 'README.md'].join(sep)))
      check('links: a Markdown file next to the open document can open in a tab', l1.ok === true && /README\.md$/.test(l1.path || ''), l1)
      const l2 = await window.api.authorizeLinkedDocument(toUrl([root, 'project', 'chapters', 'assets-pasted', 'shot.png'].join(sep)))
      check('links: a non-Markdown file is not opened as a document', l2.ok === false, l2)
      const l3 = await window.api.authorizeLinkedDocument(toUrl(sep === '/' ? '/etc/hostname' : 'C:\\Windows\\win.ini'))
      check('links: a file outside the document directories is refused', l3.ok === false, l3)
    }
    {
      // External changes: another program edits the file Maddy has open. (Runs last; the fixture is restored.)
      const sep = window.__E2E_SECRET__.includes('\\') ? '\\' : '/'
      const target = [window.__E2E_SECRET__.replace(/[\\/]secret\.png$/, ''), 'project', 'chapters', 'chapter.md'].join(sep)
      const original = (await window.api.readPath(target)).content
      check('external: no change reported for an untouched file', (await window.api.checkExternalChanges([target])).length === 0)
      await invoke('e2e_write', { path: target, content: original + '\nedited by another program\n' })
      const changes = await window.api.checkExternalChanges([target])
      check('external: a modified file is reported', changes.length === 1 && changes[0].status === 'modified', changes)
      const refused = await window.api.save(target, 'my version')
      check('external: saving over a changed file is refused with a conflict', refused.ok === false && refused.conflict === true, refused)
      const stillExternal = (await invoke('read_path', { path: target })).content
      check('external: the refused save left the file untouched', stillExternal.includes('edited by another program'))
      await window.api.acknowledgeExternalChange(target)
      check('external: keeping my version clears the report', (await window.api.checkExternalChanges([target])).length === 0)
      const okSave = await window.api.save(target, 'my version')
      check('external: after acknowledging, saving works', okSave.ok === true, okSave)
      await invoke('e2e_write', { path: target, content: 'edited again' })
      const forced = await window.api.save(target, 'forced', true)
      check('external: an explicit overwrite is allowed', forced.ok === true, forced)
      await invoke('e2e_remove', { path: target })
      const gone = await window.api.checkExternalChanges([target])
      check('external: a deleted file is reported', gone.length === 1 && gone[0].status === 'deleted', gone)
      const savedGone = await window.api.save(target, original)
      check('external: saving a vanished file asks first', savedGone.ok === false && savedGone.conflict === true, savedGone)
      const restored = await window.api.save(target, original, true)
      check('external: fixture restored', restored.ok === true, restored)
    }
  } catch (error) {
    report.errors.push(String(error && (error.name + ": " + error.message) || error))
  }
  report.dom = document.body.innerText.slice(0, 1500)
  report.title = document.title
  report.pwned = window.__pwned
  await invoke('e2e_report', { report })
})()
