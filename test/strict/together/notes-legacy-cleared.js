// An older build's overlay (session tag, children without the shared 'for' tag, as HEAD~1 draws them) is converted:
// its drawing must go, never be dumped onto the page, and its screen is shown again by this version.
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
  // The old layer is converted: it goes, and the screen its targets were on is shown by this version, in a targets
  // layer of this version. Nothing of the old drawing is left loose on the page.
  const loose = W.page.children.filter((n) => /·|Touch target/.test(n.name) && !n.getSharedPluginData('touchtargets', 'overlay')).map((n) => `${n.type} ${n.name}`)
  lib.report(`legacy overlay converted without leaving its drawing on the page (old removed=${old.removed}, page children ${before} -> ${W.page.children.length})`, old.removed && loose.length === 0 && A.state().overlayOn && W.overlays().length === 1, loose)
  lib.summary()
})()
