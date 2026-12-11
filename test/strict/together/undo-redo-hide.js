// Undo / redo of Hide while the plugin is open (after it was closed and reopened). Undo brings targets back
// (by design); redo of the Hide (the overlay deleted again, LOCAL) is redrawn instead of hiding.
const L = '../lib'
const { makeWorld, scene, report, summary } = require(L)
;(async () => {
  const W = makeWorld(); const S = scene(W)
  const A = W.addPlugin('A'); await A.send('init', undefined, 1000)
  await A.select([S.screen]); await A.send('overlay', undefined, 4000); A.close(); await W.run(1000)
  const B = W.addPlugin('B'); await B.send('init', undefined, 4000)
  const ov = W.overlays()[0], idx = W.page.children.indexOf(ov)
  await B.select([]); await B.send('overlay', undefined, 2000)
  report('Hide after reopen clears', W.overlays().length === 0)
  W.user(() => W.resurrect(ov, W.page, idx), 'B'); await W.run(4000)
  report(`undo Hide: back (overlays=${W.overlays().length}, on=${B.state().overlayOn})`, W.overlays().length === 1 && B.state().overlayOn)
  W.user(() => { ov.locked = false; ov.remove() }, "B"); await W.run(30000)
  report(`redo Hide (same overlay deleted again, LOCAL): hidden (overlays=${W.overlays().length}, on=${B.state().overlayOn})`, W.overlays().length === 0 && !B.state().overlayOn)
  summary()
})()
