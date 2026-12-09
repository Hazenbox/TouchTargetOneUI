// Edits that land while a scan is under way (a scan pauses every 400 layers and at every Figma call).
const { makeWorld, button, report, summary, scene, names, snapshot, health } = require('./lib')
function bigScreen(W, layers, tappables) {
  const screen = new W.N('FRAME', 'Big screen', { w: 390, h: 844, x: 0, y: 0 })
  W.page.appendChild(screen)
  const btns = []
  const cols = 8
  for (let i = 0; i < tappables; i++) { const b = button(W, 'B' + i, { w: 24, h: 24, x: 10 + (i % cols) * 46, y: 10 + Math.floor(i / cols) * 46 }); W.attach(screen, b); btns.push(b) }
  let holder = new W.N('FRAME', 'Filler', { w: 300, h: 10, x: 0, y: 800 }); W.attach(screen, holder)
  for (let i = 0; i < layers; i++) {
    if (i % 50 === 0) { holder = new W.N('FRAME', 'Filler', { w: 300, h: 10, x: 0, y: 800 }); W.attach(screen, holder) }
    W.attach(holder, new W.N('RECTANGLE', 'r' + i, { w: 4, h: 4 }))
  }
  return { screen, btns }
}
;(async () => {
  // 1. Delete a tappable layer that the running full scan has already walked past
  for (const step of ['during Show', 'during the full look after an earlier delete']) {
    const W = makeWorld(); const { screen, btns } = bigScreen(W, 6000, 40)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen])
    if (step === 'during Show') { A.raw({ type: 'tt:overlay' }); await W.step(4) } else {
      await A.send('overlay', undefined, 3000)
      W.user(() => btns[39].remove()); await W.step(6) // the full look starts
    }
    if (!W.timers()) report('(scenario did not catch the scan mid-walk)', false)
    const postedBefore = A.posted.length
    W.user(() => btns[0].remove()) // already collected by the walk in progress
    await W.run(10000)
    report(`layer deleted ${step}: no error in the panel`, A.errors().length === 0 && W.uncaught.length === 0, A.errors())
    report(`  ...targets end up right (${step})`, A.state().overlayOn && W.rectsOf().length === (step === 'during Show' ? 39 : 38), { on: A.state().overlayOn, targets: W.rectsOf().length, message: A.message() })
  }
  // 2. The pinned frame is deleted while its scan is running
  {
    const W = makeWorld(); const { screen } = bigScreen(W, 6000, 40)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen])
    A.raw({ type: 'tt:overlay' }); await W.step(4)
    W.user(() => screen.remove())
    await W.run(10000)
    report('pinned frame deleted during Show: no error, panel back to Show, nothing drawn', A.errors().length === 0 && !A.state().overlayOn && W.overlays().length === 0, { errors: A.errors(), on: A.state().overlayOn, overlays: W.overlays().length, message: A.message() })
  }
  // 3. Page switch mid-scan: what does the panel say afterwards?
  {
    const W = makeWorld({ asyncDelay: 20 }); const S = scene(W)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([S.screen]); await A.send('overlay', undefined, 400)
    W.user(() => { S.edit.x = 50 }); await W.run(75)
    let sawOnPage2 = false
    await A.switchPage(W.page2, 0)
    for (let i = 0; i < 60; i++) { await W.run(5); if (W.overlays(W.page2).length) sawOnPage2 = true }
    await W.run(3000)
    report('page switch during a live pass: nothing is ever drawn on the new page', !sawOnPage2, 'an overlay was drawn on the page just switched to, then cleared again by the next change report')
    report('  ...and the panel message is not misleading', A.message() === '', `panel shows: ${JSON.stringify(A.message())}`)
  }
  {
    const W = makeWorld(); const { screen } = bigScreen(W, 6000, 40)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen])
    A.raw({ type: 'tt:overlay' }); await W.step(4)
    let sawOnPage2 = false
    A.currentPage = W.page2
    W.setActor('plugin:A'); A.handlers.currentpagechange.forEach((f) => f()); W.setActor('setup')
    for (let i = 0; i < 200 && W.timers(); i++) { await W.step(1); if (W.overlays(W.page2).length) sawOnPage2 = true }
    await W.run(5000)
    report('page switch while Show is walking a big frame: nothing is ever drawn on the new page', !sawOnPage2, 'targets for the old page were drawn on the page just switched to (cleared again when Figma reported the drawing back)')
    report('  ...clean afterwards, panel says Show', W.overlays(W.page2).length === 0 && W.overlays(W.page).length === 0 && !A.state().overlayOn && A.errors().length === 0, { p2: W.overlays(W.page2).length, on: A.state().overlayOn, errors: A.errors(), message: A.message() })
  }
  // 4. Component choices in use (every instance needs a Figma call): a layer is hidden / deleted mid-walk
  {
    const W = makeWorld({ asyncDelay: 2 }); const S = scene(W)
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.icon]); await A.send('mark', { value: 'yes', component: true }, 300)
    await A.select([S.screen]); A.raw({ type: 'tt:overlay' }); await W.run(5)
    W.user(() => S.card.remove())
    await W.run(10000)
    report('instance deleted while its component is being looked up: no error, rest of the screen still shown', A.errors().length === 0 && names(W).includes('Detached button'), { errors: A.errors(), shown: names(W) })
  }
  // 5. Add / Remove pressed while a scan is running, and edits during Add
  {
    const W = makeWorld({ asyncDelay: 10 }); const S = scene(W)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([S.screen])
    A.raw({ type: 'tt:overlay' }); A.raw({ type: 'tt:apply' }); A.raw({ type: 'tt:overlay' }); A.raw({ type: 'tt:remove' }); A.raw({ type: 'tt:overlay' })
    W.user(() => S.send.remove())
    await W.run(10000)
    const wr = []; const walk = (n) => { if (n.getPluginData('tt-wrapper')) wr.push(n); (n.children || []).forEach(walk) }; walk(S.screen)
    report('Show, Add, Hide, Remove, Show queued together with a delete: no error, no container left, targets on', A.errors().length === 0 && wr.length === 0 && A.state().overlayOn && W.overlays().length === 1, { errors: A.errors(), wrappers: wr.length, on: A.state().overlayOn })
  }
  summary()
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(2) })
