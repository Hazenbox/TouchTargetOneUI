// A small mock of the Figma plugin API: enough to drive the built code.js in Node.
// It has no layout engine, so it checks behaviour and structure, not pixel positions inside auto layout.
const fs = require('fs')
const vm = require('vm')
const path = require('path')

function makeWorld(opts = {}) {
  let nextId = 1
  const byId = new Map()
  const posted = []
  const handlers = { selectionchange: [], currentpagechange: [], close: [] }

  class N {
    constructor(type, name, o = {}) {
      this.id = o.id || `${nextId++}:1`
      this.type = type
      this.name = name
      this.visible = o.visible !== false
      this.x = o.x || 0
      this.y = o.y || 0
      this.width = o.w === undefined ? 100 : o.w
      this.height = o.h === undefined ? 100 : o.h
      this.parent = null
      this.removed = false
      this._data = {}
      this.reactions = o.reactions || []
      this.locked = false
      this.rotation = 0
      this.layoutMode = 'NONE'
      this.layoutPositioning = 'AUTO'
      this.layoutSizingHorizontal = 'FIXED'
      this.layoutSizingVertical = 'FIXED'
      this.constraints = { horizontal: 'MIN', vertical: 'MIN' }
      this.key = o.key || `key-${this.id}`
      this._main = o.main || null
      this._mainThrows = !!o.mainThrows
      this._noBox = !!o.noBox
      if (type !== 'RECTANGLE' && type !== 'TEXT' && type !== 'VECTOR') this.children = []
      byId.set(this.id, this)
    }
    getPluginData(k) { return this._data[k] || '' }
    setPluginData(k, v) { this._data[k] = v }
    get absoluteBoundingBox() {
      if (this._noBox) return null
      let x = this.x, y = this.y, p = this.parent
      while (p && p.type !== 'PAGE') { x += p.x; y += p.y; p = p.parent }
      return { x, y, width: this.width, height: this.height }
    }
    appendChild(c) { this.insertChild(this.children.length, c) }
    insertChild(i, c) {
      if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1)
      c.parent = this
      this.children.splice(i, 0, c)
    }
    remove() {
      if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1)
      this.parent = null
      const kill = (n) => { n.removed = true; byId.delete(n.id); (n.children || []).forEach(kill) }
      kill(this)
    }
    resize(w, h) { this.width = w; this.height = h }
    findChildren(f) { return this.children.filter(f) }
    async getMainComponentAsync() {
      if (this._mainThrows) throw new Error('mock: could not load main component')
      return this._main
    }
    setBoundVariable() {}
    on(t, f) { (this._on = this._on || []).push(f) }
    off(t, f) { this._on = (this._on || []).filter((g) => g !== f) }
    fire(changes) { (this._on || []).slice().forEach((f) => f({ nodeChanges: changes })) }
  }

  const root = new N('DOCUMENT', 'doc')
  const page = new N('PAGE', 'Page 1')
  page.selection = []
  root.appendChild(page)
  const page2 = new N('PAGE', 'Page 2')
  page2.selection = []
  root.appendChild(page2)

  const variable = opts.variableValue === undefined ? null : {
    name: 'touchTarget/min',
    variableCollectionId: 'c1',
    resolveForConsumer: (node) => ({ value: typeof opts.variableValue === 'function' ? opts.variableValue(node) : opts.variableValue, resolvedType: 'FLOAT' }),
  }

  const figma = {
    // The manifest asks for no permissions, so reading the user must never happen.
    get currentUser() { throw new Error('mock: currentUser needs the currentuser permission') },
    root,
    currentPage: page,
    variables: {
      getLocalVariablesAsync: async () => (variable ? [variable] : []),
      getVariableCollectionByIdAsync: async () => ({ id: 'c1', name: 'c', modes: [{ modeId: 'm', name: 'M' }] }),
      importVariableByKeyAsync: async () => { throw new Error('no') },
    },
    teamLibrary: { getAvailableLibraryVariableCollectionsAsync: async () => [], getVariablesInLibraryCollectionAsync: async () => [] },
    getNodeByIdAsync: async (id) => byId.get(id) || null,
    createFrame: () => new N('FRAME', 'Frame'),
    createRectangle: () => new N('RECTANGLE', 'Rectangle'),
    clientStorage: { _s: Object.assign({}, opts.storage || {}), getAsync: async function (k) { return this._s[k] }, setAsync: async function (k, v) { this._s[k] = v } },
    ui: { postMessage: (m) => posted.push(m), onmessage: null, resize: (w, h) => { figma.ui.size = [w, h] } },
    showUI: () => {},
    on: (t, f) => handlers[t].push(f),
    commitUndo: () => {},
    viewport: { center: { x: 0, y: 0 }, scrollAndZoomIntoView: () => {} },
    loadFontAsync: async () => {},
  }

  const code = fs.readFileSync(path.join(__dirname, '..', 'code.js'), 'utf8')
  const ctx = vm.createContext({ figma, __html__: '', setTimeout, clearTimeout, console, Promise, Date, Math, JSON, Number, String, Object, Array, Set, Map, Error })
  if (opts.before) opts.before({ N, page, figma })
  vm.runInContext(code, ctx)

  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  return {
    N, figma, page, page2, root, posted, handlers, byId,
    async send(type, extra) { figma.ui.onmessage(Object.assign({ type: 'tt:' + type }, extra || {})); await wait(30) },
    async select(nodes) { page.selection = nodes; handlers.selectionchange.forEach((f) => f()); await wait(260) },
    // With no argument: something was added somewhere (the plugin must look at everything again).
    // Pass changes to describe an edit: W.moved(node), W.changed(node, ['name']), ...
    async nodechange(changes) { page.fire(changes || [{ id: 'new-layer', type: 'CREATE', origin: 'LOCAL', node: {} }]); await wait(140) },
    moved: (n) => ({ id: n.id, type: 'PROPERTY_CHANGE', origin: 'LOCAL', node: n, properties: ['x', 'y', 'relativeTransform'] }),
    changed: (n, properties) => ({ id: n.id, type: 'PROPERTY_CHANGE', origin: 'LOCAL', node: n, properties }),
    deleted: (n) => ({ id: n.id, type: 'DELETE', origin: 'LOCAL', node: { removed: true, id: n.id } }),
    lastState() { return posted.filter((m) => m.type === 'tt:state').slice(-1)[0] },
    overlays() { return page.children.filter((n) => n.getPluginData('tt-overlay')) },
    wait,
  }
}

/** Builds an instance "button" with its own state layer. */
function button(W, name, o = {}) {
  const b = new W.N('INSTANCE', name, Object.assign({ w: 24, h: 24, main: { key: 'k-' + name, name, parent: null } }, o))
  b.appendChild(new W.N('RECTANGLE', o.stateName || 'State layer', { w: b.width, h: b.height, visible: o.stateVisible !== false }))
  b.appendChild(new W.N('TEXT', 'Label', { w: 10, h: 10 }))
  return b
}

module.exports = { makeWorld, button }
