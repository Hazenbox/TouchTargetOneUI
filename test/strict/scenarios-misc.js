// Remaining attacks: Add on close neighbours in a free frame, stray targets, a busy shared page, stale selections.
const { makeWorld, button, report, summary, scene, names, snapshot, health } = require('./lib')
async function fresh(o) { const W = makeWorld(o); const S = scene(W); const A = W.addPlugin('A'); await A.send('init'); return { W, S, A } }
const rect = (W, name) => W.rectsOf().find((r) => r.name.indexOf(name + ' ·') === 0)
;(async () => {
  // 1. Two 20 px icons 4 px apart in a frame without auto layout: Show, then Add
  {
    const { W, S, A } = await fresh()
    await A.select([S.toolbar]); await A.send('overlay'); await W.run(2000)
    const before = [rect(W, 'Edit').name, rect(W, 'Delete').name]
    await A.send('apply'); await W.run(4000)
    const after = [rect(W, 'Edit').name, rect(W, 'Delete').name]
    const we = S.edit.parent.absoluteBoundingBox, wd = S.del.parent.absoluteBoundingBox
    report('close icons in a frame without auto layout: Add does not make their targets worse', after.every((n) => /full$/.test(n)), { beforeAdd: before, afterAdd: after, containers: `Edit container x ${we.x}..${we.x + we.width}, Delete container x ${wd.x}..${wd.x + wd.width}`, message: A.message() })
  }
  // 2. A single target dragged out of the overlay in the layers panel, then Hide
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay'); await W.run(2000)
    const r = W.rectsOf()[0]
    W.user(() => S.screen.appendChild(r)); await W.run(6000)
    const stillInDesign = !r.removed && r.parent === S.screen
    await A.send('overlay'); await W.run(3000)
    report('a target dragged out of the overlay into the design: cleaned up by Hide', r.removed, `after Hide the rectangle "${r.removed ? '' : r.name}" is still a layer inside "${r.removed ? '' : r.parent.name}" (while shown it was ${stillInDesign ? 'left there, tracked but misplaced' : 'handled'})`)
  }
  // 3. A teammate keeps editing an unrelated frame on the same page for a minute
  {
    const W = makeWorld(); const S = scene(W)
    const far = new W.N('FRAME', 'Someone else\'s frame', { w: 390, h: 844, x: 9000 }); W.page.appendChild(far)
    const thing = new W.N('RECTANGLE', 'Their rectangle', { w: 50, h: 50 }); far.appendChild(thing)
    const A = W.addPlugin('A'); const B = W.addPlugin('B'); await A.send('init'); await B.send('init')
    await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    let roots = 0, boxes = 0
    const real = A.figma.getNodeByIdAsync; A.figma.getNodeByIdAsync = (id) => { roots++; return real(id) }
    const reads = { n: 0 }
    const rawScreen = W.raw(S.screen)
    const ev0 = W.stats.events
    for (let i = 0; i < 600; i++) { W.user(() => { thing.x = (i * 7) % 300 }, 'B'); await W.run(100) }
    await W.run(8000)
    report('teammate drags a layer in an unrelated frame for 60 s: this plugin stays idle', roots <= 4, `${roots} passes over the pinned frame in that minute (each re-reads every target; a full re-scan of the frame at least every 4 s), although nothing in or near the pinned frame changed`)
    report('  ...and it goes quiet afterwards, no errors', W.timers() === 0 && health(W, A, 'busy page'))
  }
  // 4. Selection goes stale: selected layer deleted, then every action
  {
    const { W, S, A } = await fresh()
    await A.select([S.edit])
    W.user(() => S.edit.remove())
    for (const [t, x] of [['overlay'], ['size', { value: 'android' }], ['mark', { value: 'yes', component: false }], ['mark', { value: 'yes', component: true }], ['apply'], ['remove'], ['selected']]) await A.send(t, x)
    report('selected layer deleted, then every action: all say "select ... first", no errors', health(W, A, 'stale selection') && /Select a (frame|layer) first/.test(A.message()), A.message())
  }
  // 5. Show on page 2 content after a switch; selection on the old page is ignored
  {
    const { W, S, A } = await fresh()
    const s2 = new W.N('FRAME', 'P2 screen', { w: 390, h: 844 }); W.page2.appendChild(s2)
    const b = button(W, 'P2 button', { w: 20, h: 20, x: 30, y: 30 }); s2.appendChild(b)
    await A.select([S.screen]); await A.send('overlay')
    await A.switchPage(W.page2, 500)
    await A.send('overlay'); await A.send('apply'); await A.send('size', { value: 'android' })
    report('after a page switch with nothing selected there: actions ask for a selection; page 1 keeps its targets, untouched', /Select a frame first/.test(A.shown()) && !A.state().overlayOn && W.overlays(W.page).length === 1 && S.screen.tt('platform') === '' && health(W, A, 'page2'), [A.message(), S.screen.tt('platform')])
    await A.select([s2]); await A.send('overlay'); await W.run(2000)
    report('  Show on the new page works and follows edits there', W.overlays(W.page2).length === 1 && W.rectsOf(W.page2).length === 1)
    W.user(() => { b.x = 200 }); await W.run(3000)
    const r = W.rectsOf(W.page2)[0].absoluteBoundingBox
    report('  ...live updates are wired to the new page', Math.abs(r.x - 188) < 0.01 && health(W, A, 'page2 live'), r)
    W.user(() => { S.edit.x = 5 }); await W.run(3000)
    await A.switchPage(W.page, 500)
    await W.run(3000)
    const r1 = W.rectsOf(W.page).find((x) => x.name.indexOf('Edit ·') === 0)
    report('  back on page 1: page 2 keeps its targets; page 1\'s are picked up again (panel on) and brought up to date with the edit made meanwhile', W.overlays(W.page2).length === 1 && A.state().overlayOn && !!r1 && Math.abs(r1.absoluteBoundingBox.x + r1.absoluteBoundingBox.width / 2 - (S.edit.absoluteBoundingBox.x + S.edit.width / 2)) < 0.01 && W.timers() === 0 && health(W, A, 'back on 1'), { on: A.state().overlayOn, page2: W.overlays(W.page2).length })
  }
  summary()
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(2) })
