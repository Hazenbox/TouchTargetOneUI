// Add / Remove containers, with the mock's small auto-layout engine so positions can be compared.
const { makeWorld, button, report, summary, scene, names, snapshot, health } = require('./lib')
const r2 = (v) => Math.round(v * 100) / 100
function design(root) {
  const out = []
  const walk = (n, depth) => {
    const b = n.absoluteBoundingBox
    out.push(`${'  '.repeat(depth)}${n.type} "${n.name}" #${n.id} in #${n.parent.id}[${n.parent.children.indexOf(n)}] abs ${r2(b.x)},${r2(b.y)} ${r2(b.width)}x${r2(b.height)} local ${r2(n.x)},${r2(n.y)} ${n.layoutSizingHorizontal}/${n.layoutSizingVertical} ${n.layoutPositioning} ${JSON.stringify(n.constraints)}`)
    if (n.type !== 'INSTANCE' && n.children) n.children.forEach((c) => walk(c, depth + 1))
  }
  walk(root, 0)
  return out
}
const diff = (a, b) => { const d = []; for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) d.push({ was: a[i] && a[i].trim(), now: b[i] && b[i].trim() }); return d.slice(0, 3) }
const wrappersIn = (root) => { const w = []; const walk = (n) => { if (n.getPluginData('tt-wrapper')) w.push(n); if (n.children && n.type !== 'INSTANCE') n.children.forEach(walk) }; walk(root); return w }
const absOf = (n) => { const b = n.absoluteBoundingBox; return [r2(b.x), r2(b.y), r2(b.width), r2(b.height)] }

function freeScene(W) {
  const screen = new W.N('FRAME', 'Screen', { w: 390, h: 844, x: 500, y: 100 }); W.page.appendChild(screen)
  const a = button(W, 'Free A', { w: 20, h: 20, x: 100, y: 200, constraints: { horizontal: 'MAX', vertical: 'CENTER' } })
  const b = button(W, 'Free B', { w: 30, h: 60, x: 200, y: 200 })
  const t = new W.N('TEXT', 'Link', { w: 40, h: 12, x: 20, y: 420, sizingH: 'HUG', sizingV: 'HUG', reactions: [{ trigger: { type: 'ON_CLICK' } }] })
  screen.appendChild(a); screen.appendChild(b); screen.appendChild(t)
  const g = new W.N('GROUP', 'Group'); screen.appendChild(g)
  const ga = button(W, 'Grouped A', { w: 16, h: 16, x: 50, y: 600 }), gb = button(W, 'Grouped B', { w: 16, h: 16, x: 120, y: 610 })
  g.appendChild(ga); g.appendChild(gb)
  return { screen, a, b, t, g, ga, gb }
}
function flowScene(W) {
  const screen = new W.N('FRAME', 'Screen', { w: 390, h: 844, x: 500, y: 100 }); W.page.appendChild(screen)
  const bar = new W.N('FRAME', 'Bar', { w: 358, h: 56, x: 16, y: 40, layout: 'HORIZONTAL', spacing: 8, padding: 4, counterAlign: 'CENTER' }); screen.appendChild(bar)
  const a = button(W, 'Flow A', { w: 20, h: 20 }), b = button(W, 'Flow B', { w: 24, h: 24 }), wide = button(W, 'Flow fill', { w: 50, h: 30 }), abs = button(W, 'Badge', { w: 12, h: 12 })
  bar.appendChild(a); bar.appendChild(b); bar.appendChild(wide); bar.appendChild(abs)
  W.user(() => { wide.layoutSizingHorizontal = 'FILL'; abs.layoutPositioning = 'ABSOLUTE'; abs.x = 300; abs.y = 2; abs.constraints = { horizontal: 'MAX', vertical: 'MIN' } })
  const col = new W.N('FRAME', 'Column', { w: 200, h: 300, x: 16, y: 200, layout: 'VERTICAL', spacing: 12 }); screen.appendChild(col)
  W.user(() => { col.layoutSizingVertical = 'HUG' })
  const c1 = button(W, 'Row 1', { w: 200, h: 30 }), c2 = button(W, 'Row 2', { w: 200, h: 30 })
  col.appendChild(c1); col.appendChild(c2)
  W.user(() => { c1.layoutSizingHorizontal = 'FILL' })
  return { screen, bar, a, b, wide, abs, col, c1, c2 }
}

;(async () => {
  // 1. Free-positioned layers: Add must not move them; Remove must restore the design exactly
  {
    const W = makeWorld(); const S = freeScene(W); const A = W.addPlugin('A'); await A.send('init')
    const before = design(S.screen), pos = [S.a, S.b, S.t, S.ga, S.gb].map(absOf)
    await A.select([S.screen]); await A.send('apply')
    report('free layers: Add wraps all five', /^5 containers added/.test(A.message()) && wrappersIn(S.screen).length === 5 && health(W, A, 'free add'), A.message())
    report('free layers: Add leaves each layer exactly where it was', JSON.stringify([S.a, S.b, S.t, S.ga, S.gb].map(absOf)) === JSON.stringify(pos), { before: pos, after: [S.a, S.b, S.t, S.ga, S.gb].map(absOf) })
    const w = S.a.parent
    report('free layers: container keeps the layer\'s constraints and is centred on it', JSON.stringify(w.constraints) === '{"horizontal":"MAX","vertical":"CENTER"}' && JSON.stringify(absOf(w)) === JSON.stringify([588, 288, 44, 44]), [w.constraints, absOf(w)])
    await A.send('remove')
    report('free layers: Remove restores the design exactly', diff(before, design(S.screen)).length === 0 && health(W, A, 'free remove'), diff(before, design(S.screen)))
    // Add, change platform, Remove
    await A.send('apply')
    await A.send('size', { value: 'android' })
    report('free layers: after Add, switching to Android keeps each layer where it was', JSON.stringify([S.a, S.b, S.t, S.ga, S.gb].map(absOf)) === JSON.stringify(pos), { before: pos[0], after: absOf(S.a), container: absOf(S.a.parent) })
    await A.send('remove')
    await A.send('size', { value: '' })
    report('free layers: Add, Android, Remove restores the design exactly', diff(before, design(S.screen)).length === 0, diff(before, design(S.screen)))
  }
  // 2. Auto-layout parents
  {
    const W = makeWorld(); const S = flowScene(W); const A = W.addPlugin('A'); await A.send('init')
    await W.run(100)
    const before = design(S.screen)
    await A.select([S.screen]); await A.send('apply')
    report('auto layout: Add wraps and reports', /containers added/.test(A.message()) && health(W, A, 'flow add'), A.message())
    const ws = wrappersIn(S.screen)
    report('auto layout: every container is at least 44 x 44 and holds one layer', ws.length >= 5 && ws.every((w) => w.width >= 44 && w.height >= 44 && w.children.length === 1), ws.map((w) => [w.children[0].name, w.width, w.height, w.layoutSizingHorizontal, w.layoutPositioning]))
    // The badge overlaps the button it sits on, so a container around it would overlap that button's:
    // it is skipped with a reason. Wrapped (as an absolute container) or skipped, it must not move.
    report('auto layout: the absolute badge stays where it was', JSON.stringify(absOf(S.abs)) === JSON.stringify([816, 142, 12, 12]) && (S.abs.parent.layoutPositioning === 'ABSOLUTE' || /too close/.test(A.message())), [absOf(S.abs), S.abs.parent.layoutPositioning, A.message()])
    report('auto layout: the fill layer still fills', S.wide.layoutSizingHorizontal === 'FILL' && S.wide.parent.layoutSizingHorizontal === 'FILL', [S.wide.layoutSizingHorizontal, S.wide.parent.layoutSizingHorizontal])
    await A.send('remove')
    report('auto layout: Remove restores the design exactly', diff(before, design(S.screen)).length === 0 && health(W, A, 'flow remove'), diff(before, design(S.screen)))
    await A.send('apply'); await A.send('apply')
    report('auto layout: Add twice adds nothing the second time', /^0 containers added/.test(A.message()) && wrappersIn(S.screen).length === ws.length, A.message())
    await A.send('overlay'); await W.run(3000)
    // The badge sits on top of the "Flow fill" button, so those two targets overlap and are honestly reported as reduced.
    // Every other target must be full.
    const badTargets = W.rectsOf().filter((r) => !/full$/.test(r.name) && !/^(Badge|Flow fill) /.test(r.name)).map((r) => r.name)
    report('auto layout: Add then Show: every target full, except the badge and the button it overlaps', badTargets.length === 0 && health(W, A, 'add then show'), { badTargets, targets: W.rectsOf().map((r) => r.name), wrappers: ws.length })
    await A.send('overlay'); await A.send('remove')
    report('auto layout: ...Hide and Remove restore the design exactly', diff(before, design(S.screen)).length === 0, diff(before, design(S.screen)))
  }
  // 3. A frame and a layer inside it selected together
  {
    const W = makeWorld(); const S = freeScene(W); const A = W.addPlugin('A'); await A.send('init')
    const before = design(S.screen)
    await A.select([S.screen, S.a]); await A.send('apply')
    const depth = (() => { let d = 0; for (let p = S.a.parent; p && p.getPluginData('tt-wrapper'); p = p.parent) d++; return d })()
    report('frame + a layer inside it selected: the layer gets one container', depth === 1, `"${S.a.name}" is wrapped ${depth} times; message: ${A.message()}`)
    await A.send('remove')
    report('  ...Remove still restores the design', diff(before, design(S.screen)).length === 0, diff(before, design(S.screen)))
  }
  // 4. Remove on things never wrapped / after the designer edited the container
  {
    const W = makeWorld(); const S = freeScene(W); const A = W.addPlugin('A'); await A.send('init')
    const before = design(S.screen)
    await A.select([S.screen]); await A.send('remove')
    report('Remove on a frame never wrapped: says 0, changes nothing', /^0 containers removed/.test(A.message()) && diff(before, design(S.screen)).length === 0 && health(W, A, 'remove none'), A.message())
    const edits = {
      'a second layer added to the container': (w) => w.appendChild(new W.N('RECTANGLE', 'Extra', { w: 5, h: 5 })),
      'the wrapped layer deleted': (w) => w.children[0].remove(),
      'auto layout removed from the container': (w) => { w.layoutMode = 'NONE' },
      'the container moved': (w) => { w.x = w.x + 37; w.y = w.y - 11 },
      'the container resized by hand': (w) => { w.resize(120, 90) },
      'the container renamed and locked': (w) => { w.name = 'my frame'; w.locked = true },
      'the container hidden': (w) => { w.visible = false },
      'the layer inside set to absolute and moved': (w) => { const c = w.children[0]; c.layoutPositioning = 'ABSOLUTE'; c.x = 30; c.y = 30 },
      'the container dragged into another frame': (w) => { const f = new W.N('FRAME', 'Elsewhere', { w: 100, h: 100, x: 250, y: 500 }); S.screen.appendChild(f); f.appendChild(w); w.x = 10; w.y = 10 },
      'the container turned into auto-layout parent child (parent gets auto layout)': (w) => { S.screen.layoutMode = 'VERTICAL' },
      'the container duplicated': (w) => { const c = W.clone(w); S.screen.appendChild(c); c.x = 300; c.y = 700 },
      'the stored note on the container damaged (null)': (w) => W.raw(w)._data['tt-wrapper'] = 'null',
      'the stored note on the container damaged (text)': (w) => W.raw(w)._data['tt-wrapper'] = 'x',
      'the stored note on the container damaged ({})': (w) => W.raw(w)._data['tt-wrapper'] = '{}',
    }
    for (const [label, edit] of Object.entries(edits)) {
      const W2 = makeWorld(); const S2 = freeScene(W2); const A2 = W2.addPlugin('A'); await A2.send('init')
      await A2.select([S2.screen]); await A2.send('apply')
      const w = S2.a.parent
      const editFn = edits[label].toString()
      try {
        // re-bind the edit to this world
        W2.user(() => (new Function('W', 'S', 'w', `return (${editFn})(w)`))(W2, S2, w))
      } catch (e) { report(`Remove after ${label}: mock refused the edit`, false, e.message); continue }
      await W2.run(100)
      const whereA = S2.a.removed ? null : absOf(S2.a)
      await A2.send('remove')
      const left = wrappersIn(S2.screen)
      const msg = A2.message()
      const nowA = S2.a.removed ? null : absOf(S2.a)
      const empties = left.filter((x) => x.children.length === 0).length
      // Once the parent has auto layout, it decides where the layer goes: "stays put" cannot be asked of that case.
      const placedByParent = /parent gets auto layout/.test(label)
      report(`Remove after ${label}: no error, no empty container left, layer stays put`, health(W2, A2, label) && empties === 0 && (placedByParent || JSON.stringify(whereA) === JSON.stringify(nowA)),
        { message: msg, containersLeft: left.map((x) => `${x.name}(${x.children.length})`), layerWas: whereA, layerNow: nowA })
    }
  }
  // 5. Main components and instances
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const comp = new W.N('COMPONENT', 'Card', { w: 200, h: 100, x: 0, y: 0 }); W.page.appendChild(comp)
    const inner = button(W, 'Inner', { w: 20, h: 20, x: 10, y: 10 }); comp.appendChild(inner)
    const screen = new W.N('FRAME', 'Screen', { w: 390, h: 844, x: 500 }); W.page.appendChild(screen)
    const inst = W.clone(comp); W.raw(inst)._type = 'INSTANCE'; W.raw(inst)._main = comp; screen.appendChild(inst)
    await A.select([screen]); await A.send('apply')
    report('layer inside an instance: skipped with a reason, instance untouched', /0 containers added/.test(A.message()) && /inside a component/.test(A.message()) && health(W, A, 'inst'), A.message())
    await A.select([comp]); await A.send('apply')
    report('main component selected on purpose: wrapped', /^1 container added/.test(A.message()) && inner.parent.getPluginData('tt-wrapper') !== '', A.message())
    // an instance now carries a copy of the container: Remove on the instance must not throw
    const inst2 = W.clone(comp); W.raw(inst2)._type = 'INSTANCE'; W.raw(inst2)._main = comp; W.user(() => screen.appendChild(inst2))
    await A.select([screen]); await A.send('remove'); await A.send('size', { value: 'android' }); await A.send('apply'); await A.send('overlay'); await W.run(3000)
    report('container inside an instance: Remove / Size / Add / Show do not throw', health(W, A, 'inst wrapper'), A.message())
    const t = W.rectsOf().map((r) => r.name)
    report('  ...and the wrapped layer inside the instance still gets a target', t.some((n) => n.indexOf('Inner ·') === 0), t)
  }
  // 6. Wrapping the pinned frame itself, and a nested tappable pair
  {
    const W = makeWorld(); const A = W.addPlugin('A'); await A.send('init')
    const screen = new W.N('FRAME', 'Screen', { w: 390, h: 844, x: 500 }); W.page.appendChild(screen)
    const row = new W.N('FRAME', 'Row', { w: 300, h: 30, x: 10, y: 10 }); row.appendChild(new W.N('RECTANGLE', 'State layer', { w: 300, h: 30 })); screen.appendChild(row)
    const chip = button(W, 'Chip', { w: 20, h: 20, x: 270, y: 5 }); row.appendChild(chip)
    const before = design(screen)
    await A.select([chip]); await A.send('overlay'); await W.run(2000)
    await A.send('apply'); await W.run(4000)
    report('Add on the pinned layer itself: targets stay on, no errors', A.state().overlayOn && W.rectsOf().length >= 1 && health(W, A, 'pinned wrap'), [A.message(), names(W)])
    await A.select([screen]); await A.send('apply'); await W.run(4000)
    await A.send('remove'); await W.run(4000)
    report('nested tappables (chip in a tappable row): Add then Remove restores exactly', diff(before, design(screen)).length === 0 && health(W, A, 'nested'), diff(before, design(screen)))
    report('  ...targets still shown for the pinned chip after all that', A.state().overlayOn && names(W).includes('Chip'), names(W))
  }
  // 7. A marked layer that cannot be wrapped: vector in a boolean group, a variant, the screen itself
  {
    const W = makeWorld(); const S = scene(W); const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('mark', { value: 'yes', component: false }); await A.send('apply')
    report('screen itself marked tappable, then Add: no error, screen not wrapped', health(W, A, 'screen marked') && S.screen.parent.type === 'PAGE', A.message())
    await A.send('overlay'); await W.run(2000)
    report('  ...Show draws a target for the marked screen without errors', health(W, A, 'screen target') && names(W).includes('Screen'), names(W))
  }
  summary()
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(2) })
