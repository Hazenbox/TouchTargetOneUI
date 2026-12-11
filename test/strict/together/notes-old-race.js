// An older version's targets layer is being converted when the page changes mid-way: the screens it showed must
// not be lost (the old layer stays until this version has saved them). Every timing of the page change is tried.
const L = '../lib'
const { makeWorld, button, scene, report, summary } = require(L)
;(async () => {
  for (let k = 0; k <= 8; k++) {
    const W = makeWorld({ asyncDelay: 50 })
    const S = scene(W)
    const s2 = new W.N('FRAME', 'Screen2', { w: 390, h: 844, x: 0, y: 0 }); W.attach(W.page2, s2)
    // A shows targets on page 1's screen (shared overlay exists), then closes.
    const A = W.addPlugin('A'); await A.send('init', undefined, 2000)
    await A.select([S.screen]); await A.send('overlay', undefined, 3000)
    A.close()
    // An older build's layer over a second screen on page 1.
    const other = new W.N('FRAME', 'Other', { w: 390, h: 844, x: 3000, y: 0 }); W.page.appendChild(other)
    W.attach(other, button(W, 'Ob', { w: 24, h: 24, x: 20, y: 100 }))
    const old = new W.N('FRAME', 'Touch targets (overlay, removed when the plugin closes)', { w: 390, h: 844, x: 3000, y: 0, data: { 'tt-overlay': 'steammate01' } })
    old.appendChild(new W.N('RECTANGLE', 'Ob · 44×44 · full', { w: 44, h: 44, x: 10, y: 90 }))
    W.page.appendChild(old)
    const B = W.addPlugin('B')
    B.raw({ type: 'tt:init' })
    await W.step(k)
    await B.switchPage(W.page2, 0)
    await W.run(4000)
    await B.switchPage(W.page, 0)
    await W.run(6000)
    const st = W.overlays()[0] ? W.overlays()[0].getSharedPluginData('touchtargets', 'overlay') : ''
    report(`k=${k}: old layer removed=${old.removed}; 'Other' still shown after page round-trip`, !old.removed || st.indexOf(other.id) >= 0, st)
  }
  summary()
})()
