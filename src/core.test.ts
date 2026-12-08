import test from 'node:test'
import assert from 'node:assert/strict'
import { expand, isTappableName, matchesPattern, parsePatterns, resolveTargets, statusOf, words } from './core'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, `${a} is not ${b}`)

test('words splits camel case, slashes and dashes', () => {
  assert.deepEqual(words('IconButton/close-sm'), ['icon', 'button', 'close', 'sm'])
})

test('patterns match whole words only', () => {
  assert.ok(matchesPattern('Icon Button', 'button'))
  assert.ok(matchesPattern('IconButton', 'icon button'))
  assert.ok(!matchesPattern('Table', 'tab'))
  assert.ok(!matchesPattern('Buttons', 'button'))
  assert.ok(!matchesPattern('Button icon', 'icon button'))
})

test('exclude patterns win over include patterns', () => {
  const inc = parsePatterns('button, tab, chip')
  const exc = parsePatterns('group, bar')
  assert.ok(isTappableName(['Tab'], inc, exc))
  assert.ok(!isTappableName(['Tab bar'], inc, exc))
  assert.ok(!isTappableName(['Button group'], inc, exc))
  assert.ok(!isTappableName(['Avatar'], inc, exc))
})

test('expand grows around the centre and never shrinks', () => {
  assert.deepEqual(expand({ x: 100, y: 100, w: 20, h: 20 }, 48), { x: 86, y: 86, w: 48, h: 48 })
  assert.deepEqual(expand({ x: 0, y: 0, w: 200, h: 32 }, 44), { x: 0, y: -6, w: 200, h: 44 })
  assert.deepEqual(expand({ x: 0, y: 0, w: 60, h: 60 }, 44), { x: 0, y: 0, w: 60, h: 60 })
})

test('a lone small icon gets the full target', () => {
  const [o] = resolveTargets([{ id: 'a', visual: { x: 100, y: 100, w: 16, h: 16 }, min: 48 }], 24)
  assert.equal(o.status, 'ok')
  assert.equal(o.effective.w, 48)
  assert.equal(o.gap, undefined)
})

test('two 20px icons 4px apart share the space between them', () => {
  const out = resolveTargets(
    [
      { id: 'edit', visual: { x: 100, y: 100, w: 20, h: 20 }, min: 48 },
      { id: 'delete', visual: { x: 124, y: 100, w: 20, h: 20 }, min: 48 },
    ],
    24,
  )
  // Each keeps its outer 14px and gets half of the 4px gap: 14 + 20 + 2 = 36.
  near(out[0].effective.w, 36)
  near(out[1].effective.w, 36)
  near(out[0].effective.x + out[0].effective.w, 122)
  near(out[1].effective.x, 122)
  assert.equal(out[0].effective.h, 48)
  assert.equal(out[0].status, 'reduced')
  assert.equal(out[1].status, 'reduced')
  assert.deepEqual(out[0].gap, { axis: 'x', other: 'delete', current: 4, needed: 28 })
})

test('icons far enough apart are not cut', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 0, y: 0, w: 20, h: 20 }, min: 48 },
      { id: 'b', visual: { x: 48, y: 0, w: 20, h: 20 }, min: 48 },
    ],
    24,
  )
  assert.equal(out[0].status, 'ok')
  assert.equal(out[1].status, 'ok')
  assert.equal(out[0].gap, undefined)
})

test('stacked rows are split vertically', () => {
  const out = resolveTargets(
    [
      { id: 'top', visual: { x: 0, y: 0, w: 200, h: 32 }, min: 44 },
      { id: 'below', visual: { x: 0, y: 36, w: 200, h: 32 }, min: 44 },
    ],
    24,
  )
  near(out[0].effective.h, 6 + 32 + 2)
  near(out[1].effective.y, 34)
  assert.equal(out[0].gap?.axis, 'y')
  assert.equal(out[0].gap?.needed, 12)
  assert.equal(out[0].status, 'reduced')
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
  assert.equal(out[0].gap, undefined)
})

test('three in a row: the middle one is cut on both sides', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 0, y: 0, w: 24, h: 24 }, min: 48 },
      { id: 'b', visual: { x: 32, y: 0, w: 24, h: 24 }, min: 48 },
      { id: 'c', visual: { x: 64, y: 0, w: 24, h: 24 }, min: 48 },
    ],
    24,
  )
  near(out[1].effective.w, 4 + 24 + 4)
  near(out[0].effective.w, 12 + 24 + 4)
  assert.equal(out[1].status, 'reduced')
})

test('targets below the floor are reported as small', () => {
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

test('a screen edge clips the target', () => {
  const [o] = resolveTargets(
    [{ id: 'close', visual: { x: 366, y: 8, w: 20, h: 20 }, min: 48, clip: { x: 0, y: 0, w: 390, h: 844 } }],
    24,
  )
  assert.ok(o.clipped)
  near(o.effective.w, 38) // 14 on the left, 20 visible, 4 to the edge
  near(o.effective.h, 42) // 8 above, 20 visible, 14 below
  assert.equal(o.status, 'reduced')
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

test('exclude words only look at the last part of a component path', () => {
  const inc = parsePatterns('button, tab')
  const exc = parsePatterns('group, bar, label')
  assert.ok(isTappableName(['Tab Bar/Tab'], inc, exc))
  assert.ok(isTappableName(['Navigation bar/Back button'], inc, exc))
  assert.ok(isTappableName(['Button/Primary'], inc, exc))
  assert.ok(!isTappableName(['Tab bar'], inc, exc))
  assert.ok(!isTappableName(['Button label'], inc, exc))
})

test('layers in different groups do not cut each other', () => {
  const out = resolveTargets(
    [
      { id: 'a', visual: { x: 0, y: 0, w: 20, h: 20 }, min: 48, group: 'screen-1' },
      { id: 'b', visual: { x: 24, y: 0, w: 20, h: 20 }, min: 48, group: 'screen-2' },
    ],
    24,
  )
  assert.equal(out[0].effective.w, 48)
  assert.equal(out[1].effective.w, 48)
})

test('a layer outside the screen is not clipped by it', () => {
  const [o] = resolveTargets(
    [{ id: 'a', visual: { x: 500, y: 10, w: 24, h: 24 }, min: 44, clip: { x: 0, y: 0, w: 390, h: 844 } }],
    24,
  )
  assert.equal(o.effective.w, 44)
  assert.equal(o.effective.h, 44)
  assert.ok(!o.clipped)
})
