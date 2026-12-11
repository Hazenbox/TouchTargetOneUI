// Checks added by the December audit: one for each fix that the other scenario files do not already cover.
const { makeWorld, button, report, summary, scene, names, health, countLooks } = require('./lib')
const rect = (W, name) => W.rectsOf().find((r) => r.name.indexOf(name + ' ·') === 0)
const wrappersIn = (n) => { const out = []; const walk = (x) => { if (x.getPluginData && x.tt('wrapper')) out.push(x); (x.children || []).forEach(walk) }; walk(n); return out }

;(async () => {
  // 1. Saved data that is damaged must never lead to anything being deleted.
  for (const stored of [['', 'old'], [''], [null, 5, {}], 'text', { a: 1 }, ['s', 'short'], ['sabcdefgh1']]) {
    const W = makeWorld(); const S = scene(W)
    const loose = new W.N('FRAME', 'Loose frame', { w: 50, h: 50, x: 0, y: 3000 }); W.page.appendChild(loose)
    const before = W.page.children.length
    const A = W.addPlugin('A', { storage: { 'touch-target-sessions-v1': stored } }); await A.send('init'); await W.run(500)
    await A.switchPage(W.page2); await A.switchPage(W.page)
    report(`saved runs = ${JSON.stringify(stored)}: nothing on the page is deleted`, W.page.children.length === before && !S.screen.removed && !loose.removed && health(W, A, 'storage'), W.page.children.length)
  }
  {
    // Targets layers drawn by older versions (they carry a run's session tag) are cleared, whoever drew them: the
    // panel could never pick them up. A frame with any other tag, or none, is never touched.
    const W = makeWorld(); scene(W)
    const mine = new W.N('FRAME', 'old overlay', { data: { 'tt-overlay': 'sabcdefgh1' } }); W.page.appendChild(mine)
    const theirs = new W.N('FRAME', 'someone else', { data: { 'tt-overlay': 'szzzzzzzz9' } }); W.page.appendChild(theirs)
    const other = new W.N('FRAME', 'not ours', { data: { 'tt-overlay': 'x' } }); W.page.appendChild(other)
    const untagged = new W.N('FRAME', 'plain'); W.page.appendChild(untagged)
    const A = W.addPlugin('A', { storage: { 'touch-target-sessions-v1': ['sabcdefgh1'] } }); await A.send('init'); await W.run(500)
    report('older versions\' targets layers are cleared (this computer\'s and a teammate\'s); other frames are left alone', mine.removed && theirs.removed && !other.removed && !untagged.removed && health(W, A, 'leftover'), [mine.removed, theirs.removed, other.removed, untagged.removed])
  }

  // 2. A flipped layer is not wrapped (wrapping would move it), and the message says why.
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const screen = new W.N('FRAME', 'Screen', { w: 390, h: 844 }); W.page.appendChild(screen)
    const flipped = button(W, 'Flipped', { w: 20, h: 20, x: 40, y: 60, flipV: true }); screen.appendChild(flipped)
    const upright = button(W, 'Upright', { w: 20, h: 20, x: 200, y: 60 }); screen.appendChild(upright)
    const at = [flipped.x, flipped.y]
    await A.select([screen]); await A.send('apply')
    report('Add skips a flipped layer and says so', !flipped.parent.tt('wrapper') && !!upright.parent.tt('wrapper') && /rotated or flipped/.test(A.message()) && flipped.x === at[0] && flipped.y === at[1] && health(W, A, 'flipped'), A.message())
  }

  // 3. Someone editing another frame on the same page costs nothing.
  {
    const W = makeWorld(); const S = scene(W)
    const other = new W.N('FRAME', 'Other screen', { w: 390, h: 844, x: 3000, y: 0 }); W.page.appendChild(other)
    const far = button(W, 'Far', { w: 24, h: 24, x: 40, y: 40 }); other.appendChild(far)
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay'); await W.run(6000)
    const looks = countLooks(W, S.nav)
    for (let i = 0; i < 120; i++) { W.user(() => { far.x = 40 + (i % 50) }, 'B'); await W.run(100) }
    W.user(() => { const extra = button(W, 'New elsewhere', { w: 24, h: 24, x: 100, y: 100 }); other.appendChild(extra) }, 'B')
    await W.run(8000)
    const scans = looks()
    report('a teammate dragging in another frame for 12 s causes no passes at all', scans === 0 && W.timers() === 0 && health(W, A, 'elsewhere'), { scans, timers: W.timers() })
    // (the counter itself works: a real change in the shown frame is counted)
    W.user(() => { S.edit.x = S.edit.x - 3 }, 'B'); await W.run(8000)
    report('  ...and the same counter does see a pass when the shown frame changes', looks() > 0, looks())
    // ...but a change that does reach the shown frame is still seen.
    W.user(() => { S.screen.appendChild(far); far.x = 300; far.y = 700 }, 'B'); await W.run(8000)
    report('a layer the teammate moves INTO the shown frame gets its target', !!rect(W, 'Far') && health(W, A, 'moved in'), names(W))
    // ...and so is a change above it: a section around the screen that is moved.
    const section = new W.N('SECTION', 'Section', { w: 5000, h: 3000 }); W.user(() => { W.page.appendChild(section); section.appendChild(S.screen) }); await W.run(8000)
    const y0 = rect(W, 'Send').absoluteBoundingBox.y
    W.user(() => { section.y = section.y + 500 }); await W.run(8000)
    report('moving a section above the shown frame moves the targets with it', Math.abs(rect(W, 'Send').absoluteBoundingBox.y - (y0 + 500)) < 0.01 && health(W, A, 'section'), [y0, rect(W, 'Send').absoluteBoundingBox.y])
  }

  // 4. Several layers selected that do not agree are shown as "mixed", not as the first one's value.
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.edit]); await A.send('mark', { value: 'no', component: false })
    await A.select([S.toolbar]); await A.send('size', { value: 'android' })
    await A.select([S.edit, S.del]); await W.run(500)
    report('two layers with different choices: This layer reads "mixed"', A.selected().mark === 'mixed' && health(W, A, 'mixed mark'), A.selected())
    await A.select([S.toolbar, S.card]); await W.run(500)
    report('two frames with different platforms: Size reads "mixed"', A.selected().platform === 'mixed' && health(W, A, 'mixed size'), A.selected())
    await A.send('mark', { value: 'mixed', component: false })
    report('"mixed" is never stored as a choice', S.toolbar.tt('mark') === '' && health(W, A, 'mixed stored'), S.toolbar.tt('mark'))
    await A.send('mark', { value: 'banana', component: false })
    report('an unknown value from the panel is treated as auto', S.toolbar.tt('mark') === '' && health(W, A, 'unknown value'), S.toolbar.tt('mark'))
  }

  // 5. Saved component choices that cannot be read: said once, never an error, and the pickers keep working.
  for (const raw of ['null', '[1,2]', 'not json', '"text"', '{"k":"maybe"}']) {
    const W = makeWorld(); const S = scene(W)
    W.setTT(W.root, 'components', raw)
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    const told = A.posted.filter((m) => m.type === 'tt:state' && /could not be read/.test(m.message || '')).length
    const needsTelling = raw !== '{"k":"maybe"}'
    await A.select([S.send]); await A.send('mark', { value: 'no', component: true }); await W.run(3000)
    report(`saved component choices = ${raw}: no error, targets shown, picker still works${needsTelling ? ', and the designer is told' : ''}`, health(W, A, 'registry') && !rect(W, 'Send') && !!rect(W, 'Edit') && (!needsTelling || told >= 1), { told, message: A.message() })
  }

  // 6. The overlay handled by hand in the layers panel leaves nothing behind.
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    const stray = rect(W, 'Send'); W.user(() => { S.screen.appendChild(stray) })
    const copy = W.clone(W.overlays()[0]); W.user(() => { S.toolbar.appendChild(copy) })
    await W.run(6000)
    await A.send('overlay'); await W.run(3000)
    const left = []; const walk = (n) => { if (n !== W.page && (n.getPluginData('tt-overlay') || / · \d/.test(n.name))) left.push(n.name); (n.children || []).forEach(walk) }; walk(W.page)
    report('a target dragged out and a copy of the overlay are both gone after Hide', left.length === 0 && health(W, A, 'by hand'), left)
  }
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    const where = rect(W, 'Send').absoluteBoundingBox
    const o = W.overlays()[0]; W.user(() => { S.card.parent.appendChild(o); S.toolbar.appendChild(o) }); await W.run(8000)
    const now = rect(W, 'Send') && rect(W, 'Send').absoluteBoundingBox
    report('an overlay dragged into a frame is put back and its targets are in the right place', W.overlays().length === 1 && W.overlays()[0].parent === W.page && now && Math.abs(now.x - where.x) < 0.01 && Math.abs(now.y - where.y) < 0.01 && health(W, A, 'dragged in'), [where, now])
  }

  // 7. Messages: true, and right for one and for several.
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('size', { value: 'android' })
    report('one frame: says what it uses now, and that layers inside follow unless they have their own pick', A.message() === '"Screen" now uses Android targets (48). Layers inside follow, unless they have their own pick.', A.message())
    await A.select([S.toolbar, S.card]); await A.send('size', { value: 'ios' })
    report('two frames: plural', A.message() === '"Toolbar" and 1 more now use iOS targets (44). Layers inside follow, unless they have their own pick.', A.message())
    await A.send('size', { value: '' })
    report('back to auto, two frames: "… now follow what is around them: Android."', /now follow what is around them: Android\.$/.test(A.message()), A.message())
    const text = new W.N('TEXT', 'Link', { w: 40, h: 14, x: 20, y: 700 }); W.user(() => S.screen.appendChild(text))
    await A.select([text]); await A.send('size', { value: 'ios' })
    report('a layer with nothing inside: "… now uses iOS targets (44)."', A.message() === '"Link" now uses iOS targets (44).', A.message())
    await A.send('mark', { value: 'yes', component: false })
    report('This layer on: "Touch target on for 1 layer."', A.message() === 'Touch target on for 1 layer.', A.message())
    // On a main component the choice reaches every copy, and the log says so.
    const sendMain = new W.N('COMPONENT', 'Send', { w: 80, h: 32, x: 4000, y: 0 }); W.user(() => W.page.appendChild(sendMain))
    await A.select([sendMain]); await A.send('target', { value: 'no' })
    report('Touch target off on a main component: names every copy of it', A.message() === 'Touch target off for every copy of "Send" in this file.' && A.shown() === '', { log: A.message(), shown: A.shown() })
    await A.send('target', { value: '' })
    report('Touch target auto on a main component', A.message() === 'Back to auto for every copy of "Send" in this file.', A.message())
    await A.select([]); await A.send('mark', { value: 'yes', component: false })
    report('nothing selected: asks for a layer', A.message() === 'Select a layer first.', A.message())
  }

  // 8. A component set counts as a component; the designer's choice for a component beats the screen rule.
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const set = new W.N('COMPONENT_SET', 'Button', { w: 300, h: 100, key: 'k-set' }); W.page.appendChild(set)
    await A.select([set]); await A.send('target', { value: 'no' }); await W.run(300)
    const stored = JSON.parse(W.root.getSharedPluginData('touchtargets', 'components') || '{}')
    report('a selected component set is treated as a main component: the choice is stored for the whole set', stored['k-set'] === 'no' && A.selected().mark === 'no' && /every copy of "Button"/.test(A.message()) && health(W, A, 'set'), { stored, sel: A.selected() })
    await A.send('target', { value: '' })
    const big = new W.N('INSTANCE', 'Template', { w: 360, h: 500, x: 600, y: 0, main: { key: 'k-tpl', name: 'Template', parent: null } }); W.page.appendChild(big)
    await A.select([big]); await A.send('mark', { value: 'yes', component: true }); await A.send('overlay'); await W.run(3000)
    report('"This component: on" is honoured even for a screen-sized component', !!rect(W, 'Template') && health(W, A, 'big component'), names(W))
  }

  // 9. Small frames shown together compete for space; a screen keeps to itself.
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const c1 = new W.N('FRAME', 'Card A', { w: 100, h: 100, x: 0, y: 0 }); const c2 = new W.N('FRAME', 'Card B', { w: 100, h: 100, x: 108, y: 0 })
    W.page.appendChild(c1); W.page.appendChild(c2)
    const b1 = button(W, 'Close', { w: 20, h: 20, x: 78, y: 10 }); c1.appendChild(b1)
    const b2 = button(W, 'Menu', { w: 20, h: 20, x: 2, y: 10 }); c2.appendChild(b2)
    await A.select([c1, c2]); await A.send('overlay'); await W.run(3000)
    const r1 = rect(W, 'Close').absoluteBoundingBox, r2 = rect(W, 'Menu').absoluteBoundingBox
    report('buttons in two neighbouring cards shown together: targets do not overlap', r1.x + r1.width <= r2.x + 0.01 && health(W, A, 'cards'), [r1, r2])
  }

  // 10. Add in a frame without auto layout: crowded layers are skipped with a reason; with auto layout they are wrapped.
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.toolbar]); await A.send('apply')
    report('no auto layout: the two icons 4 px apart are skipped with a reason, Send is wrapped', wrappersIn(S.toolbar).length === 1 && /2 skipped: placed freely and too close to another tappable layer\./.test(A.message()) && health(W, A, 'crowded'), A.message())
    await A.send('remove')
    W.user(() => { S.toolbar.layoutMode = 'HORIZONTAL' }); await W.run(300)
    await A.send('apply')
    report('with auto layout: all three are wrapped, nothing skipped for room', wrappersIn(S.toolbar).length === 3 && !/too close/.test(A.message()) && health(W, A, 'flow'), A.message())
    await A.send('apply')
    report('Add again: says the layers already have a container, never just "0 added"', A.message() === '0 containers added in "Toolbar". 3 layers already had one.' && wrappersIn(S.toolbar).length === 3, A.message())
    // A container that sits inside a component instance cannot be removed there: the message says so.
    const inst = new W.N('INSTANCE', 'Row', { w: 200, h: 60, x: 16, y: 500, main: { key: 'k-row', name: 'Row', parent: null } })
    const shell = new W.N('FRAME', 'touch-target', { w: 44, h: 44, data: { 'tt-wrapper': '{"h":"FIXED","v":"FIXED","flow":false,"abs":false,"c":null}' } })
    W.attach(shell, button(W, 'Inner', { w: 20, h: 20, x: 12, y: 12 })); W.attach(inst, shell); S.screen.appendChild(inst)
    await A.select([inst]); await A.send('remove')
    report('Remove on a container inside an instance: skipped with the reason', /1 container is inside a component instance\. Remove it in the main component\./.test(A.shown()) && health(W, A, 'instance shell'), A.message())
  }

  // 11. Figma never answers when asked for a component: the plugin waits once, says so, and carries on.
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    // One component choice is stored, so the plugin has to ask Figma which component each instance comes from.
    W.setTT(W.root, 'components', JSON.stringify({ 'k-Send': 'no' }))
    for (let i = 0; i < 6; i++) S.screen.appendChild(button(W, 'Stuck ' + i, { w: 24, h: 24, x: 20 + i * 60, y: 760, mainHangs: true }))
    await W.run(8000)
    const t0 = W.clock.now
    await A.select([S.screen]); A.raw({ type: 'tt:overlay' })
    for (let i = 0; i < 600 && !(A.state() && A.state().overlayOn); i++) await W.run(100)
    const waited = W.clock.now - t0
    report('six unreachable components: Show answers after one wait, not six', A.state().overlayOn && waited < 20000, { waited })
    report('  ...the designer is told Figma was slow', /Figma was slow to answer/.test(A.message()), A.message())
    report('  ...the layers it could look at still get targets, with no error', !!rect(W, 'Edit') && !!rect(W, 'Stuck 0') && A.errors().length === 0 && W.uncaught.length === 0, { names: names(W), errors: A.errors() })
    await A.select([S.toolbar]); await A.send('apply', undefined, 30000)
    report('  ...and later presses still work', /container/.test(A.message()) && A.errors().length === 0, A.message())
  }

  // 12. The window: follows the panel, keeps a chosen height, never smaller than the panel, remembered.
  {
    const W = makeWorld(); scene(W); const A = W.addPlugin('A'); await A.send('init')
    await A.send('resize', { height: 265 })
    report('window fits the panel', JSON.stringify(A.uiSize) === '[280,265]', A.uiSize)
    await A.send('drag', { width: 420, height: 500 })
    report('dragging the corner resizes it', JSON.stringify(A.uiSize) === '[420,500]', A.uiSize)
    await A.send('resize', { height: 314 })
    report('a message appearing does not change a chosen height', JSON.stringify(A.uiSize) === '[420,500]', A.uiSize)
    await A.send('drag', { width: 300 })
    report('a sideways drag leaves the height alone', JSON.stringify(A.uiSize) === '[300,500]', A.uiSize)
    await A.send('drag', { width: 50, height: 10, done: true }); await W.run(200)
    report('never narrower than 240 or shorter than the panel', JSON.stringify(A.uiSize) === '[240,314]', A.uiSize)
    report('the size is remembered', JSON.stringify(A.storage['touch-target-window-v2']) === '{"w":240,"h":0}', A.storage['touch-target-window-v2'])
    await A.send('resize', { height: 41 })
    report('collapsed: the window shrinks to the header', JSON.stringify(A.uiSize) === '[240,41]', A.uiSize)
    for (const bad of [{ height: 'x' }, { height: -5 }, { height: Infinity }, {}, { width: NaN, height: NaN }]) { A.raw(Object.assign({ type: 'tt:resize' }, bad)); A.raw(Object.assign({ type: 'tt:drag' }, bad)) }
    A.raw(null); A.raw({}); A.raw({ type: 42 }); A.raw({ type: 'tt:nope' }); await W.run(500)
    report('nonsense from the panel is ignored without an error', health(W, A, 'nonsense') && A.uiSize[0] === 240, A.uiSize)
  }
  // 13. Editing a main component on the same page: Figma does not report its copies changing, so the main's own report must do.
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    const main = new W.N('COMPONENT', 'Edit main', { w: 20, h: 20, x: 0, y: 4000, key: 'k-Edit' }); W.page.appendChild(main)
    main.appendChild(new W.N('RECTANGLE', 'State layer', { w: 20, h: 20 }))
    await A.select([S.screen]); await A.send('overlay'); await W.run(6000)
    const was = JSON.stringify(rect(W, 'Edit').absoluteBoundingBox)
    // The copy on screen grows with its main, silently (as in Figma); only the main component's change is reported.
    W.raw(S.edit)._w = 30; W.raw(S.edit)._h = 30
    W.user(() => main.resize(30, 30)); await W.run(8000)
    const t = rect(W, 'Edit').absoluteBoundingBox, e = S.edit.absoluteBoundingBox
    // Edit is now 30 wide and reaches into Delete, so its target is not centred; it must have moved and must cover the bigger layer.
    const covers = t.x <= e.x + 0.01 && t.y <= e.y + 0.01 && t.x + t.width >= e.x + e.width - 0.01 && t.y + t.height >= e.y + e.height - 0.01
    report('a main component resized elsewhere on the page: its copy\'s target follows', JSON.stringify(t) !== was && covers && health(W, A, 'main edit'), { was, now: t, layer: e })
  }

  // 14. "Nothing tappable found" is cleared once something tappable appears; "frame is gone" does not swallow a result.
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const empty = new W.N('FRAME', 'Empty', { w: 390, h: 844 }); W.page.appendChild(empty)
    await A.select([empty]); await A.send('overlay'); await W.run(3000)
    report('nothing tappable: said in one message with the state (no separate note)', A.message() === 'Nothing tappable found in "Empty".' && A.posted.filter((m) => m.type === 'tt:note').length === 0, A.message())
    W.user(() => empty.appendChild(button(W, 'Pasted', { w: 24, h: 24, x: 40, y: 40 }))); await W.run(8000)
    report('  ...and it is cleared when a tappable layer is pasted in', !!rect(W, 'Pasted') && A.message() === '' && health(W, A, 'pasted'), A.message())
  }
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    W.user(() => { S.toolbar.layoutMode = 'HORIZONTAL' }); await W.run(300)
    await A.select([S.toolbar]); await A.send('apply')
    const shell = S.send.parent
    await A.select([shell]); await A.send('overlay'); await W.run(3000)
    await A.select([]); await A.send('remove'); await W.run(4000)
    report('Remove on the pinned container: the result is kept, and the designer is told its targets were hidden', /^1 container removed from "touch-target"\. That frame is gone, so its targets were hidden\.$/.test(A.message()) && !A.state().overlayOn && health(W, A, 'pinned shell'), A.message())
  }

  // 15. What sits above the shown frame keeps mattering after it is moved.
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay'); await W.run(6000)
    const section = new W.N('SECTION', 'Section', { w: 5000, h: 3000 })
    W.user(() => { W.page.appendChild(section); section.appendChild(S.screen) }); await W.run(300)
    const y0 = S.send.absoluteBoundingBox.y
    W.user(() => { section.y = section.y + 500 }); await W.run(700)
    const t = rect(W, 'Send')
    report('screen dragged into a section, section moved straight away: targets follow without waiting for the pause', t && Math.abs(t.absoluteBoundingBox.y - (y0 + 500 - 6)) < 0.01 && health(W, A, 'section quick'), t && [t.absoluteBoundingBox.y, y0])
    const over = new W.N('FRAME', 'Dropped on top', { w: 390, h: 844, x: S.screen.absoluteBoundingBox.x, y: S.screen.absoluteBoundingBox.y })
    W.user(() => W.page.appendChild(over)); await W.run(8000)
    report('a new frame dropped on the page: the targets are lifted back above it', W.page.children.indexOf(W.overlays()[0]) > W.page.children.indexOf(over) && health(W, A, 'lift'), W.page.children.map((n) => n.name))
    const copy = W.clone(W.overlays()[0]); W.user(() => W.page.appendChild(copy)); await W.run(8000)
    report('a hand-made copy of the overlay on the page is removed without waiting for Hide', W.overlays().length === 1 && health(W, A, 'page copy'), W.overlays().length)
    const stray = rect(W, 'Edit'); const before = stray.absoluteBoundingBox
    await W.run(1500)
    W.user(() => { S.screen.appendChild(stray) }); await W.run(8000)
    const back = rect(W, 'Edit')
    report('a target dragged out of the overlay goes back in, in the right place', back && back.parent === W.overlays()[0] && Math.abs(back.absoluteBoundingBox.x - before.x) < 0.01 && Math.abs(back.absoluteBoundingBox.y - before.y) < 0.01 && health(W, A, 'stray'), back && [back.absoluteBoundingBox, before])
  }

  // 15b. A pinned frame that was hidden: an edit inside it made while the scan after un-hiding is still running is not missed.
  {
    const W = makeWorld({ asyncDelay: 30 }); const S = scene(W); const A = W.addPlugin('A'); await A.send('init', undefined, 500)
    await A.select([S.icon], 500); await A.send('mark', { value: 'no', component: true }, 2000) // component choices in use: the scan waits per instance
    W.user(() => { S.screen.visible = false }); await W.run(500)
    await A.select([S.screen], 2000); await A.send('overlay', undefined, 5000)
    W.user(() => { S.screen.visible = true }); await W.run(100)
    W.user(() => { S.edit.name = 'State layer' }) // an instance named like a state layer is not tappable
    await W.run(20000)
    report('an edit made while the scan after un-hiding runs is seen', !rect(W, 'State layer') && !rect(W, 'Edit') && !!rect(W, 'Send') && health(W, A, 'mid-scan edit'), names(W))
  }

  // 16. A component set says what its variants get.
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const set = new W.N('COMPONENT_SET', 'Button', { w: 300, h: 100, key: 'k-set' }); W.page.appendChild(set)
    const v = new W.N('COMPONENT', 'Size=Small', { w: 80, h: 32, key: 'k-v1' }); set.appendChild(v); v.appendChild(new W.N('RECTANGLE', 'State layer', { w: 80, h: 32 }))
    await A.select([set]); await W.run(300)
    report('a component set with tappable variants reads "auto (on)"', A.selected().auto === 'tappable' && A.selected().mark === '' && health(W, A, 'set auto'), A.selected())
  }
  summary()
})().catch((e) => { console.log('ISSUE harness crashed', e && e.stack || e) })
