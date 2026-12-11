// A designer's layer ends up inside the persistent overlay (unlocked by hand, or a frame drawn over it while closed).
// Untagged children of the overlay are removed by the careful pass, so the designer's layer is deleted.
const L = '../lib'
const { makeWorld, button, scene, report, summary } = require(L)
;(async () => {
  for (const what of ['an unrelated sticky note frame', 'the shown screen itself']) {
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A'); await A.send('init', undefined, 1000)
    await A.select([S.screen]); await A.send('overlay', undefined, 4000); A.close()
    const o = W.overlays()[0]
    let moved
    W.user(() => { o.locked = false; moved = what === 'the shown screen itself' ? S.screen : new W.N('FRAME', 'My sticky', { w: 100, h: 100 }); o.appendChild(moved) })
    await W.run(500)
    const B = W.addPlugin('B'); await B.send('init', undefined, 5000)
    report(`while closed, ${what} put inside the overlay: reopening does not delete it (removed=${moved.removed}, overlays=${W.overlays().length})`, !moved.removed)
  }
  summary()
})()
