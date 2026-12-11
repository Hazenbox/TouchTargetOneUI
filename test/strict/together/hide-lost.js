// A presses Hide (nothing selected) while B's pass is under way: B's syncOverlay finds its overlay gone and draws a
// new one; A sees an overlay it did not make and reloads it. A's Hide is undone for everyone.
const L = '../lib'
const { makeWorld, button, scene, report, summary } = require(L)
;(async () => {
  for (const how of ['B live pass', 'B adopt']) for (let k = 0; k <= 24; k += 2) {
    const W = makeWorld({ asyncDelay: 20 })
    const S = scene(W)
    const s2 = new W.N('FRAME', 'Second', { w: 390, h: 844, x: 3000, y: 0 }); W.page.appendChild(s2); W.attach(s2, button(W, 'Far', { w: 30, h: 30, x: 10, y: 10 }))
    const A = W.addPlugin('A'); await A.send('init', undefined, 1000)
    const B = W.addPlugin('B'); await B.send('init', undefined, 1000)
    await A.select([S.screen]); await A.send('overlay', undefined, 4000)
    if (how === 'B live pass') B.raw({ type: 'tt:live', mode: 'full', careful: true, settle: true })
    else { W.user(() => { W.page.selection = [s2] }, 'A'); A.raw({ type: 'tt:overlay', expect: 'show' }) }
    await W.step(k)
    W.user(() => { W.page.selection = [] }, 'A'); A.raw({ type: 'tt:overlay', expect: 'hide' })
    await W.run(15000)
    report(`${how}, k=${k}: A's Hide sticks (overlays=${W.overlays().length}, A on=${A.state().overlayOn}, B on=${B.state().overlayOn})`, W.overlays().length === 0 && !A.state().overlayOn && !B.state().overlayOn)
  }
  summary()
})()
