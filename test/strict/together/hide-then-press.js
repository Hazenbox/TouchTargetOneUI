// The targets layer is deleted (by hand, undo, a teammate's Hide), and a button is pressed before the plugin has
// caught up. The deletion is a Hide of what was shown before; the press must still do what it says.
const lib = require('../lib')
function world() {
  const W = lib.makeWorld(); const S = lib.scene(W)
  const navMain = new W.N('COMPONENT', 'Nav', { w: 200, h: 48, x: 0, y: 2000 }); W.page.appendChild(navMain)
  const nav = new W.N('INSTANCE', 'Nav copy', { w: 200, h: 48, x: 0, y: 700, main: navMain }); W.attach(nav, lib.button(W, 'Locked', { w: 20, h: 20, x: 150, y: 14 })); S.screen.appendChild(nav)
  const screen2 = new W.N('FRAME', 'Screen 2', { w: 390, h: 844, x: 2000, y: 0 }); W.page.appendChild(screen2)
  screen2.appendChild(lib.button(W, 'Extra', { w: 28, h: 28, x: 40, y: 40 }))
  return { W, S, screen2 }
}
const saved = (W) => { const o = W.overlays()[0]; try { return JSON.parse(o.getSharedPluginData('touchtargets', 'overlay')).pinned } catch (e) { return [] } }
;(async () => {
  for (const gap of [0, 5, 20]) {
    {
      const { W, S } = world()
      const A = W.addPlugin('A'); await A.send('init')
      await A.select([S.screen]); await A.send('overlay', undefined, 2000)
      W.user(() => W.overlays()[0].remove()); await W.run(gap)
      A.raw({ type: 'tt:apply' }); await W.run(4000)
      lib.report(`targets layer deleted, Add ${gap} ms later: its note is shown with the screen's targets, panel says Hide`, A.state().overlayOn && saved(W).indexOf(S.screen.id) >= 0 && W.overlays().length === 1 && lib.health(W, A, 'add'), { on: A.state().overlayOn, saved: saved(W) })
    }
    {
      const { W, S, screen2 } = world()
      const A = W.addPlugin('A'); await A.send('init')
      await A.select([S.screen]); await A.send('overlay', undefined, 2000)
      await A.select([screen2], 0)
      W.user(() => W.overlays()[0].remove()); await W.run(gap)
      A.raw({ type: 'tt:overlay' }); await W.run(4000)
      lib.report(`targets layer deleted, Show on another screen ${gap} ms later: only that screen is shown`, A.state().overlayOn && JSON.stringify(saved(W)) === JSON.stringify([screen2.id]) && lib.health(W, A, 'show'), { on: A.state().overlayOn, saved: saved(W) })
    }
  }
  lib.summary()
})()
