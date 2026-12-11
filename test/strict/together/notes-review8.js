// Checks for the second review of the OneUI notes: a library that never answers, asking again later, an older
// version's targets layer that a teammate still has open, modes taken off the targets layer, the text style's line
// height, and a note picked up by someone whose fonts differ.
const { lib, ONEUI, world, notesOf } = require('./notes-common')
const copy = (o) => JSON.parse(JSON.stringify(o))
const textOf = (note) => note.children.find((c) => c.type === 'TEXT')
const vectorsOf = (W) => { const o = W.overlays()[0]; return o ? o.children.filter((n) => n.type === 'VECTOR') : [] }
const bound = (paint) => !!(paint && paint.boundVariables && paint.boundVariables.color)
const jio = [{ family: 'Inter', style: 'Regular' }, { family: 'Inter', style: 'Bold' }, { family: 'JioType Var', style: 'Regular' }, { family: 'JioType Var', style: 'Bold' }]

;(async () => {
  {
    // 1, 2: Figma never answers about the library. The panel must not wait a call at a time, and the notes come
    // with fixed colours; once Figma answers again, the next Add uses the tokens.
    const library = Object.assign(copy(ONEUI), { hangs: true })
    const W = lib.makeWorld({ library }); const S = world(W)
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay')
    const t0 = W.clock.now
    await A.select([S.row]); await A.send('apply'); await W.run(20000)
    const note = notesOf(W)[0]
    lib.report('library never answers: Add finishes within one wait (about 12 s), with the note in fixed colours', !!note && !bound(note.fills[0]) && W.clock.now - t0 <= 21000 && lib.health(W, A, 'hang'), { note: !!note, waited: W.clock.now - t0 })
    lib.report('...and the panel says Figma was slow, not that the library is missing', /slow to answer/.test(A.shown()) && !/not available/.test(A.shown()), A.shown())
    library.hangs = false
    await W.run(61000)
    await A.select([S.row]); await A.send('apply'); await W.run(5000)
    const again = notesOf(W)[0]
    lib.report('...a minute later, with Figma answering, Add again: the note now uses the tokens', !!again && bound(again.fills[0]) && lib.health(W, A, 'retry'), { bound: again && bound(again.fills[0]), shown: A.shown() })
  }
  {
    // 4: a teammate still has an older version open, with targets shown and a layer of their own dropped in it.
    const W = lib.makeWorld({ library: ONEUI })
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    screen.appendChild(lib.button(W, 'Send', { w: 24, h: 24, x: 20, y: 100 }))
    const old = new W.N('FRAME', 'Touch targets (overlay, removed when the plugin closes)', { w: 390, h: 844, x: 1000, y: 0, data: { 'tt-overlay': 'steammate01' } })
    old.appendChild(new W.N('RECTANGLE', 'Send · 44×44 · full', { w: 44, h: 44, x: 10, y: 90 }))
    const mine = new W.N('FRAME', 'Sticker', { w: 50, h: 50, x: 300, y: 600 }); old.appendChild(mine)
    W.page.appendChild(old)
    const A = W.addPlugin('A'); await A.send('init'); await W.run(3000)
    const b = mine.absoluteBoundingBox
    lib.report('older version\'s layer: the teammate\'s own layer is kept on the page, where it was', !mine.removed && mine.parent === W.page && b.x === 1300 && b.y === 600, { parent: mine.parent && mine.parent.name, b })
    lib.report('...and the screen its targets were on is shown by this version, so the targets stay (panel: Hide)', old.removed && A.state().overlayOn && W.overlays().length === 1 && W.rectsOf().length >= 1 && lib.health(W, A, 'convert'), { on: A.state().overlayOn, rects: W.rectsOf().length })
  }
  {
    // A screen inside a section: only that screen is shown again, not the whole section. Then Hide: nothing old left.
    const W = lib.makeWorld({ library: ONEUI })
    const sec = new W.N('SECTION', 'Flows', { w: 2000, h: 1000, x: 0, y: 0 }); W.page.appendChild(sec)
    const one = new W.N('FRAME', 'One', { w: 390, h: 844, x: 50, y: 50 }); W.attach(sec, one)
    const two = new W.N('FRAME', 'Two', { w: 390, h: 844, x: 600, y: 50 }); W.attach(sec, two)
    one.appendChild(lib.button(W, 'Go', { w: 24, h: 24, x: 20, y: 100 }))
    two.appendChild(lib.button(W, 'Back', { w: 24, h: 24, x: 20, y: 100 }))
    const old = new W.N('FRAME', 'Touch targets (overlay, removed when the plugin closes)', { w: 390, h: 844, x: 50, y: 50, data: { 'tt-overlay': 'steammate02' } })
    old.appendChild(new W.N('RECTANGLE', 'Go · 44×44 · full', { w: 44, h: 44, x: 10, y: 90 }))
    W.page.appendChild(old)
    const A = W.addPlugin('A'); await A.send('init'); await W.run(3000)
    const st = W.overlays()[0] ? W.overlays()[0].getSharedPluginData('touchtargets', 'overlay') : ''
    lib.report('older layer over a screen in a section: that screen is shown again, not the section', old.removed && st.indexOf(one.id) >= 0 && st.indexOf(sec.id) < 0 && st.indexOf(two.id) < 0 && lib.health(W, A, 'section'), st)
    await A.select([one]); await A.send('overlay'); await W.run(2000)
    lib.report('...Hide then leaves nothing of either version on the page', W.overlays().length === 0 && W.page.children.every((n) => !/Touch targets/.test(n.name)) && lib.health(W, A, 'hide'), W.page.children.map((n) => n.name))
  }
  {
    // 5: the modes are taken off the targets layer (undo, or a teammate): they are put back, and setting them does
    // not start an endless redraw.
    const W = lib.makeWorld({ library: ONEUI, modeChangeProp: 'explicitVariableModes' }); const S = world(W)
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay')
    await A.select([S.row]); await A.send('apply'); await W.run(3000)
    const ov = W.overlays()[0]
    const count = () => Object.keys(ov.explicitVariableModes || {}).length
    const before = count()
    W.user(() => { for (const id of Object.keys(ov.explicitVariableModes)) ov.clearExplicitVariableModeForCollection({ id }) })
    await W.run(4000)
    lib.report('modes taken off the targets layer are put back', before === 4 && count() === 4 && lib.health(W, A, 'modes'), { before, after: count() })
    const ev = W.stats.events
    await W.run(30000)
    lib.report('...and then the plugin is quiet (no endless redraw)', W.stats.events === ev, { before: ev, after: W.stats.events })
  }
  {
    // 6: the library text style has a 24 px line height: the note is placed again with its real height, and its
    // connector still meets its middle.
    const library = copy(ONEUI); library.styles['a01bfce431c435be9513b6dc40a3143c281a5234'].lineHeight = 24
    const W = lib.makeWorld({ library }); const S = world(W)
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay')
    await A.select([S.row]); await A.send('apply'); await W.run(1000) // before the later settle pass, which would hide a missing re-place
    const note = notesOf(W)[0]
    const nb = note && note.absoluteBoundingBox
    // The connector is the line with an end on the note's edge (the arrow head sits at the copy).
    const endsOf = (v) => { const p = v.vectorPaths[0].data.split(/ (?=[ML])/).map((c) => c.split(' ').slice(1).map(Number)); return [p[0], p[p.length - 1]].map(([x, y]) => ({ x: v.absoluteBoundingBox.x + x, y: v.absoluteBoundingBox.y + y })) }
    const onEdge = (e) => nb && (Math.abs(e.x - nb.x) <= 1 || Math.abs(e.x - nb.x - nb.width) <= 1)
    const atNote = vectorsOf(W).map(endsOf).flat().find(onEdge)
    const sy = atNote ? atNote.y : null
    const mid = nb ? nb.y + nb.height / 2 : null
    lib.report('style with a 24 px line height: the connector leaves the note at its middle', !!note && textOf(note)._misc.lineHeight.value === 24 && sy !== null && Math.abs(sy - mid) <= 1 && lib.health(W, A, 'line height'), { sy, mid, h: nb && nb.height })
  }
  {
    // 8: A has JioType and draws the notes; B has JioType installed (not yet loaded), then C has no JioType at all.
    const W = lib.makeWorld({ library: Object.assign(copy(ONEUI), { styles: { 'a01bfce431c435be9513b6dc40a3143c281a5234': { name: 'body/XS/low', fontName: { family: 'JioType Var', style: 'Regular' } } } }) })
    const S = world(W)
    const A = W.addPlugin('A', { fonts: jio }); await A.send('init')
    await A.select([S.screen]); await A.send('overlay')
    await A.select([S.row]); await A.send('apply'); await W.run(4000)
    const words = textOf(notesOf(W)[0]).characters
    A.close(); await W.run(1000)
    const B = W.addPlugin('B', { fonts: jio }); await B.send('init'); await W.run(5000)
    lib.report('a teammate with JioType picks up the notes: no unloaded-font error, same words', notesOf(W).length === 1 && textOf(notesOf(W)[0]).characters === words && lib.health(W, B, 'fonts B'), { notes: notesOf(W).length })
    B.close(); await W.run(1000)
    const C = W.addPlugin('C'); await C.send('init'); await W.run(5000)
    lib.report('a teammate without JioType picks them up: no error, the note keeps its words', notesOf(W).length === 1 && textOf(notesOf(W)[0]).characters === words && lib.health(W, C, 'fonts C'), { notes: notesOf(W).length })
  }
  lib.summary()
})()
