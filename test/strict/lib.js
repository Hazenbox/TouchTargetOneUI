const { makeWorld, button } = require('./strict-mock')
const results = []
function report(name, ok, detail) {
  results.push({ name, ok })
  console.log((ok ? 'ok    ' : 'ISSUE ') + name + (ok || detail === undefined ? '' : '  -> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))))
}
function summary() { const bad = results.filter((r) => !r.ok); console.log(`\n${results.length - bad.length} held, ${bad.length} issues`) }
function scene(W, o = {}) {
  const screen = new W.N('FRAME', 'Screen', { w: 390, h: 844, x: o.x === undefined ? 1000 : o.x, y: o.y || 0 })
  W.page.appendChild(screen)
  const toolbar = new W.N('FRAME', 'Toolbar', { w: 358, h: 48, x: 16, y: 100 })
  screen.appendChild(toolbar)
  const edit = button(W, 'Edit', { w: 20, h: 20, x: 100, y: 14 })
  const del = button(W, 'Delete', { w: 20, h: 20, x: 124, y: 14 })
  const send = button(W, 'Send', { w: 80, h: 32, x: 260, y: 8 })
  toolbar.appendChild(edit); toolbar.appendChild(del); toolbar.appendChild(send)
  const icon = new W.N('INSTANCE', 'Icon', { w: 20, h: 20, x: 10, y: 14, main: { key: 'k-icon', name: 'Icon', parent: null } })
  W.attach(icon, new W.N('VECTOR', 'Vector', { w: 16, h: 16 }))
  toolbar.appendChild(icon)
  const card = new W.N('INSTANCE', 'Card', { w: 300, h: 200, x: 16, y: 300, main: { key: 'k-card', name: 'Card', parent: null } })
  const slot = new W.N('SLOT', 'Slot', { w: 300, h: 120, x: 0, y: 40 })
  const inner = new W.N('FRAME', 'Inner', { w: 300, h: 60, x: 0, y: 0 })
  const nav = button(W, 'Nav item', { w: 24, h: 24, x: 20, y: 18 })
  const avatar = button(W, 'Avatar', { w: 32, h: 32, x: 200, y: 14, stateVisible: false })
  W.attach(inner, nav); W.attach(inner, avatar); W.attach(slot, inner); W.attach(card, slot); screen.appendChild(card)
  const detached = new W.N('FRAME', 'Detached button', { w: 60, h: 30, x: 16, y: 600 })
  detached.appendChild(new W.N('RECTANGLE', 'state-layer', { w: 60, h: 30 }))
  screen.appendChild(detached)
  return { screen, toolbar, edit, del, send, icon, card, slot, inner, nav, avatar, detached }
}
const names = (W, pg) => W.rectsOf(pg).map((r) => r.name.split(' ·')[0]).sort()
/** Overlay as absolute rectangles, for comparing two drawings. */
function snapshot(W, pg) {
  const o = W.overlays(pg)[0]
  if (!o) return []
  // Targets only: notes (from Add) are not part of what Show draws.
  return o.children.filter((r) => r.type === 'RECTANGLE').map((r) => { const b = r.absoluteBoundingBox; return `${r.name}@${Math.round(b.x * 100) / 100},${Math.round(b.y * 100) / 100},${Math.round(b.width * 100) / 100},${Math.round(b.height * 100) / 100}` }).sort()
}
/**
 * True when two drawings are the same to within a hundredth of a pixel. Exact text comparison is too
 * strict in 32-bit mode: the same position can round to -86.99 in one drawing and -87 in the other.
 */
function sameDrawing(a, b) {
  if (a.length !== b.length) return false
  const parse = (line) => { const at = line.lastIndexOf('@'); return [line.slice(0, at), line.slice(at + 1).split(',').map(Number)] }
  const used = new Set()
  return a.every((line) => {
    const [name, nums] = parse(line)
    const j = b.findIndex((other, k) => { if (used.has(k)) return false; const [n2, m2] = parse(other); return n2 === name && nums.every((v, i) => Math.abs(v - m2[i]) <= 0.02) })
    if (j < 0) return false
    used.add(j)
    return true
  })
}
/** Things that must never happen, whatever the scenario. */
function health(W, P, label) {
  const errs = P.errors()
  if (errs.length || W.uncaught.length) report(`${label}: no errors`, false, { panel: errs, uncaught: W.uncaught.map((e) => e && e.message) })
  return !(errs.length || W.uncaught.length)
}
/**
 * Counts how often the plugin looks at one layer's position from now on. Every pass reads each
 * tappable layer's position (a full look reads it twice), so this shows how much work was done.
 */
function countLooks(W, node) {
  const raw = W.raw(node)
  const start = raw._boxReads || 0
  return () => (raw._boxReads || 0) - start
}
module.exports = { makeWorld, button, report, summary, scene, names, snapshot, sameDrawing, health, countLooks }
