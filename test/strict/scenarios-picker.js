// One "Touch target" picker instead of "This layer" and "This component".
// What a choice applies to follows Figma's own rule: on a main component (or a set of variants) every copy
// follows; on anything else (a copy, a wrapper frame, a group, a layer inside a copy) that layer only.
const { makeWorld, button, report, summary, names, health } = require('./lib')

const NS = 'touchtargets'
const rect = (W, name) => W.rectsOf().find((r) => r.name.indexOf(name + ' ·') === 0)
const registry = (W) => JSON.parse(W.root.getSharedPluginData(NS, 'components') || '{}')

/**
 * A screen with:
 * - three copies of a local "Chip" component (main on the canvas, beside the screen),
 * - a set "Button" with two variants (Primary, Ghost) and a copy of each,
 * - a wrapper frame "Row" holding text and a copy of "Chip" (the designer wants the row tappable),
 * - a copy of a library "Card" whose main cannot be reached.
 */
function world() {
  const W = makeWorld()
  const chip = new W.N('COMPONENT', 'Chip', { w: 60, h: 28, x: 2000, y: 0, key: 'k-chip' })
  W.attach(chip, new W.N('RECTANGLE', 'State layer', { w: 60, h: 28 }))
  W.page.appendChild(chip)
  const set = new W.N('COMPONENT_SET', 'Button', { w: 300, h: 100, x: 2000, y: 200, key: 'k-button' })
  const primary = new W.N('COMPONENT', 'Type=Primary', { w: 80, h: 32, x: 10, y: 10, key: 'k-primary' })
  const ghost = new W.N('COMPONENT', 'Type=Ghost', { w: 80, h: 32, x: 110, y: 10, key: 'k-ghost' })
  for (const v of [primary, ghost]) { W.attach(v, new W.N('RECTANGLE', 'State layer', { w: 80, h: 32 })); W.attach(set, v) }
  W.page.appendChild(set)
  const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 })
  W.page.appendChild(screen)
  const copy = (name, main, o) => { const n = new W.N('INSTANCE', name, Object.assign({ main }, o)); W.attach(n, new W.N('RECTANGLE', 'State layer', { w: o.w, h: o.h })); return n }
  const chips = [0, 1, 2].map((i) => copy('Chip ' + i, chip, { w: 60, h: 28, x: 20 + i * 80, y: 100 }))
  chips.forEach((c) => screen.appendChild(c))
  const p1 = copy('Primary copy', primary, { w: 80, h: 32, x: 20, y: 200 })
  const g1 = copy('Ghost copy', ghost, { w: 80, h: 32, x: 140, y: 200 })
  screen.appendChild(p1); screen.appendChild(g1)
  const row = new W.N('FRAME', 'Row', { w: 350, h: 56, x: 20, y: 300 })
  W.attach(row, new W.N('TEXT', 'Label', { w: 200, h: 20, x: 12, y: 18 }))
  const rowChip = copy('Row chip', chip, { w: 60, h: 28, x: 280, y: 14 })
  W.attach(row, rowChip)
  screen.appendChild(row)
  const card = new W.N('INSTANCE', 'Card', { w: 300, h: 120, x: 20, y: 400, main: { key: 'k-card', name: 'Card', parent: null }, mainThrows: true })
  const cardTitle = new W.N('FRAME', 'Title area', { w: 280, h: 40, x: 10, y: 10 })
  W.attach(card, cardTitle)
  screen.appendChild(card)
  const A = W.addPlugin('A')
  return { W, A, chip, set, primary, ghost, screen, chips, p1, g1, row, rowChip, card, cardTitle }
}

;(async () => {
  {
    const { W, A, screen, chips, chip } = world()
    await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1500)
    // A copy: that copy only
    await A.select([chips[1]]); await A.send('target', { value: 'no' }); await W.run(1500)
    report('a copy set to off: only that copy loses its target', !rect(W, 'Chip 1') && !!rect(W, 'Chip 0') && !!rect(W, 'Chip 2') && Object.keys(registry(W)).length === 0, names(W))
    report('...the picker shows "off" for it, and the panel shows no message', A.selected().mark === 'no' && A.shown() === '', { sel: A.selected(), shown: A.shown() })
    // The main component: every copy follows, a copy with its own choice keeps it
    await A.select([chips[1]]); await A.send('target', { value: 'yes' }); await W.run(500)
    await A.select([chip]); await A.send('target', { value: 'no' }); await W.run(1500)
    report('the main component set to off: every copy follows, except the copy that has its own "on" (an override)', !rect(W, 'Chip 0') && !!rect(W, 'Chip 1') && !rect(W, 'Chip 2') && registry(W)['k-chip'] === 'no', names(W))
    report('...the picker on the main shows "off", and what auto would give ("on": it has a state layer)', A.selected().mark === 'no' && A.selected().auto === 'tappable', A.selected())
    await A.select([chips[0]])
    report('...a copy without its own choice shows "auto (off)": auto follows its main', A.selected().mark === '' && A.selected().auto === 'not tappable', A.selected())
    await A.select([chip]); await A.send('target', { value: '' }); await W.run(1500)
    report('the main back to auto: the copies come back', !!rect(W, 'Chip 0') && !!rect(W, 'Chip 2') && registry(W)['k-chip'] === undefined && health(W, A, 'main'), names(W))
  }
  {
    // Variants and sets
    const { W, A, screen, set, primary, p1, g1 } = world()
    await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1500)
    await A.select([primary]); await A.send('target', { value: 'no' }); await W.run(1500)
    report('one variant set to off: only copies of that variant follow', !rect(W, 'Primary copy') && !!rect(W, 'Ghost copy') && registry(W)['k-primary'] === 'no', names(W))
    report('...the log names it as a designer would: Button (Type=Primary)', A.message() === 'Touch target off for every copy of "Button (Type=Primary)" in this file.', A.message())
    await A.select([set]); await A.send('target', { value: 'no' }); await W.run(1500)
    report('the whole set set to off: every variant\'s copies follow', !rect(W, 'Primary copy') && !rect(W, 'Ghost copy') && registry(W)['k-button'] === 'no', names(W))
    await A.select([primary]); await A.send('target', { value: 'yes' }); await W.run(1500)
    report('a variant\'s own choice beats its set\'s: Primary on, Ghost still off', !!rect(W, 'Primary copy') && !rect(W, 'Ghost copy'), names(W))
    await A.select([p1]); await A.send('target', { value: 'no' }); await W.run(1500)
    report('a copy\'s own choice beats its variant\'s', !rect(W, 'Primary copy'), names(W))
    await A.select([set])
    report('the set shows its own choice ("off") in the picker', A.selected().mark === 'no', A.selected())
    await A.select([set, primary])
    report('the set and a variant with different choices selected: "mixed"', A.selected().mark === 'mixed', A.selected())
    await A.send('target', { value: '' }); await W.run(1500)
    report('both back to auto in one go', registry(W)['k-button'] === undefined && registry(W)['k-primary'] === undefined && health(W, A, 'variants'), registry(W))
  }
  {
    // A wrapper around a component
    const { W, A, screen, row, rowChip } = world()
    await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1500)
    report('a plain row frame is not tappable on its own', !rect(W, 'Row') && !!rect(W, 'Row chip'), names(W))
    await A.select([row])
    report('...the picker on it says "auto (off)"', A.selected().mark === '' && A.selected().auto === 'not tappable', A.selected())
    await A.send('target', { value: 'yes' }); await W.run(1500)
    report('the row set to on: the row gets a target, and the chip inside keeps its own', !!rect(W, 'Row') && !!rect(W, 'Row chip') && Object.keys(registry(W)).length === 0, names(W))
    await A.select([rowChip]); await A.send('target', { value: 'no' }); await W.run(1500)
    report('...the chip inside set to off: only the row is tappable now', !!rect(W, 'Row') && !rect(W, 'Row chip') && health(W, A, 'wrapper'), names(W))
  }
  {
    // A layer inside a copy, a copy whose main cannot be reached, mixed selections
    const { W, A, screen, card, cardTitle, chips, chip } = world()
    await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1500)
    await A.select([cardTitle]); await A.send('target', { value: 'yes' }); await W.run(1500)
    report('a layer inside a copy set to on: that layer gets a target (an override on that copy)', !!rect(W, 'Title area') && health(W, A, 'inside copy'), names(W))
    await A.select([card]); await A.send('target', { value: 'yes' }); await W.run(1500)
    report('a copy whose main component cannot be reached: its own choice still works', !!rect(W, 'Card') && A.selected().mark === 'yes' && health(W, A, 'unreachable'), names(W))
    await A.select([chip, chips[0]]); await A.send('target', { value: 'no' }); await W.run(1500)
    report('a main and a copy selected together, off: the main for every copy, the copy for itself; the log says both', registry(W)['k-chip'] === 'no' && chips[0].getSharedPluginData(NS, 'mark') === 'no' && A.message() === 'Touch target off for 1 layer and every copy of "Chip" in this file.', A.message())
  }
  {
    // Choices made by earlier versions still work
    const { W, A, screen, chips, chip } = world()
    W.setTT(W.root, 'components', JSON.stringify({ 'k-chip': 'no' }))
    W.raw(chip)._shared['touchtargets\u0000mark'] = 'yes' // an earlier "This layer: on" on the main itself
    await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1500)
    report('an earlier "This component: off" still applies to the copies', !rect(W, 'Chip 0') && !rect(W, 'Chip 1'), names(W))
    await A.select([chip])
    report('the main shows what its copies follow ("off"), not an older choice on its own layer', A.selected().mark === 'no', A.selected())
    await A.send('target', { value: 'yes' }); await W.run(1500)
    report('setting the main now: the choice moves to every copy, and the earlier layer choice on the main is cleared', registry(W)['k-chip'] === 'yes' && chip.getSharedPluginData(NS, 'mark') === '' && !!rect(W, 'Chip 0') && health(W, A, 'legacy'), { reg: registry(W), own: chip.getSharedPluginData(NS, 'mark') })
  }
  {
    // Problems still show
    const { W, A } = world()
    await A.send('init'); await A.select([]); await A.send('target', { value: 'yes' })
    report('nothing selected: the panel asks for a layer', A.shown() === 'Select a layer first.', A.shown())
    const line = new W.N('LINE', 'Divider', { w: 100, h: 0, x: 0, y: 0 }); W.user(() => W.page.appendChild(line))
    await A.select([line]); await A.send('target', { value: 'yes' })
    report('a line set to on: the panel says it has no width or height', /no width or height/.test(A.shown()), A.shown())
  }
  {
    // A main component deleted while targets are shown: copies that were controls only through its mode lose their target
    const W = makeWorld({ modeChangeProp: 'explicitVariableModes', modesNotInherited: true })
    const col = W.collection('4 Interaction state', ['Idle', 'Hover', 'Pressed', 'Focus'])
    const main = new W.N('COMPONENT', 'Plain', { w: 24, h: 24, x: 2000, y: 0, modes: [[col, 'Idle']] }); W.page.appendChild(main)
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    const c = new W.N('INSTANCE', 'Plain copy', { w: 24, h: 24, x: 50, y: 50, main }); screen.appendChild(c)
    const A = W.addPlugin('A', {}); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1500)
    const before = !!rect(W, 'Plain copy')
    W.user(() => main.remove()); await W.run(4000)
    const live = !!rect(W, 'Plain copy')
    await A.select([]); await A.send('overlay'); await A.select([screen]); await A.send('overlay'); await W.run(1500)
    const fresh = !!rect(W, 'Plain copy')
    report('a main component deleted while shown: its copy\'s target then matches a fresh Show', before && live === fresh && health(W, A, 'main deleted'), { before, live, fresh })
  }
  {
    // Review 1: an earlier "every copy" choice for a library component (made from a copy) can be cleared from a copy
    const W = makeWorld()
    const libSet = { type: 'COMPONENT_SET', key: 'k-libset', name: 'Tag', parent: null }
    const libMain = { type: 'COMPONENT', key: 'k-libv', name: 'Size=S', remote: true, parent: libSet, removed: false }
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    const tags = [0, 1].map((i) => { const t = new W.N('INSTANCE', 'Tag ' + i, { w: 60, h: 24, x: 20 + i * 80, y: 100, main: libMain }); W.attach(t, new W.N('RECTANGLE', 'State layer', { w: 60, h: 24 })); screen.appendChild(t); return t })
    W.setTT(W.root, 'components', JSON.stringify({ 'k-libset': 'no' }))
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1500)
    const hidden = !rect(W, 'Tag 0') && !rect(W, 'Tag 1')
    await A.select([tags[0]])
    const shows = A.selected().mark
    await A.send('target', { value: '' }); await W.run(1500)
    report('an earlier "off for every copy" of a library component: a copy shows "off", and auto on it clears that choice for every copy', hidden && shows === 'no' && !!rect(W, 'Tag 0') && !!rect(W, 'Tag 1') && registry(W)['k-libset'] === undefined && /every copy of "Tag" in this file/.test(A.message()) && health(W, A, 'legacy lib'), { hidden, shows, reg: registry(W), log: A.message() })
  }
  {
    // Review 3: a set's "auto" is its build, not one variant's own choice
    const { W, A, set, primary } = world()
    await A.send('init')
    await A.select([primary]); await A.send('target', { value: 'yes' })
    await A.select([set])
    report('a set with nothing chosen shows "auto (on)" from its build, whatever one variant chose', A.selected().mark === '' && A.selected().auto === 'tappable' && health(W, A, 'set auto'), A.selected())
    await A.select([primary]); await A.send('target', { value: 'no' }); await A.select([set])
    report('...also when that variant chose off', A.selected().auto === 'tappable', A.selected())
  }
  {
    // Review 4: a large mixed selection shows "mixed"
    const W = makeWorld()
    const screen = new W.N('FRAME', 'Long', { w: 390, h: 4000, x: 1000, y: 0 }); W.page.appendChild(screen)
    const items = []
    for (let i = 0; i < 70; i++) { const b = button(W, 'Item ' + i, { w: 30, h: 30, x: 10, y: i * 40 }); screen.appendChild(b); items.push(b) }
    const A = W.addPlugin('A'); await A.send('init')
    await A.select(items.slice(0, 60)); await A.send('target', { value: 'no' })
    await A.select(items)
    report('70 layers, 60 off and 10 on auto: the picker shows "mixed"', A.selected().mark === 'mixed' && health(W, A, 'big mixed'), A.selected().mark)
  }
  summary()
})().catch((e) => { console.log('ISSUE scenario file crashed -> ' + (e && e.stack || e)); summary() })
