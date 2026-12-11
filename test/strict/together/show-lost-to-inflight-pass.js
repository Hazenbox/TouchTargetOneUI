// Two people on one page. B's live pass is under way (its scan awaits Figma) when A presses Show on a second
// screen. B's pass ends with saveState(), which writes B's older "pinned" over A's: A then reloads that, and A's Show is gone.
const L = '../lib'
const { makeWorld, button, scene, report, summary } = require(L)
;(async () => {
  let bad = 0
  for (let k = 0; k <= 30; k++) {
    const W = makeWorld({ asyncDelay: 20 })
    const S = scene(W)
    const s2 = new W.N('FRAME', 'Second', { w: 390, h: 844, x: 3000, y: 0 }); W.page.appendChild(s2); W.attach(s2, button(W, 'Far', { w: 30, h: 30, x: 10, y: 10 }))
    const A = W.addPlugin('A'); await A.send('init', undefined, 1000)
    const B = W.addPlugin('B'); await B.send('init', undefined, 1000)
    await A.select([S.screen]); await A.send('overlay', undefined, 4000)
    // B's settle pass (what fireLive enqueues after a pause): a careful full look
    B.raw({ type: 'tt:live', mode: 'full', careful: true, settle: true })
    await W.step(k)
    W.user(() => { W.page.selection = [s2] }, 'A')
    A.raw({ type: 'tt:overlay', expect: 'show' })
    await W.run(10000)
    const st = W.overlays()[0] ? JSON.parse(W.overlays()[0].getSharedPluginData('touchtargets', 'overlay')) : null
    const far = W.rectsOf().some((r) => r.name.indexOf('Far ·') === 0)
    const ok = !!st && st.pinned.indexOf(s2.id) >= 0 && far
    if (!ok) bad++
    report(`k=${k}: A's Show on "Second" survives B's pass in flight (pinned=${st && st.pinned.length}, Far drawn=${far}, A says ${A.state().overlayOn ? 'on' : 'off'})`, ok)
  }
  summary()
})()
