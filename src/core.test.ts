import test from 'node:test'
import assert from 'node:assert/strict'
import { LayerLike, Rect, bottom, placeNotes, contains, divide, expand, firstPlatform, hasDirectStateLayer, hasStateLayer, isInteractionCollection, isStateLayerName, overlapArea, resolveTargets, right, statusOf } from './core'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, `${a} is not ${b}`)

test('a layer follows the nearest platform picked around it', () => {
  // Nothing picked anywhere: the default.
  assert.equal(firstPlatform(['', '', ''], 'ios'), 'ios')
  // Picked on the screen (outermost): every layer inside follows.
  assert.equal(firstPlatform(['', '', 'android'], 'ios'), 'android')
  // Picked on a nested frame too: the nearer pick wins.
  assert.equal(firstPlatform(['', 'ios', 'android'], 'ios'), 'ios')
  // Picked on the layer itself.
  assert.equal(firstPlatform(['android', 'ios'], 'ios'), 'android')
  // Anything unexpected is ignored.
  assert.equal(firstPlatform(['auto', 'web', 'android'], 'ios'), 'android')
})

const layer = (name: string, type = 'FRAME', children?: LayerLike[]): LayerLike => ({ name, type, children })

test('state layer names in any spelling', () => {
  for (const n of ['State layer', 'state-layer', 'StateLayer', '.state layer', 'State Layer / hover', '🔵 state_layer']) {
    assert.ok(isStateLayerName(n), n)
  }
  for (const n of ['State', 'Layer', 'Statement layer', 'Estate', 'Label', 'Estate layers', 'Layer state', 'Interstate layer']) assert.ok(!isStateLayerName(n), n)
  assert.ok(isStateLayerName('Show state layer=true'))
  assert.ok(isStateLayerName('statelayer'))
})

test('a component with a state layer is tappable', () => {
  const button = layer('Button', 'INSTANCE', [layer('State layer', 'RECTANGLE'), layer('Label', 'TEXT')])
  assert.ok(hasStateLayer(button))
})

test('the interaction-state collection is recognised by name, or by its modes', () => {
  const oneUi = ['Idle', 'Hover', 'Pressed', 'Focus']
  for (const n of ['4 Interaction state', 'Interaction States', 'interaction-state', 'InteractionState', '04_interaction_states', 'interactionstate']) {
    assert.ok(isInteractionCollection(n, []), n)
  }
  // Named something else: the modes decide.
  assert.ok(isInteractionCollection('States', oneUi))
  assert.ok(isInteractionCollection('State', ['auto (idle)', 'hovered', 'pressed']))
  // The library's other collections are not it, whatever they hold.
  for (const [n, modes] of [
    ['1 Appearance', ['primary', 'secondary', 'neutral']],
    ['2 Fill emphasis', ['bold', 'subtle', 'ghost']],
    ['4.5 Disabled', ['false', 'true']],
    ['6 Density', ['compact', 'default', 'open']],
    ['7 Platform', ['mobile', 'tablet', 'desktop']],
    ['02 Colour Mode', ['light', 'dark']],
    ['Interactions', ['on', 'off']],
    ['State of the art', ['a', 'b']],
    ['Press', ['pressed', 'released']],
  ] as [string, string[]][]) {
    assert.ok(!isInteractionCollection(n, modes), n)
  }
})

test('the state layer may sit a few frames deep, or be a nested instance itself', () => {
  const deep = layer('Nav item', 'INSTANCE', [layer('Container', 'FRAME', [layer('Icon wrap', 'FRAME', [layer('state-layer', 'FRAME')])])])
  const asInstance = layer('Avatar', 'INSTANCE', [layer('Image', 'RECTANGLE'), layer('State layer', 'INSTANCE', [layer('Overlay', 'RECTANGLE')])])
  assert.ok(hasStateLayer(deep))
  assert.ok(hasStateLayer(asInstance))
})

test('a card is not tappable just because it holds a button', () => {
  const button = layer('Button', 'INSTANCE', [layer('State layer', 'RECTANGLE')])
  const card = layer('Card', 'INSTANCE', [layer('Title', 'TEXT'), layer('Actions', 'FRAME', [button])])
  assert.ok(!hasStateLayer(card))
  assert.ok(hasStateLayer(button))
})

test('content inside a slot is judged on its own', () => {
  const button = layer('Button', 'INSTANCE', [layer('State layer', 'RECTANGLE')])
  const sheet = layer('Bottom sheet', 'INSTANCE', [layer('Slot', 'SLOT', [button])])
  assert.ok(!hasStateLayer(sheet))
})

test('a hand-built row dropped into a slot does not make the whole card tappable', () => {
  const row = layer('Row', 'FRAME', [layer('State layer', 'RECTANGLE'), layer('Label', 'TEXT')])
  const card = layer('Card', 'INSTANCE', [layer('Slot', 'SLOT', [row])])
  assert.ok(!hasStateLayer(card))
  assert.ok(hasDirectStateLayer(row))
})

test('a plain frame counts only when the state layer sits directly inside it', () => {
  const detached = layer('Button', 'FRAME', [layer('State layer', 'RECTANGLE'), layer('Label', 'TEXT')])
  const toolbar = layer('Toolbar', 'FRAME', [detached])
  const screen = layer('Screen', 'FRAME', [toolbar])
  assert.ok(hasDirectStateLayer(detached))
  assert.ok(!hasDirectStateLayer(toolbar))
  assert.ok(!hasDirectStateLayer(screen))
})

test('a chip and the icon button inside it are both tappable', () => {
  const remove = layer('Icon button', 'INSTANCE', [layer('State layer', 'RECTANGLE')])
  const chip = layer('Chip', 'INSTANCE', [layer('State layer', 'RECTANGLE'), layer('Label', 'TEXT'), remove])
  assert.ok(hasStateLayer(chip))
  assert.ok(hasStateLayer(remove))
})

test('a plain layer and an icon without a state layer are not tappable', () => {
  assert.ok(!hasStateLayer(layer('Icon', 'INSTANCE', [layer('Vector', 'VECTOR')])))
  assert.ok(!hasStateLayer(layer('Divider', 'LINE')))
})

test('expand grows around the centre and never shrinks', () => {
  assert.deepEqual(expand({ x: 100, y: 100, w: 20, h: 20 }, 48), { x: 86, y: 86, w: 48, h: 48 })
  assert.deepEqual(expand({ x: 0, y: 0, w: 200, h: 32 }, 44), { x: 0, y: -6, w: 200, h: 44 })
  assert.deepEqual(expand({ x: 0, y: 0, w: 60, h: 60 }, 44), { x: 0, y: 0, w: 60, h: 60 })
})

test('a lone small icon gets a centred full target', () => {
  const [o] = resolveTargets([{ id: 'a', visual: { x: 100, y: 100, w: 16, h: 16 }, min: 48 }], 24)
  assert.equal(o.status, 'ok')
  assert.deepEqual(o.effective, { x: 84, y: 84, w: 48, h: 48 })
  assert.ok(!o.shifted)
  assert.deepEqual(o.insets, { left: 16, top: 16, right: 16, bottom: 16 })
  assert.equal(o.room, undefined)
})

test('two 20px icons 4px apart both get a full target by shifting apart', () => {
  const out = resolveTargets(
    [
      { id: 'edit', visual: { x: 100, y: 100, w: 20, h: 20 }, min: 48 },
      { id: 'delete', visual: { x: 124, y: 100, w: 20, h: 20 }, min: 48 },
    ],
    24,
  )
  // The line between them is halfway across the 4px gap, at x = 122.
  assert.deepEqual(out[0].effective, { x: 74, y: 86, w: 48, h: 48 })
  assert.deepEqual(out[1].effective, { x: 122, y: 86, w: 48, h: 48 })
  assert.equal(out[0].status, 'ok')
  assert.equal(out[1].status, 'ok')
  assert.ok(out[0].shifted && out[1].shifted)
  assert.deepEqual(out[0].insets, { left: 26, top: 14, right: 2, bottom: 14 })
  assert.deepEqual(out[1].insets, { left: 2, top: 14, right: 26, bottom: 14 })
})

test('icons far enough apart stay centred', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 0, y: 0, w: 20, h: 20 }, min: 48 },
      { id: 'b', visual: { x: 48, y: 0, w: 20, h: 20 }, min: 48 },
    ],
    24,
  )
  assert.equal(out[0].status, 'ok')
  assert.ok(!out[0].shifted && !out[1].shifted)
})

test('stacked rows shift apart vertically', () => {
  const out = resolveTargets(
    [
      { id: 'top', visual: { x: 0, y: 0, w: 200, h: 32 }, min: 44 },
      { id: 'below', visual: { x: 0, y: 36, w: 200, h: 32 }, min: 44 },
    ],
    24,
  )
  assert.deepEqual(out[0].effective, { x: 0, y: -10, w: 200, h: 44 })
  assert.deepEqual(out[1].effective, { x: 0, y: 34, w: 200, h: 44 })
  assert.equal(out[0].status, 'ok')
  assert.equal(out[1].status, 'ok')
})

test('a control inside another tappable is left alone', () => {
  const out = resolveTargets(
    [
      { id: 'chip', visual: { x: 0, y: 0, w: 120, h: 32 }, min: 48 },
      { id: 'remove', visual: { x: 96, y: 8, w: 16, h: 16 }, min: 48 },
    ],
    24,
  )
  assert.equal(out[0].effective.h, 48)
  assert.equal(out[1].effective.w, 48)
  assert.ok(!out[0].shifted && !out[1].shifted)
})

test('three in a row: the outer two are full, the middle one is boxed in', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 0, y: 0, w: 24, h: 24 }, min: 48 },
      { id: 'b', visual: { x: 32, y: 0, w: 24, h: 24 }, min: 48 },
      { id: 'c', visual: { x: 64, y: 0, w: 24, h: 24 }, min: 48 },
    ],
    24,
  )
  assert.equal(out[0].status, 'ok')
  assert.equal(out[2].status, 'ok')
  near(out[0].effective.x + out[0].effective.w, 28)
  near(out[2].effective.x, 60)
  near(out[1].effective.w, 32)
  assert.equal(out[1].status, 'reduced')
  assert.deepEqual(out[1].room, { axis: 'x', available: 32, needed: 48 })
})

test('a boxed-in target below the floor is reported as small', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 0, y: 0, w: 16, h: 16 }, min: 48 },
      { id: 'b', visual: { x: 18, y: 0, w: 16, h: 16 }, min: 48 },
      { id: 'c', visual: { x: 36, y: 0, w: 16, h: 16 }, min: 48 },
    ],
    24,
  )
  near(out[1].effective.w, 18)
  assert.equal(out[1].status, 'small')
})

test('next to a screen edge the target shifts inward and stays full', () => {
  const [o] = resolveTargets(
    [{ id: 'close', visual: { x: 366, y: 8, w: 20, h: 20 }, min: 48, clip: { x: 0, y: 0, w: 390, h: 844 } }],
    24,
  )
  assert.deepEqual(o.effective, { x: 342, y: 0, w: 48, h: 48 })
  assert.equal(o.status, 'ok')
  assert.ok(o.shifted)
  assert.ok(!o.clipped)
})

test('boxed in between a neighbour and the screen edge is reported as cut by the edge', () => {
  const clip = { x: 0, y: 0, w: 390, h: 844 }
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 330, y: 100, w: 20, h: 20 }, min: 48, clip },
      { id: 'b', visual: { x: 354, y: 100, w: 20, h: 20 }, min: 48, clip },
    ],
    24,
  )
  // b has from the midline (352) to the screen edge (390): 38.
  near(out[1].effective.w, 38)
  assert.equal(out[1].status, 'reduced')
  assert.ok(out[1].clipped)
  assert.equal(out[0].status, 'ok')
})

test('a layer outside the screen is not limited by it', () => {
  const [o] = resolveTargets(
    [{ id: 'a', visual: { x: 500, y: 10, w: 24, h: 24 }, min: 44, clip: { x: 0, y: 0, w: 390, h: 844 } }],
    24,
  )
  assert.equal(o.effective.w, 44)
  assert.ok(!o.shifted)
})

test('layers in different groups do not affect each other', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 0, y: 0, w: 20, h: 20 }, min: 48, group: 'screen-1' },
      { id: 'b', visual: { x: 24, y: 0, w: 20, h: 20 }, min: 48, group: 'screen-2' },
    ],
    24,
  )
  assert.ok(!out[0].shifted && !out[1].shifted)
})

test('an applied container is used as the target', () => {
  const [o] = resolveTargets(
    [{ id: 'a', visual: { x: 14, y: 14, w: 20, h: 20 }, min: 48, fixed: { x: 0, y: 0, w: 48, h: 48 } }],
    24,
  )
  assert.deepEqual(o.effective, { x: 0, y: 0, w: 48, h: 48 })
  assert.equal(o.status, 'ok')
})

test('a minimum of zero switches the check off', () => {
  assert.equal(statusOf({ x: 0, y: 0, w: 10, h: 10 }, 0, 24), 'off')
})

test('per-layer sizes: a larger custom target next to a default one', () => {
  const out = resolveTargets(
    [
      { id: 'big', visual: { x: 100, y: 100, w: 20, h: 20 }, min: 56 },
      { id: 'std', visual: { x: 124, y: 100, w: 20, h: 20 }, min: 44 },
    ],
    24,
  )
  assert.equal(out[0].effective.w, 56)
  assert.equal(out[1].effective.w, 44)
  assert.equal(overlapArea(out[0].effective, out[1].effective), 0)
})

test('the gap goes to the side that needs it', () => {
  assert.equal(divide(100, 104, 14, 14), 102) // both need more than half: split down the middle
  assert.equal(divide(100, 146, 0, 12), 134) // the first needs nothing: it keeps none, the second takes its 12
  assert.equal(divide(100, 146, 12, 0), 146) // the second needs nothing: the first may use the whole gap
  assert.equal(divide(100, 110, 2, 20), 102) // the first keeps its 2, the rest goes to the second
})

test('a small icon between two large buttons gets its full target', () => {
  const out = resolveTargets(
    [
      { id: 'left', visual: { x: 0, y: 0, w: 100, h: 48 }, min: 44 },
      { id: 'icon', visual: { x: 106, y: 14, w: 20, h: 20 }, min: 44 },
      { id: 'right', visual: { x: 146, y: 0, w: 100, h: 48 }, min: 44 },
    ],
    24,
  )
  assert.equal(out[1].effective.w, 44)
  assert.equal(out[1].status, 'ok')
  assert.equal(overlapArea(out[1].effective, out[0].effective), 0)
  assert.equal(overlapArea(out[1].effective, out[2].effective), 0)
})

test('segments that share a 1px border share only that strip', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 0, y: 0, w: 20, h: 44 }, min: 44 },
      { id: 'b', visual: { x: 19, y: 0, w: 20, h: 44 }, min: 44 },
      { id: 'c', visual: { x: 38, y: 0, w: 20, h: 44 }, min: 44 },
    ],
    24,
  )
  near(out[1].effective.x, 19)
  near(out[1].effective.w, 20)
  assert.equal(out[1].status, 'small')
  assert.ok(overlapArea(out[0].effective, out[1].effective) <= 44.01)
})

test('containers placed on top of each other are not reported as full', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 12, y: 12, w: 20, h: 20 }, min: 44, fixed: { x: 0, y: 0, w: 44, h: 44 } },
      { id: 'b', visual: { x: 36, y: 12, w: 20, h: 20 }, min: 44, fixed: { x: 24, y: 0, w: 44, h: 44 } },
    ],
    24,
  )
  assert.ok(out[0].overlaps && out[1].overlaps)
  assert.equal(out[0].status, 'reduced')
  assert.equal(out[1].status, 'reduced')
})

test('a layer with no height still stays inside the screen', () => {
  const [o] = resolveTargets(
    [{ id: 'line', visual: { x: 20, y: 4, w: 100, h: 0 }, min: 44, clip: { x: 0, y: 0, w: 390, h: 844 } }],
    24,
  )
  assert.ok(o.effective.y >= 0)
  assert.equal(o.effective.h, 44)
})

// Property check over many random layouts: whatever the arrangement, the rules must hold.
test('random layouts: targets contain their layer, never overlap, never exceed the screen', () => {
  let seed = 12345
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  const clip: Rect = { x: 0, y: 0, w: 390, h: 844 }
  for (let run = 0; run < 2000; run++) {
    const visuals: Rect[] = []
    let guard = 0
    while (visuals.length < 2 + Math.floor(rnd() * 10) && guard++ < 500) {
      const size = rnd() < 0.25 ? 60 + Math.floor(rnd() * 120) : 12 + Math.floor(rnd() * 40)
      const v = { x: Math.floor(rnd() * (390 - size)), y: Math.floor(rnd() * 300), w: size, h: 12 + Math.floor(rnd() * 40) }
      if (visuals.every((o) => overlapArea(o, v) === 0 && !contains(o, v) && !contains(v, o))) visuals.push(v)
    }
    const min = [40, 44, 48][run % 3]
    const items = visuals.map((v, i) => ({ id: String(i), visual: v, min, clip }))
    const out = resolveTargets(items, 24)
    out.forEach((o, i) => {
      const e = o.effective
      assert.ok(contains(e, visuals[i]), `run ${run}: target ${i} does not contain its layer`)
      assert.ok(!o.overlaps, `run ${run}: target ${i} is flagged as overlapping`)
      assert.ok(Number.isFinite(e.x + e.y + e.w + e.h) && e.w > 0 && e.h > 0, `run ${run}: target ${i} has a bad size`)
      assert.ok(e.x >= -0.01 && e.y >= -0.01 && right(e) <= 390.01 && bottom(e) <= 844.01, `run ${run}: target ${i} leaves the screen`)
      assert.ok(e.w <= Math.max(min, visuals[i].w) + 0.01 && e.h <= Math.max(min, visuals[i].h) + 0.01, `run ${run}: target ${i} is larger than asked`)
      for (let j = i + 1; j < out.length; j++) {
        assert.equal(overlapArea(e, out[j].effective), 0, `run ${run}: targets ${i} and ${j} overlap`)
      }
      // No target may cover another layer: a tap on a visible layer must reach that layer.
      visuals.forEach((v, j) => {
        if (j !== i) assert.equal(overlapArea(e, v), 0, `run ${run}: target ${i} covers layer ${j}`)
      })
    })
  }
})

test('two thousand tappable layers resolve quickly', () => {
  const items = []
  for (let i = 0; i < 2000; i++) items.push({ id: String(i), visual: { x: (i % 50) * 30, y: Math.floor(i / 50) * 30, w: 24, h: 24 }, min: 44, group: 'screen' })
  const t0 = Date.now()
  const out = resolveTargets(items, 24)
  const ms = Date.now() - t0
  assert.equal(out.length, 2000)
  assert.ok(ms < 400, `took ${ms} ms`)
})

test('notes go beside the screen, on the side nearer the instance, level with it', () => {
  const screen = { x: 1000, y: 0, w: 390, h: 844 }
  const out = placeNotes([
    { id: 'l', targets: [{ x: 1010, y: 100, w: 40, h: 40 }], area: screen, w: 283, h: 56 },
    { id: 'r', targets: [{ x: 1300, y: 500, w: 40, h: 40 }], area: screen, w: 283, h: 56 },
  ])
  const l = out.find((o) => o.id === 'l')!
  const r = out.find((o) => o.id === 'r')!
  assert.equal(l.side, 'left')
  assert.equal(l.box.x + l.box.w, 1000 - 48)
  assert.equal(l.box.y + l.box.h / 2, 120)
  assert.equal(r.side, 'right')
  assert.equal(r.box.x, 1390 + 48)
  // Level with the instance: a straight line from the note's inner edge to the instance's edge.
  assert.deepEqual(l.lines[0], [{ x: 952, y: 120 }, { x: 1010, y: 120 }])
  assert.deepEqual(r.lines[0], [{ x: 1438, y: 520 }, { x: 1340, y: 520 }])
  // The arrow points at the instance.
  assert.equal(l.arrows[0][1].x, 1010)
  assert.ok(l.arrows[0][0].x < 1010)
  assert.equal(r.arrows[0][1].x, 1340)
  assert.ok(r.arrows[0][0].x > 1340)
})

test('notes on the same side never overlap: later ones move down and their connector bends', () => {
  const screen = { x: 0, y: 0, w: 390, h: 844 }
  const out = placeNotes([
    { id: 'b', targets: [{ x: 300, y: 30, w: 24, h: 24 }], area: screen, w: 283, h: 56 },
    { id: 'a', targets: [{ x: 340, y: 20, w: 24, h: 24 }], area: screen, w: 283, h: 56 },
    { id: 'c', targets: [{ x: 320, y: 40, w: 24, h: 24 }], area: screen, w: 283, h: 56 },
  ])
  const boxes = out.map((o) => o.box).sort((p, q) => p.y - q.y)
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i].y >= boxes[i - 1].y + boxes[i - 1].h + 8 - 1e-9)
  const bent = out.filter((o) => o.lines[0].length === 4)
  assert.ok(bent.length >= 1, 'a note pushed down gets a bent connector')
  for (const o of bent) assert.equal(o.lines[0][2].y, o.lines[0][3].y)
  // Their upright parts are at different places.
  const xs = out.map((o) => o.lines[0]).filter((l) => l.length === 4).map((l) => l[1].x)
  assert.equal(new Set(xs).size, xs.length)
})

test('notes for different screens, or different sides, do not push each other', () => {
  const a = { x: 0, y: 0, w: 390, h: 844 }
  const b = { x: 1000, y: 0, w: 390, h: 844 }
  const out = placeNotes([
    { id: '1', targets: [{ x: 300, y: 100, w: 24, h: 24 }], area: a, w: 200, h: 40 },
    { id: '2', targets: [{ x: 1300, y: 100, w: 24, h: 24 }], area: b, w: 200, h: 40 },
    { id: '3', targets: [{ x: 10, y: 100, w: 24, h: 24 }], area: a, w: 200, h: 40 },
  ])
  for (const o of out) assert.equal(o.box.y, 112 - 20)
})

test('a note never covers a neighbouring screen: it moves to the other side, then above', () => {
  const a = { x: 0, y: 400, w: 390, h: 844 }
  const neighbourRight = { x: 470, y: 400, w: 390, h: 844 }
  const neighbourLeft = { x: -470, y: 400, w: 390, h: 844 }
  const it = { id: 'n', targets: [{ x: 300, y: 500, w: 24, h: 24 }], area: a, w: 283, h: 56 }
  const one = placeNotes([it], [neighbourRight])[0]
  assert.equal(one.side, 'left')
  assert.ok(!(overlapArea(one.box, neighbourRight) > 0))
  const two = placeNotes([it], [neighbourRight, neighbourLeft])[0]
  assert.equal(two.side, 'above')
  assert.ok(two.box.y + two.box.h <= a.y - 48 + 1e-9)
  // From above, the connector comes down onto the instance, and the arrow points down.
  const last = two.lines[0][two.lines[0].length - 1]
  assert.deepEqual(last, { x: 312, y: 500 })
  assert.ok(two.arrows[0][0].y < 500)
})

test('a note for several copies has one connector, to the copy nearest to it', () => {
  const screen = { x: 0, y: 0, w: 390, h: 844 }
  // Three icon buttons in a row near the right edge: the note goes on the right, the arrow to the rightmost one.
  const targets = [0, 1, 2].map((i) => ({ x: 250 + i * 44, y: 100, w: 24, h: 24 }))
  const [o] = placeNotes([{ id: 'row', targets, area: screen, w: 283, h: 56 }])
  assert.equal(o.side, 'right')
  assert.equal(o.lines.length, 1)
  assert.equal(o.arrows.length, 1)
  assert.deepEqual(o.lines[0][o.lines[0].length - 1], { x: 250 + 88 + 24, y: 112 })
  // On the left side, the leftmost copy.
  const left = [0, 1, 2].map((i) => ({ x: 20 + i * 44, y: 100, w: 24, h: 24 }))
  const [l] = placeNotes([{ id: 'row', targets: left, area: screen, w: 283, h: 56 }])
  assert.equal(l.side, 'left')
  assert.deepEqual(l.lines[0][l.lines[0].length - 1], { x: 20, y: 112 })
})

test('the connector goes to the copy that is really closest, not one far below that sits a little further out', () => {
  const screen = { x: 0, y: 0, w: 390, h: 844 }
  // A is the topmost copy, so the note sits level with it; B is 2 px further left but 700 px lower.
  const a = { x: 22, y: 100, w: 24, h: 24 }
  const b = { x: 20, y: 800, w: 24, h: 24 }
  const [o] = placeNotes([{ id: 'n', targets: [a, b], area: screen, w: 283, h: 56 }])
  assert.equal(o.side, 'left')
  assert.deepEqual(o.lines[0][o.lines[0].length - 1], { x: 22, y: 112 })
})
