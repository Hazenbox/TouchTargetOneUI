// Fuzzes src/core.ts (bundled to core.js) directly: resolveTargets invariants.
const core = require('../../.test/core.js')
const { resolveTargets, overlapArea, contains } = core
const EPS = 0.02
let seed = 12345
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
const ri = (a, b) => Math.floor(a + rnd() * (b - a + 1))
const right = (r) => r.x + r.w, bottom = (r) => r.y + r.h
const finite = (r) => [r.x, r.y, r.w, r.h].every(Number.isFinite)

const tally = {}
const examples = {}
function note(kind, ex) { tally[kind] = (tally[kind] || 0) + 1; if (!examples[kind]) examples[kind] = ex }

function checkLayout(items, label) {
  let outs
  try { outs = resolveTargets(items, 24) } catch (e) { note(label + ': THROW ' + e.message, items); return }
  outs.forEach((o, i) => {
    const it = items[i]
    const e = o.effective
    if (!finite(e)) { note(label + ': non-finite effective', { it, e }); return }
    if (e.w < 0 || e.h < 0) note(label + ': negative size', { it, e })
    if (!contains({ x: e.x - EPS, y: e.y - EPS, w: e.w + 2 * EPS, h: e.h + 2 * EPS }, it.visual)) note(label + ': target does not contain its own layer', { it, e })
    if (it.clip && contains(it.clip, it.visual)) {
      if (!contains({ x: it.clip.x - EPS, y: it.clip.y - EPS, w: it.clip.w + 2 * EPS, h: it.clip.h + 2 * EPS }, e)) note(label + ': target leaves the screen', { it, e })
    }
    if (it.clip && !contains(it.clip, it.visual) && core.touches(it.visual, it.clip)) {
      // partly off-screen: the part of the target outside the screen must be no more than the layer itself
      const c = it.clip
      const lo = Math.min(c.x, it.visual.x), hi = Math.max(right(c), right(it.visual))
      if (e.x < lo - EPS || right(e) > hi + EPS) note(label + ': partly-off-screen target past layer and screen', { it, e })
    }
    if (o.status === 'ok' && (e.w < it.min - EPS || e.h < it.min - EPS)) note(label + ': status ok but smaller than min', { it, e })
  })
  for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
    if ((items[a].group || '') !== (items[b].group || '')) continue
    const va = items[a].fixed || items[a].visual, vb = items[b].fixed || items[b].visual
    if (contains(va, vb) || contains(vb, va)) continue
    const ov = overlapArea(outs[a].effective, outs[b].effective) - overlapArea(items[a].visual, items[b].visual)
    if (ov > 0.05) {
      if (outs[a].overlaps && outs[b].overlaps) note(label + ': targets overlap (flagged as reduced by the safety net)', { a: items[a], b: items[b], ea: outs[a].effective, eb: outs[b].effective, sa: outs[a].status, sb: outs[b].status })
      else note(label + ': targets overlap and NOT flagged', { a: items[a], b: items[b], ea: outs[a].effective, eb: outs[b].effective })
    }
    // a target must not cover another tappable layer's visible bounds
    const cov1 = overlapArea(outs[a].effective, items[b].visual) - overlapArea(items[a].visual, items[b].visual)
    const cov2 = overlapArea(outs[b].effective, items[a].visual) - overlapArea(items[a].visual, items[b].visual)
    if (cov1 > 0.05 || cov2 > 0.05) note(label + ': target covers a neighbour layer' + (outs[a].overlaps || outs[b].overlaps ? ' (flagged)' : ' (NOT flagged)'), { a: items[a], b: items[b], ea: outs[a].effective, eb: outs[b].effective })
  }
  return outs
}

// 1. Random non-overlapping layers on a screen (realistic)
for (let n = 0; n < 4000; n++) {
  const clip = { x: ri(-5000, 5000), y: ri(-5000, 5000), w: 390, h: 844 }
  const items = []
  const count = ri(2, 14)
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 30; tries++) {
      const w = ri(8, 120), h = ri(8, 60)
      const v = { x: clip.x + ri(0, 390 - w), y: clip.y + ri(0, 844 - h), w, h }
      if (items.every((it) => overlapArea(it.visual, v) === 0)) { items.push({ id: 'n' + i, visual: v, min: rnd() < 0.5 ? 44 : 48, clip, group: 'g' }); break }
    }
  }
  checkLayout(items, 'screen-nonoverlap')
}
// 2. Tight rows and grids of small icons (gaps 0..8)
for (let n = 0; n < 2000; n++) {
  const gap = ri(0, 8), size = ri(12, 30), cols = ri(2, 8), rows = ri(1, 4)
  const clip = { x: 0, y: 0, w: 390, h: 844 }
  const items = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) items.push({ id: `${r}-${c}`, visual: { x: 20 + c * (size + gap), y: 100 + r * (size + gap), w: size, h: size }, min: 44, clip, group: 'g' })
  checkLayout(items, 'tight-grid')
}
// 3. Anything goes: overlapping, nested, wrappers, off-screen, huge coordinates
for (let n = 0; n < 4000; n++) {
  const base = rnd() < 0.2 ? 1e7 * (rnd() < 0.5 ? -1 : 1) : 0
  const clip = rnd() < 0.7 ? { x: base, y: base, w: 390, h: 844 } : undefined
  const items = []
  const count = ri(1, 10)
  for (let i = 0; i < count; i++) {
    const w = rnd() < 0.05 ? 0.01 : ri(1, 200), h = rnd() < 0.05 ? 0.01 : ri(1, 200)
    const v = { x: base + ri(-100, 450), y: base + ri(-100, 900), w, h }
    const it = { id: 'n' + i, visual: v, min: rnd() < 0.5 ? 44 : 48, clip, group: rnd() < 0.9 ? 'g' : 'h' }
    if (rnd() < 0.15) it.fixed = { x: v.x - ri(0, 20), y: v.y - ri(0, 20), w: v.w + ri(20, 40), h: v.h + ri(20, 40) }
    items.push(it)
  }
  checkLayout(items, 'anything')
}
// 4. Hostile numbers
const hostile = [NaN, Infinity, -Infinity, 0, -1, 1e308, -1e308, 1e-9]
for (const a of hostile) for (const b of hostile) {
  const items = [
    { id: 'a', visual: { x: a, y: 0, w: 20, h: 20 }, min: 44, group: 'g' },
    { id: 'b', visual: { x: 30, y: 0, w: b, h: 20 }, min: 44, group: 'g', clip: { x: 0, y: 0, w: 390, h: 844 } },
    { id: 'c', visual: { x: 60, y: 0, w: 20, h: 20 }, min: 44, group: 'g' },
  ]
  let outs
  try { outs = resolveTargets(items, 24) } catch (e) { note('hostile: THROW ' + e.message, { a, b }); continue }
  // The healthy third layer must not be poisoned by a bad neighbour.
  if (!finite(outs[2].effective)) note('hostile: a bad neighbour poisons a healthy layer', { a, b, e: outs[2].effective })
  if (!finite(outs[0].effective) || !finite(outs[1].effective)) note('hostile: non-finite target for non-finite input (would reach resize())', { a, b })
}
// 5. Order independence: does the result depend on the order the layers are listed in?
let orderDiff = 0
for (let n = 0; n < 1500; n++) {
  const clip = { x: 0, y: 0, w: 390, h: 844 }
  const items = []
  const count = ri(3, 8)
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 30; tries++) {
      const w = ri(10, 40), h = ri(10, 40)
      const v = { x: 100 + ri(0, 120), y: 100 + ri(0, 120), w, h }
      if (items.every((it) => overlapArea(it.visual, v) === 0)) { items.push({ id: 'n' + i, visual: v, min: 44, clip, group: 'g' }); break }
    }
  }
  const o1 = resolveTargets(items, 24)
  const rev = items.slice().reverse()
  const o2 = resolveTargets(rev, 24).reverse()
  if (o1.some((o, i) => Math.abs(o.effective.x - o2[i].effective.x) > 0.01 || Math.abs(o.effective.w - o2[i].effective.w) > 0.01 || Math.abs(o.effective.y - o2[i].effective.y) > 0.01 || Math.abs(o.effective.h - o2[i].effective.h) > 0.01)) { orderDiff++; if (!examples.order) examples.order = { items, o1: o1.map((o) => o.effective), o2: o2.map((o) => o.effective) } }
}
tally['order-dependent results (of 1500)'] = orderDiff

// 6. Cost: one group of N tappable layers, as one resolve (runs on Figma's main thread on every pass)
for (const N of [500, 2000, 5000]) {
  const items = []
  const cols = Math.ceil(Math.sqrt(N))
  for (let i = 0; i < N; i++) items.push({ id: 'n' + i, visual: { x: (i % cols) * 28, y: Math.floor(i / cols) * 28, w: 24, h: 24 }, min: 44, group: 'g' })
  const t = Date.now()
  const outs = resolveTargets(items, 24)
  tally[`resolve ${N} layers in one group: ms (V8)`] = Date.now() - t
  tally[`resolve ${N}: flagged overlaps`] = outs.filter((o) => o.overlaps).length
}
console.log(JSON.stringify(tally, null, 1))
for (const k of Object.keys(examples)) if (/NOT flagged|contain|leaves|THROW|poison|past layer|status ok/.test(k)) console.log('\nEXAMPLE', k, JSON.stringify(examples[k]))
if (process.argv[2] === '-v') for (const k of Object.keys(examples)) console.log('\nEXAMPLE', k, JSON.stringify(examples[k]))

// Fail the run on anything that must never happen. Arbitrary inputs with applied containers may leave
// a screen or overlap (those are flagged to the designer); realistic layouts may not break any rule.
const fatal = Object.keys(tally).filter((k) => tally[k] > 0 && (/^realistic/.test(k) || /NOT flagged|THROW|poisons|does not contain|negative size|non-finite effective|status ok but smaller/.test(k) || /^order-dependent/.test(k)))
if (fatal.length) { console.log('\nFAILED:', fatal.join(' | ')); process.exit(1) }
console.log('\ngeometry fuzz: no rule broken')
