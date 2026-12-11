// Interaction-state variable modes, Figma slots, and where the designer's choices are stored.
// The scene mirrors a real OneUI screen: an IconButton and a Button that have NO layer called
// "State layer" (only the "idle" mode of the Interaction state collection set on them), and a
// Button that a designer dropped into the slot of a Footer instance.
const { makeWorld, report, summary, names, health } = require('./lib')

const NS = 'touchtargets'
const rect = (W, name) => W.rectsOf().find((r) => r.name.indexOf(name + ' ·') === 0)
const count = (W, name) => W.rectsOf().filter((r) => r.name.indexOf(name + ' ·') === 0).length

function library(W, o = {}) {
  return {
    interaction: W.collection(o.interactionName || '4 Interaction state', o.interactionModes || ['Idle', 'Hover', 'Pressed', 'Focus'], Object.assign({ remote: true }, o.interaction || {})),
    appearance: W.collection('1 Appearance', ['primary', 'secondary', 'neutral'], { remote: true }),
    emphasis: W.collection('2 Fill emphasis', ['bold', 'subtle', 'ghost'], { remote: true }),
    disabled: W.collection('4.5 Disabled', ['false', 'true'], { remote: true }),
    density: W.collection('6 Density', ['compact', 'default', 'open'], { remote: true }),
  }
}
const controlModes = (L, state) => [[L.density, 'default'], [L.disabled, 'false'], [L.emphasis, 'ghost'], [L.interaction, state || L.interaction.modes[0].name], [L.appearance, 'primary']]

function kit(W) {
  const inst = (name, o = {}, kids = []) => { const n = new W.N('INSTANCE', name, Object.assign({ main: { key: 'k-' + (o.component || name), name: o.component || name, parent: null } }, o)); kids.forEach((k) => W.attach(n, k)); return n }
  const frame = (name, o = {}, kids = []) => { const n = new W.N('FRAME', name, o); kids.forEach((k) => W.attach(n, k)); return n }
  const slot = (name, o = {}, kids = []) => { const n = new W.N('SLOT', name, o); kids.forEach((k) => W.attach(n, k)); return n }
  /** A control built like the real IconButton: Loading + ContentWrapper, and no state layer. */
  const bare = (name, L, o = {}) => inst(name, Object.assign({ w: 24, h: 24, modes: controlModes(L), component: 'IconButton' }, o), [frame('Loading', { w: 16, h: 16, visible: false }), frame('ContentWrapper', { w: 16, h: 16 }, [new W.N('VECTOR', 'ic_close', { w: 12, h: 12 })])])
  /** A control built like the real Button: a StateLayer frame holding everything. */
  const layered = (name, L, o = {}) => inst(name, Object.assign({ w: 80, h: 32, modes: controlModes(L), component: 'Button' }, o), [frame('StateLayer', { w: 80, h: 32, modes: [[L.density, 'default']] }, [frame('Loading', { w: 16, h: 16, visible: false }), new W.N('TEXT', 'Label', { w: 40, h: 16 })])])
  return { inst, frame, slot, bare, layered }
}

/** Screen > "Travel dates" (a screen-sized instance) > Header with icon buttons, a day cell, and a Footer whose slot holds a Button. */
function travel(W, L) {
  const K = kit(W)
  const screen = K.frame('Travel cover', { w: 390, h: 844, x: 1000, y: 0 })
  W.page.appendChild(screen)
  const iconButton = K.bare('IconButton', L, { x: 290, y: 16 })
  const close = K.bare('Close', L, { x: 340, y: 16 })
  const header = K.inst('Header', { w: 390, h: 56, modes: [[L.density, 'default'], [L.appearance, 'neutral']] }, [iconButton, close])
  const day = K.layered('SelectableSingleTextButton', L, { w: 40, h: 40, x: 20, y: 200, component: 'SelectableSingleTextButton' })
  const icon = K.inst('Icon', { w: 20, h: 20, x: 100, y: 210, modes: [[L.density, 'default'], [L.appearance, 'secondary']] }, [new W.N('VECTOR', 'ic_favorite', { w: 16, h: 16 })])
  const slotted = K.bare('Slotted', L, { w: 80, h: 32, x: 0, y: 4, component: 'Button' })
  const start = K.slot('start', { w: 120, h: 40, x: 16, y: 16 }, [slotted])
  const ghost = K.layered('Cancel', L, { x: 0, y: 0 })
  const primary = K.layered('Apply', L, { x: 100, y: 0 })
  const actions = K.frame('actions', { w: 190, h: 40, x: 184, y: 16 }, [ghost, primary])
  const footer = K.inst('Footer', { w: 390, h: 72, x: 0, y: 700, modes: [[L.density, 'default'], [L.appearance, 'neutral']] }, [start, actions])
  const sheet = K.frame('BottomSheet', { w: 390, h: 844, modes: [[L.density, 'default'], [L.appearance, 'neutral']] }, [header, day, icon, footer])
  const dates = K.inst('Travel dates', { w: 390, h: 844 }, [sheet])
  screen.appendChild(dates)
  return { K, screen, dates, sheet, header, iconButton, close, day, icon, footer, start, slotted, actions, ghost, primary }
}

async function fresh(o = {}, lib = {}) {
  const W = makeWorld(o)
  const L = library(W, lib)
  const S = travel(W, L)
  const A = W.addPlugin('A')
  await A.send('init')
  return { W, L, S, A }
}

;(async () => {
  // ------------------------------------------------------------------ interaction-state modes
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay'); await W.run(2000)
    const got = names(W)
    report('IconButton with no state layer, only the "idle" interaction mode: gets a target', !!rect(W, 'IconButton') && !!rect(W, 'Close'), got)
    report('Button with no state layer, dropped into a slot of a Footer instance: gets a target', !!rect(W, 'Slotted'), got)
    report('controls that do have a state layer still get exactly one target each', count(W, 'SelectableSingleTextButton') === 1 && count(W, 'Cancel') === 1 && count(W, 'Apply') === 1, got)
    report('layers with other modes only (Appearance, Density) get none: Icon, Header, Footer, BottomSheet', !rect(W, 'Icon') && !rect(W, 'Header') && !rect(W, 'Footer') && !rect(W, 'BottomSheet') && !rect(W, 'Travel dates'), got)
    report('parts of a control get none: StateLayer, Loading, ContentWrapper', !rect(W, 'StateLayer') && !rect(W, 'Loading') && !rect(W, 'ContentWrapper'), got)
    report('exactly the six controls are shown, with no errors', got.length === 6 && health(W, A, 'modes'), got)
    await A.select([S.iconButton])
    report('the panel says "auto (on)" for the selected IconButton', A.selected().auto === 'tappable', A.selected())
    await A.select([S.icon])
    report('...and "auto (off)" for the Icon', A.selected().auto === 'not tappable', A.selected())
    await A.select([S.iconButton]); await A.send('mark', { value: 'no', component: false }); await W.run(2000)
    report('"This layer: off" removes the IconButton target only', !rect(W, 'IconButton') && !!rect(W, 'Close'), names(W))
    await A.send('mark', { value: '', component: false }); await W.run(2000)
    // Both copies selected (as Figma's "Select all matching layers" does): off for both.
    await A.select([S.iconButton, S.close]); await A.send('target', { value: 'no' }); await W.run(2000)
    report('Touch target off with both icon buttons selected: both go, the rest stay', !rect(W, 'IconButton') && !rect(W, 'Close') && !!rect(W, 'Slotted') && !!rect(W, 'Apply'), names(W))
    await A.send('target', { value: '' }); await W.run(2000)
    report('back to auto: both return', !!rect(W, 'IconButton') && !!rect(W, 'Close') && health(W, A, 'mode marks'), names(W))
  }
  // any of the four states counts; other collections' modes never do
  for (const state of ['Hover', 'Pressed', 'Focus']) {
    const W = makeWorld(); const L = library(W); const K = kit(W)
    const screen = K.frame('Screen', { w: 390, h: 844, x: 1000 }); W.page.appendChild(screen)
    screen.appendChild(K.bare('Btn', L, { x: 50, y: 50, modes: controlModes(L, state) }))
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1000)
    report(`a control shown in its "${state}" mode: gets a target`, !!rect(W, 'Btn') && health(W, A, state), names(W))
  }
  {
    // collection recognised by its modes when it has another name; and not recognised when it is something else
    const { W, S, A } = await fresh({}, { interactionName: 'States', interactionModes: ['auto (idle)', 'Hovered', 'Pressed', 'Focused'] })
    await A.select([S.screen]); await A.send('overlay'); await W.run(1000)
    report('collection called "States" with idle / hovered / pressed / focused modes: still recognised', !!rect(W, 'IconButton') && !!rect(W, 'Slotted') && names(W).length === 6, names(W))
    const { W: W2, S: S2, A: A2 } = await fresh({}, { interactionName: 'Theme', interactionModes: ['Idle', 'Light', 'Dark', 'Dim'] })
    await A2.select([S2.screen]); await A2.send('overlay'); await W2.run(1000)
    report('a collection that is not about interaction (Theme: light / dark): no target from it', !rect(W2, 'IconButton') && !rect(W2, 'Slotted') && names(W2).length === 3 && health(W2, A2, 'theme'), names(W2))
  }
  {
    // shapes and sizes the mode rule must not touch
    const W = makeWorld(); const L = library(W); const K = kit(W)
    const screen = K.frame('Screen', { w: 390, h: 844, x: 1000, modes: controlModes(L) }); W.page.appendChild(screen)
    const template = K.inst('Template', { w: 360, h: 600, x: 10, y: 10, modes: controlModes(L) }, [K.bare('Inside', L, { x: 20, y: 20 })])
    const detached = K.frame('Detached icon button', { w: 24, h: 24, x: 20, y: 700, modes: controlModes(L) }, [K.frame('ContentWrapper', { w: 16, h: 16, modes: [[L.density, 'default']] })])
    const stateNamed = K.frame('StateLayer', { w: 30, h: 30, x: 100, y: 700, modes: controlModes(L) })
    const control = K.inst('Chip', { w: 60, h: 28, x: 200, y: 700, modes: controlModes(L) }, [K.frame('Part', { w: 20, h: 20, modes: controlModes(L) }), new W.N('TEXT', 'Label', { w: 20, h: 10, modes: controlModes(L) })])
    const set = new W.N('COMPONENT_SET', 'Set', { w: 200, h: 100, x: 3000, y: 0, modes: controlModes(L) })
    const variant = new W.N('COMPONENT', 'State=Idle', { w: 24, h: 24, x: 10, y: 10, modes: controlModes(L) })
    W.attach(set, variant); W.page.appendChild(set)
    for (const n of [template, detached, stateNamed, control]) screen.appendChild(n)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1000)
    const got = names(W)
    report('an interaction mode on a whole screen, or on a screen-sized template: no target for those', !rect(W, 'Screen') && !rect(W, 'Template') && !!rect(W, 'Inside'), got)
    report('a plain frame with the mode set on it (a designer previewing a state): no target', !rect(W, 'Detached icon button') && !rect(W, 'ContentWrapper'), got)
    report('a layer called StateLayer never gets one, with or without the mode', !rect(W, 'StateLayer'), got)
    report('a control with the mode: one target; its parts with the same mode: none', count(W, 'Chip') === 1 && !rect(W, 'Part') && !rect(W, 'Label') && got.length === 2, got)
    await A.send('overlay'); await A.select([set]); await A.send('overlay'); await W.run(1000)
    report('shown on a component set: the variant gets a target, the set does not', !!rect(W, 'State=Idle') && !rect(W, 'Set') && health(W, A, 'mode shapes'), names(W))
  }
  {
    // lookups: once per collection per look, however many controls there are
    const W = makeWorld(); const L = library(W); const K = kit(W)
    const screen = K.frame('Screen', { w: 390, h: 844, x: 1000 }); W.page.appendChild(screen)
    for (let i = 0; i < 150; i++) screen.appendChild(K.bare('B' + i, L, { x: (i % 10) * 36, y: Math.floor(i / 10) * 50 }))
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1000)
    const lookups = Array.from(W.collections.values()).map((c) => c.lookups)
    report('150 controls: every one gets a target, and each collection is looked up at most twice', W.rectsOf().length === 150 && Math.max(...lookups) <= 2 && health(W, A, 'lookups'), lookups)
  }
  {
    // Figma not answering, or the collection not reachable
    const { W, S, A } = await fresh({}, { interaction: { hangs: true } })
    await A.select([S.screen]); await A.send('overlay'); await W.run(12000)
    report('collection lookup never answers: no error, the state-layer controls are still shown, and the panel says Figma was slow', A.errors().length === 0 && W.uncaught.length === 0 && !!rect(W, 'Apply') && /slow/i.test(A.message()), { names: names(W), message: A.message() })
    const { W: W2, S: S2, A: A2 } = await fresh({}, { interaction: { throws: true } })
    await A2.select([S2.screen]); await A2.send('overlay'); await W2.run(2000)
    report('collection lookup fails: no error, the state-layer controls are still shown', health(W2, A2, 'lookup fails') && !!rect(W2, 'Apply') && !rect(W2, 'IconButton'), names(W2))
    // a mode of a collection the file does not know (a removed library)
    const W3 = makeWorld(); const L3 = library(W3); const K3 = kit(W3)
    const screen = K3.frame('Screen', { w: 390, h: 844, x: 1000 }); W3.page.appendChild(screen)
    screen.appendChild(K3.inst('Orphan', { w: 24, h: 24, x: 10, y: 10, rawModes: { 'VariableCollectionId:gone/1:2': 'x' } }))
    screen.appendChild(K3.bare('Fine', L3, { x: 100, y: 10 }))
    const A3 = W3.addPlugin('A'); await A3.send('init'); await A3.select([screen]); await A3.send('overlay'); await W3.run(1000)
    report('a mode from a collection the file no longer has: ignored, others unaffected', !rect(W3, 'Orphan') && !!rect(W3, 'Fine') && health(W3, A3, 'orphan'), names(W3))
  }
  // a mode set while targets are shown: on a main component that sits in the shown frame, with a copy beside it
  for (const prop of ['explicitVariableModes', 'somethingFigmaAddsLater', '']) {
    const W = makeWorld({ modeChangeProp: prop }); const L = library(W); const K = kit(W)
    const screen = K.frame('Screen', { w: 390, h: 844, x: 1000 }); W.page.appendChild(screen)
    const main = new W.N('COMPONENT', 'Plain', { w: 24, h: 24, x: 50, y: 50 }); W.attach(main, K.frame('ContentWrapper', { w: 16, h: 16 }))
    const copy = new W.N('INSTANCE', 'Copy', { w: 24, h: 24, x: 50, y: 150, main }); W.attach(copy, K.frame('ContentWrapper', { w: 16, h: 16 }))
    screen.appendChild(main); screen.appendChild(copy); screen.appendChild(K.bare('Other', L, { x: 200, y: 50 }))
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1000)
    const before = !rect(W, 'Plain') && !rect(W, 'Copy') && !!rect(W, 'Other')
    await A.select([main])
    W.user(() => main.setExplicitVariableModeForCollection(L.interaction, L.interaction.modes[0].modeId)); await W.run(6000)
    if (prop) {
      report(`interaction mode set on a component while targets are shown (Figma reports it as "${prop}"): targets appear for it and its copy`, before && !!rect(W, 'Plain') && !!rect(W, 'Copy') && health(W, A, 'live mode ' + prop), names(W))
      W.user(() => main.clearExplicitVariableModeForCollection(L.interaction)); await W.run(6000)
      report('  ...and go again when the mode is cleared', !rect(W, 'Plain') && !rect(W, 'Copy') && !!rect(W, 'Other'), names(W))
    } else {
      const still = !rect(W, 'Plain')
      await A.select([]); await W.run(3000)
      report('interaction mode set on a component while targets are shown (Figma reports nothing): targets appear as soon as the designer clicks away', before && still && !!rect(W, 'Plain') && !!rect(W, 'Copy') && health(W, A, 'live mode silent'), names(W))
      await A.select([main]); W.user(() => main.clearExplicitVariableModeForCollection(L.interaction)); await A.select([copy]); await W.run(3000)
      report('  ...and go again when the mode is cleared and the selection moves on', !rect(W, 'Plain') && !rect(W, 'Copy') && !!rect(W, 'Other'), names(W))
    }
  }
  {
    // a mode on a plain frame is a preview; a mode on a copy counts
    const W = makeWorld(); const L = library(W); const K = kit(W)
    const screen = K.frame('Screen', { w: 390, h: 844, x: 1000 }); W.page.appendChild(screen)
    const card = K.inst('Card', { w: 300, h: 120, x: 20, y: 20, modes: [[L.density, 'default']], ownModes: [[L.interaction, 'Pressed']] }, [K.bare('In card', L, { x: 10, y: 10 })])
    const noModes = K.inst('Image', { w: 60, h: 60, x: 20, y: 200, ownModes: [[L.interaction, 'Hover']] })
    const row = K.frame('Row', { w: 300, h: 60, x: 20, y: 300, ownModes: [[L.interaction, 'Hover']] }, [K.bare('In row', L, { x: 10, y: 10 })])
    const lost = K.bare('Library gone', L, { x: 20, y: 400, mainThrows: true })
    for (const n of [card, noModes, row, lost]) screen.appendChild(n)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1000)
    report('a row frame set to Hover to preview its contents: no target for the row, the control inside keeps its own', !rect(W, 'Row') && !!rect(W, 'In row') && !!rect(W, 'In card'), names(W))
    report('a copy with the mode set on the copy itself (as a component does for a control nested in it): gets a target', !!rect(W, 'Card') && !!rect(W, 'Image'), names(W))
    report('a control whose main component cannot be reached: goes by the mode on the copy, still gets a target', !!rect(W, 'Library gone') && health(W, A, 'copy modes'), names(W))
  }
  {
    // if Figma did NOT report a component's modes on its copies, the component itself is asked
    const { W, S, A } = await fresh({ modesNotInherited: true })
    await A.select([S.screen]); await A.send('overlay'); await W.run(2000)
    report('a Figma where copies do not report their component\'s modes: the same six controls are still found', names(W).length === 6 && !!rect(W, 'IconButton') && !!rect(W, 'Slotted') && !rect(W, 'Icon') && health(W, A, 'not inherited'), names(W))
    // and when they do, components are not asked about again and again
    const W2 = makeWorld(); const L2 = library(W2); const K2 = kit(W2)
    const screen = K2.frame('Screen', { w: 390, h: 4000, x: 1000 }); W2.page.appendChild(screen)
    for (let i = 0; i < 300; i++) screen.appendChild(K2.inst('Icon ' + i, { w: 16, h: 16, x: (i % 15) * 24, y: Math.floor(i / 15) * 24 }))
    for (let i = 0; i < 20; i++) screen.appendChild(K2.bare('B' + i, L2, { x: i * 30 % 360, y: 600 + Math.floor(i / 12) * 50 }))
    const A2 = W2.addPlugin('A'); await A2.send('init'); await A2.select([screen]); await A2.send('overlay'); await W2.run(2000)
    const first = W2.stats.mainLookups
    W2.user(() => { screen.children[0].name = 'renamed' }); await W2.run(4000)
    const second = W2.stats.mainLookups - first
    W2.user(() => { screen.children[5].x += 3 }); await W2.run(6000)
    const third = W2.stats.mainLookups - first - second
    report('300 icons and 20 controls: all 20 get targets; each icon\'s component is asked about once (not for the controls), and later looks ask only about what changed', W2.rectsOf().length === 20 && first === 300 && second <= 1 && third <= 1 && health(W2, A2, 'lookup cost'), { first, second, third })
  }
  {
    // the cases an independent review raised
    const mkWorld = (o) => { const W = makeWorld(o); const L = library(W); const K = kit(W); const screen = K.frame('Screen', { w: 390, h: 844, x: 1000 }); W.page.appendChild(screen); return { W, L, K, screen } }
    const show = async (W, screen) => { const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(3000); return A }
    {
      // copies do not report their component's modes, and the first copy seen happens to carry the same modes itself
      const { W, L, K, screen } = mkWorld({ modesNotInherited: true })
      screen.appendChild(K.bare('First', L, { x: 10, y: 10, ownModes: controlModes(L) }))
      for (let i = 0; i < 5; i++) screen.appendChild(K.bare('Next ' + i, L, { x: 60 + i * 50, y: 10 }))
      const A = await show(W, screen)
      report('copies that do not report their component\'s modes, first copy carries its own: all six controls are found', W.rectsOf().length === 6 && health(W, A, 'own first'), names(W))
    }
    {
      // ...and many plain icons come before the controls
      const { W, L, K, screen } = mkWorld({ modesNotInherited: true })
      for (let i = 0; i < 60; i++) screen.appendChild(K.inst('Icon ' + i, { w: 16, h: 16, x: (i % 15) * 24, y: Math.floor(i / 15) * 24 }))
      for (let i = 0; i < 5; i++) screen.appendChild(K.bare('Ctl ' + i, L, { x: 10 + i * 50, y: 300 }))
      const A = await show(W, screen)
      await A.send('overlay'); await A.send('overlay'); await W.run(3000)
      report('...and with 60 plain icons before the controls: all five controls are found, also on a second Show', W.rectsOf().length === 5 && health(W, A, 'icons first'), names(W))
    }
    for (const order of ['variant copy first', 'ordinary control first']) {
      // a mode set on the whole set of variants, not on each variant
      const { W, L, K, screen } = mkWorld()
      const set = { type: 'COMPONENT_SET', key: 'k-set', name: 'Toggle', explicitVariableModes: { [L.interaction.id]: L.interaction.modes[0].modeId } }
      const ofSet = new W.N('INSTANCE', 'Of set', { w: 24, h: 24, x: 10, y: 10, main: { key: 'k-variant', name: 'On=true', parent: set } }); W.attach(ofSet, K.frame('ContentWrapper', { w: 16, h: 16 }))
      const ordinary = K.bare('Ordinary', L, { x: 100, y: 10 })
      for (const n of order === 'variant copy first' ? [ofSet, ordinary] : [ordinary, ofSet]) screen.appendChild(n)
      const A = await show(W, screen)
      report(`a mode set on a whole set of variants (${order}): the copy of a variant gets a target`, !!rect(W, 'Of set') && !!rect(W, 'Ordinary') && health(W, A, 'set ' + order), names(W))
    }
    {
      // the variant itself, shown on its set
      const { W, L, K } = mkWorld()
      const set = new W.N('COMPONENT_SET', 'Toggle', { w: 200, h: 100, x: 3000, y: 0, modes: [[L.interaction, 'Idle']] })
      const variant = new W.N('COMPONENT', 'On=true', { w: 24, h: 24, x: 10, y: 10 }); W.attach(variant, K.frame('ContentWrapper', { w: 16, h: 16 }))
      W.attach(set, variant); W.page.appendChild(set)
      const A = await show(W, set)
      report('...and the variant itself, shown on its set, gets one too (the set does not)', !!rect(W, 'On=true') && !rect(W, 'Toggle') && health(W, A, 'variant on set'), names(W))
    }
    {
      // a control nested in a Header component, where the Header set the mode on the nested copy and the control's own component has none
      const { W, L, K, screen } = mkWorld()
      const nested = K.inst('Nested icon button', { w: 24, h: 24, x: 300, y: 16, component: 'PlainIconButton', ownModes: controlModes(L) }, [K.frame('ContentWrapper', { w: 16, h: 16 })])
      screen.appendChild(K.inst('Header', { w: 390, h: 56 }, [nested]))
      const A = await show(W, screen)
      report('a control nested in a Header, with the mode set by the Header on the nested copy: gets a target', !!rect(W, 'Nested icon button') && !rect(W, 'Header') && health(W, A, 'nested own'), names(W))
    }
  }
  {
    // Figma stops answering after the controls are known: they must not vanish
    const { W, L, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay'); await W.run(2000)
    const before = names(W).length
    L.interaction.hangs = true
    W.user(() => { S.icon.name = 'Icon renamed' }); await W.run(15000)
    report('variable lookup stops answering after a first good look: the controls stay, and the panel says Figma was slow', before === 6 && names(W).length === 6 && !!rect(W, 'IconButton') && /slow/i.test(A.message()) && health(W, A, 'hang later'), { names: names(W), message: A.message() })
    L.interaction.hangs = false
    // a component that never answers, with a "This component" choice stored, must not hide the mode-only controls
    const W2 = makeWorld(); const L2 = library(W2); const K2 = kit(W2)
    const screen = K2.frame('Screen', { w: 390, h: 844, x: 1000 }); W2.page.appendChild(screen)
    screen.appendChild(K2.inst('Stuck', { w: 24, h: 24, x: 10, y: 10, mainHangs: true }))
    const ib = K2.bare('IconButton', L2, { x: 100, y: 10 }); screen.appendChild(ib)
    const other = K2.layered('Other', L2, { x: 200, y: 10 }); screen.appendChild(other)
    const A2 = W2.addPlugin('A'); await A2.send('init')
    // A choice stored for a component, so the plugin has to ask Figma which component each copy comes from.
    W2.setTT(W2.root, 'components', JSON.stringify({ 'k-Button': 'yes' }))
    await A2.select([screen]); await A2.send('overlay'); await W2.run(20000)
    const one = !!rect(W2, 'IconButton')
    await A2.send('overlay'); await A2.send('overlay'); await W2.run(20000)
    report('a component that never answers comes first in the frame: the icon button after it is still shown, also after Hide then Show, and the panel says Figma was slow', one && !!rect(W2, 'IconButton') && A2.errors().length === 0 && W2.uncaught.length === 0, { names: names(W2), message: A2.message() })
  }
  {
    // an answer that failed once is not kept for later presses
    const W = makeWorld(); const L = library(W, { interaction: { throws: true } }); const K = kit(W)
    const row = K.frame('Row', { w: 300, h: 40, x: 1000, y: 0, layout: 'HORIZONTAL', spacing: 8 }); W.page.appendChild(row)
    const ib = K.bare('IconButton', L); row.appendChild(ib)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([ib]); await W.run(500)
    const wasOff = A.selected().auto === 'not tappable'
    L.interaction.throws = false
    await W.run(60000)
    await A.send('apply'); await W.run(1000)
    report('variable lookup failed once when the layer was selected, works later: Add a minute later still wraps it', wasOff && /1 container added/.test(A.message()) && !!ib.parent.tt('wrapper') && health(W, A, 'stale no'), A.message())
  }

  // where copies do not report their component's modes: a mode set on the component later still reaches its copies
  for (const prop of ['explicitVariableModes', '']) {
    const W = makeWorld({ modeChangeProp: prop, modesNotInherited: true }); const L = library(W); const K = kit(W)
    const screen = K.frame('Screen', { w: 390, h: 844, x: 1000 }); W.page.appendChild(screen)
    const main = new W.N('COMPONENT', 'Plain', { w: 24, h: 24, x: 50, y: 50 }); W.attach(main, K.frame('ContentWrapper', { w: 16, h: 16 }))
    const copy = new W.N('INSTANCE', 'Copy', { w: 24, h: 24, x: 50, y: 150, main }); W.attach(copy, K.frame('ContentWrapper', { w: 16, h: 16 }))
    screen.appendChild(main); screen.appendChild(copy)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1000)
    const before = !rect(W, 'Copy')
    await A.select([main]); W.user(() => main.setExplicitVariableModeForCollection(L.interaction, L.interaction.modes[0].modeId)); await A.select([]); await W.run(4000)
    report(`copies that do not report their component's modes, mode set on the component while shown (${prop ? 'reported' : 'not reported'}): the copy gets its target`, before && !!rect(W, 'Copy') && !!rect(W, 'Plain') && health(W, A, 'main later ' + prop), names(W))
  }

  // ------------------------------------------------------------------ slots
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('apply'); await W.run(1000)
    const msg = A.message()
    report('Add: the Button in the slot gets a container (its parent is the slot)', !!S.slotted.parent.tt('wrapper') && S.slotted.parent.parent === S.start && S.slotted.parent.minWidth === 44, { parent: S.slotted.parent.name, message: msg })
    report('Add: layers that are part of an instance (icon buttons in the Header, buttons in the Footer) are still skipped, and the message says so', !S.iconButton.parent.tt('wrapper') && !S.ghost.parent.tt('wrapper') && /1 container added/.test(msg) && /5 skipped: inside a component instance/.test(msg), msg)
    // Add showed the targets already (it left notes for the instances it could not change).
    report('Add skipped layers inside instances: targets are now shown, with the notes', A.state().overlayOn, A.state().overlayOn)
    await W.run(1000)
    const t = rect(W, 'Slotted')
    report('the target of the wrapped Button is its container (44 high), with no errors', !!t && t.height === 44 && health(W, A, 'slot add'), t && [t.width, t.height])
    await A.send('size', { value: 'android' }); await W.run(1000)
    report('Size changed to Android: the container in the slot follows (48)', S.slotted.parent.minHeight === 48, S.slotted.parent.minHeight)
    await A.send('remove'); await W.run(1000)
    report('Remove: the container in the slot is taken away and the Button is back in the slot where it was', S.slotted.parent === S.start && S.slotted.x === 0 && S.slotted.y === 4 && /1 container removed/.test(A.message()) && health(W, A, 'slot remove'), { parent: S.slotted.parent.name, x: S.slotted.x, y: S.slotted.y, message: A.message() })
  }
  {
    // deeper in a slot, with auto layout, and a locked layer inside slotted content
    const W = makeWorld(); const L = library(W); const K = kit(W)
    const screen = K.frame('Screen', { w: 390, h: 844, x: 1000 }); W.page.appendChild(screen)
    const a = K.bare('A', L); const b = K.bare('B', L)
    const row = K.frame('Row', { w: 200, h: 24, layout: 'HORIZONTAL', spacing: 8, sizingH: 'HUG', sizingV: 'HUG' }, [a, b])
    const nestedPart = K.bare('Part of chip', L, { w: 16, h: 16, x: 40, y: 6 })
    const chip = K.inst('Chip', { w: 60, h: 28, x: 0, y: 70 }, [new W.N('RECTANGLE', 'State layer', { w: 60, h: 28 }), nestedPart])
    const slot = K.slot('content', { w: 300, h: 120, x: 16, y: 40 }, [row, chip])
    const card = K.inst('Card', { w: 332, h: 200, x: 20, y: 100 }, [new W.N('TEXT', 'Title', { w: 100, h: 20 }), slot])
    screen.appendChild(card)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('overlay'); await W.run(1000)
    report('targets inside a slot: both row buttons, the chip, and the chip\'s own small button', names(W).join() === ['A', 'B', 'Chip', 'Part of chip'].join(), names(W))
    await A.send('apply'); await W.run(1500)
    const msg = A.message()
    report('Add in a slot with auto layout: both row buttons and the chip are wrapped; the row makes room', !!a.parent.tt('wrapper') && !!b.parent.tt('wrapper') && !!chip.parent.tt('wrapper') && a.parent.parent === row && b.parent.x - a.parent.x >= 44 + 8 - 0.01, { message: msg, ax: a.parent.x, bx: b.parent.x })
    report('the small button that is part of the chip (an instance inside the slot) is skipped: inside a component instance', !nestedPart.parent.tt('wrapper') && nestedPart.parent === chip && /3 containers added/.test(msg) && /1 skipped: inside a component instance/.test(msg), msg)
    const ta = rect(W, 'A'), tb = rect(W, 'B')
    report('after Add, the two row targets are full size and do not overlap', !!ta && !!tb && ta.width >= 44 && tb.width >= 44 && (ta.x + ta.width <= tb.x + 0.01 || tb.x + tb.width <= ta.x + 0.01) && health(W, A, 'slot flow'), ta && tb && [ta.x, ta.width, tb.x, tb.width])
    await A.send('remove'); await W.run(1500)
    report('Remove: all three come out, the row is as it was', a.parent === row && b.parent === row && chip.parent === slot && Math.abs(b.x - a.x - 32) < 0.01 && /3 containers removed/.test(A.message()) && health(W, A, 'slot flow remove'), { message: A.message(), ax: a.x, bx: b.x })
  }
  {
    // a stricter Figma: the slot of an instance that is itself inside an instance stays closed
    const { W, S, A } = await fresh({ nestedSlotsLocked: true })
    const before = { parent: S.slotted.parent, x: S.slotted.x, y: S.slotted.y, kids: S.start.children.length, top: W.page.children.length }
    await A.select([S.screen]); await A.send('apply'); await W.run(1000)
    const msg = A.message()
    report('if Figma refuses a change in a nested instance\'s slot: reported as "inside a component instance", not as an error', A.errors().length === 0 && W.uncaught.length === 0 && /0 containers added/.test(msg) && /6 skipped: inside a component instance/.test(msg) && !/could not be wrapped/.test(msg), msg)
    report('  ...the Button is untouched and no half-built container is left anywhere', S.slotted.parent === before.parent && S.slotted.x === before.x && S.slotted.y === before.y && S.start.children.length === before.kids && W.page.children.filter((n) => !n.getPluginData('tt-overlay')).length === before.top, { kids: S.start.children.length, top: W.page.children.map((n) => n.name) })
  }

  // ------------------------------------------------------------------ where choices are stored
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('size', { value: 'android' })
    await A.select([S.close]); await A.send('mark', { value: 'no', component: false })
    const dayMain = new W.N('COMPONENT', 'SelectableSingleTextButton', { w: 40, h: 40, x: 3000, y: 0, key: 'k-SelectableSingleTextButton' }); W.user(() => W.page.appendChild(dayMain)); W.raw(S.day)._main = dayMain
    await A.select([dayMain]); await A.send('target', { value: 'no' })
    await A.select([S.screen]); await A.send('apply'); await W.run(1000)
    const shared = (n, k) => n.getSharedPluginData(NS, k)
    const stored = { platform: shared(S.screen, 'platform'), mark: shared(S.close, 'mark'), components: shared(W.root, 'components'), container: shared(S.slotted.parent, 'container') }
    report('choices are stored as shared plugin data (namespace "touchtargets": platform, mark, components, container)', stored.platform === 'android' && stored.mark === 'no' && JSON.parse(stored.components)['k-SelectableSingleTextButton'] === 'no' && !!JSON.parse(stored.container), stored)
    const priv = [S.screen.getPluginData('tt-platform'), S.close.getPluginData('tt-mark'), W.root.getPluginData('tt-components'), S.slotted.parent.getPluginData('tt-wrapper')]
    report('...and nothing is written to the old private place', priv.every((v) => v === '') && health(W, A, 'shared'), priv)
  }
  {
    // a file saved by an earlier version: private data only
    const W = makeWorld(); const L = library(W); const S = travel(W, L)
    const r = (n) => W.raw(n)
    r(S.screen)._data['tt-platform'] = 'android'
    r(S.close)._data['tt-mark'] = 'no'
    r(S.icon)._data['tt-mark'] = 'yes'
    r(W.root)._data['tt-components'] = JSON.stringify({ 'k-SelectableSingleTextButton': 'no' })
    const old = new W.N('FRAME', 'touch-target', { w: 48, h: 48, x: 20, y: 300, layout: 'HORIZONTAL', data: { 'tt-wrapper': '{"h":"FIXED","v":"FIXED","flow":false,"abs":false,"c":null}' } })
    const wrapped = kit(W).bare('Wrapped earlier', L, { x: 12, y: 12 })
    W.attach(old, wrapped); W.attach(S.screen, old)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([S.screen]); await A.send('overlay'); await W.run(1500)
    const t = rect(W, 'Apply')
    report('choices saved by an earlier version are still read: Android size, layer off, layer on, component off', !!t && t.height === 48 && !rect(W, 'Close') && !!rect(W, 'Icon') && !rect(W, 'SelectableSingleTextButton') && A.selected().platform === 'android', { names: names(W), size: t && t.height, platform: A.selected().platform })
    const tw = rect(W, 'Wrapped earlier')
    report('a container added by an earlier version is still recognised (its layer\'s target is the container)', !!tw && tw.width === 48 && tw.height === 48 && !rect(W, 'touch-target'), tw && [tw.width, tw.height])
    // changing each choice moves it over, and the old copy goes
    await A.select([S.icon]); await A.send('mark', { value: '', component: false }); await W.run(1500)
    report('"This layer" set back to auto on a layer an earlier version turned on: really auto (the old copy is cleared, not read again)', !rect(W, 'Icon') && S.icon.getPluginData('tt-mark') === '' && S.icon.getSharedPluginData(NS, 'mark') === '' && A.selected().mark === '', { names: names(W), mark: A.selected().mark })
    await A.select([S.close]); await A.send('mark', { value: 'yes', component: false }); await W.run(1500)
    report('"This layer" changed from the earlier "off" to "on": stored shared, old copy cleared', !!rect(W, 'Close') && S.close.getSharedPluginData(NS, 'mark') === 'yes' && S.close.getPluginData('tt-mark') === '', [S.close.getSharedPluginData(NS, 'mark'), S.close.getPluginData('tt-mark')])
    await A.select([S.screen]); await A.send('size', { value: '' }); await W.run(1500)
    const t2 = rect(W, 'Apply')
    report('Size set back to auto on a frame an earlier version set to Android: really back to iOS', !!t2 && t2.height === 44 && S.screen.getPluginData('tt-platform') === '' && A.selected().platform === '', t2 && t2.height)
    const ibMain = new W.N('COMPONENT', 'IconButton', { w: 24, h: 24, x: 3000, y: 0, key: 'k-IconButton' }); W.user(() => W.page.appendChild(ibMain)); W.raw(S.iconButton)._main = ibMain; W.raw(S.close)._main = ibMain
    await A.select([ibMain]); await A.send('target', { value: 'no' }); await W.run(1500)
    const merged = JSON.parse(W.root.getSharedPluginData(NS, 'components') || '{}')
    report('a new "This component" choice keeps the earlier ones: both are in the shared copy, the old copy is cleared', merged['k-SelectableSingleTextButton'] === 'no' && merged['k-IconButton'] === 'no' && W.root.getPluginData('tt-components') === '' && !rect(W, 'SelectableSingleTextButton') && !rect(W, 'IconButton'), merged)
    await A.select([S.screen]); await A.send('remove'); await W.run(1500)
    report('Remove takes away the container an earlier version added, and puts its layer back', wrapped.parent === S.screen && old.removed && /1 container removed/.test(A.message()) && health(W, A, 'legacy'), { parent: wrapped.parent && wrapped.parent.name, message: A.message() })
  }
  {
    // a container already sitting in a closed slot: Remove gives the same answer as Add
    const W = makeWorld({ nestedSlotsLocked: true }); const L = library(W); const S = travel(W, L)
    const wrapper = new W.N('FRAME', 'touch-target', { w: 80, h: 44, layout: 'HORIZONTAL' })
    W.setTT(wrapper, 'wrapper', '{"h":"FIXED","v":"FIXED","flow":false,"abs":false,"c":null}')
    W.attach(S.start, wrapper); W.attach(wrapper, S.slotted)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([S.screen]); await A.send('remove'); await W.run(1000)
    report('Remove where Figma keeps a nested slot closed: "inside a component instance", not "could not be removed"', /1 container is inside a component instance/.test(A.shown()) && !/could not be removed/.test(A.message()) && S.slotted.parent === wrapper && health(W, A, 'closed slot remove'), A.message())
  }
  {
    // opening a page moves what an earlier version stored, without the designer touching anything
    const W = makeWorld(); const L = library(W); const S = travel(W, L)
    const r = (n) => W.raw(n)
    r(S.screen)._data['tt-platform'] = 'android'
    r(S.slotted)._data['tt-mark'] = 'no'          // in a slot: the designer's own layer
    r(S.close)._data['tt-mark'] = 'no'            // part of the Header instance: follows its component
    r(W.root)._data['tt-components'] = JSON.stringify({ 'k-Button': 'no' })
    const other = new W.N('FRAME', 'On page 2', { w: 100, h: 100, data: { 'tt-platform': 'android' } }); W.attach(W.page2, other)
    const A = W.addPlugin('A'); await A.send('init'); await W.run(500)
    const sh = (n, k) => n.getSharedPluginData(NS, k)
    report('opening the plugin moves earlier choices on this page to shared data (frame, slot content, document), leaving the old copy in place', sh(S.screen, 'platform') === 'android' && sh(S.slotted, 'mark') === 'no' && JSON.parse(sh(W.root, 'components') || '{}')['k-Button'] === 'no' && S.screen.getPluginData('tt-platform') === 'android', [sh(S.screen, 'platform'), sh(S.slotted, 'mark'), sh(W.root, 'components')])
    await A.select([S.close])
    report('a layer that is part of an instance is not written to, and is still read from the old place', sh(S.close, 'mark') === '' && A.selected().mark === 'no', [sh(S.close, 'mark'), A.selected().mark])
    report('another page is left alone until it is opened', sh(other, 'platform') === '', sh(other, 'platform'))
    await A.switchPage(W.page2); await W.run(500)
    report('...and moved when it is opened', sh(other, 'platform') === 'android' && health(W, A, 'migrate'), sh(other, 'platform'))
    // moving a choice must not undo a newer one
    const W2 = makeWorld(); const L2 = library(W2); const S2 = travel(W2, L2)
    W2.raw(S2.screen)._data['tt-platform'] = 'ios'; W2.setTT(S2.screen, 'platform', 'android')
    const A2 = W2.addPlugin('A'); await A2.send('init'); await W2.run(500)
    report('a newer shared choice is never overwritten by the old copy', S2.screen.getSharedPluginData(NS, 'platform') === 'android' && health(W2, A2, 'migrate keeps newer'), S2.screen.getSharedPluginData(NS, 'platform'))
  }
  {
    // both copies present (an older and a newer version used on the same file): the shared one wins
    const W = makeWorld(); const L = library(W); const S = travel(W, L)
    W.raw(S.close)._data['tt-mark'] = 'no'
    W.setTT(S.close, 'mark', 'yes')
    W.raw(S.screen)._data['tt-platform'] = 'ios'
    W.setTT(S.screen, 'platform', 'android')
    const A = W.addPlugin('A'); await A.send('init'); await A.select([S.screen]); await A.send('overlay'); await W.run(1500)
    const t = rect(W, 'Close')
    report('both an old and a new copy of a choice: the new (shared) one is used', !!t && t.height === 48 && health(W, A, 'both copies'), t && t.height)
  }
  summary()
})().catch((e) => { console.log('ISSUE scenario file crashed -> ' + (e && e.stack || e)); summary() })
