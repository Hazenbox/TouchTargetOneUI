// Does the canvas agree with the panel and with the README, on the less obvious cases?
const { makeWorld, button, report, summary, scene, names, snapshot, health } = require('./lib')
async function fresh(o) { const W = makeWorld(o); const S = scene(W); const A = W.addPlugin('A'); await A.send('init'); return { W, S, A } }
const rect = (W, name) => W.rectsOf().find((r) => r.name.indexOf(name + ' ·') === 0)
const abs = (r) => { const b = r.absoluteBoundingBox; return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.x + b.width, b: b.y + b.height } }
;(async () => {
  // a. The container itself selected, then Remove
  {
    const { W, S, A } = await fresh()
    await A.select([S.toolbar]); await A.send('apply')
    const w = S.edit.parent
    await A.select([w]); await A.send('remove')
    report('select a container itself and press Remove: removed, with a normal message', !S.edit.parent.tt('wrapper') && A.errors().length === 0 && /1 container cleared/.test(A.message()), { containerRemoved: w.removed, panelShows: A.message() })
    await A.select([S.toolbar]); await A.send('remove')
    // with targets pinned to the container and nothing selected
    await A.select([S.toolbar]); await A.send('apply')
    const w2 = S.del.parent
    await A.select([w2]); await A.send('overlay'); await A.select([]); await A.send('remove'); await W.run(4000)
    report('targets pinned to a container, nothing selected, Remove: no error', A.errors().length === 1 ? false : A.errors().length === 0, { errors: A.errors().slice(-1), panelShows: A.message(), on: A.state().overlayOn })
  }
  // b. "This layer: on" on things the scan skips
  {
    const { W, S, A } = await fresh()
    await A.select([S.toolbar]); await A.send('apply')
    // Send is the layer that gets a container here (Edit and Delete are too close together to wrap).
    const w = S.send.parent
    report('  (Send is wrapped)', !!w.tt('wrapper'), w.name)
    await A.select([S.screen]); await A.send('overlay')
    await A.select([w]); await A.send('mark', { value: 'no', component: false }); await W.run(3000)
    // A container is the plugin's own frame: the choice is refused with an explanation, and nothing is stored on it.
    report('"This layer: off" on a container: refused with an explanation, picker does not claim it is off', /container/.test(A.message()) && A.selected().mark !== 'no' && !!rect(W, 'Send'), { message: A.message(), mark: A.selected().mark })
    await A.send('mark', { value: '', component: false })
    const line = new W.N('LINE', 'Divider', { w: 100, h: 0, x: 20, y: 400 }); W.user(() => S.screen.appendChild(line))
    await A.select([line]); await A.send('mark', { value: 'yes', component: false }); await W.run(3000)
    // A line has no height, so there is no area to draw a target around. The panel must say so, not stay silent.
    report('"This layer: on" on a line (height 0): no target, and the panel says why', !rect(W, 'Divider') && /no width or height/.test(A.message()), `message ${JSON.stringify(A.message())}`)
  }
  // c. "This component: on" on a screen-sized top-level instance
  {
    const { W, S, A } = await fresh()
    const big = new W.N('INSTANCE', 'Sheet', { w: 360, h: 500, x: 4000, y: 0, main: { key: 'k-sheet', name: 'Sheet', parent: null } })
    W.user(() => W.page.appendChild(big))
    await A.select([big]); await A.send('mark', { value: 'yes', component: true }); await A.send('overlay'); await W.run(2000)
    report('"This component: on" on a 360 x 500 instance placed on the page: a target is drawn', !!rect(W, 'Sheet'), `panel: Apply to a layer = ${A.selected().mark} / auto (${A.selected().auto}); message ${JSON.stringify(A.message())}`)
    await A.send('overlay')
    W.user(() => S.screen.appendChild(big)); await A.select([big]); await A.send('overlay'); await W.run(2000)
    report('  ...the same instance inside a screen: a target is drawn', !!rect(W, 'Sheet'), names(W))
  }
  // d. Layer choice against component choice
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay')
    // Send is a copy of a main component on the canvas: a choice on the main reaches every copy, a copy's own choice wins.
    const main = new W.N('COMPONENT', 'Send', { w: 80, h: 32, x: 4000, y: 0, key: 'k-Send' }); W.attach(main, new W.N('RECTANGLE', 'State layer', { w: 80, h: 32 })); W.user(() => W.page.appendChild(main))
    W.raw(S.send)._main = main
    await A.select([main]); await A.send('target', { value: 'no' })
    await A.select([S.send]); await A.send('target', { value: 'yes' }); await W.run(2000)
    const one = !!rect(W, 'Send') && A.selected().mark === 'yes'
    await A.select([main]); await A.send('target', { value: 'yes' })
    await A.select([S.send]); await A.send('target', { value: 'no' }); await W.run(2000)
    const two = !rect(W, 'Send') && A.selected().mark === 'no'
    await A.send('target', { value: '' }); await W.run(2000)
    const three = !!rect(W, 'Send') && A.selected().mark === '' && A.selected().auto === 'tappable'
    await A.select([main]); await A.send('target', { value: 'no' }); await W.run(2000)
    await A.select([S.send])
    const four = !rect(W, 'Send') && A.selected().mark === '' && A.selected().auto === 'not tappable'
    await A.select([main])
    const fourMain = A.selected().mark === 'no' && A.selected().auto === 'tappable'
    await A.send('target', { value: '' }); await W.run(2000)
    report('a copy\'s own choice beats its main component\'s; clearing each falls back; the picker shows each layer\'s own choice and what auto means', one && two && three && four && fourMain && !!rect(W, 'Send') && health(W, A, 'conflict'), [one, two, three, four, fourMain])
  }
  // e. Platform picked on nested levels, then cleared
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay')
    const size = (n) => { const r = rect(W, n); return r ? r.width + 'x' + r.height : null }
    const steps = []
    await A.send('size', { value: 'android' }); steps.push([size('Edit'), size('Nav item')])
    await A.select([S.toolbar]); await A.send('size', { value: 'ios' }); steps.push([size('Edit'), size('Nav item')])
    await A.select([S.edit]); await A.send('size', { value: 'android' }); steps.push([size('Edit'), size('Delete'), size('Nav item')])
    await A.select([S.toolbar]); await A.send('size', { value: '' }); steps.push([size('Edit'), size('Delete'), A.selected().platformAuto])
    await A.select([S.screen]); await A.send('size', { value: '' }); steps.push([size('Edit'), size('Delete'), size('Nav item'), A.selected().platformAuto])
    await A.select([S.edit]); steps.push([A.selected().platform])
    await A.send('size', { value: '' }); steps.push([size('Edit'), A.selected().platformAuto])
    const want = [['48x48', '48x48'], ['44x44', '48x48'], ['48x48', '44x44', '48x48'], ['48x48', '48x48', 'android'], ['48x48', '44x44', '44x44', 'ios'], ['android'], ['44x44', 'ios']]
    report('platform on screen > toolbar > button, cleared from the middle outwards: every step right', JSON.stringify(steps) === JSON.stringify(want) && health(W, A, 'platform'), steps)
    // nothing selected: the picker acts on the pinned frame
    await A.select([]); await A.send('size', { value: 'android' })
    report('nothing selected while shown: Size acts on the pinned frame', size('Nav item') === '48x48' && A.selected().platform === 'android' && A.selected().sizeCount === 1, [size('Nav item'), A.selected()])
  }
  // f. Mixed multi-selection
  {
    const { W, S, A } = await fresh()
    await A.select([S.edit]); await A.send('mark', { value: 'no', component: false }); await A.send('size', { value: 'android' })
    await A.select([S.send, S.edit])
    const s1 = A.selected()
    await A.select([S.edit, S.send])
    const s2 = A.selected()
    report('mixed selection (one layer off + Android, one untouched): the pickers do not show one layer\'s values as if they held for all', s1.mark === s2.mark && s1.platform === s2.platform, `Send first: This layer="${s1.mark || 'auto'}", Size="${s1.platform || 'auto'}"; Edit first: This layer="${s2.mark}", Size="${s2.platform}" (same two layers selected)`)
  }
  // g. A main component inside a hidden frame
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const holder = new W.N('FRAME', 'Hidden holder', { w: 200, h: 200, x: 0, y: 0, visible: false }); W.page.appendChild(holder)
    const comp = new W.N('COMPONENT', 'Btn', { w: 30, h: 30, x: 10, y: 10 }); comp.appendChild(new W.N('RECTANGLE', 'State layer', { w: 30, h: 30 })); holder.appendChild(comp)
    await A.select([comp]); await A.send('overlay'); await W.run(2000)
    report('component inside a hidden frame: no target drawn for an invisible layer', W.rectsOf().length === 0, names(W))
    await A.send('overlay')
  }
  // h. A big top-level group is treated as a screen
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const g = new W.N('GROUP', 'Loose group'); W.page.appendChild(g)
    const b1 = button(W, 'Corner', { w: 20, h: 20, x: 0, y: 0 }), b2 = button(W, 'Far', { w: 20, h: 20, x: 600, y: 600 })
    g.appendChild(b1); g.appendChild(b2)
    await A.select([g]); await A.send('overlay'); await W.run(2000)
    const r = rect(W, 'Corner')
    report('button at the corner of a large top-level group: full target (a group is not a screen)', r && /full$/.test(r.name), r && r.name)
    await A.send('overlay')
  }
  // i. Two small frames side by side, both pinned
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const f1 = new W.N('FRAME', 'Card A', { w: 100, h: 60, x: 0, y: 0 }), f2 = new W.N('FRAME', 'Card B', { w: 100, h: 60, x: 104, y: 0 })
    W.page.appendChild(f1); W.page.appendChild(f2)
    const a = button(W, 'A close', { w: 20, h: 20, x: 78, y: 20 }), b = button(W, 'B menu', { w: 20, h: 20, x: 2, y: 20 })
    f1.appendChild(a); f2.appendChild(b)
    await A.select([f1, f2]); await A.send('overlay'); await W.run(2000)
    const ra = abs(rect(W, 'A close')), rb = abs(rect(W, 'B menu'))
    report('buttons 8 px apart in two neighbouring cards: targets do not overlap', ra.r <= rb.x + 0.01, `A close target ends at x=${ra.r}, B menu target starts at x=${rb.x}: ${ra.r - rb.x}px overlap, both labelled "${rect(W, 'A close').name.split(' · ')[2]}"`)
    await A.send('overlay')
    // same two buttons inside one screen
    const scr = new W.N('FRAME', 'Screen', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(scr); scr.appendChild(f1); scr.appendChild(f2)
    await A.select([scr]); await A.send('overlay'); await W.run(2000)
    const ra2 = abs(rect(W, 'A close')), rb2 = abs(rect(W, 'B menu'))
    report('  ...the same cards inside one screen: no overlap, both full', ra2.r <= rb2.x + 0.01 && /full$/.test(rect(W, 'A close').name), [ra2, rb2])
  }
  // k. Detection rules from the README
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const scr = new W.N('FRAME', 'Screen', { w: 390, h: 844 }); W.page.appendChild(scr)
    const mk = (type, name, o, kids) => { const n = new W.N(type, name, Object.assign({ w: 40, h: 40, main: type === 'INSTANCE' ? { key: 'k-' + name, name, parent: null } : null }, o)); (kids || []).forEach((k) => W.attach(n, k)); return n }
    const st = () => new W.N('RECTANGLE', 'State layer', { w: 10, h: 10 })
    let y = 0; const put = (n) => { W.raw(n)._y = (y += 60); W.attach(scr, n); return n }
    put(mk('INSTANCE', 'deep-state', {}, [mk('FRAME', 'f', {}, [mk('FRAME', 'g', {}, [st()])])]))            // own state layer, nested in plain frames: tappable
    put(mk('INSTANCE', 'card-with-button', {}, [mk('INSTANCE', 'inner-btn', { w: 20, h: 20 }, [st()])]))       // only the inner one
    put(mk('INSTANCE', 'card-with-slot', {}, [mk('SLOT', 'slot', {}, [st()])]))                                // not tappable
    put(mk('FRAME', 'plain-direct', {}, [st()]))                                                               // tappable
    put(mk('FRAME', 'plain-deep', {}, [mk('FRAME', 'x', { w: 30, h: 30 }, [new W.N('RECTANGLE', 'bg', {})])])) // not
    put(mk('INSTANCE', 'control-with-inner-frame', {}, [mk('FRAME', 'inner-frame', { w: 30, h: 30 }, [st()])])) // control yes, inner frame no
    put(mk('FRAME', 'hover-only', { reactions: [{ trigger: { type: 'ON_HOVER' } }] }))                         // not
    put(mk('FRAME', 'press', { reactions: [{ trigger: { type: 'ON_PRESS' } }] }))                              // tappable
    put(mk('FRAME', 'no-trigger', { reactions: [{ trigger: null }, {}] }))                                     // not, and must not throw
    put(mk('INSTANCE', 'state-only-name', { }, [new W.N('RECTANGLE', 'Estate layers', { w: 5, h: 5 })]))       // "Estate layers" contains "statelayer"
    put(mk('INSTANCE', 'State layer', {}, [new W.N('RECTANGLE', 'bg', {})]))                                    // a component itself named State layer: never
    await A.select([scr]); await A.send('overlay'); await W.run(2000)
    const got = names(W)
    const want = ['control-with-inner-frame', 'deep-state', 'inner-btn', 'plain-direct', 'press'].sort()
    report('detection rules (own state layer, nested instance, slot, plain frame, control\'s own build, hover vs tap, malformed reactions)', JSON.stringify(got.filter((n) => n !== 'state-only-name')) === JSON.stringify(want) && health(W, A, 'detect'), got)
    report('  a layer named "Estate layers" does not count as a state layer', !got.includes('state-only-name'), 'isStateLayerName matches any name containing "statelayer" once punctuation and spaces are dropped ("Estate layers", "Reinstate layer")')
  }
  // m. The plugin's own drawing selected (via the layers panel)
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay')
    const r = W.rectsOf()[0], ov = W.overlays()[0]
    const before = snapshot(W)
    await A.select([r])
    report('a target rectangle selected: the button still says Hide (the drawing is not part of the design)', A.selected().targets === 'hide', A.selected().targets)
    // A drawn target counts as nothing selected: Size then applies to the shown screen, as after clicking away.
    for (const [t, x] of [['mark', { value: 'yes', component: false }], ['apply'], ['remove'], ['mark', { value: 'no', component: false }]]) await A.send(t, x)
    await W.run(5000)
    await W.run(5000)
    report('a target rectangle selected, then This layer / Add / Remove: overlay unchanged, no errors', JSON.stringify(snapshot(W)) === JSON.stringify(before) && !r.tt('mark') && health(W, A, 'own rect') && !W.rectsOf().some((x) => x.tt('wrapper')), { now: snapshot(W).length, was: before.length, wrappersInOverlay: ov.removed ? 'overlay gone' : ov.children.filter((x) => x.tt('wrapper')).length, msg: A.message() })
    await A.select([ov]); await A.send('mark', { value: 'yes', component: false }); await A.send('apply'); await A.send('size', { value: 'android' }); await W.run(3000)
    report('the overlay frame itself selected: actions treat it as nothing selected', health(W, A, 'own overlay') && W.overlays().length === 1, A.message())
    await A.send('overlay')
    report('  ...Hide still clears everything', W.overlays().length === 0)
  }
  summary()
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(2) })
