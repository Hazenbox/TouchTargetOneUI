import { Platform, Rect, Status, TargetIn, TargetOut, firstPlatform, fmt, hasDirectStateLayer, hasStateLayer, isStateLayerName, resolveTargets } from './core'

// ---------------------------------------------------------------------------
// Keys and sizes
// ---------------------------------------------------------------------------

const KEY_OVERLAY = 'tt-overlay' // on the overlay frame
const KEY_WRAPPER = 'tt-wrapper' // on an applied container
const KEY_MARK = 'tt-mark' // 'yes' | 'no' on a layer the designer marked by hand
const KEY_COMPONENTS = 'tt-components' // on the document: component key -> 'yes' | 'no'
const KEY_PLATFORM = 'tt-platform' // 'ios' | 'android' on a layer; layers inside it follow

/**
 * The two target sizes, as each platform documents them:
 * iOS: 44 x 44 pt hit region (Apple Human Interface Guidelines).
 * Android: 48 x 48 dp (Material Design and Google's Android accessibility guidance).
 */
const SIZES: { [k in Platform]: number } = { ios: 44, android: 48 }
/** What a layer gets when neither it nor anything around it has a platform picked. */
const DEFAULT_PLATFORM: Platform = 'ios'
/** Below this a target counts as too small (the 24px minimum in the touch target guideline). */
const FLOOR = 24

// Each run of the plugin tags its own overlay, so two people showing targets on the same
// page never remove each other's. (No user id is read: that would need an extra permission.)
const SESSION = `s${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`
/** Tags of this person's earlier runs on this computer, so an overlay left by a crash can be cleared. */
const SESSIONS_KEY = 'touch-target-sessions-v1'
let earlierSessions: string[] = []

// ---------------------------------------------------------------------------
// Platform: picked on a layer, followed by everything inside it
// ---------------------------------------------------------------------------

function ownPlatform(node: BaseNode): Platform | '' {
  if (node.type === 'DOCUMENT' || node.type === 'PAGE') return ''
  const v = node.getPluginData(KEY_PLATFORM)
  return v === 'ios' || v === 'android' ? v : ''
}

/** The platform a layer takes from the layers around it: the nearest parent with one picked, else the default. */
function inheritedPlatform(node: BaseNode): Platform {
  const picked: string[] = []
  for (let p = node.parent; p; p = p.parent) picked.push(ownPlatform(p))
  return firstPlatform(picked, DEFAULT_PLATFORM)
}

function platformFor(node: BaseNode): Platform {
  return ownPlatform(node) || inheritedPlatform(node)
}

function minFor(node: SceneNode): number {
  return SIZES[platformFor(node)]
}

// ---------------------------------------------------------------------------
// Finding tappable layers
// ---------------------------------------------------------------------------

type Reason = 'state' | 'prototype' | 'marked' | 'component'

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

const isScreenSized = (node: SceneNode) => node.width >= 320 && node.height >= 480

/** A phone-sized layer sitting directly on the page: a screen, not a control. */
function isScreen(node: SceneNode): boolean {
  const p = node.parent
  return !!p && (p.type === 'PAGE' || p.type === 'SECTION') && isScreenSized(node)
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

/** The library key of the component a layer comes from (the set's key for a variant), with its name. */
async function componentOf(node: SceneNode): Promise<{ key: string; name: string } | null> {
  try {
    let main: ComponentNode | null = null
    if (node.type === 'INSTANCE') main = await node.getMainComponentAsync()
    else if (node.type === 'COMPONENT') main = node
    if (!main) return null
    const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null
    return set ? { key: set.key, name: set.name } : { key: main.key, name: main.name }
  } catch (e) {
    return null // a missing or unreachable library component
  }
}

/**
 * The component a layer is part of the build of, if any. Layers the designer placed
 * themselves (on a screen, or dropped into a slot) have none.
 */
function ownerComponent(node: SceneNode): SceneNode | null {
  let p: BaseNode | null = node.parent
  while (p) {
    if ((p.type as string) === 'SLOT') return null
    if (p.type === 'INSTANCE' || p.type === 'COMPONENT') return p
    p = p.parent
  }
  return null
}

/** What the plugin decides about a layer on its own, before any choice made for that one layer. */
async function autoReason(node: SceneNode, anyComponentMarks: boolean): Promise<Reason | null> {
  if (node.type === 'COMPONENT_SET' || node.type === 'SECTION' || isScreen(node)) return null
  const isComponent = node.type === 'INSTANCE' || node.type === 'COMPONENT'
  // The state layer itself is never the tappable thing. (A variant may mention it in its name.)
  if (node.type !== 'COMPONENT' && isStateLayerName(node.name)) return null
  if (isComponent && anyComponentMarks) {
    const c = await componentOf(node)
    const forComponent = c ? componentMarks[c.key] : undefined
    if (forComponent === 'yes') return 'component'
    if (forComponent === 'no') return null
  }
  // A screen-sized component is a screen template, not a control: its state layers belong to the rows inside.
  if (isComponent && !isScreenSized(node) && hasStateLayer(node)) return 'state'
  // A detached button or a hand-built row: a plain frame holding a state layer directly.
  // Inside a control the component speaks for it; inside a screen template it stands on its own.
  if (node.type === 'FRAME' && hasDirectStateLayer(node)) {
    const owner = ownerComponent(node)
    if (!owner || isScreenSized(owner)) return 'state'
  }
  // "Tap anywhere" on a whole screen is navigation, not a control.
  if (hasTapReaction(node) && !isScreenSized(node)) return 'prototype'
  return null
}

function isWrapper(node: BaseNode | null): node is FrameNode {
  return !!node && node.type === 'FRAME' && node.getPluginData(KEY_WRAPPER) !== ''
}

async function collect(roots: readonly SceneNode[]): Promise<Found[]> {
  const found: Found[] = []
  const anyComponentMarks = Object.keys(componentMarks).length > 0

  async function walk(node: SceneNode, insideInstance: boolean): Promise<void> {
    if (!node.visible) return
    if (node.getPluginData(KEY_OVERLAY)) return

    if (!isWrapper(node)) {
      const mark = node.getPluginData(KEY_MARK)
      const reason: Reason | null = mark === 'yes' ? 'marked' : mark === 'no' ? null : await autoReason(node, anyComponentMarks)
      const box = node.absoluteBoundingBox
      if (reason && box && box.width > 0 && box.height > 0) {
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

// While targets are shown they stay pinned to the frame they were shown for, whatever the
// designer clicks afterwards.
let pinnedIds: string[] | null = null

function currentSelection(): SceneNode[] {
  return figma.currentPage.selection.filter((n) => !n.getPluginData(KEY_OVERLAY))
}

function isOnCurrentPage(node: BaseNode): boolean {
  let p: BaseNode | null = node
  while (p && p.type !== 'PAGE') p = p.parent
  return p === figma.currentPage
}

async function nodesByIds(ids: string[]): Promise<SceneNode[]> {
  const nodes: SceneNode[] = []
  for (const id of ids) {
    const n = await figma.getNodeByIdAsync(id)
    if (n && !n.removed && n.type !== 'PAGE' && n.type !== 'DOCUMENT' && isOnCurrentPage(n)) nodes.push(n as SceneNode)
  }
  return nodes
}

/** The frames the targets are shown for. */
async function scopeRoots(): Promise<SceneNode[]> {
  return pinnedIds ? nodesByIds(pinnedIds) : []
}

/** What Add / Remove containers act on: the current selection, else the frame targets are shown for. */
async function actionRoots(): Promise<SceneNode[]> {
  const sel = currentSelection()
  if (sel.length) return sel
  return pinnedIds ? nodesByIds(pinnedIds) : []
}

const namesOf = (roots: readonly SceneNode[]) => (roots.length ? `"${roots[0].name}"${roots.length > 1 ? ` and ${roots.length - 1} more` : ''}` : '')

function rectOf(node: SceneNode): Rect {
  const b = node.absoluteBoundingBox as { x: number; y: number; width: number; height: number }
  return { x: b.x, y: b.y, w: b.width, h: b.height }
}

/** Climbs from a layer to the page: its top-level layer and the nearest main component it is in. */
function placeOf(node: SceneNode): { top: SceneNode; component: SceneNode | null } {
  let top: SceneNode = node
  let component: SceneNode | null = node.type === 'COMPONENT' ? node : null
  let p: BaseNode | null = node.parent
  while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT') {
    if (p.type !== 'SECTION') {
      top = p as SceneNode
      if (!component && p.type === 'COMPONENT') component = top
    }
    p = p.parent
  }
  return { top, component }
}

/** True when a main component should be judged on its own (a library component), not as part of a screen. */
function standsAlone(component: SceneNode, top: SceneNode): boolean {
  const isVariant = !!component.parent && component.parent.type === 'COMPONENT_SET'
  return isVariant || component === top || !isScreenSized(top)
}

/**
 * Where a layer lives: the group it competes for space in, and the screen that keeps its
 * target in, when its top-level frame is at least phone sized.
 */
function contextOf(node: SceneNode): { group: string; screen?: Rect } {
  const { top, component } = placeOf(node)
  if (component && standsAlone(component, top)) return { group: component.id }
  // A loose layer on the page or in a section competes with the loose layers beside it.
  if (top === node) return { group: node.parent ? node.parent.id : node.id }
  let screen: Rect | undefined
  if (top.type !== 'COMPONENT_SET' && top.absoluteBoundingBox && isScreenSized(top)) screen = rectOf(top)
  return { group: top.id, screen }
}

// ---------------------------------------------------------------------------
// Scan: resolve every target and describe it for the panel
// ---------------------------------------------------------------------------

interface Scan {
  roots: SceneNode[]
  found: Found[]
  outs: TargetOut[]
}

/** The area to look at for neighbours of a selected layer: its library component, else its top-level frame. */
function contextRootOf(node: SceneNode): SceneNode {
  const { top, component } = placeOf(node)
  return component && standsAlone(component, top) ? component : top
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
      clip: ctx.screen,
      group: ctx.group,
    }
  })
  const allOuts = resolveTargets(inputs, FLOOR)

  // Report what was selected, plus any tappable layer the selection sits inside
  // (selecting a button's label should still show the button).
  const rootIds = new Set(roots.map((r) => r.id))
  const ancestorIds = new Set<string>()
  for (const r of roots) {
    let p = r.parent
    while (p) {
      ancestorIds.add(p.id)
      p = p.parent
    }
  }
  const found: Found[] = []
  const outs: TargetOut[] = []
  all.forEach((f, i) => {
    if (!isWithin(f.node, rootIds) && !ancestorIds.has(f.node.id)) return
    found.push(f)
    outs.push(allOuts[i])
  })
  return { roots, found, outs }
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
  figma.currentPage.findChildren((n) => n.getPluginData(KEY_OVERLAY) === SESSION).forEach((n) => n.remove())
}

/** Removes overlays this person left behind in an earlier run (for example after a crash). */
function removeLeftoverOverlays(): void {
  if (!earlierSessions.length) return
  figma.currentPage.findChildren((n) => earlierSessions.indexOf(n.getPluginData(KEY_OVERLAY)) >= 0).forEach((n) => n.remove())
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
  frame.setPluginData(KEY_OVERLAY, SESSION)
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

function applyContainers(found: Found[], roots: readonly SceneNode[]): ApplyResult {
  const res: ApplyResult = { wrapped: 0, alreadyBigEnough: 0, insideInstance: 0, notPossible: 0, failed: 0 }
  // Wrapping inside a main component changes every copy of it. Only do that when the
  // designer selected the component (or something in it) on purpose.
  const inMain = (n: BaseNode | null): boolean => {
    for (let p = n; p; p = p.parent) if (p.type === 'COMPONENT') return true
    return false
  }
  const mainSelected = roots.some((r) => inMain(r))
  for (const f of found) {
    const node = f.node
    if (f.wrapper) continue
    if (!mainSelected && inMain(node.parent)) {
      res.notPossible++
      continue
    }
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

      wrapper.minWidth = min
      wrapper.minHeight = min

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

/** Makes containers already in place follow the platform their layer uses now. */
function syncContainers(roots: readonly SceneNode[]): number {
  let changed = 0
  const visit = (n: SceneNode) => {
    if (isWrapper(n) && n.children.length === 1 && !hasInstanceAncestor(n)) {
      const min = minFor(n.children[0])
      if (n.minWidth !== min || n.minHeight !== min) {
        try {
          n.minWidth = min
          n.minHeight = min
          changed++
        } catch (e) {
          // leave this one as it is
        }
      }
    }
    if ('children' in n) n.children.forEach(visit)
  }
  roots.forEach((r) => {
    if (isWrapper(r.parent)) visit(r.parent)
    else visit(r)
  })
  return changed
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
// Marking
// ---------------------------------------------------------------------------

async function markSelection(value: 'yes' | 'no' | '', wholeComponent: boolean): Promise<string> {
  const sel = currentSelection()
  if (!sel.length) return 'Select a layer first.'
  const what = value === 'yes' ? 'tappable' : value === 'no' ? 'not tappable' : 'back to automatic'

  if (wholeComponent) {
    // Remember the choice for the component itself, so every copy in this file follows it.
    loadComponentMarks() // start from what is stored: a teammate may have added to it
    const names: string[] = []
    for (const n of sel) {
      const c = await componentOf(n)
      if (!c) continue
      if (value) componentMarks[c.key] = value
      else delete componentMarks[c.key]
      if (names.indexOf(c.name) < 0) names.push(c.name)
    }
    if (!names.length) return 'The selected layer is not a component.'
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
  if (!done) return 'Figma did not allow a change on this layer.'
  return `${done} layer${done === 1 ? ' is' : 's are'} now ${what}.`
}

// ---------------------------------------------------------------------------
// Panel wiring
// ---------------------------------------------------------------------------

let overlayOn = false
let lastDrawn = ''

type Verdict = 'tappable' | 'not tappable'

/** What the panel needs to know about the selected layer. */
async function selectedState() {
  loadComponentMarks()
  const sel = currentSelection()
  const first = sel[0]
  // The Size picker works on the selection, or on the pinned frame when nothing is selected.
  const sizeTargets = await sizeRoots()
  const sizeFirst = sizeTargets[0]
  const state = {
    count: sel.length,
    mark: first ? first.getPluginData(KEY_MARK) : '',
    /** What the plugin decides on its own, before any choice made for this one layer. */
    auto: 'not tappable' as Verdict,
    isComponent: false,
    componentMark: '',
    /** What the plugin decides for the component with no choice made at all. */
    componentAuto: 'not tappable' as Verdict,
    sizeCount: sizeTargets.length,
    /** The platform picked on this layer itself ('' when it follows its parents). */
    platform: sizeFirst ? ownPlatform(sizeFirst) : '',
    /** The platform it follows when nothing is picked on it. */
    platformAuto: sizeFirst ? inheritedPlatform(sizeFirst) : DEFAULT_PLATFORM,
    sizes: SIZES,
  }
  if (!first) return state
  state.auto = (await autoReason(first, Object.keys(componentMarks).length > 0)) ? 'tappable' : 'not tappable'
  const c = await componentOf(first)
  if (c) {
    state.isComponent = true
    state.componentMark = componentMarks[c.key] || ''
    state.componentAuto = (await autoReason(first, false)) ? 'tappable' : 'not tappable'
  }
  return state
}

async function sizeRoots(): Promise<SceneNode[]> {
  const sel = currentSelection()
  if (sel.length) return sel
  return pinnedIds ? nodesByIds(pinnedIds) : []
}

async function setPlatform(value: Platform | ''): Promise<string> {
  const targets = await sizeRoots()
  if (!targets.length) return 'Select a frame first.'
  let done = 0
  for (const n of targets) {
    try {
      n.setPluginData(KEY_PLATFORM, value)
      done++
    } catch (e) {
      // Some layers inside instances cannot be written to.
    }
  }
  if (!done) return 'Figma did not allow a change on this layer.'
  const resized = syncContainers(targets)
  const tail = resized ? ` ${resized} container${resized === 1 ? '' : 's'} resized.` : ''
  const where = namesOf(targets)
  if (!value) return `${where} now follows its parent: ${inheritedPlatform(targets[0]) === 'ios' ? 'iOS' : 'Android'}.${tail}`
  return `${where} and the layers inside it now use ${value === 'ios' ? 'iOS' : 'Android'} targets (${SIZES[value]}).${tail}`
}

/** `message` undefined keeps whatever the panel is showing; a string replaces it. */
async function refresh(message?: string): Promise<Scan | null> {
  loadComponentMarks() // re-read each time: undo or a teammate may have changed it
  // Scanning is only needed while targets are on screen. The rest of the panel is cheap.
  let s: Scan | null = null
  if (overlayOn) {
    s = await scan()
    if (!s.roots.length) {
      // The frame the targets were shown for is gone (deleted, cut, or on another page).
      overlayOn = false
      pinnedIds = null
      removeOverlay()
      message = 'That frame is gone, so its targets were hidden.'
      s = null
    } else {
      // Redraw only when something really changed. Drawing itself fires change events,
      // and this check is what stops those from looping.
      const print = s.outs.map((o) => `${o.id}:${o.effective.x},${o.effective.y},${o.effective.w},${o.effective.h},${o.status}`).join('|')
      if (print !== lastDrawn || !overlayRef || overlayRef.removed) {
        drawOverlay(s)
        lastDrawn = print
      } else {
        const ref = overlayRef
        // Undo can bring back an older copy of the targets: keep only the current one.
        figma.currentPage.findChildren((n) => n !== ref && n.getPluginData(KEY_OVERLAY) === SESSION).forEach((n) => n.remove())
        // If part of the design was brought in front of the targets, lift them back on top.
        // Another person's targets may sit above ours: lifting past those would never end.
        const siblings = ref.parent ? ref.parent.children : []
        const above = siblings.slice(siblings.indexOf(ref) + 1)
        if (ref.parent && above.some((n) => !n.getPluginData(KEY_OVERLAY))) ref.parent.appendChild(ref)
      }
    }
  }

  figma.ui.postMessage({
    type: 'tt:state',
    message: message === undefined ? null : message,
    overlayOn,
    selected: await selectedState(),
  })
  return s
}

async function handle(msg: { type: string; [k: string]: unknown }): Promise<void> {
  switch (msg.type) {
    case 'tt:init': {
      try {
        const stored = await figma.clientStorage.getAsync(SESSIONS_KEY)
        earlierSessions = Array.isArray(stored) ? stored.filter((x) => typeof x === 'string' && x !== SESSION) : []
        await figma.clientStorage.setAsync(SESSIONS_KEY, earlierSessions.concat(SESSION).slice(-8))
      } catch (e) {
        earlierSessions = []
      }
      removeLeftoverOverlays()
      await refresh('')
      break
    }
    case 'tt:size': {
      const v = msg.value
      const m = await setPlatform(v === 'ios' || v === 'android' ? v : '')
      lastDrawn = ''
      await refresh(m)
      break
    }
    case 'tt:selection':
    case 'tt:live': {
      await refresh()
      break
    }
    case 'tt:selected': {
      // Targets are pinned: only the "selected layer" part of the panel changes.
      figma.ui.postMessage({ type: 'tt:selected', selected: await selectedState() })
      break
    }
    case 'tt:overlay': {
      if (overlayOn) {
        overlayOn = false
        pinnedIds = null
        removeOverlay()
        await refresh('')
        break
      }
      const roots = currentSelection()
      if (!roots.length) {
        await refresh('Select a frame first.')
        break
      }
      // Pin: from here on the targets stay on this frame until Hide is pressed.
      pinnedIds = roots.map((r) => r.id)
      overlayOn = true
      lastDrawn = ''
      try {
        const s = await refresh('')
        if (s && !s.found.length) figma.ui.postMessage({ type: 'tt:note', message: `Nothing tappable found in ${namesOf(roots)}.` })
      } catch (e) {
        // Never leave the panel saying Show while targets are half on.
        overlayOn = false
        pinnedIds = null
        removeOverlay()
        throw e
      }
      break
    }
    case 'tt:apply': {
      const roots = await actionRoots()
      if (!roots.length) {
        await refresh('Select a frame first.')
        break
      }
      loadComponentMarks()
      const resized = syncContainers(roots)
      const r = applyContainers(await collect(roots), roots)
      figma.commitUndo()
      const parts = [`${r.wrapped} container${r.wrapped === 1 ? '' : 's'} added in ${namesOf(roots)}.`]
      if (resized) parts.push(`${resized} resized.`)
      if (r.insideInstance) parts.push(`${r.insideInstance} skipped: inside a component.`)
      if (r.notPossible) parts.push(`${r.notPossible} skipped: rotated, in a grid, or part of a main component.`)
      if (r.failed) parts.push(`${r.failed} could not be wrapped and were put back.`)
      await refresh(parts.join(' '))
      break
    }
    case 'tt:remove': {
      const roots = await actionRoots()
      if (!roots.length) {
        await refresh('Select a frame first.')
        break
      }
      const r = removeContainers(roots)
      figma.commitUndo()
      const parts = [`${r.removed} container${r.removed === 1 ? '' : 's'} removed from ${namesOf(roots)}.`]
      if (r.kept) parts.push(`${r.kept} kept: they hold more than one layer now.`)
      await refresh(parts.join(' '))
      break
    }
    case 'tt:mark': {
      await refresh(await markSelection(msg.value as 'yes' | 'no' | '', msg.component === true))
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
      figma.ui.postMessage({ type: 'tt:error', message: e instanceof Error ? e.message : String(e) })
      try {
        await refresh() // keeps the error on screen
      } catch (e2) {
        /* the error message is already shown */
      }
    }
  })
}

const PANEL_WIDTH = 280
figma.showUI(__html__, { width: PANEL_WIDTH, height: 270, themeColors: true })

figma.ui.onmessage = (msg: { type: string; [k: string]: unknown }) => {
  // The panel reports its own height so a message is never cut off.
  if (msg.type === 'tt:resize') {
    const h = Number(msg.height)
    if (h > 0) figma.ui.resize(PANEL_WIDTH, Math.min(Math.max(Math.ceil(h), 120), 600))
    return
  }
  enqueue(msg)
}

let selectionTimer: number | undefined
figma.on('selectionchange', () => {
  if (selectionTimer !== undefined) clearTimeout(selectionTimer)
  // Targets are pinned and do not follow the selection: only the two pickers need updating.
  selectionTimer = setTimeout(() => enqueue({ type: 'tt:selected' }), 200) as unknown as number
})

// While targets are shown, keep them in step with the design: swapping, moving or
// resizing a layer redraws them shortly after.
let liveTimer: number | undefined
function onNodeChange(): void {
  if (liveTimer !== undefined) clearTimeout(liveTimer)
  liveTimer = setTimeout(() => {
    if (overlayOn) enqueue({ type: 'tt:live' })
    // Undo can bring back targets that were already hidden: clear them away again.
    else removeOverlay()
  }, 350) as unknown as number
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
  pinnedIds = null
  lastDrawn = ''
  removeOverlay()
  removeLeftoverOverlays()
  watchCurrentPage()
  enqueue({ type: 'tt:selection' })
})

figma.on('close', () => {
  removeOverlay()
})
