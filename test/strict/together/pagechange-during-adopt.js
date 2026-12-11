// Page change while adoptFromPage awaits getNodeByIdAsync: the destination page's shared overlay gets removed.
const L = '../lib'
const { makeWorld, button, scene, report, summary } = require(L)
;(async () => {
  for (let k = 0; k <= 12; k++) {
    const W = makeWorld({ asyncDelay: 50 })
    const S = scene(W)
    const s2 = new W.N('FRAME', 'Screen2', { w: 390, h: 844, x: 0, y: 0 }); W.attach(W.page2, s2)
    W.attach(s2, button(W, 'P2btn', { w: 30, h: 30, x: 10, y: 10 }))
    // Someone shows targets on page 1 and on page 2, then closes.
    const A = W.addPlugin('A'); await A.send('init', undefined, 2000)
    await A.select([S.screen]); await A.send('overlay', undefined, 3000)
    await A.switchPage(W.page2, 2000); await A.select([s2]); await A.send('overlay', undefined, 3000)
    A.close()
    const before = W.overlays(W.page2).length
    // B opens on page 1, and switches to page 2 while the plugin is still picking up page 1's overlay.
    const B = W.addPlugin('B')
    B.raw({ type: 'tt:init' })
    await W.step(k)
    await B.switchPage(W.page2, 0)
    await W.run(8000)
    const after = W.overlays(W.page2).length
    const on = B.state() && B.state().overlayOn
    report(`k=${k}: page 2's shared overlay survives B switching page mid-adopt (before ${before}, after ${after}, B on=${on}, msg="${B.message()}")`, after === 1 && on)
  }
  summary()
})()
