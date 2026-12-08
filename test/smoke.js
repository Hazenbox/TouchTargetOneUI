// Drives the built plugin (code.js) through the things a designer does, against the Figma mock.
// Run with: npm run smoke
const { makeWorld, button } = require('./figma-mock')
let pass = 0, fail = 0
const check = (name, ok, detail) => { if (ok) pass++; else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)) } }
const errors = (W) => W.posted.filter((m) => m.type === 'tt:error').map((m) => m.message)
const rects = (W) => (W.overlays()[0] ? W.overlays()[0].children : [])
const sizeOf = (W, name) => { const r = rects(W).find((x) => x.name.indexOf(name + ' ·') === 0); return r ? [r.width, r.height] : null }

function scene(W) {
  const screen = new W.N('FRAME', 'Screen', { w: 390, h: 844, x: 1000, y: 0 })
  W.page.appendChild(screen)
  const toolbar = new W.N('FRAME', 'Toolbar', { w: 358, h: 48, x: 16, y: 100 })
  screen.appendChild(toolbar)
  const edit = button(W, 'Edit', { w: 20, h: 20, x: 100, y: 14 })
  const del = button(W, 'Delete', { w: 20, h: 20, x: 124, y: 14 })
  const send = button(W, 'Send', { w: 80, h: 32, x: 260, y: 8 })
  toolbar.appendChild(edit); toolbar.appendChild(del); toolbar.appendChild(send)
  // An icon with no state layer: not tappable.
  const icon = new W.N('INSTANCE', 'Icon', { w: 20, h: 20, x: 10, y: 14, main: { key: 'k-icon', name: 'Icon', parent: null } })
  icon.appendChild(new W.N('VECTOR', 'Vector', { w: 16, h: 16 }))
  toolbar.appendChild(icon)
  // A card (no state layer of its own) holding a slot with a nav item three levels down.
  const card = new W.N('INSTANCE', 'Card', { w: 300, h: 200, x: 16, y: 300, main: { key: 'k-card', name: 'Card', parent: null } })
  const slot = new W.N('SLOT', 'Slot', { w: 300, h: 120, x: 0, y: 40 })
  const inner = new W.N('FRAME', 'Inner', { w: 300, h: 60, x: 0, y: 0 })
  const nav = button(W, 'Nav item', { w: 24, h: 24, x: 20, y: 18 })
  const avatar = button(W, 'Avatar', { w: 32, h: 32, x: 200, y: 14, stateVisible: false })
  inner.appendChild(nav); inner.appendChild(avatar); slot.appendChild(inner); card.appendChild(slot); screen.appendChild(card)
  // A detached button: a plain frame with a state layer directly inside.
  const detached = new W.N('FRAME', 'Detached button', { w: 60, h: 30, x: 16, y: 600 })
  detached.appendChild(new W.N('RECTANGLE', 'state-layer', { w: 60, h: 30 }))
  screen.appendChild(detached)
  return { screen, toolbar, edit, del, send, icon, card, slot, inner, nav, avatar, detached }
}

;(async () => {
  // 1. Start-up and Show with nothing selected
  let W = makeWorld()
  await W.send('init')
  check('init posts a state', !!W.lastState())
  check('init has no error', errors(W).length === 0, errors(W))
  await W.send('overlay')
  check('Show with nothing selected explains itself', W.lastState().message === 'Select a frame first.' && !W.lastState().overlayOn, W.lastState())
  check('no overlay drawn', W.overlays().length === 0)

  // 2. Show on a screen: nested, slot, hidden state layer, detached
  const S = scene(W)
  await W.select([S.screen])
  await W.send('overlay')
  check('Show turns on', W.lastState().overlayOn === true, W.lastState())
  const names = rects(W).map((r) => r.name.split(' ·')[0]).sort()
  check('finds exactly the tappable layers', JSON.stringify(names) === JSON.stringify(['Avatar', 'Delete', 'Detached button', 'Edit', 'Nav item', 'Send']), names)
  check('default size is iOS 44', JSON.stringify(sizeOf(W, 'Edit')) === '[44,44]', sizeOf(W, 'Edit'))
  const e = rects(W).find((r) => r.name.indexOf('Edit ·') === 0), d = rects(W).find((r) => r.name.indexOf('Delete ·') === 0)
  check('close icons both full and not overlapping', e.x + e.width <= d.x + 0.01 && /full$/.test(e.name) && /full$/.test(d.name), [e.name, d.name, e.x, e.width, d.x])
  check('wide button only grows in height', JSON.stringify(sizeOf(W, 'Send')) === '[80,44]', sizeOf(W, 'Send'))

  // 3. Pinned: clicking an inner layer keeps every target
  const before = rects(W).length
  const overlayId = W.overlays()[0].id
  await W.select([S.nav])
  check('targets stay when an inner layer is clicked', rects(W).length === before && W.overlays()[0].id === overlayId, rects(W).length)
  const selMsg = W.posted.filter((m) => m.type === 'tt:selected').slice(-1)[0]
  check('pickers follow the clicked layer', selMsg && selMsg.selected.count === 1 && selMsg.selected.auto === 'tappable' && selMsg.selected.platformAuto === 'ios' && selMsg.selected.platform === '', selMsg && selMsg.selected)

  // 4. Size: Android on the screen, nested layers follow, a nested frame picks its own
  await W.select([S.screen])
  await W.send('size', { value: 'android' })
  check('Android picked on the screen resizes every target', JSON.stringify(sizeOf(W, 'Edit')) === '[48,48]' && JSON.stringify(sizeOf(W, 'Nav item')) === '[48,48]', [sizeOf(W, 'Edit'), sizeOf(W, 'Nav item')])
  check('picker shows the pick on the screen', W.lastState().selected.platform === 'android', W.lastState().selected)
  await W.select([S.nav])
  const nested = W.posted.filter((m) => m.type === 'tt:selected').slice(-1)[0].selected
  check('nested layer shows auto (Android)', nested.platform === '' && nested.platformAuto === 'android', nested)
  await W.select([S.toolbar])
  await W.send('size', { value: 'ios' })
  check('a nested frame can pick its own', JSON.stringify(sizeOf(W, 'Edit')) === '[44,44]' && JSON.stringify(sizeOf(W, 'Nav item')) === '[48,48]', [sizeOf(W, 'Edit'), sizeOf(W, 'Nav item')])
  await W.send('size', { value: '' })
  check('back to auto follows the screen again', JSON.stringify(sizeOf(W, 'Edit')) === '[48,48]', sizeOf(W, 'Edit'))

  // 5. This layer / This component
  await W.select([S.send])
  await W.send('mark', { value: 'no', component: false })
  check('off on one layer removes its target', !sizeOf(W, 'Send') && rects(W).length === before - 1, rects(W).map((r) => r.name))
  await W.send('mark', { value: '', component: false })
  check('auto brings it back', !!sizeOf(W, 'Send'))
  await W.select([S.icon])
  await W.send('mark', { value: 'yes', component: true })
  check('on for a component adds its copies', !!sizeOf(W, 'Icon'), rects(W).map((r) => r.name))
  await W.send('mark', { value: '', component: true })
  check('auto for the component removes them again', !sizeOf(W, 'Icon'))

  // 6. Live redraw settles, and follows a real change
  const idBefore = W.overlays()[0].id
  const rectIds = () => rects(W).map((r) => r.id).join(',')
  const idsBefore = rectIds()
  await W.nodechange(); await W.nodechange()
  check('nothing is redrawn when nothing changed', W.overlays()[0].id === idBefore && W.overlays().length === 1 && rectIds() === idsBefore)
  S.send.width = 20
  await W.nodechange([W.changed(S.send, ['width'])])
  check('a resized layer updates its target in place', JSON.stringify(sizeOf(W, 'Send')) === '[48,48]' && W.overlays()[0].id === idBefore && rectIds() === idsBefore, sizeOf(W, 'Send'))

  // 7. Hide, undo leftovers, close
  await W.send('overlay')
  check('Hide removes the overlay', W.overlays().length === 0 && W.lastState().overlayOn === false)
  await W.select([S.screen])
  await W.send('overlay')
  const tag = W.overlays()[0].getPluginData('tt-overlay')
  await W.send('overlay')
  const back = W.figma.createFrame(); back.setPluginData('tt-overlay', tag); W.page.appendChild(back)
  await W.nodechange()
  check('an overlay brought back by undo is cleared', W.overlays().length === 0, W.overlays().length)
  const other = W.figma.createFrame(); other.setPluginData('tt-overlay', 'someone-else:1'); W.page.appendChild(other)
  await W.select([S.screen]); await W.send('overlay'); await W.send('overlay')
  check("another person's overlay is left alone", W.overlays().length === 1 && W.overlays()[0] === other)
  other.remove()

  // 8. Containers: add, check, remove
  await W.select([S.toolbar])
  const kids = S.toolbar.children.map((c) => c.name).join(',')
  await W.send('apply')
  const added = W.lastState().message
  const wrapped = S.toolbar.children.filter((c) => c.getPluginData('tt-wrapper')).length
  check('Add wraps the small tappable layers only', wrapped === 3 && /^3 containers added in "Toolbar"/.test(added), [wrapped, added])
  check('container size follows the platform', S.toolbar.children.find((c) => c.getPluginData('tt-wrapper')).minWidth === 48, S.toolbar.children.map((c) => c.minWidth))
  await W.send('apply')
  check('Add twice does not double wrap', S.toolbar.children.filter((c) => c.getPluginData('tt-wrapper')).length === 3 && /^0 containers added/.test(W.lastState().message), W.lastState().message)
  await W.send('size', { value: 'ios' })
  check('containers follow a platform change', S.toolbar.children.filter((c) => c.getPluginData('tt-wrapper')).every((c) => c.minWidth === 44 && c.minHeight === 44) && /3 containers resized/.test(W.lastState().message), [S.toolbar.children.map((c) => c.minWidth), W.lastState().message])
  await W.send('size', { value: '' })
  await W.send('remove')
  check('Remove restores the layer order', S.toolbar.children.map((c) => c.name).join(',') === kids && /^3 containers removed/.test(W.lastState().message), [S.toolbar.children.map((c) => c.name), W.lastState().message])
  await W.select([S.card])
  await W.send('apply')
  check('layers inside a component are skipped with a reason', /0 containers added/.test(W.lastState().message) && /inside a component/.test(W.lastState().message), W.lastState().message)

  // 9. The pinned frame disappears
  await W.select([S.screen]); await W.send('overlay')
  const goneId = S.screen.id
  S.screen.remove()
  await W.nodechange([W.deleted({ id: goneId })])
  check('a deleted frame hides its targets and says so', W.overlays().length === 0 && W.lastState().overlayOn === false && /gone/.test(W.lastState().message || ''), W.lastState())
  check('whole run without errors', errors(W).length === 0, errors(W))

  // 9a. Live updates: a move is light, structural changes are noticed, undo is repaired
  W = makeWorld()
  await W.send('init')
  let L = scene(W)
  await W.select([L.screen]); await W.send('overlay')
  const calls = { boxes: 0, created: 0, data: 0 }
  const proto = W.N.prototype
  const boxGet = Object.getOwnPropertyDescriptor(proto, 'absoluteBoundingBox').get
  Object.defineProperty(proto, 'absoluteBoundingBox', { get() { calls.boxes++; return boxGet.call(this) } })
  const gpd = proto.getPluginData; proto.getPluginData = function (k) { calls.data++; return gpd.call(this, k) }
  const mk = W.figma.createRectangle; W.figma.createRectangle = () => { calls.created++; return mk() }
  const reset = () => Object.keys(calls).forEach((k) => (calls[k] = 0))
  const frameId = W.overlays()[0].id
  const tapCount = rects(W).length
  const editRect = rects(W).find((r) => r.name.indexOf('Edit ·') === 0)
  const start = { x: editRect.x, id: editRect.id }

  reset()
  L.edit.x -= 30
  await W.nodechange([W.moved(L.edit)])
  // Edit moved away from Delete, so its target is centred on it again: 12 either side of the 20px icon.
  const editBox = boxGet.call(L.edit), frameBox = boxGet.call(W.overlays()[0])
  check('a move shifts the same target, nothing is recreated', editRect.id === start.id && editRect.x !== start.x && frameBox.x + editRect.x === editBox.x - 12 && calls.created === 0 && W.overlays()[0].id === frameId, [editRect.x, start.x, frameBox.x, editBox.x, calls])
  check('a move reads positions only, not the whole frame', calls.boxes <= tapCount + 2 && calls.data <= tapCount * 4, [calls, tapCount])

  // The plugin's own drawing is reported back by Figma: that must not start more work.
  reset()
  await W.nodechange([W.changed(editRect, ['x', 'y'])])
  check("reports about the plugin's own drawing are ignored", calls.boxes === 0 && calls.data === 0, calls)

  // Reordering inside the frame keeps the same layers.
  reset()
  L.toolbar.insertChild(0, L.send)
  await W.nodechange([W.changed(L.send, ['parent'])])
  check('reordering does not recreate targets', calls.created === 0 && rects(W).length === tapCount, [calls, rects(W).length])

  // A layer renamed to "State layer" turns its component tappable: needs a full look.
  const vec = L.icon.children[0]; vec.name = 'State layer'
  await W.nodechange([W.changed(vec, ['name'])])
  check('a structural change is picked up', !!sizeOf(W, 'Icon') && rects(W).length === tapCount + 1, rects(W).map((r) => r.name))
  vec.name = 'Vector'
  await W.nodechange([W.changed(vec, ['name'])])
  check('and undone again', !sizeOf(W, 'Icon') && rects(W).length === tapCount)

  // Undo long after drawing: a target is deleted, another is put back to an old place.
  await W.wait(900)
  const victim = rects(W).find((r) => r.name.indexOf('Send ·') === 0)
  const victimId = victim.id
  victim.remove()
  const moved = rects(W).find((r) => r.name.indexOf('Edit ·') === 0); const rightX = moved.x; moved.x = rightX + 99
  await W.nodechange([W.deleted({ id: victimId }), W.changed(moved, ['x'])])
  check('undo damage to the targets is repaired', !!sizeOf(W, 'Send') && moved.x === rightX && rects(W).length === tapCount, [rects(W).length, moved.x, rightX])

  // The settle scan after a pause finds anything a light pass missed.
  const sneaky = button(W, 'Sneaky', { w: 24, h: 24, x: 300, y: 700 }); L.screen.appendChild(sneaky)
  await W.nodechange([W.moved(L.edit)])
  check('a light pass alone does not see a new layer', !sizeOf(W, 'Sneaky'))
  await W.wait(1700)
  check('the look after a pause does', !!sizeOf(W, 'Sneaky'), rects(W).map((r) => r.name))
  check('live run without errors', errors(W).length === 0, errors(W))
  proto.getPluginData = gpd; Object.defineProperty(proto, 'absoluteBoundingBox', { get: boxGet })

  // 9a2. A long drag, bursts of reports, and what undo can do to the overlay
  W = makeWorld()
  await W.send('init')
  L = scene(W)
  await W.select([L.screen]); await W.send('overlay')
  const dragRect = rects(W).find((r) => r.name.indexOf('Send ·') === 0)
  // Reports keep arriving every 30 ms for a second: the target must follow along, not wait for the end.
  let followed = 0, lastX = dragRect.x
  for (let i = 0; i < 30; i++) {
    L.send.x -= 2
    W.page.fire([W.moved(L.send)])
    await W.wait(30)
    if (dragRect.x !== lastX) { followed++; lastX = dragRect.x }
  }
  check('targets follow during a long drag', followed >= 5, followed)
  await W.wait(200)

  // A burst of structural reports must not queue one full scan each.
  let scans = 0
  const realGet = W.figma.getNodeByIdAsync; W.figma.getNodeByIdAsync = async (id) => { scans++; return realGet(id) }
  for (let i = 0; i < 20; i++) { W.page.fire([W.changed(L.icon, ['name'])]); await W.wait(8) }
  await W.wait(300)
  check('a burst of reports is merged into a few passes', scans > 0 && scans <= 5, scans)
  W.figma.getNodeByIdAsync = realGet

  // Undo moves the whole overlay, and brings back a target we had removed.
  await W.wait(900)
  const ov = W.overlays()[0]; const ox = ov.x
  const before2 = rects(W).length
  ov.x = ox - 100
  const ghost = W.figma.createRectangle(); ghost.name = 'ghost'; ov.appendChild(ghost)
  await W.nodechange([W.changed(ov, ['x']), { id: ghost.id, type: 'CREATE', origin: 'LOCAL', node: ghost }])
  check('a moved overlay is put back and a ghost target removed', ov.x === ox && rects(W).length === before2 && !rects(W).some((r) => r.name === 'ghost'), [ov.x, ox, rects(W).map((r) => r.name)])

  // A wrapped layer dragged out of its container must not keep the container as its target.
  await W.select([L.toolbar]); await W.send('apply')
  const wrap = L.edit.parent
  check('edit is wrapped', !!wrap.getPluginData('tt-wrapper'))
  L.toolbar.appendChild(L.edit); L.edit.x = 200
  await W.nodechange([W.changed(L.edit, ['parent']), W.moved(L.edit)])
  const et = rects(W).find((r) => r.name.indexOf('Edit ·') === 0)
  check('a layer dragged out of its container gets its own target again', et && et.width === 44 && et.height === 44, et && [et.width, et.height])

  // A frame growing to screen size stops being a control (looked at in full, not on the light path).
  const tap = new W.N('FRAME', 'Tap area', { w: 300, h: 500, x: 20, y: 250, reactions: [{ trigger: { type: 'ON_CLICK' } }] })
  L.screen.appendChild(tap)
  await W.nodechange()
  check('a small tap frame is a target', !!sizeOf(W, 'Tap area'))
  tap.width = 330
  await W.nodechange([W.changed(tap, ['width'])])
  check('grown to screen size, it no longer is', !sizeOf(W, 'Tap area'), rects(W).map((r) => r.name))
  check('drag and undo run without errors', errors(W).length === 0, errors(W))
  await W.send('overlay')

  // 9b. Two people showing targets on one page must not chase each other
  W = makeWorld()
  await W.send('init')
  let P = scene(W)
  await W.select([P.screen]); await W.send('overlay')
  const mine = W.overlays()[0]
  const theirs = W.figma.createFrame(); theirs.setPluginData('tt-overlay', 'another-run'); W.page.appendChild(theirs)
  for (let i = 0; i < 4; i++) await W.nodechange()
  const order = W.page.children.map((n) => n.id).join(',')
  await W.nodechange()
  check("no chasing another person's targets", W.page.children.map((n) => n.id).join(',') === order && W.overlays().length === 2 && W.overlays().indexOf(mine) >= 0, W.overlays().length)
  const design = new W.N('FRAME', 'New frame', { w: 50, h: 50 }); W.page.appendChild(design)
  await W.nodechange()
  check('targets are lifted back above new design layers', W.page.children.indexOf(mine) > W.page.children.indexOf(design))
  // Undo brings back an older copy of the targets
  const copy = W.figma.createFrame(); copy.setPluginData('tt-overlay', mine.getPluginData('tt-overlay')); W.page.appendChild(copy)
  await W.nodechange()
  check('an older copy brought back by undo is removed', W.overlays().filter((n) => n.getPluginData('tt-overlay') === mine.getPluginData('tt-overlay')).length === 1)
  check('two-person run without errors', errors(W).length === 0, errors(W))

  // 9c. Loose buttons on the page, a screen template, and a tap-anywhere screen
  W = makeWorld()
  await W.send('init')
  const b1 = button(W, 'Loose A', { w: 24, h: 24, x: 0, y: 2000 }), b2 = button(W, 'Loose B', { w: 24, h: 24, x: 28, y: 2000 })
  W.page.appendChild(b1); W.page.appendChild(b2)
  await W.select([b1, b2]); await W.send('overlay')
  const la = rects(W).find((r) => r.name.indexOf('Loose A') === 0), lb = rects(W).find((r) => r.name.indexOf('Loose B') === 0)
  check('loose buttons on the page do not overlap', la && lb && la.x + la.width <= lb.x + 0.01 && la.width === 44 && lb.width === 44, la && lb && [la.x, la.width, lb.x, lb.width])
  await W.send('overlay')
  const template = new W.N('INSTANCE', 'Screen template', { w: 390, h: 800, x: 3000, y: 0, main: { key: 'k-tpl', name: 'Screen template', parent: null } })
  const row = new W.N('FRAME', 'Row', { w: 358, h: 40, x: 16, y: 100 })
  row.appendChild(new W.N('RECTANGLE', 'State layer', { w: 358, h: 40 }))
  template.appendChild(row); W.page.appendChild(template)
  const tapScreen = new W.N('FRAME', 'Tap anywhere', { w: 390, h: 800, x: 16, y: 200, reactions: [{ trigger: { type: 'ON_CLICK' } }] })
  const board = new W.N('FRAME', 'Board', { w: 2000, h: 2000, x: 5000, y: 0 }); board.appendChild(tapScreen); W.page.appendChild(board)
  await W.select([template, board]); await W.send('overlay')
  const got = rects(W).map((r) => r.name.split(' ·')[0]).sort()
  check('a screen template is not one big target; its row is', JSON.stringify(got) === JSON.stringify(['Row']), got)
  check('loose and template run without errors', errors(W).length === 0, errors(W))

  // 9d. A leftover from an earlier run is cleared at start-up; the window follows the panel height
  W = makeWorld({ storage: { 'touch-target-sessions-v1': ['old-run'] }, before: (w) => { const f = new w.N('FRAME', 'old overlay'); f.setPluginData('tt-overlay', 'old-run'); w.page.appendChild(f) } })
  await W.send('init')
  check('a leftover overlay from an earlier run is cleared', W.overlays().length === 0, W.overlays().length)
  check('this run is remembered for next time', (W.figma.clientStorage._s['touch-target-sessions-v1'] || []).length === 2)
  await W.send('resize', { height: 331.4 })
  check('the window fits the panel', JSON.stringify(W.figma.ui.size) === '[280,332]' && errors(W).length === 0, W.figma.ui.size)
  // Dragging the corner: wider and taller is kept; never shorter than the panel; remembered for next time.
  await W.send('drag', { width: 420, height: 500 })
  check('dragging the corner resizes the window', JSON.stringify(W.figma.ui.size) === '[420,500]', W.figma.ui.size)
  await W.send('drag', { width: 100, height: 50, done: true })
  check('the window never gets smaller than the panel', JSON.stringify(W.figma.ui.size) === '[240,332]', W.figma.ui.size)
  await W.wait(20)
  check('the size is remembered', JSON.stringify(W.figma.clientStorage._s['touch-target-window-v1']) === '{"w":240,"extra":0}', W.figma.clientStorage._s['touch-target-window-v1'])
  const scr2 = new W.N('FRAME', 'Screen', { w: 390, h: 844 }); W.page.appendChild(scr2)
  const one = button(W, 'One', { w: 24, h: 24, x: 100, y: 100 }); scr2.appendChild(one)
  await W.select([scr2]); await W.send('overlay')
  const postedBefore = W.posted.length
  one.x = 300
  await W.nodechange([W.moved(one)])
  check('a plain move sends nothing to the panel', W.posted.length === postedBefore, W.posted.slice(postedBefore))
  await W.send('overlay')

  // 10. A library component that cannot be loaded must not break anything
  W = makeWorld()
  await W.send('init')
  const scr = new W.N('FRAME', 'Screen', { w: 390, h: 844 }); W.page.appendChild(scr)
  const broken = button(W, 'Broken', { w: 24, h: 24, x: 40, y: 40, mainThrows: true }); scr.appendChild(broken)
  const fine = button(W, 'Fine', { w: 24, h: 24, x: 200, y: 40 }); scr.appendChild(fine)
  await W.select([fine]); await W.send('mark', { value: 'no', component: true }) // makes the plugin look up components
  await W.select([scr]); await W.send('overlay')
  check('unreachable component does not break Show', errors(W).length === 0 && W.lastState().overlayOn && !!sizeOf(W, 'Broken') && !sizeOf(W, 'Fine'), [errors(W), rects(W).map((r) => r.name)])

  // 11. Page switch and close
  W.figma.currentPage = W.page2
  W.handlers.currentpagechange.forEach((f) => f()); await W.wait(60)
  check('switching page clears the overlay', W.page.children.filter((n) => n.getPluginData('tt-overlay')).length === 0)
  W.figma.currentPage = W.page
  await W.select([scr]); await W.send('overlay')
  W.handlers.close.forEach((f) => f())
  check('closing the plugin removes the overlay', W.overlays().length === 0)

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(2) })
