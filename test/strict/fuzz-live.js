// Random designer edits + panel presses against the strict mock. After each run the plugin must be error-free,
// at rest, and what it drew live must equal what a brand new Show draws for the same frames.
// usage: node fuzz-live.js [runs] [opsPerRun] [firstSeed]
const { makeWorld, button, scene, snapshot, sameDrawing } = require('./lib')
const RUNS = Number(process.argv[2] || 150), OPS = Number(process.argv[3] || 40), FIRST = Number(process.argv[4] || 1)
const VERBOSE = process.argv.includes('-v')
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }

async function one(seed) {
  const rnd = rng(seed * 7919 + 13)
  const ri = (a, b) => Math.floor(a + rnd() * (b - a + 1))
  const pick = (a) => a[ri(0, a.length - 1)]
  const W = makeWorld({ modeChangeProp: ['explicitVariableModes', 'aNameFigmaMayUse', ''][seed % 3], modesNotInherited: seed % 7 === 0, asyncDelay: seed % 3 === 0 ? 7 : 0, float32: !process.env.NOFLOAT && seed % 5 === 0, lenientRemoved: !!process.env.LENIENT })
  const S = scene(W)
  // a second screen and a component set, so there is somewhere to move things
  const screen2 = new W.N('FRAME', 'Screen 2', { w: 390, h: 844, x: 2000, y: 0 }); W.page.appendChild(screen2)
  const extra = button(W, 'Extra', { w: 28, h: 28, x: 40, y: 40 }); screen2.appendChild(extra)
  // the library's interaction-state collection, a control that has the mode but no state layer, and one more dropped into the slot
  const interaction = W.collection('4 Interaction state', ['Idle', 'Hover', 'Pressed', 'Focus'], { remote: true })
  const density = W.collection('6 Density', ['compact', 'default', 'open'], { remote: true })
  const bare = (name, o) => { const n = new W.N('INSTANCE', name, Object.assign({ w: 24, h: 24, main: { key: 'k-bare', name: 'IconButton', parent: null }, modes: [[interaction, 'Idle'], [density, 'default']] }, o)); W.attach(n, new W.N('FRAME', 'ContentWrapper', { w: 16, h: 16 })); return n }
  screen2.appendChild(bare('Bare', { x: 120, y: 40 }))
  W.attach(S.slot, bare('Slotted', { x: 240, y: 70 }))
  // a main component on the canvas with copies of it: setting a mode on it changes which layers are tappable
  const local = new W.N('COMPONENT', 'Local', { w: 28, h: 28, x: 200, y: 200 }); screen2.appendChild(local)
  for (let k = 0; k < 2; k++) { const copy = new W.N('INSTANCE', 'Local copy', { w: 28, h: 28, x: 200 + 40 * (k + 1), y: 200, main: local }); W.attach(copy, new W.N('FRAME', 'ContentWrapper', { w: 16, h: 16 })); (k ? S.screen : screen2).appendChild(copy) }
  // a copy of a local component holding a small button: Add cannot wrap it there, and leaves a note
  const navMain = new W.N('COMPONENT', 'Nav', { w: 200, h: 48, x: 0, y: 2000 }); W.page.appendChild(navMain)
  const nav = new W.N('INSTANCE', 'Nav copy', { w: 200, h: 48, x: 0, y: 700, main: navMain }); W.attach(nav, button(W, 'Locked', { w: 20, h: 20, x: 150, y: 14 })); S.screen.appendChild(nav)
  let A = W.addPlugin('A'); await A.send('init')
  let generation = 0
  const log = []
  let pinned = null
  // What sits in a slot is the designer's own; the rest of an instance cannot be edited.
  const inInstance = (n) => { for (let p = n.parent; p; p = p.parent) { if (p.type === 'SLOT') return false; if (p.type === 'INSTANCE') return true } return false }
  const isOverlayish = (n) => { for (let p = n; p && p.type !== 'PAGE'; p = p.parent) if (p.getPluginData('tt-overlay')) return true; return false }
  const all = (pg) => { const out = []; const walk = (n) => { if (n.type !== 'PAGE') out.push(n); if (n.children) n.children.forEach(walk) }; walk(pg || W.page); return out }
  const designNodes = () => all().filter((n) => !isOverlayish(n))
  const editable = () => designNodes().filter((n) => !inInstance(n))
  const frames = () => editable().filter((n) => n.type === 'FRAME' || n.type === 'GROUP' || n.type === 'SECTION')
  // The plugin pins the outermost selected layers: one selected inside another selected one is not pinned separately.
  const pageOf = (n) => { let p = n; while (p && p.type !== 'PAGE') p = p.parent; return p }
  const outermost = (sel) => sel.filter((n) => { for (let p = n.parent; p; p = p.parent) if (sel.indexOf(p) >= 0) return false; return true })
  // What is shown, as the file says (an overlay deleted by hand before the plugin repaired it is a Hide).
  // The plugin reads it from there when it opens or comes back to the page; so does this model.
  const fromFile = () => {
    const ov = W.overlays()[0]
    let ids = []
    try { ids = ov ? JSON.parse(ov.getSharedPluginData('touchtargets', 'overlay')).pinned : [] } catch (e) { ids = [] }
    const nodes = ids.map((id) => W.byId.get(id)).filter((r) => r && !r._removed && pageOf(r._p) === W.page).map((r) => r._p)
    pinned = nodes.length ? outermost(nodes) : null
  }
  const ops = {
    move: () => { const n = pick(editable()); if (!n) return; W.user(() => { n.x = n.x + ri(-60, 60); n.y = n.y + ri(-60, 60) }); return `move ${n.name}` },
    resize: () => { const n = pick(editable().filter((x) => x.type !== 'GROUP')); if (!n) return; const w = pick([0.01, 8, 20, 44, 48, 100, 300, 330, 400]), h = pick([0.01, 8, 20, 44, 48, 100, 470, 500, 900]); W.user(() => n.resize(w, h)); return `resize ${n.name} ${w}x${h}` },
    rename: () => { const n = pick(editable()); if (!n) return; const nm = pick(['State layer', 'state-layer', 'Background', 'Thing', '.StateLayer']); W.user(() => { n.name = nm }); return `rename ${n.id} -> ${nm}` },
    toggle: () => { const n = pick(designNodes()); if (!n) return; W.user(() => { n.visible = !n.visible }); return `visible ${n.name} = ${n.visible}` },
    del: () => { const n = pick(editable().filter((x) => x !== S.screen || rnd() < 0.1)); if (!n) return; W.user(() => n.remove()); return `delete ${n.id}` },
    reparent: () => { const n = pick(editable()); const f = pick(frames().concat([W.page])); if (!n || !f) return; try { W.user(() => f.insertChild(ri(0, f.children.length), n)) } catch (e) { return } return `reparent ${n.name} -> ${f.name}` },
    dup: () => { const n = pick(editable()); if (!n || n.type === 'PAGE') return; const c = W.clone(n); const par = n.parent; try { W.user(() => { par.appendChild(c); if (c.type !== 'GROUP') { c.x = n.x + 30 } }) } catch (e) { return } return `duplicate ${n.name}` },
    reaction: () => { const n = pick(editable()); if (!n || n.type === 'SECTION') return; W.user(() => { n.reactions = n.reactions.length ? [] : [{ trigger: { type: pick(['ON_CLICK', 'ON_PRESS', 'ON_HOVER']) } }] }); return `reaction ${n.name}` },
    layout: () => { const n = pick(editable().filter((x) => x.type === 'FRAME' && !x.tt('wrapper'))); if (!n) return; const m = pick(['HORIZONTAL', 'VERTICAL', 'NONE']); W.user(() => { n.layoutMode = m }); return `layoutMode ${n.name} ${m}` },
    // A designer can only set a mode on the layer they have selected.
    mode: async () => { const n = pick(designNodes().filter((x) => x.type === 'INSTANCE' || x.type === 'FRAME' || x.type === 'COMPONENT')); if (!n) return; const c = pick([interaction, interaction, density]); const on = rnd() < 0.6; await A.select([n], 0); W.user(() => (on ? n.setExplicitVariableModeForCollection(c, pick(c.modes).modeId) : n.clearExplicitVariableModeForCollection(c))); return `${on ? 'set' : 'clear'} ${c.name} mode on ${n.name}` },
    rotate: () => { const n = pick(editable().filter((x) => x.type !== 'GROUP' && x.type !== 'SECTION')); if (!n) return; W.user(() => { n.rotation = pick([0, 0, 15, 90, -45]) }); return `rotate ${n.name}` },
    select: async () => { const k = ri(0, 2); const sel = []; for (let i = 0; i < k; i++) { const n = pick(designNodes()); if (n && sel.indexOf(n) < 0) sel.push(n) } await A.select(sel, ri(0, 300)); return `select [${sel.map((n) => n.name)}]` },
    // Mirrors the plugin's rule: Hide when everything selected is already shown (all of them when nothing is selected), else Show adds the selection.
    show: async () => {
      await W.run(700)
      const sel = outermost(A.selection().filter((n) => !n.getPluginData('tt-overlay')))
      const live = (pinned || []).filter((n) => !n.removed && pageOf(n) === W.page)
      const inside = (n, p) => { for (let q = n; q; q = q.parent) if (q === p) return true; return false }
      const was = A.state().overlayOn && live.length > 0
      const label = A.selected().targets
      const hide = was && (!sel.length || sel.every((n) => live.some((p) => inside(n, p))))
      if (label !== (hide ? 'hide' : 'show')) problems.push(`button says ${label} but pressing it would ${hide ? 'hide' : 'show'} (selection [${sel.map((n) => n.name)}])`)
      A.raw({ type: 'tt:overlay', expect: label })
      if (hide) { const keep = sel.length ? live.filter((p) => !sel.some((n) => inside(n, p))) : []; pinned = keep.length ? keep : null }
      else if (sel.length) pinned = outermost(live.concat(sel.filter((n) => !live.some((p) => inside(n, p)))))
      return `press ${hide ? 'Hide' : 'Show'} with [${sel.map((n) => n.name)}]`
    },
    size: async () => { const v = pick(['ios', 'android', '']); A.raw({ type: 'tt:size', value: v }); return `size ${v}` },
    mark: async () => { const v = pick(['yes', 'no', '']); const c = rnd() < 0.4; A.raw({ type: 'tt:mark', value: v, component: c }); return `mark ${v} component=${c}` },
    // Mirrors the plugin's rule: when Add leaves notes for instances, it also shows the targets on the frames it acted on.
    apply: async () => {
      const inside = (n, p) => { for (let q = n; q; q = q.parent) if (q === p) return true; return false }
      const sel = outermost(A.selection().filter((n) => !n.getPluginData('tt-overlay') && !(n.parent && n.parent.getPluginData && n.parent.getPluginData('tt-overlay'))))
      const before = A.posted.length
      A.raw({ type: 'tt:apply' })
      // Add's own answer, not a live refresh that happened to be running at the same time.
      const isAnswer = (m) => (m.type === 'tt:state' && /containers? added|Select a frame first/.test(m.log || m.message || '')) || m.type === 'tt:error'
      for (let k = 0; k < 60 && !A.posted.slice(before).some(isAnswer); k++) await W.run(100)
      const answer = A.posted.slice(before).find(isAnswer)
      if (answer && /skipped: inside a component instance\. Add/.test(answer.log || answer.message || '')) {
        const live = (pinned || []).filter((n) => !n.removed && pageOf(n) === W.page)
        const roots = (sel.length ? sel : live).filter((n) => !n.removed)
        // Shown already when it, or a frame around it, is shown (the same test as Show).
        const added = roots.filter((r) => !live.some((p) => inside(r, p)))
        if (added.length) pinned = outermost(live.concat(added))
      }
      return `Add with [${sel.map((n) => n.name)}]`
    },
    remove: async () => { A.raw({ type: 'tt:remove' }); return 'Remove' },
    undoRect: () => { const r = pick(W.rectsOf()); if (!r) return; W.user(() => (rnd() < 0.5 ? r.remove() : (r.x = r.x + 77))); return 'undo-like damage to a target' },
    // Removing the whole targets layer is a Hide (by hand, undo of Show, redo of Hide); moving it is repaired.
    undoOverlay: () => { const o = W.overlays()[0]; if (!o) return; if (rnd() < 0.5) { W.user(() => o.remove()); pinned = null; return 'targets layer removed (a Hide)' } W.user(() => { o.x = o.x - 50 }); return 'targets layer moved' },
    // What is shown stays on the page (it is part of the file): coming back picks it up again.
    page: async () => { await A.switchPage(W.page2, ri(0, 200)); await A.switchPage(W.page, ri(0, 200)); await W.run(300); fromFile(); return 'page away and back' },
    // The plugin is closed and opened again (by this person or a teammate): the targets stay and are picked up.
    reopen: async () => {
      await W.run(ri(0, 400)); A.close(); await W.run(ri(0, 2000)); generation++; A = W.addPlugin('A'); await A.send('init') // the same person opening it again; await W.run(300)
      fromFile()
      return 'close and reopen the plugin'
    },
    wait: async () => { const ms = pick([0, 5, 30, 61, 200, 900, 1600, 4200]); await W.run(ms); return `wait ${ms}` },
  }
  const weights = { move: 8, resize: 4, rename: 3, toggle: 3, del: 2, reparent: 4, dup: 2, reaction: 2, layout: 2, mode: 4, rotate: 1, select: 6, show: 5, size: 2, mark: 3, apply: 2, remove: 2, reopen: 1, undoRect: 2, undoOverlay: 1, page: 1, wait: 10 }
  const bag = []; for (const k of Object.keys(weights)) for (let i = 0; i < weights[k]; i++) bag.push(k)
  const problems = []
  if (rnd() < 0.85) {
    const start = rnd() < 0.6 ? [S.screen] : rnd() < 0.5 ? [S.toolbar] : [pick(designNodes())]
    await A.select(start, 250); log.push(`select [${start.map((n) => n.name)}]`)
    log.push(await ops.show()); await W.run(ri(0, 300))
  }
  for (let i = 0; i < OPS; i++) {
    const k = pick(bag)
    let what
    try { what = await ops[k]() } catch (e) { what = `${k} refused by mock: ${e.message}` }
    if (what) log.push(what)
    await W.run(ri(0, 40))
    if (A.errors().length || W.uncaught.length) { problems.push(`error after "${what}": ${A.errors().concat(W.uncaught.map((e) => 'uncaught ' + e.message)).join(' | ')}`); break }
  }
  // The designer clicks away at the end: that is when a mode change Figma did not report is noticed.
  await A.select([], 0)
  await W.run(20000)
  if (!problems.length && (A.errors().length || W.uncaught.length)) problems.push('error while settling: ' + A.errors().concat(W.uncaught.map((e) => 'uncaught ' + e.message)).join(' | '))
  if (W.timers() !== 0) problems.push(`not at rest: ${W.timers()} timers still pending after 20 s`)
  const st = A.state()
  const stray = all(W.page).concat(all(W.page2)).filter((n) => n.getPluginData('tt-overlay'))
  if (!st.overlayOn && stray.length) problems.push(`panel says Show but ${stray.length} overlay(s) are on the canvas (${stray.map((n) => n.parent.name)})`)
  if (st.overlayOn && W.overlays().length > 1) problems.push(`${W.overlays().length} overlays for one plugin`)
  if (st.overlayOn && !problems.length) {
    const live = snapshot(W)
    // what a new Show draws for the same frames
    const roots = (pinned || []).filter((n) => !n.removed)
    // Hide everything (nothing selected), then a brand new Show of the same frames, selected together.
    await A.select([], 0); await A.send('overlay', undefined, 3000)
    if (A.state().overlayOn || W.overlays().length) problems.push('Hide with nothing selected left targets on')
    if (roots.length) {
      await A.select(roots); await A.send('overlay', undefined, 5000)
      const expect = snapshot(W)
      if (!sameDrawing(live, expect)) {
        const onlyLive = live.filter((x) => expect.indexOf(x) < 0), onlyFresh = expect.filter((x) => live.indexOf(x) < 0)
        problems.push(`live targets differ from a new Show: live-only ${JSON.stringify(onlyLive.slice(0, 3))} fresh-only ${JSON.stringify(onlyFresh.slice(0, 3))}`)
      }
    }
    if (A.errors().length) problems.push('error in the closing Show: ' + A.errors().join(' | '))
  }
  return { problems, log }
}
;(async () => {
  const kinds = {}
  let bad = 0
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
    let r
    try { r = await one(seed) } catch (e) { r = { problems: ['harness crash: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' / ')], log: [] } }
    if (process.env.DUMP) console.log(`seed ${seed}\n   ` + r.log.join("\n   "))
    if (r.problems.length) {
      bad++
      for (const p of r.problems) { const k = p.replace(/"[^"]*"/g, '"…"').replace(/\d+:\d+/g, 'N').replace(/-?\d+(\.\d+)?/g, '#').slice(0, 110); (kinds[k] = kinds[k] || []).push(seed) }
      if (VERBOSE) console.log(`seed ${seed}:`, r.problems, '\n   ' + r.log.slice(-14).join('\n   '))
    }
  }
  console.log(`${RUNS} runs x ${OPS} ops: ${RUNS - bad} clean, ${bad} with problems`)
  for (const [k, seeds] of Object.entries(kinds).sort((a, b) => b[1].length - a[1].length)) console.log(`  ${seeds.length}x  ${k}   seeds ${seeds.slice(0, 6).join(',')}`)
  if (bad) process.exit(1)
})()
