// Targets on several screens at once. Show adds the selected screen; each screen keeps its
// targets until Hide is pressed for it; the button says what pressing it will do for what is
// selected now.
const { makeWorld, button, report, summary, health } = require('./lib')

/** Two phone screens side by side, each with a toolbar of buttons, and an empty one with nothing tappable. */
function screens(W) {
  const mk = (name, x) => {
    const screen = new W.N('FRAME', name, { w: 390, h: 844, x, y: 0 })
    W.page.appendChild(screen)
    const bar = new W.N('FRAME', name + ' bar', { w: 358, h: 48, x: 16, y: 100 })
    screen.appendChild(bar)
    const a = button(W, name + ' one', { w: 24, h: 24, x: 20, y: 12 })
    const b = button(W, name + ' two', { w: 24, h: 24, x: 200, y: 12 })
    bar.appendChild(a); bar.appendChild(b)
    return { screen, bar, a, b }
  }
  const A = mk('Home', 0)
  const B = mk('Profile', 600)
  const empty = new W.N('FRAME', 'Splash', { w: 390, h: 844, x: 1200, y: 0 })
  W.page.appendChild(empty)
  empty.appendChild(new W.N('TEXT', 'Logo', { w: 100, h: 40, x: 145, y: 400 }))
  return { A, B, empty }
}

const on = (W, prefix) => W.rectsOf().filter((r) => r.name.indexOf(prefix + ' ') === 0).length
const label = (P) => P.selected().targets
const message = (P) => P.message()

;(async () => {
  {
    // The workflow as the designer described it
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.screen])
    report('a screen selected, nothing shown yet: the button says Show', label(P) === 'show', label(P))
    await P.send('overlay')
    report('Show on Home: Home has its targets, the button says Hide', on(W, 'Home') === 2 && label(P) === 'hide', { home: on(W, 'Home'), button: label(P) })
    await P.select([])
    report('clicking outside (nothing selected): the button says Hide, for everything shown', label(P) === 'hide', label(P))
    await P.select([S.B.screen])
    report('another screen selected that has no targets: the button says Show (not Hide)', label(P) === 'show' && on(W, 'Home') === 2 && on(W, 'Profile') === 0, { button: label(P), home: on(W, 'Home'), profile: on(W, 'Profile') })
    await P.send('overlay')
    report('Show on Profile: Profile gets its targets, and Home keeps its own', on(W, 'Profile') === 2 && on(W, 'Home') === 2 && label(P) === 'hide', { home: on(W, 'Home'), profile: on(W, 'Profile'), button: label(P) })
    await P.select([S.A.screen])
    report('back to Home: its targets are still there, and the button says Hide', on(W, 'Home') === 2 && label(P) === 'hide', { home: on(W, 'Home'), button: label(P) })
    await P.select([S.A.a])
    report('a button inside Home selected: Hide (it belongs to a shown screen)', label(P) === 'hide', label(P))
    await P.send('overlay')
    report('Hide with a layer of Home selected: only Home is hidden; Profile keeps its targets, and the panel says so', on(W, 'Home') === 0 && on(W, 'Profile') === 2 && /Hidden on "Home"\. Still shown on "Profile"\./.test(message(P)) && label(P) === 'show', { home: on(W, 'Home'), profile: on(W, 'Profile'), message: message(P), button: label(P) })
    await P.select([S.A.screen, S.B.screen])
    report('Home and Profile selected, only Profile shown: the button says Show', label(P) === 'show', label(P))
    await P.send('overlay')
    report('Show then adds Home again; Profile is unchanged', on(W, 'Home') === 2 && on(W, 'Profile') === 2 && label(P) === 'hide', { home: on(W, 'Home'), profile: on(W, 'Profile') })
    await P.select([])
    await P.send('overlay')
    report('nothing selected, Hide: every screen is hidden and nothing is left on the canvas', W.overlays().length === 0 && !P.state().overlayOn && label(P) === 'show' && health(W, P, 'workflow'), { overlays: W.overlays().length, button: label(P) })
  }
  {
    // Live editing keeps working on every shown screen
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.screen]); await P.send('overlay')
    await P.select([S.B.screen]); await P.send('overlay')
    await P.select([])
    const target = () => W.rectsOf().find((r) => r.name.indexOf('Home two ') === 0)
    const before = target().absoluteBoundingBox.x
    W.user(() => { S.A.b.x = S.A.b.x + 40 }); await W.run(3000)
    const moved = target().absoluteBoundingBox.x - before
    W.user(() => { S.B.a.remove() }); await W.run(3000)
    report('both shown: moving a button on Home moves its target, deleting one on Profile removes its target', Math.abs(moved - 40) < 0.01 && on(W, 'Profile') === 1 && on(W, 'Home') === 2 && health(W, P, 'live'), { moved, profile: on(W, 'Profile') })
    W.user(() => S.A.screen.remove()); await W.run(3000)
    report('Home deleted while both are shown: Profile keeps its targets, and they stay on', on(W, 'Profile') === 1 && P.state().overlayOn && W.overlays().length === 1 && health(W, P, 'delete one'), { profile: on(W, 'Profile'), on: P.state().overlayOn, message: message(P) })
    W.user(() => S.B.screen.remove()); await W.run(3000)
    report('...and when the last shown screen is deleted too: targets switch off, the panel says why', !P.state().overlayOn && W.overlays().length === 0 && /gone/.test(message(P)) && label(P) === 'show', { on: P.state().overlayOn, message: message(P) })
  }
  {
    // Nested selections
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.bar]); await P.send('overlay')
    report('Show on a toolbar inside Home: its two buttons are shown', on(W, 'Home') === 2 && label(P) === 'hide', on(W, 'Home'))
    await P.select([S.A.screen])
    report('then the whole Home screen selected: Show (the screen itself is not shown yet)', label(P) === 'show', label(P))
    await P.send('overlay')
    report('Show on Home: the toolbar is now part of Home, targets drawn once each', on(W, 'Home') === 2 && label(P) === 'hide', on(W, 'Home'))
    await P.select([S.A.bar])
    report('the toolbar selected again: Hide (it is inside a shown screen)', label(P) === 'hide', label(P))
    await P.send('overlay')
    report('Hide there hides the screen it belongs to', on(W, 'Home') === 0 && !P.state().overlayOn && W.overlays().length === 0 && health(W, P, 'nested'), { home: on(W, 'Home'), on: P.state().overlayOn })
  }
  {
    // A screen with nothing tappable, next to one that has targets
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.screen]); await P.send('overlay')
    await P.select([S.empty]); await P.send('overlay')
    report('Show on a screen with nothing tappable, while Home is shown: the panel says so, Home keeps its targets', /Nothing tappable found in "Splash"/.test(message(P)) && on(W, 'Home') === 2 && label(P) === 'hide', { message: message(P), home: on(W, 'Home'), button: label(P) })
    await P.send('overlay')
    report('Hide on that screen: Home is still shown', on(W, 'Home') === 2 && P.state().overlayOn && label(P) === 'show' && health(W, P, 'empty'), { home: on(W, 'Home'), message: message(P) })
    // A layer added to Splash later is picked up, because Splash is still shown... once it is shown again
    await P.send('overlay')
    const btn = button(W, 'Splash go', { w: 24, h: 24, x: 100, y: 700 }); W.user(() => S.empty.appendChild(btn)); await W.run(3000)
    report('a button added to the shown Splash screen later gets its target, and "Nothing tappable" goes away', on(W, 'Splash') === 1 && !/Nothing tappable/.test(message(P)), { splash: on(W, 'Splash'), message: message(P) })
  }
  {
    // the note stays while it is true, even though another shown screen has targets and keeps changing
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.screen]); await P.send('overlay')
    await P.select([S.empty]); await P.send('overlay'); await W.run(4000)
    W.user(() => { S.A.a.x += 10 }); await W.run(4000)
    report('"Nothing tappable found in Splash" stays while Home keeps changing', /Nothing tappable found in "Splash"/.test(message(P)), message(P))
  }
  {
    // a drawn target selected (to read its name in the layers panel): it is not part of the design
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.screen]); await P.send('overlay')
    await P.select([W.rectsOf()[0]])
    report('a drawn target selected: the button says Hide', label(P) === 'hide', label(P))
    await P.send('overlay', { expect: 'hide' })
    report('...and pressing it hides the targets; the drawing is never shown as a screen', !P.state().overlayOn && W.overlays().length === 0 && !/Nothing tappable/.test(message(P)) && health(W, P, 'own rect'), message(P))
  }
  {
    // the press does what the button said, even if the selection changed a moment before
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.screen]); await P.send('overlay')
    await P.select([S.B.screen], 0) // the press comes before the panel has the new label
    await P.send('overlay', { expect: 'hide' })
    report('button still said Hide when the selection moved to Profile: nothing is shown or hidden, the label is corrected to Show', on(W, 'Home') === 2 && on(W, 'Profile') === 0 && label(P) === 'show', { home: on(W, 'Home'), profile: on(W, 'Profile'), button: label(P) })
    await P.send('overlay', { expect: 'show' })
    report('...the next press shows Profile', on(W, 'Profile') === 2 && on(W, 'Home') === 2 && health(W, P, 'stale label'), { profile: on(W, 'Profile') })
  }
  {
    // Other buttons follow the shown screens
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.screen]); await P.send('overlay')
    await P.select([S.B.screen]); await P.send('overlay')
    await P.select([])
    await P.send('size', { value: 'android' })
    const sizes = W.rectsOf().map((r) => r.width)
    report('nothing selected, Size: Android applies to every shown screen', sizes.length === 4 && sizes.every((w) => w === 48) && S.A.screen.getSharedPluginData('touchtargets', 'platform') === 'android' && S.B.screen.getSharedPluginData('touchtargets', 'platform') === 'android', sizes)
    await P.switchPage(W.page2); await P.switchPage(W.page)
    report('switching page and back: the targets are still there and the panel picks them up (button says Hide)', P.state().overlayOn && W.overlays().length === 1 && W.rectsOf().length === 4 && label(P) === 'hide' && health(W, P, 'page'), { on: P.state().overlayOn, rects: W.rectsOf().length })
  }
  {
    // Two people: each one's screens are their own
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); const Q = W.addPlugin('B'); await P.send('init'); await Q.send('init')
    await P.select([S.A.screen]); await P.send('overlay')
    await Q.select([S.B.screen]); await Q.send('overlay')
    await Q.select([]); await Q.send('overlay')
    // One shared set of targets per page: a Hide with nothing selected clears it for everyone.
    report('two people: when one hides everything, the shared targets are cleared and the other\'s panel says Show', W.overlays().length === 0 && !P.state().overlayOn && health(W, P, 'two people'), { overlays: W.overlays().length, on: P.state().overlayOn })
  }
  for (const hidden of [false, true]) {
    // A selected layer dragged out of a shown frame: the button follows, also when nothing drawn changes
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.bar]); await P.send('overlay')
    if (hidden) { W.user(() => { S.A.screen.visible = false }); await W.run(3000) }
    await P.select([S.A.a])
    const before = label(P)
    W.user(() => S.B.screen.appendChild(S.A.a)); await W.run(500)
    report(`a selected button dragged out of a shown toolbar${hidden ? ' (its screen hidden)' : ''}: the button changes from Hide to Show by itself`, before === 'hide' && label(P) === 'show' && health(W, P, 'moved out ' + hidden), { before, after: label(P) })
    W.user(() => S.A.bar.appendChild(S.A.a)); await W.run(500)
    report('  ...and back to Hide when it is dragged back in', label(P) === 'hide', label(P))
  }
  {
    // A shown frame dragged inside another shown screen: Hide on a layer in it hides both, so the press visibly does something
    const W = makeWorld(); const S = screens(W); const P = W.addPlugin('A'); await P.send('init')
    await P.select([S.A.bar]); await P.send('overlay')
    await P.select([S.B.screen]); await P.send('overlay')
    W.user(() => S.B.screen.appendChild(S.A.bar)); await W.run(2000)
    await P.select([S.A.a])
    const before = label(P)
    await P.send('overlay', { expect: before }); await W.run(2000)
    report('a shown toolbar dragged into another shown screen, Hide on a button in it: both are hidden and the button says Show', before === 'hide' && !P.state().overlayOn && W.overlays().length === 0 && label(P) === 'show' && health(W, P, 'nested hide'), { before, after: label(P), on: P.state().overlayOn })
  }
  summary()
})().catch((e) => { console.log('ISSUE scenario file crashed -> ' + (e && e.stack || e)); summary() })
