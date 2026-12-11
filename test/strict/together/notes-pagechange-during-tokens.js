// Page change while adoptFromPage awaits loadNoteTokens: does the destination page's shared overlay survive?
const { lib, ONEUI, world } = require('./notes-common')
;(async () => {
  for (const k of [0, 2, 5, 10, 20, 30, 40]) {
    const W = lib.makeWorld({ library: ONEUI, asyncDelay: 50 })
    const { screen, row } = world(W)
    const s2 = new W.N('FRAME', 'Screen2', { w: 390, h: 844, x: 0, y: 0 }); W.attach(W.page2, s2)
    W.attach(s2, lib.button(W, 'P2btn', { w: 30, h: 30, x: 10, y: 10 }))
    const A = W.addPlugin('A'); await A.send('init', undefined, 2000)
    await A.select([screen]); await A.send('overlay', undefined, 3000)
    await A.select([row]); await A.send('apply', undefined, 3000)
    await A.switchPage(W.page2, 2000); await A.select([s2]); await A.send('overlay', undefined, 3000)
    A.close()
    const before = W.overlays(W.page2).length
    const B = W.addPlugin('B')
    B.raw({ type: 'tt:init' })
    await W.step(k)
    await B.switchPage(W.page2, 0)
    await W.run(8000)
    const after = W.overlays(W.page2).length
    const on = B.state() && B.state().overlayOn
    lib.report(`k=${k}: page 2 overlay survives B switching page during token load (before ${before}, after ${after}, B on=${on})`, after === 1 && on)
  }
  lib.summary()
})()
