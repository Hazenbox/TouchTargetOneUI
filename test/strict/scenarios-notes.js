// Notes beside the screen when Add cannot put a container inside an instance:
// "Container touch targets can't be applied to an instance. Apply on <Component>."
const lib = require('./lib')
const { button, report, summary, health } = lib

/** The OneUI Foundations library as the Jio OneUI file has it (keys from the diagnostic). Note tests use it unless they say not to. */
const ONEUI = {
  variables: {
    '093ec62b042dd50ce6f58d33b90ee5a2f629e632': { name: 'colour/surface/surface', collection: 'k-brand' },
    '40daa2243173c0b739b64bbd2657b891d7932103': { name: 'colour/content/medium', collection: 'k-brand' },
    '6e80f29db4b01368e0b4c490b5d15e8199f83c11': { name: 'dimensions/spacings/3', collection: 'k-brand' },
    '5e62011e1d1ee0e658b652004222f3ef68c4ec59': { name: 'dimensions/spacings/2-5', collection: 'k-brand' },
    'k-app-var': { name: 'Appearance/any', collection: '78bba76028eed9d021e6fba2844aac06108aae9b' },
    'k-surf-var': { name: 'Surface/any', collection: '367c97792c88ab4f266c9e8ee5d0dfc7bc5b1ba0' },
    'k-range-var': { name: 'Range/any', collection: 'bf11f46cc58cb243339e1bd1df4e8cad3fbfc0c8' },
    'k-1200-var': { name: 'Parent/any', collection: '25e11885c839544ec877592b3466f3a3baf67e7c' },
  },
  collections: {
    'k-brand': { name: '15 Brand', modes: ['Jio'] },
    '78bba76028eed9d021e6fba2844aac06108aae9b': { name: '01 Appearance', modes: ['neutral', 'primary', 'warning', 'negative'] },
    '367c97792c88ab4f266c9e8ee5d0dfc7bc5b1ba0': { name: '03 Surface', modes: ['default', 'ghost', 'subtle', 'bold'] },
    'bf11f46cc58cb243339e1bd1df4e8cad3fbfc0c8': { name: '16 Parent range', modes: ['2500-1300', '1200-100'] },
    '25e11885c839544ec877592b3466f3a3baf67e7c': { name: '18 Parent >1200', modes: ['2500', '2400'] },
  },
  styles: { 'a01bfce431c435be9513b6dc40a3143c281a5234': { name: 'body/XS/low', fontName: { family: 'Inter', style: 'Regular' } } },
}
const makeWorld = (o = {}) => lib.makeWorld(Object.assign({ library: ONEUI }, o))

const LEAD = "Container touch targets can't be applied to an instance. Apply on "
const overlay = (W) => W.overlays()[0]
const noteFrames = (W) => (overlay(W) ? overlay(W).children.filter((n) => n.type === 'FRAME' && n.name.indexOf('Touch target note') === 0) : [])
const vectors = (W) => (overlay(W) ? overlay(W).children.filter((n) => n.type === 'VECTOR') : [])
const textOf = (note) => note.children[0]
const box = (n) => { const b = n.absoluteBoundingBox; return { x: b.x, y: b.y, w: b.width, h: b.height } }
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * A phone screen whose header is a copy of a local "PrimaryNav" component: a row of three small icon
 * buttons inside it. A second copy, of a library "Toolbar", sits lower down. One loose button is free.
 */
function world(o = {}) {
  const W = makeWorld()
  const page2 = W.page2
  // The main component lives on another page of this file.
  const nav = new W.N('COMPONENT', 'PrimaryNav', { w: 390, h: 56, x: 0, y: 0 })
  W.attach(page2, nav)
  const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 })
  W.page.appendChild(screen)
  const header = new W.N('INSTANCE', 'PrimaryNav', { w: 390, h: 56, x: 0, y: 44, main: nav })
  const row = new W.N('FRAME', 'Row 1', { w: 120, h: 40, x: 260, y: 8 })
  W.attach(header, row)
  for (let i = 0; i < 3; i++) W.attach(row, button(W, 'Icon ' + i, { w: 24, h: 24, x: i * 40, y: 8 }))
  screen.appendChild(header)
  const set = { type: 'COMPONENT_SET', name: 'Toolbar', key: 'k-tb', parent: null }
  const libMain = { type: 'COMPONENT', name: 'Size=Small', key: 'k-tb-s', remote: true, id: 'lib:1', parent: set, removed: false }
  const toolbar = new W.N('INSTANCE', 'Toolbar', { w: 200, h: 40, x: 20, y: 600, main: libMain })
  W.attach(toolbar, button(W, 'Close', { w: 20, h: 20, x: 10, y: 10 }))
  screen.appendChild(toolbar)
  const loose = button(W, 'Loose', { w: 24, h: 24, x: 150, y: 400 })
  screen.appendChild(loose)
  const A = W.addPlugin('A', o.plugin || {})
  return { W, A, nav, screen, header, row, toolbar, loose, page2 }
}

;(async () => {
  {
    const { W, A, nav, screen, header, row } = world()
    await A.send('init')
    await A.select([screen]); await A.send('overlay')
    await A.select([row]); await A.send('apply'); await W.run(2000)
    const msg = A.message()
    const notes = noteFrames(W)
    report('Add on a row inside an instance: nothing is wrapped, and the message names the main component', /0 containers added/.test(msg) && /3 skipped: inside a component instance\. Add them in the main component: PrimaryNav\./.test(msg), msg)
    report('one note for the instance (not one per skipped button)', notes.length === 1 && notes[0].name === 'Touch target note · PrimaryNav', notes.map((n) => n.name))
    const t = notes[0] && textOf(notes[0])
    const full = LEAD + 'PrimaryNav.'
    report('the note says exactly: ' + JSON.stringify(full), !!t && t.characters === full, t && t.characters)
    const ranges = (t && t._misc.ranges) || []
    const s0 = LEAD.length, s1 = s0 + 'PrimaryNav'.length
    const bold = ranges.some((r) => r.a === s0 && r.b === s1 && r.font && /Bold/.test(r.font.style))
    const under = ranges.some((r) => r.a === s0 && r.b === s1 && r.decoration === 'UNDERLINE')
    const link = ranges.find((r) => r.a === s0 && r.b === s1 && r.link)
    report('the component name is bold, underlined, and links to the main component in this file', bold && under && !!link && link.link.type === 'NODE' && link.link.value === nav.id, ranges)
    const nb = box(notes[0]), sb = box(screen), hb = box(header)
    report('the note sits beside the screen (right side, the header row is on the right), level with the instance, not over the design', nb.x === sb.x + sb.w + 48 && !overlaps(nb, sb) && Math.abs(nb.y + nb.h / 2 - (hb.y + hb.h / 2)) < 0.01, { note: nb, screen: sb })
    report('the note has the warning look: #FFDEC5 background, #180200 text bound to its token (which carries its own transparency), 283 wide, radius 12', Math.round(notes[0].fills[0].color.g * 255) === 0xde && Math.round(notes[0].fills[0].color.b * 255) === 0xc5 && nb.w === 283 && Math.round(t.fills[0].color.r * 255) === 0x18 && t.fills[0].opacity === 1 && !!t.fills[0].boundVariables && notes[0]._misc.cornerRadius === 12, { fill: notes[0].fills[0].color, w: nb.w })
    report('a connector and an arrow are drawn with it', vectors(W).length === 2 && vectors(W).every((v) => v.vectorPaths && /^M /.test(v.vectorPaths[0].data)), vectors(W).map((v) => v.vectorPaths))
    report('the panel itself shows nothing for this Add (the note on the canvas says it)', A.shown() === '', A.shown())
    report('no errors', health(W, A, 'note basic'))
    // Live: the note follows its instance
    W.user(() => { header.y = 300 }); await W.run(3000)
    const nb2 = box(noteFrames(W)[0]), hb2 = box(header)
    report('the instance moves down: its note follows', Math.abs(nb2.y + nb2.h / 2 - (hb2.y + hb2.h / 2)) < 0.01, { note: nb2.y, header: hb2.y })
    // Selecting the note's own text is selecting nothing of the design
    await A.select([textOf(noteFrames(W)[0])])
    report('the note text selected: the button still says Hide (the note is not part of the design)', A.selected().targets === 'hide', A.selected().targets)
  }
  {
    // A library component: named, not linked
    const { W, A, screen, toolbar } = world()
    await A.send('init')
    await A.select([toolbar]); await A.send('apply'); await W.run(2000)
    const msg = A.message()
    const notes = noteFrames(W)
    const t = notes[0] && textOf(notes[0])
    report('a copy of a library component: the note names its component set ("Toolbar")', notes.length === 1 && t.characters === LEAD + 'Toolbar.', t && t.characters)
    report('...without a link (Figma gives plugins no way into another file)', !((t._misc.ranges || []).some((r) => r.link)) && /main component: Toolbar\./.test(msg), msg)
    report('targets were not shown before: Add shows them now, with the note, and the button says Hide', A.state().overlayOn && A.selected().targets === 'hide', A.selected().targets)
    const nb = box(notes[0]), sb = box(screen)
    report('the toolbar is on the left half: its note goes on the left side of the screen', nb.x + nb.w === sb.x - 48 && !overlaps(nb, sb), { note: nb, screen: sb })
    report('no errors', health(W, A, 'library'))
  }
  {
    // Two instances on the same side: two notes that never overlap; Hide, Remove and deletion take them away
    const { W, A, screen, header, toolbar } = world()
    toolbar.x = 180; toolbar.y = 60
    await A.send('init')
    await A.select([screen]); await A.send('apply'); await W.run(2000)
    const notes = noteFrames(W)
    report('Add on the whole screen: one note per instance (PrimaryNav, Toolbar), the loose button is wrapped', notes.length === 2 && /1 container added/.test(A.message()) && /4 skipped/.test(A.message()), { notes: notes.map((n) => n.name), msg: A.message() })
    report('the two notes on the same side do not overlap', notes.length === 2 && !overlaps(box(notes[0]), box(notes[1])), notes.map(box))
    W.user(() => toolbar.remove()); await W.run(3000)
    report('an instance is deleted: its note goes, the other stays', noteFrames(W).length === 1 && noteFrames(W)[0].name === 'Touch target note · PrimaryNav', noteFrames(W).map((n) => n.name))
    await A.select([screen]); await A.send('remove'); await W.run(2000)
    report('Remove on the screen: the notes for it go too', noteFrames(W).length === 0 && /1 container removed/.test(A.message()), { notes: noteFrames(W).length, msg: A.message() })
    await A.send('apply'); await W.run(2000)
    report('Add again: the note is back', noteFrames(W).length === 1)
    await A.select([]); await A.send('overlay'); await W.run(1000)
    report('Hide (nothing selected): targets and notes are gone', W.overlays().length === 0 && !A.state().overlayOn)
    await A.select([screen]); await A.send('overlay'); await W.run(1000)
    report('Show again: targets come back, the notes do not (they belong to an Add)', noteFrames(W).length === 0 && W.rectsOf().length > 0 && health(W, A, 'lifecycle'))
  }
  {
    // Undo-like damage: the note frame deleted behind the plugin's back comes back
    const { W, A, screen, row } = world()
    await A.send('init')
    await A.select([screen]); await A.send('overlay')
    await A.select([row]); await A.send('apply'); await W.run(2000)
    W.user(() => { const o = W.overlays()[0]; o.locked = false; noteFrames(W)[0].remove() }); await W.run(4000)
    report('a note deleted behind the plugin\'s back (undo) is drawn again', noteFrames(W).length === 1 && vectors(W).length === 2 && health(W, A, 'undo'), { notes: noteFrames(W).length, vectors: vectors(W).length })
  }
  {
    // Fonts: the library's JioType when installed, else Inter
    const jio = [{ family: 'Inter', style: 'Regular' }, { family: 'Inter', style: 'Bold' }, { family: 'JioType Var', style: 'Regular' }, { family: 'JioType Var', style: 'Bold' }]
    const { W, A, row, screen } = world({ plugin: { fonts: jio } })
    await A.send('init'); await A.select([screen]); await A.send('overlay')
    await A.select([row]); await A.send('apply'); await W.run(2000)
    const t = textOf(noteFrames(W)[0])
    report('JioType installed: the note is set in JioType Var (12 / 18, regular, name in bold)', t._misc.fontName.family === 'JioType Var' && t._misc.fontSize === 12 && t._misc.lineHeight.value === 18 && t._misc.ranges.some((r) => r.font && r.font.family === 'JioType Var' && r.font.style === 'Bold'), t._misc)
    const { W: W2, A: A2, row: row2, screen: s2 } = world()
    await A2.send('init'); await A2.select([s2]); await A2.send('overlay')
    await A2.select([row2]); await A2.send('apply'); await W2.run(2000)
    const t2 = textOf(noteFrames(W2)[0])
    report('JioType not installed: Inter is used, no error', t2._misc.fontName.family === 'Inter' && health(W2, A2, 'inter'), t2._misc.fontName)
  }
  {
    // Nothing locked: no note, and Add does not switch targets on
    const { W, A, loose } = world()
    await A.send('init'); await A.select([loose]); await A.send('apply'); await W.run(2000)
    report('Add on a free layer: wrapped, no note, targets stay as they were (off)', noteFrames(W).length === 0 && !A.state().overlayOn && /1 container added/.test(A.message()) && health(W, A, 'free'), A.message())
  }
  {
    // Review 1: a frame inside the screen is shown, then Add on the whole screen: every note shows, and the screen is shown
    const { W, A, screen, row, toolbar } = world()
    toolbar.x = 20; toolbar.y = 600
    await A.send('init')
    await A.select([row]); await A.send('overlay')
    await A.select([screen]); await A.send('apply'); await W.run(2000)
    const names = noteFrames(W).map((n) => n.name).sort()
    report('Show on a row, then Add on the whole screen: both notes are drawn and the screen is now shown', names.join() === ['Touch target note · PrimaryNav', 'Touch target note · Toolbar'].join() && A.selected().targets === 'hide' && health(W, A, 'review1'), { names, label: A.selected().targets })
  }
  {
    // Review 2: a copy deleted while Add is running: Add still reports its result, no error
    const { W, A, screen, toolbar } = world()
    for (let i = 0; i < 80; i++) screen.appendChild(button(W, 'Free ' + i, { w: 20, h: 20, x: (i % 10) * 38, y: 120 + Math.floor(i / 10) * 30 }))
    await A.send('init'); await A.select([screen])
    A.raw({ type: 'tt:apply' })
    // let Add get under way, then delete the toolbar copy while it is still working
    await W.step(30)
    W.user(() => { if (!toolbar.removed) toolbar.remove() })
    await W.run(5000)
    report('a copy deleted while Add is running: Add still reports what it did, with no error', /containers? added/.test(A.message()) && A.errors().length === 0 && W.uncaught.length === 0, { msg: A.message(), errors: A.errors(), uncaught: W.uncaught.map((e) => e.message) })
  }
  {
    // Review 3: a neighbouring screen 80 px to the right: the note never covers it
    const { W, A, screen, row } = world()
    const next = new W.N('FRAME', 'Profile', { w: 390, h: 844, x: 1470, y: 0 }); W.page.appendChild(next)
    await A.send('init'); await A.select([screen]); await A.send('overlay')
    await A.select([row]); await A.send('apply'); await W.run(2000)
    const nb = box(noteFrames(W)[0])
    report('a screen 80 px to the right: the note goes to the left instead and covers neither screen', !overlaps(nb, box(next)) && !overlaps(nb, box(screen)) && nb.x + nb.w <= box(screen).x && health(W, A, 'review3'), nb)
    const prev = new W.N('FRAME', 'Search', { w: 390, h: 844, x: 530, y: 0 }); W.user(() => W.page.appendChild(prev)); await W.run(3000)
    const nb2 = box(noteFrames(W)[0])
    report('...and with screens close on both sides: it goes above the screen, covering nothing', !overlaps(nb2, box(next)) && !overlaps(nb2, box(prev)) && !overlaps(nb2, box(screen)) && nb2.y + nb2.h <= box(screen).y, nb2)
  }
  {
    // Review 4: 25 copies of one component: one note, at most 6 arrows, connectors apart
    const W = makeWorld()
    const item = new W.N('COMPONENT', 'ListItem', { w: 358, h: 56, x: 0, y: 0 }); W.attach(W.page2, item)
    const screen = new W.N('FRAME', 'List', { w: 390, h: 1700, x: 1000, y: 0 }); W.page.appendChild(screen)
    for (let i = 0; i < 25; i++) { const c = new W.N('INSTANCE', 'ListItem', { w: 358, h: 56, x: 16, y: 20 + i * 64, main: item }); W.attach(c, button(W, 'More', { w: 20, h: 20, x: 320, y: 18 })); screen.appendChild(c) }
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('apply'); await W.run(3000)
    const v = vectors(W)
    const uprights = v.map((x) => x.vectorPaths[0].data.split(/ (?=[ML])/)).filter((d) => d.length === 4).length
    report('25 copies of ListItem: one note with one connector (and its arrow), and the log counts all 25', noteFrames(W).length === 1 && v.length === 2 && /25 skipped: inside a component instance\. Add them in the main component: ListItem\./.test(A.message()) && health(W, A, 'review4'), { notes: noteFrames(W).length, vectors: v.length, msg: A.message(), uprights })
  }
  {
    // Review 7: no font can be loaded: no note, and Add does not switch targets on
    const { W, A, row } = world({ plugin: { fonts: [] } })
    await A.send('init'); await A.select([row]); await A.send('apply'); await W.run(2000)
    report('no font can be loaded: the message says the notes could not be drawn, and targets stay off', /notes could not be drawn/.test(A.message()) && !A.state().overlayOn && W.overlays().length === 0 && health(W, A, 'nofont'), A.message())
  }
  {
    // The note's text has the note's inside width: never one letter per line
    const { W, A, row, screen } = world()
    await A.send('init'); await A.select([screen]); await A.send('overlay')
    await A.select([row]); await A.send('apply'); await W.run(2000)
    const note = noteFrames(W)[0], text = textOf(note)
    report('the note text is 259 wide (283 minus the padding) and the note is two lines high, not a tall strip', text.width === 259 && note.height <= 2 * 16 + 24 + 0.01 && note.height >= 16 + 24, { textWidth: text.width, noteHeight: note.height })
  }
  {
    // One note for the outermost instance only: HeaderNative, not the PrimaryNav, icon buttons or avatar inside it
    const W = makeWorld()
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    const headerMain = new W.N('COMPONENT', 'HeaderNative', { w: 390, h: 100 }); W.attach(W.page2, headerMain)
    const header = new W.N('INSTANCE', 'HeaderNative', { w: 390, h: 100, x: 0, y: 0, main: headerMain })
    const nav = new W.N('INSTANCE', 'PrimaryNav', { w: 390, h: 56, x: 0, y: 44, main: { key: 'k-pn', name: '.HeaderNative.PrimaryNav', parent: null, remote: true, id: 'lib:pn', removed: false } })
    const row = new W.N('FRAME', 'Row 1', { w: 200, h: 40, x: 180, y: 8 })
    const slotBtn = new W.N('INSTANCE', 'Slot/size8/IconButtonLowContainedCondenced', { w: 32, h: 32, x: 0, y: 4, main: { key: 'k-sb', name: 'Slot/size8/IconButtonLowContainedCondenced', parent: null, remote: true, id: 'lib:sb', removed: false } })
    W.attach(slotBtn, button(W, 'IconButton', { w: 24, h: 24, x: 4, y: 4 }))
    const avatar = new W.N('INSTANCE', 'Avatar', { w: 32, h: 32, x: 120, y: 4, main: { key: 'k-av', name: '.DNA/AvatarAsset', parent: null, remote: true, id: 'lib:av', removed: false } })
    W.attach(avatar, button(W, 'Image', { w: 28, h: 28, x: 2, y: 2 }))
    W.attach(row, slotBtn); W.attach(row, button(W, 'Search', { w: 24, h: 24, x: 60, y: 8 })); W.attach(row, avatar)
    W.attach(nav, row); W.attach(header, nav); screen.appendChild(header)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([header]); await A.send('apply'); await W.run(2000)
    const notes = noteFrames(W)
    report('Add on HeaderNative: one note, for HeaderNative itself, not for the instances nested inside it', notes.length === 1 && notes[0].name === 'Touch target note · HeaderNative' && textOf(notes[0]).characters === LEAD + 'HeaderNative.', notes.map((n) => n.name))
    report('...the log names only HeaderNative, and the panel shows nothing', /Add them in the main component: HeaderNative\./.test(A.message()) && A.shown() === '' && health(W, A, 'outermost'), { log: A.message(), shown: A.shown() })
    // A button dropped into a slot of an instance is the designer's own: if a layer inside it is locked, the note is for the instance in the slot
    const W2 = makeWorld()
    const s2 = new W2.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W2.page.appendChild(s2)
    const sheet = new W2.N('INSTANCE', 'BottomSheet', { w: 390, h: 300, x: 0, y: 500, main: { key: 'k-bs', name: 'BottomSheet', parent: null, remote: true, id: 'lib:bs', removed: false } })
    const slot = new W2.N('SLOT', 'content', { w: 390, h: 200, x: 0, y: 50 })
    const card = new W2.N('INSTANCE', 'Card', { w: 300, h: 100, x: 20, y: 20, main: { key: 'k-card', name: 'Card', parent: null, remote: true, id: 'lib:card', removed: false } })
    W2.attach(card, button(W2, 'Close', { w: 20, h: 20, x: 270, y: 10 }))
    W2.attach(slot, card); W2.attach(sheet, slot); s2.appendChild(sheet)
    const A2 = W2.addPlugin('A'); await A2.send('init'); await A2.select([s2]); await A2.send('apply'); await W2.run(2000)
    report('a card dropped into a bottom sheet\'s slot: the note is for the card (the designer\'s own), not the sheet', noteFrames(W2).length === 1 && noteFrames(W2)[0].name === 'Touch target note · Card' && health(W2, A2, 'slot owner'), noteFrames(W2).map((n) => n.name))
  }
  {
    // Review: a free button in the slot of an instance nested in another instance, which Figma keeps closed
    const W = makeWorld({ nestedSlotsLocked: true })
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    const outer = new W.N('INSTANCE', 'Page header', { w: 390, h: 120, x: 0, y: 0, main: { key: 'k-ph', name: 'Page header', parent: null, remote: true, id: 'lib:ph', removed: false } })
    const inner = new W.N('INSTANCE', 'Toolbar', { w: 390, h: 56, x: 0, y: 40, main: { key: 'k-tb2', name: 'Toolbar', parent: null, remote: true, id: 'lib:tb2', removed: false } })
    const slot = new W.N('SLOT', 'end', { w: 120, h: 56, x: 270, y: 0 })
    W.attach(slot, button(W, 'Bell', { w: 24, h: 24, x: 10, y: 16 })); W.attach(inner, slot); W.attach(outer, inner); screen.appendChild(outer)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('apply'); await W.run(2000)
    report('a button Figma refuses to wrap in a nested slot: a note is drawn, for the outermost instance', noteFrames(W).length === 1 && noteFrames(W)[0].name === 'Touch target note · Page header' && health(W, A, 'nested slot note'), { notes: noteFrames(W).map((n) => n.name), log: A.message() })
  }
  {
    // Review: Remove on containers inside an instance cannot do anything: the panel says so
    const W = makeWorld()
    const comp = new W.N('COMPONENT', 'Card', { w: 200, h: 80, x: 0, y: 0 }); W.attach(W.page2, comp)
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    const inst = new W.N('INSTANCE', 'Card', { w: 200, h: 80, x: 20, y: 20, main: comp })
    const wrap = new W.N('FRAME', 'touch-target', { w: 44, h: 44, x: 10, y: 10, layout: 'HORIZONTAL' }); W.setTT(wrap, 'wrapper', '{"h":"FIXED","v":"FIXED","flow":false,"abs":false,"c":null}')
    W.attach(wrap, button(W, 'Close', { w: 20, h: 20 })); W.attach(inst, wrap); screen.appendChild(inst)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('remove'); await W.run(1000)
    report('Remove where the containers are inside an instance: the panel says to remove them in the main component', /1 container is inside a component instance\. Remove it in the main component\./.test(A.shown()) && health(W, A, 'remove in instance'), A.shown())
  }
  {
    // With the OneUI Foundations library: the note uses its tokens, and the panel says nothing
    const { W, A, screen, row } = world()
    await A.send('init'); await A.select([screen]); await A.send('overlay')
    await A.select([row]); await A.send('apply'); await W.run(3000)
    const note = noteFrames(W)[0], t = textOf(note), ov = W.overlays()[0]
    const bound = (paint) => paint && paint.boundVariables && paint.boundVariables.color && paint.boundVariables.color.id
    report('OneUI tokens: the note\'s fill is colour/surface/surface and its text colour/content/medium', bound(note.fills[0]) === 'VariableID:093ec62b042dd50ce6f58d33b90ee5a2f629e632/1:1' && bound(t.fills[0]) === 'VariableID:40daa2243173c0b739b64bbd2657b891d7932103/1:1', { fill: note.fills[0], text: t.fills[0] })
    report('...its padding is spacings/3 left and right, spacings/2-5 top and bottom', note._misc.bound && note._misc.bound.paddingLeft === 'VariableID:6e80f29db4b01368e0b4c490b5d15e8199f83c11/1:1' && note._misc.bound.paddingTop === 'VariableID:5e62011e1d1ee0e658b652004222f3ef68c4ec59/1:1' && note._misc.bound.paddingRight && note._misc.bound.paddingBottom, note._misc.bound)
    const modes = ov.explicitVariableModes
    const modeName = (key) => { const id = `VariableCollectionId:${key}/1:1`; const m = modes[id]; return m ? ONEUI.collections[key].modes[Number(m.split('/m')[1])] : null }
    report('...the targets layer carries the modes that make it "warning": Appearance warning, Surface subtle, 2500-1300, 2500', modeName('78bba76028eed9d021e6fba2844aac06108aae9b') === 'warning' && modeName('367c97792c88ab4f266c9e8ee5d0dfc7bc5b1ba0') === 'subtle' && modeName('bf11f46cc58cb243339e1bd1df4e8cad3fbfc0c8') === '2500-1300' && modeName('25e11885c839544ec877592b3466f3a3baf67e7c') === '2500', modes)
    report('...its text has the body/XS/low style, with the component\'s name still bold, underlined and linked after it', t._misc.textStyleId === 'S:a01bfce431c435be9513b6dc40a3143c281a5234,1:1' && t._misc.ranges.some((r) => r.font && /Bold/.test(r.font.style)) && t._misc.ranges.some((r) => r.decoration === 'UNDERLINE') && t._misc.ranges.some((r) => r.link), t._misc)
    const v = vectors(W)
    report('...one connector and one arrow, in the note\'s colour, 3 wide, bends rounded 11', v.length === 2 && v.every((x) => bound(x.strokes[0]) === 'VariableID:093ec62b042dd50ce6f58d33b90ee5a2f629e632/1:1' && x.strokeWeight === 3 && x.cornerRadius === 11), v.map((x) => [x.strokeWeight, x.cornerRadius]))
    report('...and the panel shows nothing', A.shown() === '' && health(W, A, 'tokens'), A.shown())
  }
  {
    // Without the library: the same look from fixed values, and the panel says so once
    const W = lib.makeWorld()
    const comp = new W.N('COMPONENT', 'Bar', { w: 390, h: 56 }); W.attach(W.page2, comp)
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    const bar = new W.N('INSTANCE', 'Bar', { w: 390, h: 56, x: 0, y: 44, main: comp }); W.attach(bar, button(W, 'Back', { w: 24, h: 24, x: 8, y: 16 })); screen.appendChild(bar)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('apply'); await W.run(3000)
    const note = noteFrames(W)[0]
    report('no OneUI library in the file: the note is drawn with fixed values (#FFDEC5), and the panel says so', !!note && !note.fills[0].boundVariables && Math.round(note.fills[0].color.g * 255) === 0xde && /OneUI Foundations library is not available/.test(A.shown()) && health(W, A, 'no library'), A.shown())
    await A.send('apply'); await W.run(2000)
    report('...only once', !/OneUI Foundations library/.test(A.shown()), A.shown())
  }
  {
    // A targets layer left by an older version (any computer, any person) is cleared when the plugin opens
    const W = makeWorld()
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    const old = new W.N('FRAME', 'Touch targets (overlay, removed when the plugin closes)', { w: 300, h: 300, x: 1000, y: 0, data: { 'tt-overlay': 'sqwertyuio1' } })
    old.appendChild(new W.N('RECTANGLE', 'Edit · 44×44 · full', { w: 44, h: 44 }))
    W.page.appendChild(old)
    const before = W.page.children.length
    const A = W.addPlugin('A'); await A.send('init'); await W.run(1000)
    // Older builds did not tag their drawing, so the layer goes as a whole: nothing of it is left loose on the page.
    // It is converted: the screen its targets were on is shown again by this version, and the panel says Hide.
    report('an older version\'s targets layer (from another computer) is converted on opening: the old layer goes, its screen is shown by this version', old.removed && A.state().overlayOn && W.overlays().length === 1 && !!W.rectsOf().length === false && !W.page.children.some((n) => / · \d/.test(n.name)) && health(W, A, 'legacy any'), { oldRemoved: old.removed, on: A.state().overlayOn, children: W.page.children.map((n) => n.name) })
  }
  summary()
})().catch((e) => { console.log('ISSUE scenario file crashed -> ' + (e && e.stack || e)); summary() })
