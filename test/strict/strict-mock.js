// A stricter mock of the Figma plugin API than test/figma-mock.js. Differences that matter:
//  - virtual clock (setTimeout / Date.now are simulated, so 10 s of plugin time runs instantly and deterministically)
//  - every mutation (by the "designer" or by the plugin itself) is reported back as nodechange events, batched and
//    delivered asynchronously, with origin LOCAL / REMOTE per plugin instance, like page.on('nodechange')
//  - reading or writing a removed node throws (only `removed` and `id` are safe)
//  - setters validate the way the typings document: resize() < 0.01 or non-finite throws, layoutSizing HUG/FILL
//    preconditions, layoutPositioning ABSOLUTE needs an auto-layout parent, minWidth needs auto layout, plugin data
//    must be strings, nothing can be inserted into / moved out of / removed from an instance
//  - createFrame / createRectangle parent the new node to the current page (as Figma does)
//  - a small auto-layout engine (HORIZONTAL / VERTICAL, FIXED / HUG / FILL, min sizes, MIN / CENTER alignment)
//  - groups (children positioned in the group's parent space, empty groups delete themselves)
//  - async API calls (getNodeByIdAsync, getMainComponentAsync, clientStorage) resolve on a later task, so other
//    events can arrive while the plugin awaits them
//  - several plugin instances can run on one document
//  - shared plugin data (namespace checked), kept apart from private plugin data
//  - variable collections and explicit variable modes on layers; collections are looked up asynchronously
//  - slots: what sits in a slot of an instance can be moved, wrapped and removed; the rest of an instance cannot
const fs = require('fs')
const vm = require('vm')
// Which plugin's code is running, also after it has awaited something: Figma counts every change a plugin
// makes as that plugin's (LOCAL to it), wherever in its async code the change happens.
const { AsyncLocalStorage } = require('async_hooks')
const path = require('path')

// The built plugin. Run `npm run build` first (the npm scripts do).
const CODE = fs.readFileSync(process.env.TT_CODE || path.join(__dirname, '..', '..', 'code.js'), 'utf8')
const SAFE_WHEN_REMOVED = new Set(['removed', 'id', 'then', 'toJSON', 'constructor'])
const HAS_CHILDREN = new Set(['FRAME', 'GROUP', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SECTION', 'PAGE', 'DOCUMENT', 'BOOLEAN_OPERATION', 'SLOT'])
const HAS_AUTOLAYOUT = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SLOT'])
const NO_LAYOUT_MIXIN = new Set(['SECTION', 'PAGE', 'DOCUMENT', 'SLICE'])
const NO_CONSTRAINTS = new Set(['GROUP', 'SECTION', 'PAGE', 'DOCUMENT', 'BOOLEAN_OPERATION', 'COMPONENT_SET'])
const NO_REACTIONS = new Set(['SECTION', 'PAGE', 'DOCUMENT'])

const TT_KEYS = { wrapper: 'container', mark: 'mark', platform: 'platform', components: 'components' }

function makeWorld(opts = {}) {
  // ---------------- virtual clock ----------------
  const clock = { now: 1700000000000, seq: 0, timers: [] }
  const uncaught = []
  let actor = 'setup'
  const running = new AsyncLocalStorage()
  /** Who is making a change: the plugin whose code is running (even after an await), else the current actor. */
  const who = () => running.getStore() || actor
  const vSetTimeout = (owner, fn, ms) => {
    const t = { id: ++clock.seq, at: clock.now + Math.max(0, Number(ms) || 0), fn, owner }
    clock.timers.push(t)
    return t.id
  }
  const vClear = (id) => { const i = clock.timers.findIndex((t) => t.id === id); if (i >= 0) clock.timers.splice(i, 1) }
  const drain = () => new Promise((r) => setImmediate(r))
  let ranTimers = 0
  async function run(ms) {
    const end = clock.now + ms
    for (;;) {
      await drain()
      let best = null
      for (const t of clock.timers) if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && t.id < best.id))) best = t
      if (!best) break
      clock.timers.splice(clock.timers.indexOf(best), 1)
      clock.now = Math.max(clock.now, best.at)
      const prev = actor
      actor = best.owner
      ranTimers++
      try { best.owner && best.owner.indexOf('plugin:') === 0 ? running.run(best.owner, best.fn) : running.exit(best.fn) } catch (e) { uncaught.push(e) }
      await drain()
      actor = prev
    }
    clock.now = end
  }

  /** Runs exactly `count` pending tasks (timers, async answers, event batches), however little time they take. */
  async function step(count = 1) {
    for (let k = 0; k < count; k++) {
      await drain()
      let best = null
      for (const t of clock.timers) if (!best || t.at < best.at || (t.at === best.at && t.id < best.id)) best = t
      if (!best) break
      clock.timers.splice(clock.timers.indexOf(best), 1)
      clock.now = Math.max(clock.now, best.at)
      const prev = actor
      actor = best.owner
      try { best.owner && best.owner.indexOf('plugin:') === 0 ? running.run(best.owner, best.fn) : running.exit(best.fn) } catch (e) { uncaught.push(e) }
      await drain()
      actor = prev
    }
  }

  // ---------------- change reporting ----------------
  let nextId = 1
  const byId = new Map()
  let pendingChanges = new Map()
  let flushTimer = null
  const pageListeners = [] // { page, plugin, f }
  const stats = { events: 0, batches: 0, mainLookups: 0 }
  const pageOf = (n) => { let p = n; while (p && p._type !== 'PAGE') p = p._parent; return p || null }
  function rec(node, kind, prop) {
    const page = kind === 'DELETE' ? node._lastPage : pageOf(node)
    if (!page) return
    let c = pendingChanges.get(node._id)
    const actor = who()
    if (!c) {
      c = { node, kind, props: new Set(), actor, page }
      pendingChanges.set(node._id, c)
    } else {
      if (kind === 'DELETE') {
        if (c.kind === 'CREATE') { pendingChanges.delete(node._id); return }
        c.kind = 'DELETE'
      } else if (kind === 'CREATE') c.kind = 'CREATE'
      c.actor = actor
      c.page = page
    }
    if (prop) c.props.add(prop)
    if (flushTimer === null) flushTimer = vSetTimeout('system', flush, opts.eventDelay || 0)
  }
  function flush() {
    flushTimer = null
    ensureLayout()
    const batch = pendingChanges
    pendingChanges = new Map()
    if (!batch.size) return
    stats.batches++
    for (const l of pageListeners.slice()) {
      const changes = []
      for (const c of batch.values()) {
        if (c.page !== l.page) continue
        const origin = c.actor === 'plugin:' + l.plugin || c.actor === 'user:' + l.plugin ? 'LOCAL' : 'REMOTE'
        if (c.kind === 'DELETE') changes.push({ id: c.node._id, type: 'DELETE', origin, node: { removed: true, id: c.node._id, type: c.node._type } })
        // Figma hands the plugin the real layer here (or a stub with `removed: true` for a deleted one).
        else if (c.kind === 'CREATE') changes.push({ id: c.node._id, type: 'CREATE', origin, node: c.node._p })
        else changes.push({ id: c.node._id, type: 'PROPERTY_CHANGE', origin, node: c.node._p, properties: Array.from(c.props) })
      }
      if (!changes.length) continue
      stats.events += changes.length
      const prev = actor
      actor = 'plugin:' + l.plugin
      try { running.run('plugin:' + l.plugin, () => l.f({ nodeChanges: changes })) } catch (e) { uncaught.push(e) }
      actor = prev
    }
    if (pendingChanges.size && flushTimer === null) flushTimer = vSetTimeout('system', flush, 0)
  }

  // ---------------- layout ----------------
  const autoFrames = new Set()
  let dirty = false
  const touchLayout = () => { if (autoFrames.size) dirty = true }
  const fr = (v) => (opts.float32 ? Math.fround(v) : v)
  const isAuto = (n) => !!n && (n._layoutMode === 'HORIZONTAL' || n._layoutMode === 'VERTICAL')
  const depthOf = (n) => { let d = 0; for (let p = n._parent; p; p = p._parent) d++; return d }
  const attached = (n) => { let p = n; while (p && p._type !== 'DOCUMENT') p = p._parent; return !!p }
  function setGeom(n, key, v, prop) {
    v = fr(v)
    if (Math.abs(n[key] - v) < 1e-9) return
    n[key] = v
    rec(n, 'PROPERTY_CHANGE', prop)
  }
  function gw(n) { return n._type === 'GROUP' ? groupBox(n).w : n._w }
  // Text that grows with its content: about 6.6 px a character, lines of lineHeight.
  function textH(n) { const lh = (n._misc.lineHeight && n._misc.lineHeight.value) || 16; const chars = String(n._misc.characters || '').length; const perLine = Math.max(1, Math.floor(n._w / 6.6)); return Math.max(1, Math.ceil(chars / perLine)) * lh }
  function gh(n) { if (n._type === 'TEXT' && n._misc.textAutoResize === 'HEIGHT') return textH(n); return n._type === 'GROUP' ? groupBox(n).h : n._h }
  function ensureLayout() {
    if (!dirty) return
    dirty = false
    for (let pass = 0; pass < 3; pass++) {
      const frames = Array.from(autoFrames).filter((f) => !f._removed && isAuto(f) && attached(f)).map((f) => ({ f, d: depthOf(f) }))
      frames.sort((a, b) => b.d - a.d)
      for (const { f } of frames) measure(f)
      frames.sort((a, b) => a.d - b.d)
      for (const { f } of frames) arrange(f)
    }
    dirty = false
  }
  const flowKids = (f) => f._children.filter((c) => c._visible && c._layoutPositioning === 'AUTO')
  function measure(f) {
    const horiz = f._layoutMode === 'HORIZONTAL'
    const kids = flowKids(f)
    const sum = (get) => kids.reduce((s, c) => s + get(c), 0) + Math.max(0, kids.length - 1) * f._itemSpacing
    const max = (get) => kids.reduce((s, c) => Math.max(s, get(c)), 0)
    let w = f._w, h = f._h
    if (f._sizingH === 'HUG') w = (horiz ? sum(gw) : max(gw)) + f._padL + f._padR
    if (f._sizingV === 'HUG') h = (horiz ? max(gh) : sum(gh)) + f._padT + f._padB
    if (f._minWidth !== null) w = Math.max(w, f._minWidth)
    if (f._minHeight !== null) h = Math.max(h, f._minHeight)
    setGeom(f, '_w', w, 'width')
    setGeom(f, '_h', h, 'height')
  }
  function arrange(f) {
    const horiz = f._layoutMode === 'HORIZONTAL'
    const kids = flowKids(f)
    const innerW = f._w - f._padL - f._padR, innerH = f._h - f._padT - f._padB
    const innerMain = horiz ? innerW : innerH, innerCross = horiz ? innerH : innerW
    const mainKey = horiz ? '_w' : '_h', crossKey = horiz ? '_h' : '_w'
    const mainSizing = horiz ? '_sizingH' : '_sizingV', crossSizing = horiz ? '_sizingV' : '_sizingH'
    const mainMin = horiz ? '_minWidth' : '_minHeight', crossMin = horiz ? '_minHeight' : '_minWidth'
    const fill = kids.filter((c) => c[mainSizing] === 'FILL')
    if (fill.length) {
      const fixed = kids.filter((c) => c[mainSizing] !== 'FILL').reduce((s, c) => s + (horiz ? gw(c) : gh(c)), 0)
      const each = Math.max(0, (innerMain - fixed - Math.max(0, kids.length - 1) * f._itemSpacing) / fill.length)
      for (const c of fill) setGeom(c, mainKey, Math.max(each, c[mainMin] || 0), horiz ? 'width' : 'height')
    }
    // Text set to fill its auto-layout parent did not stretch in Figma (seen 2026-12-11: a note's text stayed a few
    // pixels wide and wrapped letter by letter). The mock does the same, so code cannot rely on it for text.
    for (const c of kids) if (c[crossSizing] === 'FILL' && c._type !== 'TEXT') setGeom(c, crossKey, Math.max(innerCross, c[crossMin] || 0), horiz ? 'height' : 'width')
    const total = kids.reduce((s, c) => s + (horiz ? gw(c) : gh(c)), 0) + Math.max(0, kids.length - 1) * f._itemSpacing
    let pos = (horiz ? f._padL : f._padT) + (f._primaryAlign === 'CENTER' ? (innerMain - total) / 2 : f._primaryAlign === 'MAX' ? innerMain - total : 0)
    for (const c of kids) {
      const cs = horiz ? gh(c) : gw(c)
      const cross = (horiz ? f._padT : f._padL) + (f._counterAlign === 'CENTER' ? (innerCross - cs) / 2 : f._counterAlign === 'MAX' ? innerCross - cs : 0)
      moveTo(c, horiz ? pos : cross, horiz ? cross : pos)
      pos += (horiz ? gw(c) : gh(c)) + f._itemSpacing
    }
  }
  function moveTo(c, x, y) {
    if (c._type === 'GROUP') {
      const b = groupBox(c)
      const dx = x - b.x, dy = y - b.y
      if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) shiftGroup(c, dx, dy)
    } else {
      setGeom(c, '_x', x, 'x')
      setGeom(c, '_y', y, 'y')
    }
  }
  function shiftGroup(g, dx, dy) {
    for (const c of g._children) {
      if (c._type === 'GROUP') shiftGroup(c, dx, dy)
      else { setGeom(c, '_x', c._x + dx, 'x'); setGeom(c, '_y', c._y + dy, 'y') }
    }
    rec(g, 'PROPERTY_CHANGE', 'x')
  }
  function groupBox(g) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const c of g._children) {
      const b = c._type === 'GROUP' ? groupBox(c) : { x: c._x, y: c._y, w: c._w, h: c._h }
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h)
    }
    if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  }
  /** Page position of the coordinate space a node's children live in. */
  function originOf(p) {
    let x = 0, y = 0
    while (p && p._type !== 'PAGE' && p._type !== 'DOCUMENT') {
      if (p._type !== 'GROUP') { x += p._x; y += p._y }
      p = p._parent
    }
    return { x, y }
  }

  // ---------------- nodes ----------------
  // Part of an instance, where Figma lets nothing be moved. Slot content is the designer's own.
  // `nestedSlotsLocked` models a stricter Figma: a slot in an instance that is itself inside an instance stays closed.
  const hasInstanceAbove = (n) => {
    for (let p = n; p; p = p._parent) {
      if (p._type === 'SLOT') {
        if (!opts.nestedSlotsLocked) return false
        let count = 0
        for (let q = p._parent; q; q = q._parent) if (q._type === 'INSTANCE') count++
        return count >= 2
      }
      if (p._type === 'INSTANCE') return true
    }
    return false
  }
  const collections = new Map()
  let nextCollection = 1
  // A team library the file can use (opts.library): { variables: {key: {name, collection}}, collections: {key: {name, modes}}, styles: {key: {name, fontName}} }
  const library = opts.library || { variables: {}, collections: {}, styles: {} }
  const imported = new Map()
  const styleById = new Map()
  function importVariable(key) {
    const v = library.variables[key]
    if (!v) throw new Error(`mock: no library variable with key ${key}`)
    if (imported.has(key)) return imported.get(key)
    const ck = v.collection
    const cid = `VariableCollectionId:${ck}/1:1`
    if (!collections.has(cid)) {
      const c = library.collections[ck] || { name: '?', modes: [] }
      collections.set(cid, { id: cid, name: c.name, remote: true, key: ck, modes: c.modes.map((m, i) => ({ modeId: `${cid}/m${i}`, name: m })), lookups: 0 })
    }
    const out = { id: `VariableID:${key}/1:1`, key, name: v.name, variableCollectionId: cid, remote: true }
    imported.set(key, out)
    return out
  }
  /** A variable collection, as a library would bring it into the file. */
  function collection(name, modes, o = {}) {
    const id = o.id || `VariableCollectionId:${nextCollection++}:${nextCollection}`
    const c = { id, name, remote: !!o.remote, modes: modes.map((m, i) => ({ modeId: `${id}/m${i}`, name: m })), hangs: !!o.hangs, throws: !!o.throws, lookups: 0 }
    collections.set(id, c)
    return c
  }
  const num = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`in ${what}: Expected a finite number, received ${String(v)}`); return v }

  class N {
    constructor(type, name, o = {}) {
      this._id = o.id || `${nextId++}:1`
      this._type = type
      this._name = name
      this._visible = o.visible !== false
      this._x = fr(o.x || 0)
      this._y = fr(o.y || 0)
      this._w = fr(o.w === undefined ? 100 : o.w)
      this._h = fr(o.h === undefined ? 100 : o.h)
      this._parent = null
      this._removed = false
      this._lastPage = null
      this._data = Object.assign({}, o.data || {})
      this._shared = Object.assign({}, o.shared || {})
      // Explicit variable modes: collection id -> mode id. `modes` and `ownModes` take [collection, modeName] pairs.
      // On an instance, `modes` are what the library set on its main component (every copy reports them, unless
      // the world is built with `modesNotInherited`); `ownModes` are set on this one copy by a designer.
      const toIds = (pairs) => { const out = {}; for (const [c, m] of pairs || []) { const mode = c.modes.find((x) => x.name === m); if (!mode) throw new Error(`mock: collection ${c.name} has no mode ${m}`); out[c.id] = mode.modeId } return out }
      this._modes = toIds(o.ownModes)
      if (type === 'INSTANCE' && o.main && !o.main._raw) { if (o.modes) o.main.explicitVariableModes = Object.assign({}, o.main.explicitVariableModes || {}, toIds(o.modes)) } else Object.assign(this._modes, toIds(o.modes))
      if (o.rawModes) Object.assign(this._modes, o.rawModes)
      this._reactions = o.reactions || []
      this._locked = !!o.locked
      this._rotation = o.rotation || 0
      this._flipV = !!o.flipV
      this._layoutMode = 'NONE'
      this._layoutPositioning = 'AUTO'
      this._sizingH = o.sizingH || 'FIXED'
      this._sizingV = o.sizingV || 'FIXED'
      this._constraints = o.constraints || { horizontal: 'MIN', vertical: 'MIN' }
      this._minWidth = null
      this._minHeight = null
      this._itemSpacing = o.spacing || 0
      this._padL = this._padR = this._padT = this._padB = o.padding || 0
      this._primaryAlign = 'MIN'
      this._counterAlign = o.counterAlign || 'MIN'
      this._key = o.key || `key-${this._id}`
      this._main = o.main || null
      this._mainThrows = !!o.mainThrows
      this._mainHangs = !!o.mainHangs
      this._noBox = !!o.noBox
      this._misc = {}
      this._sel = {}
      if (HAS_CHILDREN.has(type)) this._children = []
      const proxy = new Proxy(this, handler)
      this._p = proxy
      byId.set(this._id, this)
      if (o.layout) { this._layoutMode = o.layout; autoFrames.add(this) }
      return proxy
    }
  }
  const raw = (n) => (n && n._raw) || n
  const W_raw = raw

  // Property table: get / set per public property name.
  const G = {
    id: (n) => n._id,
    removed: (n) => n._removed,
    type: (n) => n._type,
    name: (n) => n._name,
    visible: (n) => n._visible,
    locked: (n) => n._locked,
    rotation: (n) => n._rotation,
    parent: (n) => (n._parent ? n._parent._p : null),
    children: (n) => n._children.map((c) => c._p),
    x: (n) => { ensureLayout(); return n._type === 'GROUP' ? groupBox(n).x : n._x },
    y: (n) => { ensureLayout(); return n._type === 'GROUP' ? groupBox(n).y : n._y },
    width: (n) => { ensureLayout(); return gw(n) },
    height: (n) => { ensureLayout(); return gh(n) },
    reactions: (n) => n._reactions,
    explicitVariableModes: (n) => {
      if (n._type !== 'INSTANCE' || !n._main || opts.modesNotInherited) return Object.assign({}, n._modes)
      let fromMain = null
      try { fromMain = n._main.explicitVariableModes } catch (e) { fromMain = null } // a main component that was deleted
      return Object.assign({}, fromMain || {}, n._modes)
    },
    key: (n) => n._key,
    layoutMode: (n) => n._layoutMode,
    layoutPositioning: (n) => n._layoutPositioning,
    layoutSizingHorizontal: (n) => n._sizingH,
    layoutSizingVertical: (n) => n._sizingV,
    constraints: (n) => n._constraints,
    minWidth: (n) => n._minWidth,
    minHeight: (n) => n._minHeight,
    itemSpacing: (n) => n._itemSpacing,
    paddingLeft: (n) => n._padL,
    paddingRight: (n) => n._padR,
    paddingTop: (n) => n._padT,
    paddingBottom: (n) => n._padB,
    primaryAxisAlignItems: (n) => n._primaryAlign,
    counterAxisAlignItems: (n) => n._counterAlign,
    primaryAxisSizingMode: (n) => ((n._layoutMode === 'VERTICAL' ? n._sizingV : n._sizingH) === 'HUG' ? 'AUTO' : 'FIXED'),
    counterAxisSizingMode: (n) => ((n._layoutMode === 'VERTICAL' ? n._sizingH : n._sizingV) === 'HUG' ? 'AUTO' : 'FIXED'),
    absoluteBoundingBox: (n) => {
      n._boxReads = (n._boxReads || 0) + 1 // tests count these to see how often the plugin looked at a layer
      if (n._noBox) return null
      ensureLayout()
      const o = originOf(n._parent)
      const b = n._type === 'GROUP' ? groupBox(n) : { x: n._x, y: n._y, w: n._w, h: n._h }
      if (!n._rotation) return { x: fr(o.x + b.x), y: fr(o.y + b.y), width: b.w, height: b.h }
      // rotation is about the top-left corner
      const a = (-n._rotation * Math.PI) / 180
      const pts = [[0, 0], [b.w, 0], [0, b.h], [b.w, b.h]].map(([px, py]) => [px * Math.cos(a) - py * Math.sin(a), px * Math.sin(a) + py * Math.cos(a)])
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
      return { x: o.x + b.x + Math.min(...xs), y: o.y + b.y + Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
    },
    // `flipV` models a vertical flip: rotation still reads 0, but the transform's y scale is -1.
    relativeTransform: (n) => { ensureLayout(); const a = (-n._rotation * Math.PI) / 180; const b = n._type === 'GROUP' ? groupBox(n) : n; const f = n._flipV ? -1 : 1; return [[Math.cos(a), -Math.sin(a) * f, b._x === undefined ? b.x : b._x], [Math.sin(a), Math.cos(a) * f, b._y === undefined ? b.y : b._y]] },
    selection: (n) => (n._sel[who().split(':')[1] || 'A'] || []).filter((s) => !raw(s)._removed && pageOf(raw(s)) === n),
  }
  // "The namespace must be at least 3 alphanumeric characters."
  const namespace = (v, what) => { if (typeof v !== 'string' || !/^[A-Za-z0-9]{3,}$/.test(v)) throw new Error(`in ${what}: namespace must be at least 3 alphanumeric characters, received ${JSON.stringify(v)}`); return v }
  const str = (v, what) => { if (typeof v !== 'string') throw new Error(`in ${what}: Expected string, received ${typeof v}`); return v }
  const simple = (key, prop, validate) => (n, v) => { if (validate) validate(v); if (n[key] === v) return; n[key] = v; rec(n, 'PROPERTY_CHANGE', prop); touchLayout() }
  const SET = {
    name: simple('_name', 'name', (v) => str(v, 'set_name')),
    visible: simple('_visible', 'visible', (v) => { if (typeof v !== 'boolean') throw new Error('in set_visible: Expected boolean') }),
    locked: simple('_locked', 'locked'),
    rotation: simple('_rotation', 'rotation', (v) => num(v, 'set_rotation')),
    reactions: simple('_reactions', 'reactions'),
    constraints: (n, v) => {
      if (!v || typeof v.horizontal !== 'string' || typeof v.vertical !== 'string') throw new Error('in set_constraints: Expected object with horizontal and vertical')
      n._constraints = { horizontal: v.horizontal, vertical: v.vertical }
      rec(n, 'PROPERTY_CHANGE', 'constraints')
    },
    itemSpacing: simple('_itemSpacing', 'itemSpacing', (v) => num(v, 'set_itemSpacing')),
    primaryAxisAlignItems: simple('_primaryAlign', 'primaryAxisAlignItems'),
    counterAxisAlignItems: simple('_counterAlign', 'counterAxisAlignItems'),
    x: (n, v) => {
      num(v, 'set_x')
      if (n._type === 'GROUP') { shiftGroup(n, v - groupBox(n).x, 0); touchLayout(); return }
      if (isAuto(n._parent) && n._layoutPositioning === 'AUTO') return // auto layout decides
      setGeom(n, '_x', v, 'x'); touchLayout()
    },
    y: (n, v) => {
      num(v, 'set_y')
      if (n._type === 'GROUP') { shiftGroup(n, 0, v - groupBox(n).y); touchLayout(); return }
      if (isAuto(n._parent) && n._layoutPositioning === 'AUTO') return
      setGeom(n, '_y', v, 'y'); touchLayout()
    },
    layoutMode: (n, v) => {
      if (!HAS_AUTOLAYOUT.has(n._type)) throw new Error('in set_layoutMode: not supported on this node type')
      if (n._layoutMode === v) return
      n._layoutMode = v
      if (v === 'NONE') { autoFrames.delete(n); if (n._sizingH === 'HUG') n._sizingH = 'FIXED'; if (n._sizingV === 'HUG') n._sizingV = 'FIXED' } else autoFrames.add(n)
      rec(n, 'PROPERTY_CHANGE', 'layoutMode'); dirty = true
    },
    primaryAxisSizingMode: (n, v) => { const k = n._layoutMode === 'VERTICAL' ? '_sizingV' : '_sizingH'; if (n[k] !== 'FILL') n[k] = v === 'AUTO' ? 'HUG' : 'FIXED'; rec(n, 'PROPERTY_CHANGE', 'primaryAxisSizingMode'); touchLayout() },
    counterAxisSizingMode: (n, v) => { const k = n._layoutMode === 'VERTICAL' ? '_sizingH' : '_sizingV'; if (n[k] !== 'FILL') n[k] = v === 'AUTO' ? 'HUG' : 'FIXED'; rec(n, 'PROPERTY_CHANGE', 'counterAxisSizingMode'); touchLayout() },
    layoutSizingHorizontal: (n, v) => setSizing(n, '_sizingH', v),
    layoutSizingVertical: (n, v) => setSizing(n, '_sizingV', v),
    layoutPositioning: (n, v) => {
      if (v === 'ABSOLUTE' && !isAuto(n._parent)) throw new Error('in set_layoutPositioning: Can only set layoutPositioning = ABSOLUTE if the parent node has layoutMode !== NONE')
      if (n._layoutPositioning === v) return
      n._layoutPositioning = v
      rec(n, 'PROPERTY_CHANGE', 'layoutPositioning'); touchLayout()
    },
    minWidth: (n, v) => setMin(n, '_minWidth', v, 'minWidth'),
    minHeight: (n, v) => setMin(n, '_minHeight', v, 'minHeight'),
    selection: (n, v) => { n._sel[who().split(':')[1] || 'A'] = Array.from(v) },
    paddingLeft: simple('_padL', 'paddingLeft', (v) => num(v, 'set_paddingLeft')),
    paddingRight: simple('_padR', 'paddingRight', (v) => num(v, 'set_paddingRight')),
    paddingTop: simple('_padT', 'paddingTop', (v) => num(v, 'set_paddingTop')),
    paddingBottom: simple('_padB', 'paddingBottom', (v) => num(v, 'set_paddingBottom')),
    // Text: the font in use must have been loaded first, as in Figma.
    characters: (n, v) => { str(v, 'set_characters'); needFont(n._misc.fontName || { family: 'Inter', style: 'Regular' }, 'set_characters'); n._misc.characters = v; n._misc.ranges = []; rec(n, 'PROPERTY_CHANGE', 'characters'); touchLayout() },
    fontName: (n, v) => { needFont(v, 'set_fontName'); n._misc.fontName = v; rec(n, 'PROPERTY_CHANGE', 'fontName') },
  }
  const loadedFonts = new Set()
  const fontKey = (f) => f && `${f.family}/${f.style}`
  function needFont(f, what) { if (!loadedFonts.has(who() + '|' + fontKey(f)) && !(who() === 'setup' && f)) throw new Error(`in ${what}: unloaded font "${fontKey(f)}". Please call figma.loadFontAsync`) }
  function setSizing(n, key, v) {
    if (v === 'HUG' && !(isAuto(n) || n._type === 'TEXT')) throw new Error('in set_layoutSizing: HUG can only be set on auto-layout frames and text nodes')
    if (v === 'FILL' && !(isAuto(n._parent) && n._layoutPositioning === 'AUTO')) throw new Error('in set_layoutSizing: FILL can only be set on children of auto-layout frames')
    if (v !== 'FIXED' && v !== 'HUG' && v !== 'FILL') throw new Error('in set_layoutSizing: invalid value')
    if (n[key] === v) return
    n[key] = v
    rec(n, 'PROPERTY_CHANGE', key === '_sizingH' ? 'layoutGrow' : 'layoutAlign'); touchLayout()
  }
  function setMin(n, key, v, prop) {
    if (v !== null) num(v, 'set_' + prop)
    if (!(isAuto(n) || isAuto(n._parent))) throw new Error(`in set_${prop}: can only be set on auto-layout frames and their children`)
    if (v !== null && v < 0) throw new Error(`in set_${prop}: must be >= 0`)
    if (n[key] === v) return
    n[key] = v
    rec(n, 'PROPERTY_CHANGE', prop); touchLayout()
  }
  function detach(c) {
    const p = c._parent
    if (!p) return
    p._children.splice(p._children.indexOf(c), 1)
    c._parent = null
    if (p._type === 'GROUP' && !p._children.length && !p._removed) M.remove(p) // an empty group deletes itself
  }
  const subtree = (n, f) => { f(n); (n._children || []).forEach((c) => subtree(c, f)) }
  function attachNode(n, i, c, strict) {
    c = raw(c)
    if (!n._children) throw new Error('in insertChild: this node cannot have children')
    if (c._removed) throw new Error(`in insertChild: The node with id "${c._id}" does not exist`)
    if (strict && hasInstanceAbove(n)) throw new Error('in insertChild: Cannot move node. New parent is an instance or is inside of an instance')
    if (strict && c._parent && hasInstanceAbove(c._parent)) throw new Error('in insertChild: Cannot move node. Node is inside of an instance')
    for (let p = n; p; p = p._parent) if (p === c) throw new Error('in insertChild: Cannot move node into itself or its own descendant')
    if (n._type === 'COMPONENT_SET' && c._type !== 'COMPONENT') throw new Error('in insertChild: a component set can only hold components')
    if (n._type === 'DOCUMENT' && c._type !== 'PAGE') throw new Error('in insertChild: the document can only hold pages')
    if (typeof i !== 'number' || i < 0 || i > n._children.length) throw new Error('in insertChild: index out of range')
    const oldPage = pageOf(c)
    const newPage = pageOf(n)
    if (c._parent === n && n._children.indexOf(c) < i) i--
    if (oldPage && oldPage !== newPage) {
      // leaves this page: listeners on the old page see it go
      subtree(c, (d) => { d._lastPage = oldPage; pendingChanges.delete(d._id); pendingChanges.set(d._id + '@left', { node: d, kind: 'DELETE', props: new Set(), actor, page: oldPage }) })
      if (flushTimer === null) flushTimer = vSetTimeout('system', flush, opts.eventDelay || 0)
    }
    detach(c)
    c._parent = n
    n._children.splice(Math.min(i, n._children.length), 0, c)
    if (!isAuto(n)) { if (c._sizingH === 'FILL') c._sizingH = 'FIXED'; if (c._sizingV === 'FILL') c._sizingV = 'FIXED'; if (c._layoutPositioning === 'ABSOLUTE') c._layoutPositioning = 'AUTO' }
    if (newPage) {
      if (oldPage !== newPage) subtree(c, (d) => rec(d, 'CREATE'))
      else rec(c, 'PROPERTY_CHANGE', 'parent')
    }
    touchLayout()
  }
  const M = {
    getPluginData: (n, k) => { str(k, 'getPluginData'); return n._data[k] || '' },
    setPluginData: (n, k, v) => { str(k, 'setPluginData'); str(v, 'setPluginData'); if ((n._data[k] || '') === v) return; n._data[k] = v; rec(n, 'PROPERTY_CHANGE', 'pluginData') },
    getPluginDataKeys: (n) => Object.keys(n._data).filter((k) => n._data[k] !== ''),
    // Test helper, not Figma: what the plugin has stored under one of its keys, wherever it keeps it
    // (shared plugin data now, private plugin data in earlier versions).
    tt: (n, k) => n._shared['touchtargets\u0000' + TT_KEYS[k]] || n._data['tt-' + k] || '',
    getSharedPluginData: (n, ns, k) => { namespace(ns, 'getSharedPluginData'); str(k, 'getSharedPluginData'); return n._shared[ns + '\u0000' + k] || '' },
    setSharedPluginData: (n, ns, k, v) => {
      namespace(ns, 'setSharedPluginData'); str(k, 'setSharedPluginData'); str(v, 'setSharedPluginData')
      if (!k) throw new Error('in setSharedPluginData: key must not be empty')
      const full = ns + '\u0000' + k
      if ((n._shared[full] || '') === v) return
      if (v === '') delete n._shared[full]; else n._shared[full] = v
      rec(n, 'PROPERTY_CHANGE', 'pluginData')
    },
    getSharedPluginDataKeys: (n, ns) => { namespace(ns, 'getSharedPluginDataKeys'); return Object.keys(n._shared).filter((f) => f.indexOf(ns + '\u0000') === 0).map((f) => f.slice(ns.length + 1)) },
    // A designer (or a library update) setting a mode on a layer. Figma's typings list no property name
    // for this change, so by default nothing is reported; `modeChangeProp` makes the mock report it under a name.
    setExplicitVariableModeForCollection: (n, c, modeId) => {
      if (!c || typeof c !== 'object' || !collections.has(c.id)) throw new Error('in setExplicitVariableModeForCollection: expected a VariableCollection (ids throw with documentAccess dynamic-page)')
      if (!c.modes.some((m) => m.modeId === modeId)) throw new Error('in setExplicitVariableModeForCollection: no such mode')
      n._modes[c.id] = modeId
      if (opts.modeChangeProp) rec(n, 'PROPERTY_CHANGE', opts.modeChangeProp)
    },
    clearExplicitVariableModeForCollection: (n, c) => {
      if (!c || typeof c !== 'object') throw new Error('in clearExplicitVariableModeForCollection: expected a VariableCollection')
      delete n._modes[c.id]
      if (opts.modeChangeProp) rec(n, 'PROPERTY_CHANGE', opts.modeChangeProp)
    },
    appendChild: (n, c) => M.insertChild(n, n._children.length, c),
    insertChild: (n, i, c) => attachNode(n, i, c, true),
    remove: (n) => {
      if (n._removed) throw new Error(`in remove: The node with id "${n._id}" does not exist`)
      if (n._parent && hasInstanceAbove(n._parent)) throw new Error('in remove: Removing this node is not allowed')
      subtree(n, (d) => { d._lastPage = pageOf(d) })
      const p = n._parent
      subtree(n, (d) => { rec(d, 'DELETE'); d._removed = true; byId.delete(d._id); autoFrames.delete(d) })
      if (p) { p._children.splice(p._children.indexOf(n), 1); if (p._type === 'GROUP' && !p._children.length && !p._removed) M.remove(p) }
      touchLayout()
    },
    resize: (n, w, h) => {
      num(w, 'resize'); num(h, 'resize')
      if (n._type === 'TEXT') n._misc.textAutoResize = 'NONE'
      if (w < 0.01 || h < 0.01) throw new Error('in resize: Expected width and height to be >= 0.01')
      setGeom(n, '_w', w, 'width'); setGeom(n, '_h', h, 'height')
      if (isAuto(n)) { if (n._sizingH === 'HUG') n._sizingH = 'FIXED'; if (n._sizingV === 'HUG') n._sizingV = 'FIXED' }
      touchLayout()
    },
    setRangeFontName: (n, a, b, f) => { if (n._type !== 'TEXT') throw new Error('not text'); needFont(f, 'setRangeFontName'); range(n, a, b); n._misc.ranges.push({ a, b, font: f }) },
    getRangeAllFontNames: (n, a, b) => { if (n._type !== 'TEXT') throw new Error('not text'); range(n, a, b); const all = [n._misc.fontName || { family: 'Inter', style: 'Regular' }].concat((n._misc.ranges || []).filter((r) => r.font && r.a < b && r.b > a).map((r) => r.font)); const seen = new Set(); return all.filter((f) => { const k = fontKey(f); if (seen.has(k)) return false; seen.add(k); return true }) },
    setRangeTextDecoration: (n, a, b, d) => { range(n, a, b); n._misc.ranges.push({ a, b, decoration: d }) },
    setRangeHyperlink: (n, a, b, h) => { range(n, a, b); if (h !== null && (!h || (h.type !== 'URL' && h.type !== 'NODE') || typeof h.value !== 'string')) throw new Error('in setRangeHyperlink: bad link'); n._misc.ranges.push({ a, b, link: h }) },
    findChildren: (n, f) => n._children.map((c) => c._p).filter(f),
    // Every descendant of the given types that carries one of the given plugin-data keys.
    findAllWithCriteria: (n, criteria) => {
      const out = []
      const types = criteria && criteria.types
      const keys = (criteria && criteria.pluginData && criteria.pluginData.keys) || []
      const shared = criteria && criteria.sharedPluginData
      // "with keys a or b": any one of them is enough
      const privateOk = (c) => !(criteria && criteria.pluginData) || (!keys.length ? Object.keys(c._data).some((k) => c._data[k] !== '') : keys.some((k) => (c._data[k] || '') !== ''))
      const sharedOk = (c) => !shared || (shared.keys && shared.keys.length ? shared.keys.some((k) => (c._shared[shared.namespace + '\u0000' + k] || '') !== '') : Object.keys(c._shared).some((f) => f.indexOf(shared.namespace + '\u0000') === 0))
      const walk = (t) => { for (const c of t._children || []) { if ((!types || types.includes(c._type)) && privateOk(c) && sharedOk(c)) out.push(c._p); walk(c) } }
      walk(n)
      return out
    },
    // Binding a variable to a node property (padding, radius...), as Figma's setBoundVariable does.
    setBoundVariable: (n, field, variable) => { if (!variable || typeof variable.id !== 'string') throw new Error('in setBoundVariable: expected a Variable'); n._misc.bound = Object.assign({}, n._misc.bound, { [field]: variable.id }); rec(n, 'PROPERTY_CHANGE', field) },
    // A text style applies to the whole text: per-range fonts and decorations are reset to the style's.
    setTextStyleIdAsync: (n, id) => later(() => { if (n._type !== 'TEXT') throw new Error('not text'); if (typeof id !== 'string' || !id) throw new Error('in setTextStyleIdAsync: bad id'); n._misc.textStyleId = id; n._misc.ranges = []; const st = styleById.get(id); if (st && st.lineHeight) n._misc.lineHeight = { unit: 'PIXELS', value: st.lineHeight }; rec(n, 'PROPERTY_CHANGE', 'textStyleId'); touchLayout() }),
    getMainComponentAsync: (n) => { stats.mainLookups++; if (n._mainHangs) return new Promise(() => {}); return later(() => { if (n._mainThrows) throw new Error('mock: could not load main component'); return n._main }) },
    on: (n, t, f) => { pageListeners.push({ page: n, plugin: actor.split(':')[1] || 'A', f }) },
    off: (n, t, f) => { const i = pageListeners.findIndex((l) => l.page === n && l.f === f); if (i >= 0) pageListeners.splice(i, 1) },
  }
  function range(n, a, b) { const len = String(n._misc.characters || '').length; if (!(a >= 0 && b <= len && a <= b)) throw new Error(`in setRange: range ${a}-${b} outside 0-${len}`); if (!n._misc.ranges) n._misc.ranges = [] }
  /** Resolves on a later task, the way a real async Figma call does. */
  function later(fn) {
    const owner = who()
    return new Promise((resolve, reject) => {
      vSetTimeout(owner, () => { try { resolve(fn()) } catch (e) { reject(e) } }, opts.asyncDelay || 0)
    })
  }

  const handler = {
    get(t, prop) {
      if (prop === '_raw') return t
      if (typeof prop === 'symbol') return t[prop]
      if (prop[0] === '_') return t[prop]
      if (t._removed && !opts.lenientRemoved && !SAFE_WHEN_REMOVED.has(prop)) throw new Error(`in get_${prop}: The node with id "${t._id}" does not exist`)
      if (prop === 'children' && !t._children) return undefined
      if (G[prop]) return G[prop](t)
      if (M[prop]) return (...a) => { if (t._removed && opts.lenientRemoved && prop !== 'remove') return prop === 'getPluginData' ? (t._data[a[0]] || '') : undefined; if (t._removed) throw new Error(`in ${prop}: The node with id "${t._id}" does not exist`); return M[prop](t, ...a) }
      return t._misc[prop]
    },
    set(t, prop, v) {
      if (typeof prop === 'symbol' || prop[0] === '_') { t[prop] = v; return true }
      if (t._removed && opts.lenientRemoved) return true
      if (t._removed) throw new Error(`in set_${prop}: The node with id "${t._id}" does not exist`)
      if (SET[prop]) { SET[prop](t, v); return true }
      if (G[prop] || M[prop]) throw new TypeError(`Cannot assign to read only property '${prop}'`)
      t._misc[prop] = v
      rec(t, 'PROPERTY_CHANGE', prop)
      return true
    },
    has(t, prop) {
      if (prop === 'children') return !!t._children
      if (prop === 'layoutMode') return HAS_AUTOLAYOUT.has(t._type)
      if (prop === 'layoutPositioning' || prop === 'layoutSizingHorizontal' || prop === 'layoutSizingVertical' || prop === 'rotation') return !NO_LAYOUT_MIXIN.has(t._type)
      if (prop === 'constraints') return !NO_CONSTRAINTS.has(t._type)
      if (prop === 'reactions') return !NO_REACTIONS.has(t._type)
      return prop in G || prop in M || prop in t._misc
    },
  }

  const root = new N('DOCUMENT', 'doc')
  const page = new N('PAGE', 'Page 1')
  const page2 = new N('PAGE', 'Page 2')
  raw(root)._children.push(raw(page), raw(page2))
  raw(page)._parent = raw(root)
  raw(page2)._parent = raw(root)

  // ---------------- plugin instances ----------------
  const plugins = {}
  function addPlugin(name = 'A', popts = {}) {
    const posted = []
    const handlers = { selectionchange: [], currentpagechange: [], close: [] }
    const storage = Object.assign({}, popts.storage || {})
    const P = { name, posted, handlers, storage, currentPage: page, uiSize: null, resizeCalls: [], closed: false }
    const asPlugin = (fn) => { const prev = actor; actor = 'plugin:' + name; try { return running.run('plugin:' + name, fn) } finally { actor = prev } }
    const mk = (type, label) => {
      const n = new N(type, label)
      M.appendChild(raw(P.currentPage), n)
      return n
    }
    const figma = {
      get currentUser() { throw new Error('mock: currentUser needs the currentuser permission') },
      root,
      get currentPage() { return P.currentPage },
      set currentPage(v) { throw new Error('in set_currentPage: Cannot set currentPage with documentAccess dynamic-page; use setCurrentPageAsync') },
      getNodeByIdAsync: (id) => { if (popts.getNodeHangs) return new Promise(() => {}); return later(() => { const n = byId.get(id); return n ? n._p : null }) },
      createFrame: () => mk('FRAME', 'Frame'),
      createRectangle: () => mk('RECTANGLE', 'Rectangle'),
      // A new text layer is tiny and grows with its text (WIDTH_AND_HEIGHT), as in Figma: text left at that width wraps letter by letter.
      createText: () => { const t = mk('TEXT', 'Text'); const r = W_raw(t); r._misc.characters = ''; r._misc.textAutoResize = 'WIDTH_AND_HEIGHT'; r._w = 0; r._h = 0; return t },
      createVector: () => mk('VECTOR', 'Vector'),
      listAvailableFontsAsync: () => later(() => (popts.fonts || [{ family: 'Inter', style: 'Regular' }, { family: 'Inter', style: 'Bold' }]).map((f) => ({ fontName: f }))),
      loadFontAsync: (f) => later(() => { const known = popts.fonts || [{ family: 'Inter', style: 'Regular' }, { family: 'Inter', style: 'Bold' }]; if (!known.some((k) => fontKey(k) === fontKey(f))) throw new Error(`mock: font ${fontKey(f)} not available`); loadedFonts.add(who() + '|' + fontKey(f)) }),
      setCurrentPageAsync: (pg) => later(() => { P.currentPage = pg; handlers.currentpagechange.forEach((h) => { try { h() } catch (e) { uncaught.push(e) } }) }),
      teamLibrary: {
        getVariablesInLibraryCollectionAsync: (key) => library.hangs ? new Promise(() => {}) : later(() => Object.keys(library.variables).filter((k) => library.variables[k].collection === key).map((k) => ({ key: k, name: library.variables[k].name, resolvedType: 'COLOR' }))),
      },
      importStyleByKeyAsync: (key) => library.hangs ? new Promise(() => {}) : later(() => { const st = library.styles[key]; if (!st) throw new Error(`mock: no library style with key ${key}`); styleById.set(`S:${key},1:1`, st); return { id: `S:${key},1:1`, key, name: st.name, type: 'TEXT', fontName: st.fontName, remote: true } }),
      variables: {
        importVariableByKeyAsync: (key) => library.hangs ? new Promise(() => {}) : later(() => importVariable(key)),
        setBoundVariableForPaint: (paint, field, variable) => { if (!variable || typeof variable.id !== 'string') throw new Error('in setBoundVariableForPaint: expected a Variable'); return Object.assign({}, paint, { boundVariables: { [field]: { type: 'VARIABLE_ALIAS', id: variable.id } } }) },
        getVariableCollectionById: () => { throw new Error('in getVariableCollectionById: Cannot call with documentAccess: dynamic-page. Use figma.variables.getVariableCollectionByIdAsync instead.') },
        getVariableCollectionByIdAsync: (id) => {
          if (typeof id !== 'string') throw new Error('in getVariableCollectionByIdAsync: Expected string')
          const c = collections.get(id)
          if (c) c.lookups++
          if (c && c.hangs) return new Promise(() => {})
          return later(() => { if (c && c.throws) throw new Error('mock: could not load collection'); return c ? { id: c.id, name: c.name, remote: c.remote, modes: c.modes.map((m) => Object.assign({}, m)) } : null })
        },
      },
      clientStorage: {
        getAsync: (k) => later(() => { if (popts.storageThrows) throw new Error('mock: storage unavailable'); return storage[k] }),
        setAsync: (k, v) => later(() => { if (popts.storageThrows) throw new Error('mock: storage unavailable'); storage[k] = v }),
      },
      ui: {
        postMessage: (m) => posted.push(JSON.parse(JSON.stringify(m))),
        onmessage: null,
        resize: (w, h) => {
          if (!Number.isFinite(w) || !Number.isFinite(h) || w < 0 || h < 0) throw new Error(`in resize: bad window size ${w} x ${h}`)
          P.uiSize = [w, h]; P.resizeCalls.push([w, h])
        },
      },
      showUI: () => {},
      on: (t, f) => handlers[t].push(f),
      commitUndo: () => {},
      viewport: { center: { x: 0, y: 0 }, scrollAndZoomIntoView: (nodes) => { P.zoomedTo = nodes.map((n) => n.id) } },
    }
    P.figma = figma
    const ctx = vm.createContext({
      figma, __html__: '', console, // builtins are the context's own: sharing Math across contexts makes V8 timings ~10x worse
      setTimeout: (fn, ms) => vSetTimeout('plugin:' + name, fn, ms),
      clearTimeout: (id) => vClear(id),
      Date: { now: () => clock.now },
    })
    asPlugin(() => vm.runInContext(CODE, ctx, { filename: 'code.js' }))
    /** Sends a panel message, then lets `settle` ms of plugin time pass (default 100). */
    P.send = async (type, extra, settle = 100) => { P.raw(Object.assign({ type: 'tt:' + type }, extra || {})); await run(settle) }
    /** Sends anything at all as a message, without waiting. */
    P.raw = (msg) => asPlugin(() => { try { figma.ui.onmessage(msg) } catch (e) { uncaught.push(e) } })
    P.select = async (nodes, settle = 300) => {
      const prev = actor; actor = 'user:' + name
      P.currentPage.selection = nodes
      actor = prev
      asPlugin(() => handlers.selectionchange.forEach((f) => { try { f() } catch (e) { uncaught.push(e) } }))
      await run(settle)
    }
    P.selection = () => { const prev = actor; actor = 'user:' + name; const s = P.currentPage.selection; actor = prev; return s }
    P.switchPage = async (pg, settle = 100) => {
      P.currentPage = pg
      asPlugin(() => handlers.currentpagechange.forEach((f) => { try { f() } catch (e) { uncaught.push(e) } }))
      await run(settle)
    }
    P.close = () => { P.closed = true; asPlugin(() => handlers.close.forEach((f) => f())) }
    P.state = () => posted.filter((m) => m.type === 'tt:state').slice(-1)[0]
    P.selected = () => posted.filter((m) => m.type === 'tt:state' || m.type === 'tt:selected').slice(-1)[0].selected
    P.errors = () => posted.filter((m) => m.type === 'tt:error').map((m) => m.message)
    /** What the last action reported in full (its log; the panel shows only problems). */
    P.message = () => {
      let said = ''
      for (const m of posted) {
        if (m.type === 'tt:state' && (m.log || m.message) !== null && (m.log || m.message) !== undefined) said = m.log || m.message
        if (m.type === 'tt:note' || m.type === 'tt:error') said = m.message
      }
      return said
    }
    /** What the panel's one message area shows, following ui.html. */
    P.shown = () => {
      let shown = ''
      for (const m of posted) {
        if (m.type === 'tt:state' && m.message !== null) shown = m.message
        if (m.type === 'tt:note' || m.type === 'tt:error') shown = m.message
      }
      return shown
    }
    P.session = () => { const mine = allOverlays().find((o) => P.ownOverlayIds && P.ownOverlayIds.has(o.id)); return mine ? mine.getPluginData('tt-overlay') : null }
    plugins[name] = P
    return P
  }
  const allOverlays = (pg) => raw(pg || page)._children.map((c) => c._p).filter((n) => n.getPluginData('tt-overlay'))
  /** Deep copy with new ids, plugin data included (what Figma's duplicate does). */
  function clone(n) {
    const r = raw(n)
    const c = new N(r._type, r._name, { x: r._x, y: r._y, w: r._w, h: r._h, visible: r._visible, data: r._data, shared: r._shared, rawModes: r._modes, reactions: r._reactions, main: r._main, key: r._key, rotation: r._rotation })
    const cr = raw(c)
    for (const k of ['_layoutMode', '_layoutPositioning', '_sizingH', '_sizingV', '_minWidth', '_minHeight', '_itemSpacing', '_primaryAlign', '_counterAlign', '_padL', '_padR', '_padT', '_padB']) cr[k] = r[k]
    if (isAuto(cr)) autoFrames.add(cr)
    cr._misc = Object.assign({}, r._misc)
    if (r._children) for (const k of r._children) { const kc = raw(clone(k)); kc._parent = cr; cr._children.push(kc) }
    return c
  }
  /** Undo bringing a deleted subtree back with the same ids. */
  function resurrect(n, parent, index) {
    const r = raw(n)
    subtree(r, (d) => { d._removed = false; byId.set(d._id, d); if (isAuto(d)) autoFrames.add(d) })
    const p = raw(parent)
    r._parent = p
    p._children.splice(index === undefined ? p._children.length : index, 0, r)
    subtree(r, (d) => rec(d, 'CREATE'))
    touchLayout()
  }
  /** Runs designer edits as the person using the given plugin instance (their changes are LOCAL to it). */
  const user = (fn, person = 'A') => { const prev = actor; actor = 'user:' + person; try { return running.exit(fn) } finally { actor = prev } }

  return {
    N, root, page, page2, byId, clock, run, step, user, clone, resurrect, addPlugin, plugins, uncaught, stats, raw, collection, collections,
    /** Stores a value where the current plugin keeps it (shared plugin data), without reporting a change. */
    setTT: (node, k, v) => { const r = raw(node); if (v === '') delete r._shared['touchtargets\u0000' + TT_KEYS[k]]; else r._shared['touchtargets\u0000' + TT_KEYS[k]] = v },
    /** Puts a layer anywhere, even inside an instance (scene building; a designer filling a slot). */
    attach: (parent, child, index) => attachNode(raw(parent), index === undefined ? raw(parent)._children.length : index, child, false),
    overlays: allOverlays,
    timers: () => clock.timers.length,
    ranTimers: () => ranTimers,
    setActor: (a) => { actor = a },
    rectsOf: (pg) => { const o = allOverlays(pg)[0]; return o ? o.children : [] },
  }
}

/** Builds an instance "button" with its own state layer. */
function button(W, name, o = {}) {
  const b = new W.N('INSTANCE', name, Object.assign({ w: 24, h: 24, main: { key: 'k-' + name, name, parent: null } }, o))
  const r = W.raw(b)
  const add = (c) => { const cr = W.raw(c); cr._parent = r; r._children.push(cr) }
  add(new W.N('RECTANGLE', o.stateName || 'State layer', { w: r._w, h: r._h, visible: o.stateVisible !== false }))
  add(new W.N('TEXT', 'Label', { w: 10, h: 10 }))
  return b
}

module.exports = { makeWorld, button }
