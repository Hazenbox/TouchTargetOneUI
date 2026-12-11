// An older build's overlay (session tag, children without the shared 'for' tag, as HEAD~1 draws them) is "cleared":
// are its targets, notes and connectors removed, or dumped onto the page?
const { lib, ONEUI } = require('./notes-common')
;(async () => {
  const W = lib.makeWorld({ library: ONEUI })
  const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
  const old = new W.N('FRAME', 'Touch targets (overlay, removed when the plugin closes)', { w: 300, h: 300, x: 1000, y: 0, data: { 'tt-overlay': 'sqwertyuio1' } })
  old.appendChild(new W.N('RECTANGLE', 'Edit · 44×44 · full', { w: 44, h: 44 }))
  old.appendChild(new W.N('RECTANGLE', 'Delete · 44×44 · full', { w: 44, h: 44, x: 50 }))
  old.appendChild(new W.N('FRAME', 'Touch target note · PrimaryNav', { w: 283, h: 40, x: 100 }))
  old.appendChild(new W.N('VECTOR', 'Touch target connector', { w: 40, h: 2, x: 60 }))
  W.page.appendChild(old)
  const before = W.page.children.length
  const A = W.addPlugin('A'); await A.send('init'); await W.run(1000)
  const loose = W.page.children.filter((n) => /·|Touch target/.test(n.name)).map((n) => `${n.type} ${n.name}`)
  lib.report(`legacy overlay cleared without leaving its drawing on the page (old removed=${old.removed}, page children ${before} -> ${W.page.children.length})`, old.removed && loose.length === 0, loose)
  lib.summary()
})()
