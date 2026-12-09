// Live updates, races, page switches, undo-shaped events, loops, two plugin instances.
const { makeWorld, button, report, summary, scene, names, snapshot, health, countLooks } = require('./lib')
const SESS = 'touch-target-sessions-v1'
async function fresh(o, po) { const W = makeWorld(o); const S = scene(W); const A = W.addPlugin('A', po); await A.send('init'); return { W, S, A } }
// How often the plugin has looked at one always-present tappable layer since the call: 1 per light pass, 2 per full look.
const countScans = (W, node) => countLooks(W, node)
/** What a brand new Show on the same frames would draw. */
async function freshDrawing(W, A, roots) {
  if (A.state().overlayOn) await A.send('overlay')
  await A.select(roots); await A.send('overlay')
  return snapshot(W)
}

;(async () => {
  // ---- stored session list containing an empty string: start-up clears "leftovers"
  {
    const W = makeWorld(); const S = scene(W)
    const other = new W.N('FRAME', 'Another screen', { w: 390, h: 844, x: 3000 }); W.page.appendChild(other)
    const before = W.page.children.length
    const A = W.addPlugin('A', { storage: { [SESS]: ['', 'old-run'] } })
    await A.send('init')
    report('stored session list with an empty entry: the design survives start-up', W.page.children.length === before, `page had ${before} top-level layers, has ${W.page.children.length} after the plugin opened (no message shown: ${JSON.stringify(A.message())})`)
  }
  // ---- page switch while a scan is running
  for (const what of ['Show', 'a live pass']) {
    const { W, S, A } = await fresh({ asyncDelay: 20 })
    await A.select([S.screen])
    if (what === 'Show') { A.raw({ type: 'tt:overlay' }); await W.run(10) } else {
      await A.send('overlay', undefined, 400)
      W.user(() => { S.edit.x = 50 }); await W.run(75) // pass has started and is awaiting Figma
    }
    await A.switchPage(W.page2, 3000)
    report(`page switch during ${what}: no overlay left on either page, panel says Show`, W.overlays(W.page).length === 0 && W.overlays(W.page2).length === 0 && !A.state().overlayOn && health(W, A, 'page switch'),
      { page1: W.overlays(W.page).length, page2: W.overlays(W.page2).length, panelOn: A.state().overlayOn })
    await W.run(8000)
    report(`page switch during ${what}: still clean 8 s later`, W.overlays(W.page).length === 0 && W.overlays(W.page2).length === 0, { page1: W.overlays(W.page).length, page2: W.overlays(W.page2).length })
    await A.switchPage(W.page, 500)
    await A.select([S.screen]); await A.send('overlay', undefined, 500)
    report(`page switch during ${what}: Show works again after coming back`, A.state().overlayOn && W.rectsOf().length === 6 && W.overlays().length === 1 && health(W, A, 'back'), [A.state().overlayOn, W.rectsOf().length, W.overlays().length])
  }
  // ---- Hide / close during a running scan
  {
    const { W, S, A } = await fresh({ asyncDelay: 20 })
    await A.select([S.screen])
    A.raw({ type: 'tt:overlay' }); await W.run(10); A.raw({ type: 'tt:overlay' }); await W.run(3000)
    report('Hide pressed while Show is still scanning: ends hidden and clean', !A.state().overlayOn && W.overlays().length === 0 && W.timers() === 0 && health(W, A, 'hide during scan'), [A.state().overlayOn, W.overlays().length, W.timers()])
    A.raw({ type: 'tt:overlay' }); await W.run(10); A.close(); await W.run(3000)
    report('plugin closed while Show is still scanning: nothing left on the canvas', W.overlays().length === 0, `overlays: ${W.overlays().length}`)
  }
  // ---- double presses and rapid toggling
  {
    const { W, S, A } = await fresh({ asyncDelay: 5 })
    await A.select([S.toolbar])
    for (const t of ['apply', 'remove', 'apply']) { A.raw({ type: 'tt:' + t }); A.raw({ type: 'tt:' + t }); await W.run(500) }
    const wrappers = S.toolbar.children.filter((c) => c.getPluginData('tt-wrapper'))
    // The toolbar has no auto layout, and Edit and Delete sit 4 px apart: containers there would overlap,
    // so only Send is wrapped (the other two are skipped with a reason). Exactly one container, never a nested one.
    report('double-pressed Add / Remove / Add: exactly one container per wrappable layer', wrappers.length === 1 && wrappers.every((w) => w.children.length === 1 && !w.children[0].getPluginData('tt-wrapper')) && health(W, A, 'double'), wrappers.length)
    await A.send('remove')
    for (let i = 0; i < 21; i++) A.raw({ type: 'tt:overlay' })
    await W.run(8000)
    report('Show pressed 21 times in a row: ends shown, one overlay, at rest', A.state().overlayOn && W.overlays().length === 1 && W.timers() === 0 && health(W, A, 'rapid'), [A.state().overlayOn, W.overlays().length, W.timers()])
    for (let i = 0; i < 20; i++) { A.raw({ type: 'tt:size', value: i % 2 ? 'ios' : 'android' }); A.raw({ type: 'tt:mark', value: i % 2 ? 'no' : 'yes', component: i % 3 === 0 }) }
    await W.run(8000)
    report('40 picker changes in a row: no errors, at rest', W.timers() === 0 && health(W, A, 'pickers'), W.timers())
  }
  // ---- Show, then every kind of edit; the live result must equal a brand new Show
  {
    const edits = {
      'move a button': (W, S) => { S.edit.x = 40 },
      'resize a button': (W, S) => { S.send.resize(20, 20) },
      'delete a button': (W, S) => { S.del.remove() },
      'hide a button': (W, S) => { S.del.visible = false },
      'hide the toolbar': (W, S) => { S.toolbar.visible = false },
      'rename a state layer away': (W, S) => { S.edit.children[0].name = 'Background' },
      'rename a layer into a state layer': (W, S) => { S.icon.children[0].name = 'state_layer' },
      'move a button to another frame in the screen': (W, S) => { S.screen.appendChild(S.edit); S.edit.x = 200; S.edit.y = 700 },
      'move a button out of the screen': (W, S) => { W.page.appendChild(S.edit); S.edit.x = 0; S.edit.y = 0 },
      'bring a new button in from outside': (W, S) => { const b = button(W, 'Newcomer', { w: 24, h: 24, x: 300, y: 700 }); W.page.appendChild(b); S.screen.appendChild(b) },
      'duplicate the toolbar inside the screen': (W, S) => { const c = W.clone(S.toolbar); c.name = 'Toolbar copy'; S.screen.appendChild(c); c.y = 160 },
      'duplicate the whole screen': (W, S) => { const c = W.clone(S.screen); W.page.appendChild(c); c.x = 2000 },
      'shrink the screen below screen size': (W, S) => { S.screen.resize(300, 300) },
      'grow a tap frame to screen size': (W, S) => { const t = new W.N('FRAME', 'Tap', { w: 100, h: 100, x: 0, y: 0, reactions: [{ trigger: { type: 'ON_CLICK' } }] }); S.screen.appendChild(t); t.resize(330, 500) },
      'add a prototype tap': (W, S) => { S.icon.reactions = [{ trigger: { type: 'ON_CLICK' } }] },
      'wrap the toolbar in a section': (W, S) => { const sec = new W.N('SECTION', 'Sec', { w: 3000, h: 2000 }); W.page.appendChild(sec); sec.appendChild(S.screen) },
      'group two buttons': (W, S) => { const g = new W.N('GROUP', 'G'); S.toolbar.appendChild(g); g.appendChild(S.edit); g.appendChild(S.del) },
      'move the screen far away': (W, S) => { S.screen.x = -250000.37; S.screen.y = 777777.77 },
      'rotate a button': (W, S) => { S.send.rotation = 45 },
      'lock everything': (W, S) => { S.screen.locked = true; S.edit.locked = true },
      'delete then re-add in one go': (W, S) => { S.del.remove(); const b = button(W, 'Delete', { w: 20, h: 20, x: 124, y: 14 }); S.toolbar.appendChild(b) },
    }
    for (const [label, edit] of Object.entries(edits)) {
      for (const delay of [0, 15]) {
        const { W, S, A } = await fresh({ asyncDelay: delay })
        await A.select([S.screen]); await A.send('overlay', undefined, 500)
        const scans = countScans(W, S.nav)
        try { W.user(() => edit(W, S)) } catch (e) { report(`live: ${label}: mock refused the edit`, false, e.message); continue }
        await W.run(12000)
        const n = scans()
        const live = snapshot(W)
        const rest = W.timers()
        const expected = await freshDrawing(W, A, [S.screen])
        const same = JSON.stringify(live) === JSON.stringify(expected)
        report(`live: ${label}${delay ? ' (slow Figma)' : ''}: matches a new Show, ${n} looks, comes to rest`, same && rest === 0 && n <= 14 && health(W, A, label), same ? { scans: n, timers: rest } : { live, expected })
      }
    }
  }
  // ---- delete / cut the pinned frame, move it to another page, undo the delete
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay')
    const idx = W.page.children.indexOf(S.screen)
    W.user(() => S.screen.remove()); await W.run(3000)
    report('pinned frame deleted: targets hidden, panel says so', !A.state().overlayOn && W.overlays().length === 0 && /gone/.test(A.message()) && health(W, A, 'pinned gone'), A.message())
    W.user(() => W.resurrect(S.screen, W.page, idx)); await W.run(6000)
    report('undo of that delete: no overlay comes back by itself, no errors', W.overlays().length === 0 && !A.state().overlayOn && health(W, A, 'undo delete'), W.overlays().length)
    await A.select([S.screen]); await A.send('overlay')
    W.user(() => W.page2.appendChild(S.screen)); await W.run(3000)
    report('pinned frame moved to another page: targets hidden', !A.state().overlayOn && W.overlays().length === 0 && W.overlays(W.page2).length === 0 && health(W, A, 'moved page'), [A.state().overlayOn, W.overlays().length])
  }
  // ---- undo-shaped events
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    const full = snapshot(W)
    const ov = W.overlays()[0], idx = W.page.children.indexOf(ov)
    // undo long after drawing: the whole overlay vanishes
    W.user(() => ov.remove()); await W.run(4000)
    report('undo deletes the whole overlay: redrawn', JSON.stringify(snapshot(W)) === JSON.stringify(full) && W.overlays().length === 1 && health(W, A, 'undo overlay'), snapshot(W).length)
    // redo brings the old one back beside the new one
    W.user(() => W.resurrect(ov, W.page, idx)); await W.run(4000)
    report('redo brings the old overlay back: only one remains', W.overlays().length === 1 && JSON.stringify(snapshot(W)) === JSON.stringify(full) && health(W, A, 'redo overlay'), W.overlays().length)
    // one target deleted, one moved, one resized, one renamed, all within the echo window of a redraw
    W.user(() => { S.edit.x = 90 }); await W.run(70)
    const rs = W.rectsOf()
    W.user(() => { rs[0].remove(); rs[1].x = rs[1].x + 500; rs[2].resize(5, 5) })
    await W.run(8000)
    const expect = await (async () => { const live = snapshot(W); const f = await freshDrawing(W, A, [S.screen]); return [live, f] })()
    report('targets damaged right after a redraw (inside the echo window): repaired by the settle look', JSON.stringify(expect[0]) === JSON.stringify(expect[1]) && health(W, A, 'damage'), { live: expect[0], fresh: expect[1] })
    // Hide, then undo brings the hidden overlay back
    const ov2 = W.overlays()[0], idx2 = W.page.children.indexOf(ov2)
    await A.send('overlay'); await W.run(2000)
    W.user(() => W.resurrect(ov2, W.page, idx2)); await W.run(4000)
    report('undo after Hide brings targets back: cleared again', W.overlays().length === 0 && !A.state().overlayOn && health(W, A, 'undo hide'), W.overlays().length)
  }
  // ---- a target is deleted (undo) while a light pass is already under way
  {
    const { W, S, A } = await fresh({ asyncDelay: 20 })
    await A.select([S.screen]); await A.send('overlay', undefined, 3000)
    W.user(() => { S.edit.x = 60 }); await W.run(65) // light pass now awaiting Figma
    const r = W.rectsOf().find((x) => x.name.indexOf('Edit ·') === 0)
    W.user(() => r.remove())
    await W.run(8000)
    report('undo removes a target while a light pass is running: no error shown', health(W, A, 'race') , A.errors())
    report('  ...and the target is back afterwards', W.rectsOf().some((x) => x.name.indexOf('Edit ·') === 0), names(W))
  }
  // ---- designer drags the (locked) overlay into a frame via the layers panel, or duplicates it
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    const good = snapshot(W)
    const ov = W.overlays()[0]
    W.user(() => S.screen.appendChild(ov)); await W.run(6000)
    const o2 = W.overlays()[0] || S.screen.children.find((c) => c.getPluginData('tt-overlay'))
    const snapNow = o2 ? o2.children.map((r) => { const b = r.absoluteBoundingBox; return `${r.name}@${b.x},${b.y},${b.width},${b.height}` }).sort() : []
    report('overlay dragged into the screen frame: targets still sit on their layers', JSON.stringify(snapNow) === JSON.stringify(good) && health(W, A, 'overlay moved'), { first: snapNow[0], shouldBe: good[0], where: o2 && o2.parent.name })
    await A.send('overlay')
    report('  ...and Hide removes it', !S.screen.children.some((c) => c.getPluginData('tt-overlay')) && W.overlays().length === 0)
    await A.select([S.screen]); await A.send('overlay'); await W.run(2000)
    const dup = W.clone(W.overlays()[0])
    W.user(() => S.screen.appendChild(dup)); await W.run(6000)
    await A.send('overlay'); await W.run(2000)
    report('a copy of the overlay pasted inside a frame: gone after Hide', !S.screen.children.some((c) => c.getPluginData('tt-overlay')), 'the copy stays in the design after Hide (and after closing the plugin)')
  }
  // ---- nothing changes: the plugin must go quiet (no passes that never stop)
  for (const o of [{}, { float32: true }]) {
    const W = makeWorld(o); const S = scene(W, { x: 300000.3, y: -412345.61 })
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay')
    W.user(() => { S.edit.x = 61.3 }); await W.run(10000)
    const scans = countScans(W, S.nav)
    const ev = W.stats.events
    await W.run(120000)
    report(`two idle minutes after an edit${o.float32 ? ' (positions stored as 32-bit floats, far from the origin)' : ''}: no more scans, no more writes`, scans() === 0 && W.stats.events === ev && W.timers() === 0, { scans: scans(), newEvents: W.stats.events - ev, timers: W.timers() })
  }
  // ---- two plugin instances on one page (two people)
  {
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A'); const B = W.addPlugin('B')
    await A.send('init'); await B.send('init')
    await A.select([S.screen]); await B.select([S.toolbar])
    await A.send('overlay'); await B.send('overlay'); await W.run(5000)
    report('two people show targets: two overlays, both panels on', W.overlays().length === 2 && A.state().overlayOn && B.state().overlayOn && health(W, A, 'A') && health(W, B, 'B'), W.overlays().length)
    const sa = countScans(W, S.nav), sb = countScans(W, S.send)
    const ev = W.stats.events
    await W.run(60000)
    report('  ...and idle for a minute: neither keeps scanning or drawing', sa() === 0 && sb() === 0 && W.stats.events === ev, { a: sa(), b: sb(), events: W.stats.events - ev })
    W.user(() => { S.edit.x = 70 }, 'A'); await W.run(8000)
    const a1 = sa(), b1 = sb()
    W.user(() => { const f = new W.N('FRAME', 'New on top', { w: 50, h: 50, x: 0, y: 4000 }); W.page.appendChild(f) }, 'B'); await W.run(20000)
    const ev2 = W.stats.events
    await W.run(60000)
    report('  ...edits by both, then idle: both settle (no lifting war)', W.stats.events === ev2 && W.timers() === 0 && W.overlays().length === 2, { scansA: sa() - a1, scansB: sb() - b1, events: W.stats.events - ev2 })
    const aEdit = W.overlays().map((o) => o.children.find((r) => r.name.indexOf('Edit ·') === 0)).filter(Boolean).map((r) => r.absoluteBoundingBox.x)
    report('  ...both overlays follow the edit', aEdit.length === 2 && Math.abs(aEdit[0] - aEdit[1]) < 0.01, aEdit)
    await A.send('overlay'); await W.run(3000)
    report("  ...A hides: only B's overlay stays, B unaffected", W.overlays().length === 1 && B.state().overlayOn && health(W, B, 'B after A hides'))
    await B.send('overlay')
    report('  ...B hides: page clean', W.overlays().length === 0)
  }
  // ---- the same person with the file open in two windows (shared stored session list)
  {
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    const B = W.addPlugin('B', { storage: { [SESS]: A.storage[SESS].slice() } })
    await B.send('init'); await W.run(6000)
    report('same person, second window opens the plugin: first window keeps its targets', W.overlays().length === 1 && A.state().overlayOn && W.rectsOf().length === 6 && health(W, A, 'two windows A') && health(W, B, 'two windows B'), { overlays: W.overlays().length, rects: W.rectsOf().length })
    const sa = countScans(W, S.nav)
    for (let i = 0; i < 5; i++) { await B.switchPage(W.page2, 300); await B.switchPage(W.page, 300) }
    await W.run(10000)
    report('  ...second window flips pages 5 times: first window still fine, bounded work', W.overlays().length === 1 && W.rectsOf().length === 6 && sa() <= 24 && health(W, A, 'flip'), { overlays: W.overlays().length, scans: sa() })
  }
  // ---- rapid selection changes while shown
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay')
    const before = snapshot(W)
    const nodes = [S.edit, S.del, S.send, S.icon, S.card, S.toolbar, S.screen]
    for (let i = 0; i < 200; i++) await A.select([nodes[i % nodes.length]], 3)
    await W.run(3000)
    report('200 quick selection changes: targets untouched, panel follows the last one, at rest', JSON.stringify(snapshot(W)) === JSON.stringify(before) && A.selected().count === 1 && W.timers() === 0 && health(W, A, 'selection'), W.timers())
  }
  summary()
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(2) })
