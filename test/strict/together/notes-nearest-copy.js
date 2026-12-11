// Three copies of one component in a row near a screen's right edge: the note goes right; the connector should go to
// the rightmost copy (the one nearest the note), as core.placeNotes now intends.
const { lib, ONEUI } = require('./notes-common')
;(async () => {
  const W = lib.makeWorld({ library: ONEUI })
  const comp = new W.N('COMPONENT', 'Chip', { w: 40, h: 40 }); W.attach(W.page2, comp)
  const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
  const chips = [0, 1, 2].map((i) => {
    const c = new W.N('INSTANCE', 'Chip', { w: 40, h: 40, x: 240 + i * 50, y: 300, main: comp })
    W.attach(c, lib.button(W, 'Btn' + i, { w: 20, h: 20, x: 10, y: 10 }))
    screen.appendChild(c)
    return c
  })
  const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('apply'); await W.run(3000)
  const ov = W.overlays()[0]
  const vec = ov.children.filter((n) => n.type === 'VECTOR')
  const note = ov.children.find((n) => n.type === 'FRAME')
  const lines = vec.map((v) => v.absoluteBoundingBox)
  const chipBoxes = chips.map((c) => c.absoluteBoundingBox)
  const nb = note.absoluteBoundingBox
  // The connector's far end, in page coordinates: the end away from the note.
  const ends = lines.map((b) => (nb.x > chipBoxes[2].x ? b.x : b.x + b.width))
  lib.report(`note side=${nb.x > 1390 ? 'right' : 'other'}; connector reaches the rightmost copy (x ${chipBoxes[2].x}-${chipBoxes[2].x + 40}), not the leftmost (${chipBoxes[0].x}-${chipBoxes[0].x + 40})`, ends.some((x) => x >= chipBoxes[2].x - 1 && x <= chipBoxes[2].x + 41), { ends, lines, note: nb })
  lib.summary()
})()
