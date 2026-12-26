// Runs INSIDE the real WebView (WebKitGTK on Linux) of the built Maddy app, started by run.sh with
// the fixture documents on its command line. Reports a JSON document through the e2e_report command.
;(async () => {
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
    await waitFor(() => document.querySelector('.markdown-body h1'))
    const readmeImgs = await waitFor(settled, 20000)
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
    check('README: missing image -> handled placeholder', readme.some((i) => i.alt === 'Mancante' && i.state === 'error'))
    check('README: absolute path refused -> placeholder', readme.some((i) => i.alt === 'Assoluto non consentito' && i.state === 'error'))
    check('README: ../ traversal to a non-image refused', readme.some((i) => i.alt === 'traversal' && i.state === 'error'))
    const remote = readme.find((i) => i.alt === 'Remota')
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
  } catch (error) {
    report.errors.push(String(error && (error.name + ": " + error.message) || error))
  }
  report.dom = document.body.innerText.slice(0, 1500)
  report.title = document.title
  report.pwned = window.__pwned
  await invoke('e2e_report', { report })
})()
