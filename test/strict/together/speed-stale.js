// Answers shared while a look runs side by side must not outlive the look: a copy swapped to another component
// after a look must be described by its new component in the picker.
const lib = require('../lib')
;(async () => {
  const W = lib.makeWorld()
  const A = new W.N('COMPONENT', 'CompA', { w: 60, h: 28, x: 2000, y: 0, key: 'k-a' }); W.attach(A, new W.N('RECTANGLE', 'State layer', { w: 60, h: 28 })); W.page.appendChild(A)
  const B = new W.N('COMPONENT', 'CompB', { w: 60, h: 28, x: 2000, y: 100, key: 'k-b' }); W.attach(B, new W.N('RECTANGLE', 'State layer', { w: 60, h: 28 })); W.page.appendChild(B)
  W.root.setSharedPluginData('touchtargets', 'components', JSON.stringify({ 'k-a': 'no' }))
  const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
  const X = new W.N('INSTANCE', 'X', { w: 60, h: 28, x: 20, y: 100, main: A }); W.attach(X, new W.N('RECTANGLE', 'State layer', { w: 60, h: 28 })); screen.appendChild(X)
  const P = W.addPlugin('P'); await P.send('init', undefined, 2000)
  await P.select([screen], 1000); await P.send('overlay', undefined, 3000); await W.run(2000)
  await P.send('overlay', undefined, 3000); await W.run(2000) // Hide
  X._main = B // swapped to the other component after the look
  await P.select([X], 2000)
  const Q = W.addPlugin('Q'); await Q.send('init', undefined, 2000); await Q.select([X], 2000)
  lib.report('a copy swapped after a look: the picker describes it by its new component, as a fresh plugin does', JSON.stringify(P.selected()) === JSON.stringify(Q.selected()) && lib.health(W, P, 'stale'), { open: P.selected(), fresh: Q.selected() })
  lib.summary()
})()
