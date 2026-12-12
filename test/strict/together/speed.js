// Speed with a slow Figma: every async call takes 20 ms. The panel must answer Show and a reopen quickly on a
// screen with 640 instances (one question at a time took 11 s), and must not wait for fonts or the library.
const { lib, ONEUI, world, notesOf } = require('./notes-common')
const DELAY = 20
function build(W, cards) {
  const screen = new W.N('FRAME', 'Big', { w: 390, h: 844, x: 3000, y: 0 }); W.page.appendChild(screen)
  for (let c = 0; c < cards; c++) {
    const card = new W.N('INSTANCE', 'Card', { w: 358, h: 120, x: 16, y: 10 + c * 4, main: { key: 'k-card', name: 'Card', parent: null } })
    for (let i = 0; i < 6; i++) { const ic = new W.N('INSTANCE', 'Icon', { w: 20, h: 20, x: 10 + i * 30, y: 10, main: { key: 'k-icon' + i, name: 'Icon', parent: null } }); W.attach(ic, new W.N('VECTOR', 'Vector', { w: 16, h: 16 })); W.attach(card, ic) }
    W.attach(card, lib.button(W, 'Btn' + c, { w: 24, h: 24, x: 300, y: 50 }))
    screen.appendChild(card)
  }
  return screen
}
/** Virtual ms until the panel's next state after `act`. */
async function panelAfter(W, P, act) {
  const before = P.posted.filter((m) => m.type === 'tt:state').length
  const t0 = W.clock.now
  act()
  for (let i = 0; i < 400000; i++) {
    await W.step(1)
    if (P.posted.filter((m) => m.type === 'tt:state').length > before) return W.clock.now - t0
    if (!W.timers() && i > 1000) return Infinity
  }
  return Infinity
}
;(async () => {
  {
    const W = lib.makeWorld({ asyncDelay: DELAY, library: ONEUI }); const screen = build(W, 80)
    const A = W.addPlugin('A'); await A.send('init', undefined, 2000)
    await A.select([screen], 1000)
    const show = await panelAfter(W, A, () => A.raw({ type: 'tt:overlay' }))
    await W.run(5000)
    lib.report(`Show on 640 instances, Figma answering in 20 ms: the panel answers in ${show} ms (at most 1 s), all 80 targets drawn`, show <= 1000 && W.rectsOf().length === 80 && lib.health(W, A, 'show'), { show, targets: W.rectsOf().length })
    A.close(); await W.run(1000)
    const B = W.addPlugin('B')
    const reopen = await panelAfter(W, B, () => B.raw({ type: 'tt:init' }))
    await W.run(5000)
    lib.report(`...reopening with those targets on the page: the panel answers in ${reopen} ms (at most 1 s) and says Hide`, reopen <= 1000 && B.state().overlayOn && W.rectsOf().length === 80 && lib.health(W, B, 'reopen'), { reopen, on: B.state().overlayOn })
  }
  {
    // Notes on the page; the next person's Figma never answers about the library. The panel does not wait, and
    // the notes stay exactly as they were.
    const library = JSON.parse(JSON.stringify(ONEUI))
    const W = lib.makeWorld({ library, asyncDelay: DELAY }); const S = world(W)
    const A = W.addPlugin('A'); await A.send('init', undefined, 2000)
    await A.select([S.screen], 1000); await A.send('overlay', undefined, 3000)
    await A.select([S.row], 1000); await A.send('apply', undefined, 5000); await W.run(3000)
    const note = notesOf(W)[0]
    const look = () => JSON.stringify({ f: note.fills, t: note.children.map((c) => [c.characters, c.fills]) })
    const before = look()
    A.close(); await W.run(1000)
    library.hangs = true // from now on Figma never answers about the library
    const B = W.addPlugin('B')
    const reopen = await panelAfter(W, B, () => B.raw({ type: 'tt:init' }))
    await W.run(3000)
    const said = B.state()
    lib.report(`reopening with notes while the library is slow: the panel answers in ${reopen} ms (at most 1 s), Hide`, reopen <= 1000 && said.overlayOn && lib.health(W, B, 'notes reopen'), { reopen })
    lib.report('...and the notes are left exactly as they were', notesOf(W).length === 1 && look() === before, { notes: notesOf(W).length })
  }
  lib.summary()
})()
