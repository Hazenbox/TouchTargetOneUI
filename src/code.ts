import { Rect, Status, TargetIn, TargetOut, fmt, isTappableName, parsePatterns, resolveTargets } from './core'

// ---------------------------------------------------------------------------
// Settings and keys
// ---------------------------------------------------------------------------

const KEY_OVERLAY = 'tt-overlay' // on the overlay frame
const KEY_WRAPPER = 'tt-wrapper' // on an applied container
const KEY_MARK = 'tt-mark' // 'yes' | 'no' on a layer the designer marked by hand
const KEY_SIZE = 'tt-size' // a custom target size on one layer
const KEY_COMPONENTS = 'tt-components' // on the document: component key -> 'yes' | 'no'
const SETTINGS_KEY = 'touch-target-settings-v1'

interface Settings {
  variableName: string
  manualSize: number
  floor: number
  include: string
  exclude: string
  matchLayerNames: boolean
  clipToScreen: boolean
}

const DEFAULTS: Settings = {
  variableName: 'touchTarget/min',
  manualSize: 44,
  floor: 24,
  include: 'button, icon button, checkbox, radio, switch, toggle, chip, tab, link, fab',
  exclude: 'group, bar, list, set, container, label, content, preview, card, banner',
  matchLayerNames: false,
  clipToScreen: true,
}

let settings: Settings = { ...DEFAULTS }

// ---------------------------------------------------------------------------
// Token lookup: the minimum size comes from a Figma variable when one exists
// ---------------------------------------------------------------------------

interface Token {
  variable: Variable | null
  collection: VariableCollection | null
  source: 'local' | 'library' | 'none'
  lookedUp: string
}

let token: Token = { variable: null, collection: null, source: 'none', lookedUp: '' }

/** "touchTarget.min", "touchTarget/min" and "touch-target/min" all count as the same name. */
const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

function pickByName<T extends { name: string }>(list: T[], wanted: string): T | undefined {
  // Exact name first; otherwise allow a group prefix such as "size/touchTarget/min".
  return list.find((v) => norm(v.name) === wanted) || list.find((v) => norm(v.name).endsWith(wanted))
}

async function findToken(force: boolean): Promise<Token> {
  const wanted = norm(settings.variableName)
  if (!force && token.lookedUp === wanted) return token
  token = { variable: null, collection: null, source: 'none', lookedUp: wanted }
  if (!wanted) return token

  const local = pickByName(await figma.variables.getLocalVariablesAsync('FLOAT'), wanted)
  if (local) {
    token.variable = local
    token.collection = await figma.variables.getVariableCollectionByIdAsync(local.variableCollectionId)
    token.source = 'local'
    return token
  }

  // Not in this file: look through the libraries the file has enabled.
  try {
    const collections = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync()
    for (const c of collections) {
      const vars = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)
      const hit = pickByName(vars.filter((v) => v.resolvedType === 'FLOAT'), wanted)
      if (hit) {
        const imported = await figma.variables.importVariableByKeyAsync(hit.key)
        token.variable = imported
        token.collection = await figma.variables.getVariableCollectionByIdAsync(imported.variableCollectionId)
        token.source = 'library'
        return token
      }
    }
  } catch (e) {
    // No library access (for example in a draft): fall back to the typed size.
  }
  return token
}

function customSizeOf(node: SceneNode): number {
  const v = Number(node.getPluginData(KEY_SIZE))
  return v > 0 ? v : 0
}

function minFor(node: SceneNode): number {
  // A size the designer set on this one layer wins over the token.
  const custom = customSizeOf(node)
  if (custom) return custom
  if (token.variable) {
    try {
      const v = token.variable.resolveForConsumer(node).value
      if (typeof v === 'number') return v
    } catch (e) {
      // fall through
    }
  }
  return settings.manualSize
}

async function createTokens(): Promise<string> {
  const name = settings.variableName.trim() || DEFAULTS.variableName
  const existing = await findToken(true)
  if (existing.variable) return `"${name}" already exists, so nothing was created.`

  const collection = figma.variables.createVariableCollection('Touch target')
  const variable = figma.variables.createVariable(name, collection, 'FLOAT')
  variable.scopes = ['WIDTH_HEIGHT']
  variable.description = 'Minimum touch target. Read by the Touch Targets plugin.'
  const first = collection.modes[0].modeId
  collection.renameMode(first, 'iOS')
  variable.setValueForMode(first, 44)

  const skipped: string[] = []
  for (const [modeName, value] of [
    ['Android', 48],
    ['Relaxed', 32],
  ] as [string, number][]) {
    try {
      const id = collection.addMode(modeName)
      variable.setValueForMode(id, value)
    } catch (e) {
      skipped.push(modeName)
    }
  }
  await findToken(true)
  return skipped.length
    ? `Created "${name}" with the iOS mode only. This plan did not allow: ${skipped.join(', ')}.`
    : `Created "${name}" with modes iOS 44, Android 48 and Relaxed 32.`
}

// ---------------------------------------------------------------------------
// Finding tappable layers
// ---------------------------------------------------------------------------

type Reason = 'name' | 'prototype' | 'marked' | 'component'

interface Found {
  node: SceneNode
  reason: Reason
  insideInstance: boolean
  wrapper: FrameNode | null
}

function hasInstanceAncestor(node: BaseNode): boolean {
  let p = node.parent
  while (p) {
    if (p.type === 'INSTANCE') return true
    p = p.parent
  }
  return false
}

function hasTapReaction(node: SceneNode): boolean {
  if (!('reactions' in node)) return false
  return node.reactions.some((r) => {
    const t = r.trigger ? r.trigger.type : ''
    return t === 'ON_CLICK' || t === 'ON_PRESS' || t === 'MOUSE_DOWN' || t === 'MOUSE_UP'
  })
}

/** A phone-sized frame sitting directly on the page: a screen, not a control. */
function isScreen(node: SceneNode): boolean {
  const p = node.parent
  return !!p && (p.type === 'PAGE' || p.type === 'SECTION') && node.width >= 320 && node.height >= 480
}

/** Components the designer marked for the whole file, by library key. */
let componentMarks: { [key: string]: 'yes' | 'no' } = {}

function loadComponentMarks(): void {
  try {
    componentMarks = JSON.parse(figma.root.getPluginData(KEY_COMPONENTS) || '{}')
  } catch (e) {
    componentMarks = {}
  }
}

interface Identity {
  /** Names to match against the patterns. */
  names: string[]
  /** The library key of the component (or its set), when the layer is one. */
  key: string
}

/**
 * What a layer is, judged by the component it comes from and not by its layer name:
 * a Button instance renamed to "ABCD" is still the Button component.
 */
async function identityOf(node: SceneNode): Promise<Identity | null> {
  if (node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync()
    if (!main) return { names: [node.name], key: '' }
    const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null
    // For a variant, use the set's name: variant names ("Has link=false") cause false matches.
    return { names: [set ? set.name : main.name], key: set ? set.key : main.key }
  }
  if (node.type === 'COMPONENT') {
    const set = node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent : null
    return { names: [set ? set.name : node.name], key: set ? set.key : node.key }
  }
  if (settings.matchLayerNames && (node.type === 'FRAME' || node.type === 'GROUP')) return { names: [node.name], key: '' }
  return null
}

function isWrapper(node: BaseNode | null): node is FrameNode {
  return !!node && node.type === 'FRAME' && node.getPluginData(KEY_WRAPPER) !== ''
}

async function collect(roots: readonly SceneNode[]): Promise<Found[]> {
  const include = parsePatterns(settings.include)
  const exclude = parsePatterns(settings.exclude)
  const found: Found[] = []

  async function walk(node: SceneNode, insideInstance: boolean): Promise<void> {
    if (!node.visible) return
    if (node.getPluginData(KEY_OVERLAY)) return

    if (!isWrapper(node) && node.type !== 'COMPONENT_SET' && node.type !== 'SECTION') {
      const mark = node.getPluginData(KEY_MARK)
      let reason: Reason | null = null
      if (mark === 'yes') reason = 'marked'
      else if (mark !== 'no' && !isScreen(node)) {
        // Order: a choice made for the whole component, then prototype taps, then the name patterns.
        const identity = await identityOf(node)
        const forComponent = identity && identity.key ? componentMarks[identity.key] : undefined
        if (forComponent === 'yes') reason = 'component'
        else if (forComponent !== 'no') {
          if (hasTapReaction(node)) reason = 'prototype'
          else if (identity && isTappableName(identity.names, include, exclude)) reason = 'name'
        }
      }
      if (reason && node.absoluteBoundingBox) {
        found.push({ node, reason, insideInstance, wrapper: isWrapper(node.parent) ? node.parent : null })
      }
    }

    if ('children' in node) {
      const inside = insideInstance || node.type === 'INSTANCE'
      for (const child of node.children) await walk(child, inside)
    }
  }

  for (const root of roots) await walk(root, hasInstanceAncestor(root))
  return found
}

// The plugin only ever works on what the designer selected. The last selection is
// remembered so the overlay does not vanish when they click away.
let scopeIds: string[] = []

function currentSelection(): SceneNode[] {
  return figma.currentPage.selection.filter((n) => !n.getPluginData(KEY_OVERLAY))
}

function isOnCurrentPage(node: BaseNode): boolean {
  let p: BaseNode | null = node
  while (p && p.type !== 'PAGE') p = p.parent
  return p === figma.currentPage
}

async function scopeRoots(): Promise<SceneNode[]> {
  const sel = currentSelection()
  if (sel.length) {
    scopeIds = sel.map((n) => n.id)
    return sel
  }
  const nodes: SceneNode[] = []
  for (const id of scopeIds) {
    const n = await figma.getNodeByIdAsync(id)
    if (n && !n.removed && n.type !== 'PAGE' && n.type !== 'DOCUMENT' && isOnCurrentPage(n)) nodes.push(n as SceneNode)
  }
  return nodes
}

function rectOf(node: SceneNode): Rect {
  const b = node.absoluteBoundingBox as { x: number; y: number; width: number; height: number }
  return { x: b.x, y: b.y, w: b.width, h: b.height }
}

/**
 * Where a layer lives: the group it competes for space in (its main component, else its
 * top-level frame) and the screen that clips it, when that frame is at least phone sized.
 */
function contextOf(node: SceneNode): { group: string; screen?: Rect } {
  let top: SceneNode = node
  let component: string | null = node.type === 'COMPONENT' ? node.id : null
  let p: BaseNode | null = node.parent
  while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT') {
    if (p.type !== 'SECTION') {
      top = p as SceneNode
      if (!component && p.type === 'COMPONENT') component = p.id
    }
    p = p.parent
  }
  if (component) return { group: component }
  let screen: Rect | undefined
  if (top !== node && (top.type === 'FRAME' || top.type === 'INSTANCE') && top.absoluteBoundingBox) {
    const r = rectOf(top)
    if (r.w >= 320 && r.h >= 480) screen = r
  }
  return { group: top.id, screen }
}

// ---------------------------------------------------------------------------
// Scan: resolve every target and describe it for the panel
// ---------------------------------------------------------------------------

interface Row {
  id: string
  name: string
  reason: Reason
  visual: string
  target: string
  min: number
  status: Status
  note: string
  extends: string
  wrapped: boolean
  insideInstance: boolean
}

interface Scan {
  roots: SceneNode[]
  found: Found[]
  outs: TargetOut[]
  rows: Row[]
}

/** The area whose layers compete for space with a selected layer: its main component, else its top-level frame. */
function contextRootOf(node: SceneNode): SceneNode {
  let top: SceneNode = node
  let p: BaseNode | null = node
  while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT') {
    if (p.type === 'COMPONENT') return p
    if (p.type !== 'SECTION') top = p as SceneNode
    p = p.parent
  }
  return top
}

function isWithin(node: BaseNode, ids: Set<string>): boolean {
  let p: BaseNode | null = node
  while (p) {
    if (ids.has(p.id)) return true
    p = p.parent
  }
  return false
}

async function scan(): Promise<Scan> {
  await findToken(false)
  const roots = await scopeRoots()

  // Neighbours matter even when they are not selected, so look at the whole screen
  // (or main component) around the selection, then report only what was selected.
  const contexts: SceneNode[] = []
  const seenContext = new Set<string>()
  for (const r of roots) {
    const c = contextRootOf(r)
    if (!seenContext.has(c.id)) {
      seenContext.add(c.id)
      contexts.push(c)
    }
  }
  const seen = new Set<string>()
  const all = (await collect(contexts)).filter((f) => (seen.has(f.node.id) ? false : (seen.add(f.node.id), true)))

  const inputs: TargetIn[] = all.map((f) => {
    const ctx = contextOf(f.node)
    return {
      id: f.node.id,
      visual: rectOf(f.node),
      min: minFor(f.node),
      fixed: f.wrapper && f.wrapper.absoluteBoundingBox ? rectOf(f.wrapper) : undefined,
      clip: settings.clipToScreen ? ctx.screen : undefined,
      group: ctx.group,
    }
  })
  const allOuts = resolveTargets(inputs, settings.floor)

  const rootIds = new Set(roots.map((r) => r.id))
  const found: Found[] = []
  const outs: TargetOut[] = []
  const rows: Row[] = []
  all.forEach((f, i) => {
    if (!isWithin(f.node, rootIds)) return
    const o = allOuts[i]
    const notes: string[] = []
    if (o.status === 'reduced' || o.status === 'small') {
      if (o.room) {
        const what = o.room.axis === 'x' ? 'wide' : 'tall'
        notes.push(`Boxed in: only ${fmt(o.room.available)} of ${fmt(o.room.needed)} ${what} fits${o.clipped ? ' before the screen edge' : ' between its neighbours'}.`)
      }
    } else if (o.shifted) {
      notes.push('Shifted off-centre to make room.')
    }
    if (customSizeOf(f.node)) notes.push(`Custom size ${fmt(inputs[i].min)}.`)
    const e = o.insets
    found.push(f)
    outs.push(o)
    rows.push({
      id: f.node.id,
      name: f.node.name,
      reason: f.reason,
      visual: `${fmt(inputs[i].visual.w)}×${fmt(inputs[i].visual.h)}`,
      target: `${fmt(o.effective.w)}×${fmt(o.effective.h)}`,
      min: inputs[i].min,
      status: o.status,
      note: notes.join(' '),
      extends: `left ${fmt(e.left)} · right ${fmt(e.right)} · top ${fmt(e.top)} · bottom ${fmt(e.bottom)}`,
      wrapped: !!f.wrapper,
      insideInstance: f.insideInstance,
    })
  })
  return { roots, found, outs, rows }
}

// ---------------------------------------------------------------------------
// Overlay: shows the targets on a separate, locked frame. Nothing in the design moves.
// ---------------------------------------------------------------------------

const COLORS: { [k in Status]: RGB } = {
  ok: { r: 0.1, g: 0.62, b: 0.36 },
  reduced: { r: 0.9, g: 0.58, b: 0.05 },
  small: { r: 0.86, g: 0.2, b: 0.2 },
  off: { r: 0.5, g: 0.5, b: 0.5 },
}

let overlayRef: FrameNode | null = null

function removeOverlay(): void {
  // The reference covers an overlay left on a page the designer has since navigated away from.
  if (overlayRef && !overlayRef.removed) overlayRef.remove()
  overlayRef = null
  figma.currentPage.findChildren((n) => n.getPluginData(KEY_OVERLAY) !== '').forEach((n) => n.remove())
}

function drawOverlay(s: Scan): void {
  removeOverlay()
  const shown = s.outs.filter((o) => o.status !== 'off' && o.effective.w > 0 && o.effective.h > 0)
  if (!shown.length) return
  const minX = Math.min(...shown.map((o) => o.effective.x))
  const minY = Math.min(...shown.map((o) => o.effective.y))
  const maxX = Math.max(...shown.map((o) => o.effective.x + o.effective.w))
  const maxY = Math.max(...shown.map((o) => o.effective.y + o.effective.h))

  const frame = figma.createFrame()
  frame.name = 'Touch targets (overlay, removed when the plugin closes)'
  frame.setPluginData(KEY_OVERLAY, '1')
  frame.fills = []
  frame.clipsContent = false
  figma.currentPage.appendChild(frame)
  frame.x = minX
  frame.y = minY
  frame.resize(Math.max(1, maxX - minX), Math.max(1, maxY - minY))

  const nameById: { [id: string]: string } = {}
  s.found.forEach((f) => (nameById[f.node.id] = f.node.name))
  for (const o of shown) {
    const r = figma.createRectangle()
    r.name = `${nameById[o.id]} · ${fmt(o.effective.w)}×${fmt(o.effective.h)} · ${o.status}`
    frame.appendChild(r)
    r.x = o.effective.x - minX
    r.y = o.effective.y - minY
    r.resize(Math.max(0.01, o.effective.w), Math.max(0.01, o.effective.h))
    r.cornerRadius = 4
    r.fills = [{ type: 'SOLID', color: COLORS[o.status], opacity: 0.14 }]
    r.strokes = [{ type: 'SOLID', color: COLORS[o.status] }]
    r.strokeWeight = 1
    r.strokeAlign = 'INSIDE'
    r.dashPattern = [3, 3]
  }
  frame.expanded = false
  frame.locked = true
  overlayRef = frame
}

// ---------------------------------------------------------------------------
// Apply / remove containers: this is the part that moves layout
// ---------------------------------------------------------------------------

type Sizing = 'FIXED' | 'HUG' | 'FILL'

/** What a layer looked like before it was wrapped, kept on the container so Remove can restore it. */
interface Saved {
  h: Sizing
  v: Sizing
  flow: boolean
  abs: boolean
  c: Constraints | null
}

interface ApplyResult {
  wrapped: number
  alreadyBigEnough: number
  insideInstance: number
  notPossible: number
  failed: number
}

function canHoldWrapper(parent: BaseNode | null): parent is BaseNode & ChildrenMixin {
  if (!parent) return false
  return (
    parent.type === 'FRAME' ||
    parent.type === 'GROUP' ||
    parent.type === 'COMPONENT' ||
    parent.type === 'SECTION' ||
    parent.type === 'PAGE'
  )
}

/** Horizontal or vertical auto layout. Grid is left alone: children there hold a cell. */
function flowDirection(node: BaseNode | null): 'HORIZONTAL' | 'VERTICAL' | null {
  if (!node || !('layoutMode' in node)) return null
  return node.layoutMode === 'HORIZONTAL' || node.layoutMode === 'VERTICAL' ? node.layoutMode : null
}

function isGrid(node: BaseNode | null): boolean {
  return !!node && 'layoutMode' in node && node.layoutMode === 'GRID'
}

function setSizing(node: SceneNode, h: Sizing, v: Sizing): void {
  if (!('layoutSizingHorizontal' in node)) return
  // Each setter has its own preconditions (hug needs an auto-layout frame or text), so try them one by one.
  try {
    if (node.layoutSizingHorizontal !== h) node.layoutSizingHorizontal = h
  } catch (e) {
    /* keep what Figma chose */
  }
  try {
    if (node.layoutSizingVertical !== v) node.layoutSizingVertical = v
  } catch (e) {
    /* keep what Figma chose */
  }
}

function applyContainers(found: Found[]): ApplyResult {
  const res: ApplyResult = { wrapped: 0, alreadyBigEnough: 0, insideInstance: 0, notPossible: 0, failed: 0 }
  for (const f of found) {
    const node = f.node
    if (f.wrapper) continue
    const min = minFor(node)
    if (!(min > 0) || (node.width >= min && node.height >= min)) {
      res.alreadyBigEnough++
      continue
    }
    if (f.insideInstance) {
      res.insideInstance++
      continue
    }
    const parent = node.parent
    const rotated = 'rotation' in node && Math.abs(node.rotation) > 0.01
    if (
      node.type === 'COMPONENT' ||
      !canHoldWrapper(parent) ||
      !('layoutPositioning' in node) ||
      !('layoutSizingHorizontal' in node) ||
      isGrid(parent) ||
      rotated
    ) {
      res.notPossible++
      continue
    }

    const direction = flowDirection(parent)
    const flow = direction !== null && node.layoutPositioning === 'AUTO'
    const saved: Saved = {
      h: node.layoutSizingHorizontal,
      v: node.layoutSizingVertical,
      flow,
      abs: direction !== null && node.layoutPositioning === 'ABSOLUTE',
      c: 'constraints' in node ? node.constraints : null,
    }
    const x = node.x
    const y = node.y
    const w = node.width
    const h = node.height
    const index = parent.children.indexOf(node)

    let wrapper: FrameNode | null = null
    try {
      wrapper = figma.createFrame()
      wrapper.name = 'touch-target'
      wrapper.fills = []
      wrapper.clipsContent = false
      // Same direction as the parent, so "fill" keeps meaning the same axis for the layer inside.
      wrapper.layoutMode = direction || 'HORIZONTAL'
      wrapper.primaryAxisAlignItems = 'CENTER'
      wrapper.counterAxisAlignItems = 'CENTER'
      wrapper.primaryAxisSizingMode = 'AUTO'
      wrapper.counterAxisSizingMode = 'AUTO'

      parent.insertChild(index, wrapper)
      wrapper.appendChild(node)
      if (node.layoutPositioning !== 'AUTO') node.layoutPositioning = 'AUTO'

      // The minimum is bound to the token, so the container follows the mode it sits in.
      if (token.variable) {
        wrapper.setBoundVariable('minWidth', token.variable)
        wrapper.setBoundVariable('minHeight', token.variable)
      } else {
        wrapper.minWidth = min
        wrapper.minHeight = min
      }

      if (flow) {
        // A layer that filled its parent: the container fills, and the layer fills the container.
        setSizing(wrapper, saved.h === 'FILL' ? 'FILL' : 'HUG', saved.v === 'FILL' ? 'FILL' : 'HUG')
        setSizing(node, saved.h, saved.v)
      } else {
        // Free-positioned layer: grow the container around it so the layer stays where it was.
        setSizing(node, saved.h, saved.v)
        if (saved.abs) wrapper.layoutPositioning = 'ABSOLUTE'
        if (saved.c) wrapper.constraints = saved.c
        wrapper.x = x - (wrapper.width - w) / 2
        wrapper.y = y - (wrapper.height - h) / 2
      }
      wrapper.setPluginData(KEY_WRAPPER, JSON.stringify(saved))
      res.wrapped++
    } catch (e) {
      // Put the layer back exactly as it was and drop the half-built container.
      try {
        if (wrapper && !wrapper.removed) {
          if (node.parent === wrapper) {
            parent.insertChild(index, node)
            restore(node, saved, x, y)
          }
          wrapper.remove()
        }
      } catch (e2) {
        /* nothing more to do */
      }
      res.failed++
    }
  }
  return res
}

function restore(node: SceneNode, saved: Saved, x: number, y: number): void {
  if (saved.flow) {
    setSizing(node, saved.h, saved.v)
    return
  }
  if (saved.abs && 'layoutPositioning' in node) node.layoutPositioning = 'ABSOLUTE'
  if (saved.c && 'constraints' in node) node.constraints = saved.c
  node.x = x
  node.y = y
}

interface RemoveResult {
  removed: number
  kept: number
}

function removeContainers(roots: readonly SceneNode[]): RemoveResult {
  const wrappers: FrameNode[] = []
  const visit = (n: SceneNode) => {
    if (isWrapper(n)) wrappers.push(n)
    if ('children' in n) n.children.forEach(visit)
  }
  roots.forEach((r) => {
    // A selected layer may itself sit inside a container.
    if (isWrapper(r.parent)) wrappers.push(r.parent)
    visit(r)
  })

  const res: RemoveResult = { removed: 0, kept: 0 }
  for (const wrapper of wrappers) {
    if (wrapper.removed) continue
    const parent = wrapper.parent
    if (!parent || hasInstanceAncestor(wrapper)) continue
    if (wrapper.children.length === 0) {
      wrapper.remove()
      continue
    }
    if (wrapper.children.length > 1) {
      // The designer added layers to it: leave it rather than delete their work.
      res.kept++
      continue
    }
    const child = wrapper.children[0]
    let saved: Saved
    try {
      saved = JSON.parse(wrapper.getPluginData(KEY_WRAPPER)) as Saved
    } catch (e) {
      const dir = flowDirection(parent)
      saved = {
        h: wrapper.layoutSizingHorizontal === 'FILL' ? 'FILL' : child.type === 'TEXT' ? 'HUG' : 'FIXED',
        v: wrapper.layoutSizingVertical === 'FILL' ? 'FILL' : child.type === 'TEXT' ? 'HUG' : 'FIXED',
        flow: dir !== null && wrapper.layoutPositioning === 'AUTO',
        abs: dir !== null && wrapper.layoutPositioning === 'ABSOLUTE',
        c: wrapper.constraints,
      }
    }
    // Where the layer really is now, even if the container was moved or restyled since.
    const x = wrapper.x + child.x
    const y = wrapper.y + child.y
    const index = parent.children.indexOf(wrapper)
    try {
      parent.insertChild(index, child)
      restore(child, saved, x, y)
      wrapper.remove()
      res.removed++
    } catch (e) {
      res.kept++
    }
  }
  return res
}

// ---------------------------------------------------------------------------
// Marking, modes, demo
// ---------------------------------------------------------------------------

async function markSelection(value: 'yes' | 'no' | '', wholeComponent: boolean): Promise<string> {
  const sel = currentSelection()
  if (!sel.length) return 'Select one or more layers first.'
  const what = value === 'yes' ? 'tappable' : value === 'no' ? 'not tappable' : 'automatic'

  if (wholeComponent) {
    // Remember the choice for the component itself, so every copy in this file follows it.
    const names: string[] = []
    for (const n of sel) {
      const identity = await identityOf(n)
      if (!identity || !identity.key) continue
      if (value) componentMarks[identity.key] = value
      else delete componentMarks[identity.key]
      if (names.indexOf(identity.names[0]) < 0) names.push(identity.names[0])
    }
    if (!names.length) return 'None of the selected layers is a component instance.'
    figma.root.setPluginData(KEY_COMPONENTS, JSON.stringify(componentMarks))
    return `Every "${names.join('", "')}" in this file is now ${what}.`
  }

  let done = 0
  for (const n of sel) {
    try {
      n.setPluginData(KEY_MARK, value)
      done++
    } catch (e) {
      // Some layers inside instances cannot be written to.
    }
  }
  return `${done} layer${done === 1 ? '' : 's'} set to ${what}.`
}

function setCustomSize(value: number): string {
  const sel = currentSelection()
  if (!sel.length) return 'Select one or more layers first.'
  let done = 0
  for (const n of sel) {
    try {
      n.setPluginData(KEY_SIZE, value > 0 ? String(value) : '')
      done++
    } catch (e) {
      // Some layers inside instances cannot be written to.
    }
  }
  return value > 0
    ? `Target size ${fmt(value)} set on ${done} layer${done === 1 ? '' : 's'}.`
    : `${done} layer${done === 1 ? '' : 's'} back to the token size.`
}

function setMode(modeId: string): string {
  if (!token.collection) return 'No token collection found.'
  const collection = token.collection
  const sel = currentSelection()
  if (!sel.length) return 'Select a frame first. The mode is set on what you select.'
  let done = 0
  for (const t of sel) {
    if (!('setExplicitVariableModeForCollection' in t)) continue
    try {
      if (modeId === 'auto') t.clearExplicitVariableModeForCollection(collection)
      else t.setExplicitVariableModeForCollection(collection, modeId)
      done++
    } catch (e) {
      // skip layers that cannot carry a mode
    }
  }
  const mode = collection.modes.find((m) => m.modeId === modeId)
  const label = modeId === 'auto' ? 'Auto' : mode ? mode.name : modeId
  return done
    ? `Mode "${label}" set on ${done} selected layer${done === 1 ? '' : 's'}.`
    : 'The selected layers cannot carry a mode. Select a frame.'
}

const solid = (r: number, g: number, b: number): SolidPaint => ({ type: 'SOLID', color: { r, g, b } })

/** Makes an auto-layout frame hug its content on both axes, whatever Figma's default is. */
function hug(frame: FrameNode | ComponentNode): void {
  frame.primaryAxisSizingMode = 'AUTO'
  frame.counterAxisSizingMode = 'AUTO'
}

async function insertDemo(): Promise<string> {
  let font = true
  try {
    await figma.loadFontAsync({ family: 'Inter', style: 'Medium' })
  } catch (e) {
    font = false
  }
  const origin = figma.viewport.center

  // Components
  const iconButton = figma.createComponent()
  iconButton.name = 'Icon button'
  iconButton.resize(24, 24)
  iconButton.cornerRadius = 12
  iconButton.fills = [solid(0.16, 0.18, 0.22)]
  const glyph = figma.createRectangle()
  glyph.name = 'glyph'
  glyph.resize(10, 10)
  glyph.cornerRadius = 2
  glyph.fills = [solid(1, 1, 1)]
  iconButton.appendChild(glyph)
  glyph.x = 7
  glyph.y = 7
  glyph.constraints = { horizontal: 'SCALE', vertical: 'SCALE' }

  const chip = figma.createComponent()
  chip.name = 'Chip'
  chip.layoutMode = 'HORIZONTAL'
  hug(chip)
  chip.counterAxisAlignItems = 'CENTER'
  chip.itemSpacing = 6
  chip.paddingLeft = 12
  chip.paddingRight = 6
  chip.paddingTop = 6
  chip.paddingBottom = 6
  chip.cornerRadius = 16
  chip.fills = [solid(0.93, 0.94, 0.96)]
  if (font) {
    const t = figma.createText()
    t.fontName = { family: 'Inter', style: 'Medium' }
    t.characters = 'Receipt.pdf'
    t.fontSize = 13
    t.fills = [solid(0.16, 0.18, 0.22)]
    chip.appendChild(t)
  }
  const chipRemove = iconButton.createInstance()
  chipRemove.name = 'Icon button'
  chipRemove.resize(16, 16)
  chip.appendChild(chipRemove)

  const button = figma.createComponent()
  button.name = 'Button'
  button.layoutMode = 'HORIZONTAL'
  hug(button)
  button.primaryAxisAlignItems = 'CENTER'
  button.counterAxisAlignItems = 'CENTER'
  button.paddingLeft = 16
  button.paddingRight = 16
  button.paddingTop = 8
  button.paddingBottom = 8
  button.cornerRadius = 16
  button.fills = [solid(0.15, 0.39, 0.92)]
  if (font) {
    const t = figma.createText()
    t.fontName = { family: 'Inter', style: 'Medium' }
    t.characters = 'Send'
    t.fontSize = 13
    t.fills = [solid(1, 1, 1)]
    button.appendChild(t)
  } else {
    button.resize(64, 32)
  }

  const parts = figma.createFrame()
  parts.name = 'Demo · components'
  parts.layoutMode = 'HORIZONTAL'
  hug(parts)
  parts.itemSpacing = 24
  parts.paddingLeft = parts.paddingRight = parts.paddingTop = parts.paddingBottom = 24
  parts.counterAxisAlignItems = 'CENTER'
  parts.fills = [solid(0.97, 0.97, 0.98)]
  parts.appendChild(iconButton)
  parts.appendChild(chip)
  parts.appendChild(button)

  // Screen
  const screen = figma.createFrame()
  screen.name = 'Demo · chat composer'
  screen.resize(390, 560)
  screen.fills = [solid(1, 1, 1)]
  screen.layoutMode = 'VERTICAL'
  screen.primaryAxisSizingMode = 'FIXED'
  screen.counterAxisSizingMode = 'FIXED'
  screen.itemSpacing = 20
  screen.paddingLeft = screen.paddingRight = 16
  screen.paddingTop = screen.paddingBottom = 24

  // Close button hugging the top-right corner of the screen
  const header = figma.createFrame()
  header.name = 'Header'
  header.layoutMode = 'HORIZONTAL'
  header.primaryAxisAlignItems = 'MAX'
  header.fills = []
  screen.appendChild(header)
  header.layoutSizingHorizontal = 'FILL'
  header.layoutSizingVertical = 'HUG'
  header.appendChild(iconButton.createInstance())

  // Attachment thumbnail with two small actions packed in its corner
  const attachment = figma.createFrame()
  attachment.name = 'Attachment'
  attachment.resize(112, 112)
  attachment.cornerRadius = 12
  attachment.clipsContent = false
  attachment.fills = [solid(0.82, 0.86, 0.92)]
  screen.appendChild(attachment)
  const actions = figma.createFrame()
  actions.name = 'Actions'
  actions.layoutMode = 'HORIZONTAL'
  hug(actions)
  actions.itemSpacing = 4
  actions.fills = []
  actions.clipsContent = false
  attachment.appendChild(actions)
  for (const label of ['Icon button / edit', 'Icon button / delete']) {
    const i = iconButton.createInstance()
    i.name = label
    i.resize(20, 20)
    actions.appendChild(i)
  }
  actions.x = 112 - 6 - actions.width
  actions.y = 6
  actions.constraints = { horizontal: 'MAX', vertical: 'MIN' }

  // Chips: the remove button lives inside the Chip component
  const chips = figma.createFrame()
  chips.name = 'Chips'
  chips.layoutMode = 'HORIZONTAL'
  hug(chips)
  chips.itemSpacing = 8
  chips.fills = []
  chips.clipsContent = false
  screen.appendChild(chips)
  chips.appendChild(chip.createInstance())
  chips.appendChild(chip.createInstance())

  // Toolbar: three icons, then a Send button pushed to the right
  const toolbar = figma.createFrame()
  toolbar.name = 'Toolbar'
  toolbar.layoutMode = 'HORIZONTAL'
  toolbar.itemSpacing = 8
  toolbar.counterAxisAlignItems = 'CENTER'
  toolbar.fills = []
  toolbar.clipsContent = false
  screen.appendChild(toolbar)
  toolbar.layoutSizingHorizontal = 'FILL'
  toolbar.layoutSizingVertical = 'HUG'
  for (let n = 0; n < 3; n++) toolbar.appendChild(iconButton.createInstance())
  const spacer = figma.createFrame()
  spacer.name = 'Spacer'
  spacer.fills = []
  spacer.resize(8, 1)
  toolbar.appendChild(spacer)
  spacer.layoutSizingHorizontal = 'FILL'
  toolbar.appendChild(button.createInstance())

  figma.currentPage.appendChild(screen)
  figma.currentPage.appendChild(parts)
  screen.x = Math.round(origin.x - 195)
  screen.y = Math.round(origin.y - 280)
  parts.x = screen.x + 390 + 80
  parts.y = screen.y
  figma.currentPage.selection = [screen]
  figma.viewport.scrollAndZoomIntoView([screen, parts])
  return 'Demo added. The screen is selected: press "Show targets".'
}

// ---------------------------------------------------------------------------
// Panel wiring
// ---------------------------------------------------------------------------

let overlayOn = false
let lastDrawn = ''

async function refresh(message?: string): Promise<void> {
  const s = await scan()
  if (overlayOn) {
    // Redraw only when something really changed. Drawing itself fires change events,
    // and this check is what stops those from looping.
    const print = s.outs.map((o) => `${o.id}:${o.effective.x},${o.effective.y},${o.effective.w},${o.effective.h},${o.status}`).join('|')
    if (print !== lastDrawn || !overlayRef || overlayRef.removed) {
      drawOverlay(s)
      lastDrawn = print
    }
  }
  const count = (st: Status) => s.rows.filter((r) => r.status === st).length
  const sel = currentSelection()
  figma.ui.postMessage({
    type: 'state',
    settings,
    message: message || '',
    overlayOn,
    scope: s.roots.length ? s.roots[0].name + (s.roots.length > 1 ? ` + ${s.roots.length - 1} more` : '') : '',
    token: {
      source: token.source,
      name: token.variable ? token.variable.name : '',
      collection: token.collection ? token.collection.name : '',
      modes: token.collection ? token.collection.modes.map((m) => ({ id: m.modeId, name: m.name })) : [],
    },
    summary: {
      total: s.rows.length,
      ok: count('ok'),
      reduced: count('reduced'),
      small: count('small'),
      containers: s.rows.filter((r) => r.wrapped).length,
    },
    selected: {
      count: sel.length,
      customSize: sel.length ? customSizeOf(sel[0]) : 0,
      hasComponent: sel.some((n) => n.type === 'INSTANCE' || n.type === 'COMPONENT'),
    },
    rows: s.rows,
  })
}

function cleanSettings(input: Partial<Settings>): Settings {
  const next = { ...settings, ...input }
  // An emptied number field arrives as 0 or NaN: keep the last good value instead of switching checks off.
  if (!(next.manualSize > 0)) next.manualSize = settings.manualSize
  if (!(next.floor >= 0)) next.floor = settings.floor
  return next
}

async function handle(msg: { type: string; [k: string]: unknown }): Promise<void> {
  switch (msg.type) {
    case 'init': {
      const saved = (await figma.clientStorage.getAsync(SETTINGS_KEY)) as Partial<Settings> | undefined
      settings = cleanSettings({ ...DEFAULTS, ...(saved || {}) })
      loadComponentMarks()
      removeOverlay() // one left behind by a crash
      await refresh()
      break
    }
    case 'settings': {
      settings = cleanSettings(msg.settings as Partial<Settings>)
      await figma.clientStorage.setAsync(SETTINGS_KEY, settings)
      await findToken(true)
      await refresh('Settings saved.')
      break
    }
    case 'scan': {
      await findToken(true)
      await refresh()
      break
    }
    case 'selection':
    case 'live': {
      await refresh()
      break
    }
    case 'overlay': {
      overlayOn = !overlayOn
      lastDrawn = ''
      if (!overlayOn) removeOverlay()
      await refresh()
      break
    }
    case 'apply': {
      await findToken(true)
      const roots = await scopeRoots()
      if (!roots.length) {
        await refresh('Select a frame first. Containers are only added inside what you select.')
        break
      }
      const r = applyContainers(await collect(roots))
      figma.commitUndo()
      const parts = [`${r.wrapped} container${r.wrapped === 1 ? '' : 's'} added.`]
      if (r.insideInstance) parts.push(`${r.insideInstance} left as they are: inside a component instance.`)
      if (r.notPossible) parts.push(`${r.notPossible} left as they are: rotated, in a grid, or a main component.`)
      if (r.failed) parts.push(`${r.failed} could not be wrapped and were put back.`)
      await refresh(parts.join(' '))
      break
    }
    case 'remove': {
      const roots = await scopeRoots()
      const r = removeContainers(roots)
      figma.commitUndo()
      const parts = [`${r.removed} container${r.removed === 1 ? '' : 's'} removed.`]
      if (r.kept) parts.push(`${r.kept} kept: they hold more than one layer now.`)
      await refresh(parts.join(' '))
      break
    }
    case 'mark': {
      await refresh(await markSelection(msg.value as 'yes' | 'no' | '', msg.component === true))
      break
    }
    case 'size': {
      await refresh(setCustomSize(Number(msg.value)))
      break
    }
    case 'create-tokens': {
      await refresh(await createTokens())
      break
    }
    case 'mode': {
      await refresh(setMode(String(msg.modeId)))
      break
    }
    case 'demo': {
      const m = await insertDemo()
      figma.commitUndo()
      await refresh(m)
      break
    }
    case 'select': {
      const node = await figma.getNodeByIdAsync(String(msg.id))
      if (node && node.type !== 'PAGE' && node.type !== 'DOCUMENT') figma.viewport.scrollAndZoomIntoView([node as SceneNode])
      break
    }
  }
}

// Everything runs one after another, so a double click or a selection change
// can never start a second pass while the first is still editing layers.
let queue: Promise<void> = Promise.resolve()
function enqueue(msg: { type: string; [k: string]: unknown }): void {
  queue = queue.then(async () => {
    try {
      await handle(msg)
    } catch (e) {
      figma.ui.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) })
      try {
        await refresh()
      } catch (e2) {
        /* the error message is already shown */
      }
    }
  })
}

figma.showUI(__html__, { width: 320, height: 520, themeColors: true })

figma.ui.onmessage = (msg: { type: string; [k: string]: unknown }) => enqueue(msg)

let selectionTimer: number | undefined
figma.on('selectionchange', () => {
  if (!currentSelection().length) return // keep showing the last selection
  if (selectionTimer !== undefined) clearTimeout(selectionTimer)
  selectionTimer = setTimeout(() => enqueue({ type: 'selection' }), 200) as unknown as number
})

// While targets are shown, keep them in step with the design: swapping, moving or
// resizing a layer redraws them shortly after.
let liveTimer: number | undefined
function onNodeChange(): void {
  if (!overlayOn) return
  if (liveTimer !== undefined) clearTimeout(liveTimer)
  liveTimer = setTimeout(() => enqueue({ type: 'live' }), 350) as unknown as number
}
let watchedPage: PageNode | null = null
function watchCurrentPage(): void {
  if (watchedPage) watchedPage.off('nodechange', onNodeChange)
  watchedPage = figma.currentPage
  watchedPage.on('nodechange', onNodeChange)
}
watchCurrentPage()

figma.on('currentpagechange', () => {
  overlayOn = false
  lastDrawn = ''
  removeOverlay()
  scopeIds = []
  watchCurrentPage()
  enqueue({ type: 'selection' })
})

figma.on('close', () => {
  removeOverlay()
})
