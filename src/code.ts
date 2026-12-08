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

/** Remembers the platform of each parent during one pass, so shared parents are read once. */
type PlatformMemo = Map<string, Platform>

function inheritedWithMemo(node: BaseNode, memo: PlatformMemo): Platform {
  const p = node.parent
  if (!p || p.type === 'PAGE' || p.type === 'DOCUMENT') return DEFAULT_PLATFORM
  const known = memo.get(p.id)
  if (known) return known
  const v = ownPlatform(p) || inheritedWithMemo(p, memo)
  memo.set(p.id, v)
  return v
}

function minFor(node: SceneNode, memo?: PlatformMemo): number {
  if (!memo) return SIZES[platformFor(node)]
  return SIZES[ownPlatform(node) || inheritedWithMemo(node, memo)]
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

let componentMarksRaw = ''
function loadComponentMarks(): void {
  const raw = figma.root.getPluginData(KEY_COMPONENTS) || '{}'
  if (raw === componentMarksRaw) return
  componentMarksRaw = raw
  cache = null // which layers are tappable may have changed
  try {
    componentMarks = JSON.parse(raw)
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

/** Lets Figma handle input for a moment. A long scan would otherwise freeze the canvas. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function collect(roots: readonly SceneNode[], visited?: Set<string>): Promise<Found[]> {
  const found: Found[] = []
  const anyComponentMarks = Object.keys(componentMarks).length > 0
  let steps = 0

  async function walk(node: SceneNode, insideInstance: boolean): Promise<void> {
    if (++steps % 400 === 0) await breathe()
    // The scan pauses now and then, and a layer can be deleted in the meantime.
    if (node.removed) return
    if (!node.visible) return
    if (node.getPluginData(KEY_OVERLAY)) return
    if (visited) visited.add(node.id)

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
      for (const child of node.children.slice()) await walk(child, inside)
    }
  }

  for (const root of roots) {
    try {
      await walk(root, hasInstanceAncestor(root))
    } catch (e) {
      // A layer vanished mid-scan. What was found so far stands; the next look picks up the rest.
    }
  }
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
function contextOf(node: SceneNode): { group: string; screenTop: SceneNode | null } {
  const { top, component } = placeOf(node)
  if (component && standsAlone(component, top)) return { group: component.id, screenTop: null }
  // A loose layer on the page or in a section competes with the loose layers beside it.
  if (top === node) return { group: node.parent ? node.parent.id : node.id, screenTop: null }
  const isScreenTop = top.type !== 'COMPONENT_SET' && !!top.absoluteBoundingBox && isScreenSized(top)
  return { group: top.id, screenTop: isScreenTop ? top : null }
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

/**
 * How much to look at again:
 * full      find the tappable layers from scratch (something was added, removed, renamed, hidden...)
 * reparent  same layers, but one was moved to another place in the tree
 * fast      same layers, only positions and sizes changed (the common case: moving things around)
 */
type ScanMode = 'full' | 'reparent' | 'fast'

interface Entry {
  f: Found
  group: string
  screenTop: SceneNode | null
  inScope: boolean
}

/** What the last full scan found. Moving a layer does not change which layers are tappable, so this is reused. */
interface Cache {
  rootKey: string
  entries: Entry[]
  /** Every layer the scan walked, to tell a move inside the frame from a layer arriving from outside. */
  visited: Set<string>
}
let cache: Cache | null = null

/** Tells whether a tappable layer belongs to what is shown: inside the pinned frame, or a tappable layer around it. */
function scopeTest(roots: readonly SceneNode[]): (node: SceneNode) => boolean {
  const rootIds = new Set(roots.map((r) => r.id))
  const ancestorIds = new Set<string>()
  for (const r of roots) {
    let p = r.parent
    while (p) {
      ancestorIds.add(p.id)
      p = p.parent
    }
  }
  return (node) => isWithin(node, rootIds) || ancestorIds.has(node.id)
}

async function buildCache(roots: readonly SceneNode[], rootKey: string): Promise<Cache> {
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
  const visited = new Set<string>()
  const seen = new Set<string>()
  const all = (await collect(contexts, visited)).filter((f) => (seen.has(f.node.id) ? false : (seen.add(f.node.id), true)))
  const inScope = scopeTest(roots)
  const entries = all.map((f) => {
    const ctx = contextOf(f.node)
    return { f, group: ctx.group, screenTop: ctx.screenTop, inScope: inScope(f.node) }
  })
  return { rootKey, entries, visited }
}

async function scan(mode: ScanMode): Promise<Scan> {
  const roots = await scopeRoots()
  const rootKey = roots.map((r) => r.id).join(',')

  let c = cache
  const reusable =
    !!c && mode !== 'full' && c.rootKey === rootKey && c.entries.every((e) => !e.f.node.removed && !(e.f.wrapper && e.f.wrapper.removed))
  if (!c || !reusable) {
    c = cache = await buildCache(roots, rootKey)
  } else if (mode === 'reparent') {
    const inScope = scopeTest(roots)
    for (const e of c.entries) {
      const ctx = contextOf(e.f.node)
      e.group = ctx.group
      e.screenTop = ctx.screenTop
      e.inScope = inScope(e.f.node)
      e.f.wrapper = isWrapper(e.f.node.parent) ? e.f.node.parent : null
      e.f.insideInstance = hasInstanceAncestor(e.f.node)
    }
  }

  // Measure: one position read per tappable layer, one per screen, one platform read per parent.
  const memo: PlatformMemo = new Map()
  const screens = new Map<string, Rect>()
  const inputs: TargetIn[] = c.entries.map((e) => {
    let clip: Rect | undefined
    if (e.screenTop) {
      clip = screens.get(e.screenTop.id)
      if (!clip && e.screenTop.absoluteBoundingBox) {
        clip = rectOf(e.screenTop)
        screens.set(e.screenTop.id, clip)
      }
    }
    return {
      id: e.f.node.id,
      visual: rectOf(e.f.node),
      min: minFor(e.f.node, memo),
      fixed: e.f.wrapper && e.f.wrapper.absoluteBoundingBox ? rectOf(e.f.wrapper) : undefined,
      clip,
      group: e.group,
    }
  })
  const allOuts = resolveTargets(inputs, FLOOR)

  const found: Found[] = []
  const outs: TargetOut[] = []
  c.entries.forEach((e, i) => {
    if (!e.inScope) return
    found.push(e.f)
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

interface Drawn {
  rect: RectangleNode
  /** Position and size last written, so an unchanged target costs nothing. */
  sig: string
  status: Status | ''
  label: string
}

const STATUS_WORD: { [k in Status]: string } = { ok: 'full', reduced: 'reduced', small: 'too small', off: 'off' }
const differs = (a: number, b: number) => Math.abs(a - b) > 0.01

let overlayRef: FrameNode | null = null
let overlayOrigin = { x: 0, y: 0 }
let drawn = new Map<string, Drawn>()

// Layers the plugin drew itself. Figma reports changes to them like any other, and those
// reports must not be mistaken for the designer editing the design.
const ownIds = new Set<string>()
const retiredIds = new Set<string>()
let lastOwnWrite = 0

function retire(id: string): void {
  ownIds.delete(id)
  if (retiredIds.size > 20000) retiredIds.clear()
  retiredIds.add(id)
}

function removeOverlay(): void {
  // The reference covers an overlay left on a page the designer has since navigated away from.
  if (overlayRef && !overlayRef.removed) {
    overlayRef.remove()
    lastOwnWrite = Date.now()
  }
  Array.from(ownIds).forEach(retire)
  overlayRef = null
  drawn = new Map()
  figma.currentPage.findChildren((n) => n.getPluginData(KEY_OVERLAY) === SESSION).forEach((n) => n.remove())
}

/** Removes overlays this person left behind in an earlier run (for example after a crash). */
function removeLeftoverOverlays(): void {
  if (!earlierSessions.length) return
  figma.currentPage.findChildren((n) => earlierSessions.indexOf(n.getPluginData(KEY_OVERLAY)) >= 0).forEach((n) => n.remove())
}

/**
 * Brings the drawn targets in line with a scan. Targets that did not change are left
 * alone, moved ones are moved, and only new ones are created.
 * `careful` also checks what is really on the canvas: used after undo, redo or a structural change.
 */
function syncOverlay(s: Scan, careful: boolean): void {
  const shown: { o: TargetOut; name: string }[] = []
  s.outs.forEach((o, i) => {
    if (o.status !== 'off' && o.effective.w > 0 && o.effective.h > 0) shown.push({ o, name: s.found[i].node.name })
  })
  if (!shown.length) {
    removeOverlay()
    return
  }
  let wrote = false

  if (!overlayRef || overlayRef.removed) {
    removeOverlay()
    const minX = Math.min(...shown.map((x) => x.o.effective.x))
    const minY = Math.min(...shown.map((x) => x.o.effective.y))
    const maxX = Math.max(...shown.map((x) => x.o.effective.x + x.o.effective.w))
    const maxY = Math.max(...shown.map((x) => x.o.effective.y + x.o.effective.h))
    const frame = figma.createFrame()
    frame.name = 'Touch targets (overlay, removed when the plugin closes)'
    frame.setPluginData(KEY_OVERLAY, SESSION)
    frame.fills = []
    frame.clipsContent = false
    figma.currentPage.appendChild(frame)
    frame.x = minX
    frame.y = minY
    frame.resize(Math.max(1, maxX - minX), Math.max(1, maxY - minY))
    frame.expanded = false
    frame.locked = true
    // The frame stays where it is from now on; targets are placed relative to this corner.
    overlayOrigin = { x: minX, y: minY }
    overlayRef = frame
    ownIds.add(frame.id)
    wrote = true
  }
  const frame = overlayRef
  if (careful && (differs(frame.x, overlayOrigin.x) || differs(frame.y, overlayOrigin.y))) {
    // Undo (or a stray drag) moved the whole overlay: put it back where the targets expect it.
    frame.x = overlayOrigin.x
    frame.y = overlayOrigin.y
    wrote = true
  }

  const seen = new Set<string>()
  for (const { o, name } of shown) {
    seen.add(o.id)
    const e = o.effective
    const x = e.x - overlayOrigin.x
    const y = e.y - overlayOrigin.y
    const w = Math.max(0.01, e.w)
    const h = Math.max(0.01, e.h)
    const sig = `${x},${y},${w},${h}`

    let d = drawn.get(o.id)
    if (d && careful) {
      // Undo can delete a target or put it back where it was: compare with the canvas.
      if (d.rect.removed) {
        retire(d.rect.id)
        drawn.delete(o.id)
        d = undefined
      } else if (differs(d.rect.x, x) || differs(d.rect.y, y) || differs(d.rect.width, w) || differs(d.rect.height, h)) {
        d.sig = ''
      }
    }
    if (!d) {
      const rect = figma.createRectangle()
      frame.appendChild(rect)
      rect.cornerRadius = 4
      rect.strokeWeight = 1
      rect.strokeAlign = 'INSIDE'
      rect.dashPattern = [3, 3]
      ownIds.add(rect.id)
      d = { rect, sig: '', status: '', label: '' }
      drawn.set(o.id, d)
    }
    if (d.sig !== sig) {
      d.rect.x = x
      d.rect.y = y
      d.rect.resize(w, h)
      d.sig = sig
      wrote = true
    }
    if (d.status !== o.status) {
      d.rect.fills = [{ type: 'SOLID', color: COLORS[o.status], opacity: 0.14 }]
      d.rect.strokes = [{ type: 'SOLID', color: COLORS[o.status] }]
      d.status = o.status
      wrote = true
    }
    const label = `${name} · ${fmt(e.w)}×${fmt(e.h)} · ${STATUS_WORD[o.status]}`
    if (d.label !== label) {
      d.rect.name = label
      d.label = label
      wrote = true
    }
  }

  drawn.forEach((d, id) => {
    if (seen.has(id)) return
    if (!d.rect.removed) d.rect.remove()
    retire(d.rect.id)
    drawn.delete(id)
    wrote = true
  })

  if (careful) {
    // Undo can bring back a single target we had removed: anything in the overlay we are not tracking goes.
    const tracked = new Set<string>()
    drawn.forEach((d) => tracked.add(d.rect.id))
    for (const child of frame.children.slice()) {
      if (tracked.has(child.id)) continue
      const id = child.id
      child.remove()
      retire(id)
      wrote = true
    }
    // Undo can bring back an older copy of the targets: keep only the current one.
    figma.currentPage.findChildren((n) => n !== frame && n.getPluginData(KEY_OVERLAY) === SESSION).forEach((n) => {
      n.remove()
      wrote = true
    })
    // If part of the design was brought in front of the targets, lift them back on top.
    // Another person's targets may sit above ours: lifting past those would never end.
    const siblings = frame.parent ? frame.parent.children : []
    const above = siblings.slice(siblings.indexOf(frame) + 1)
    if (frame.parent && above.some((n) => !n.getPluginData(KEY_OVERLAY))) {
      frame.parent.appendChild(frame)
      wrote = true
    }
  }
  if (wrote) lastOwnWrite = Date.now()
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
    componentMarksRaw = ''
    loadComponentMarks()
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
    /** The size in effect on that layer, for the hint beside the picker. */
    sizeNow: sizeFirst ? minFor(sizeFirst) : SIZES[DEFAULT_PLATFORM],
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

/**
 * `message` undefined keeps whatever the panel is showing; a string replaces it.
 * `mode` and `careful` say how much to look at again; a plain move uses the lightest.
 */
async function refresh(message?: string, mode: ScanMode = 'full', careful = true): Promise<Scan | null> {
  loadComponentMarks() // re-read each time: undo or a teammate may have changed it
  // Scanning is only needed while targets are on screen. The rest of the panel is cheap.
  let s: Scan | null = null
  if (overlayOn) {
    s = await scan(mode)
    if (!s.roots.length) {
      // The frame the targets were shown for is gone (deleted, cut, or on another page).
      overlayOn = false
      pinnedIds = null
      cache = null
      removeOverlay()
      message = 'That frame is gone, so its targets were hidden.'
      s = null
    } else {
      syncOverlay(s, careful || mode !== 'fast')
    }
  }
  // A plain move changes nothing in the panel.
  if (mode === 'fast' && message === undefined) return s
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
      await refresh(m)
      break
    }
    case 'tt:selection': {
      await refresh()
      break
    }
    case 'tt:live': {
      const mode: ScanMode = msg.mode === 'fast' || msg.mode === 'reparent' ? msg.mode : 'full'
      try {
        await refresh(undefined, mode, msg.careful === true)
      } finally {
        liveDone(mode, msg.settle === true)
      }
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
        cache = null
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
      try {
        const s = await refresh('')
        if (s && !s.found.length) figma.ui.postMessage({ type: 'tt:note', message: `Nothing tappable found in ${namesOf(roots)}.` })
      } catch (e) {
        // Never leave the panel saying Show while targets are half on.
        overlayOn = false
        pinnedIds = null
        cache = null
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

// The window: the designer can drag it wider or taller; it never gets shorter than the panel.
const WINDOW_KEY = 'touch-target-window-v1'
const MIN_WIDTH = 240
const MAX_WIDTH = 640
const MAX_HEIGHT = 900
let windowWidth = 280
let windowExtraHeight = 0 // how much taller than the panel the designer made it
let panelHeight = 270

function fitWindow(): void {
  const w = Math.min(Math.max(Math.round(windowWidth), MIN_WIDTH), MAX_WIDTH)
  const h = Math.min(Math.max(Math.ceil(panelHeight + windowExtraHeight), 120), MAX_HEIGHT)
  figma.ui.resize(w, h)
}

figma.showUI(__html__, { width: windowWidth, height: panelHeight, themeColors: true })
figma.clientStorage.getAsync(WINDOW_KEY).then(
  (saved) => {
    const v = saved as { w?: number; extra?: number } | undefined
    if (v && typeof v.w === 'number' && v.w >= MIN_WIDTH && v.w <= MAX_WIDTH) windowWidth = v.w
    if (v && typeof v.extra === 'number' && v.extra >= 0 && v.extra <= MAX_HEIGHT) windowExtraHeight = v.extra
    fitWindow()
  },
  () => undefined,
)

figma.ui.onmessage = (msg: { type: string; [k: string]: unknown }) => {
  // The panel reports its own height so a message is never cut off.
  if (msg.type === 'tt:resize') {
    const h = Number(msg.height)
    if (h > 0) panelHeight = h
    fitWindow()
    return
  }
  // The designer is dragging the corner.
  if (msg.type === 'tt:drag') {
    const w = Number(msg.width)
    const h = Number(msg.height)
    if (w > 0) windowWidth = Math.min(Math.max(w, MIN_WIDTH), MAX_WIDTH)
    if (h > 0) windowExtraHeight = Math.min(Math.max(0, h - panelHeight), Math.max(0, MAX_HEIGHT - panelHeight))
    fitWindow()
    if (msg.done === true) figma.clientStorage.setAsync(WINDOW_KEY, { w: windowWidth, extra: windowExtraHeight }).then(() => undefined, () => undefined)
    return
  }
  enqueue(msg)
}

let selectionTimer: number | undefined
figma.on('selectionchange', () => {
  if (selectionTimer !== undefined) clearTimeout(selectionTimer)
  // Targets are pinned and do not follow the selection: only the pickers need updating.
  selectionTimer = setTimeout(() => enqueue({ type: 'tt:selected' }), 200) as unknown as number
})

// While targets are shown, keep them in step with the design.
// Changes that can alter WHICH layers are tappable need a full look; everything else
// (moving, resizing, restyling) only needs positions read again.
const STRUCTURAL: { [property: string]: true } = {
  name: true,
  visible: true,
  pluginData: true,
  reactions: true,
  type: true,
  componentProperties: true,
  componentPropertyDefinitions: true,
  componentPropertyReferences: true,
}
/** How often targets catch up while changes keep coming (during a drag, for example). */
const LIVE_DELAY = 60
/** Reports about our own drawing arrive just after we draw. Long after, they mean undo or redo. */
const OWN_ECHO_WINDOW = 800
/** After light passes, look at everything once the designer pauses, and never later than the max wait. */
const SETTLE_DELAY = 1500
const SETTLE_MAX_WAIT = 4000

const freshPending = () => ({ any: false, full: false, reparent: false, careful: false, created: false, echo: false, settle: false })
let pending = freshPending()
let liveTimer: number | undefined
let liveRunning = false
let settleTimer: number | undefined
let settleDeadline = 0
let settleFull = false

/** Schedules a pass. Never postponed by more reports, so targets keep catching up during a long drag. */
function scheduleLive(delay: number = LIVE_DELAY): void {
  if (liveTimer === undefined) liveTimer = setTimeout(fireLive, delay) as unknown as number
}

function fireLive(): void {
  liveTimer = undefined
  // One pass at a time: whatever arrives meanwhile is gathered and handled by the next one.
  if (liveRunning) return
  const p = pending
  pending = freshPending()
  if (!overlayOn) {
    // Undo can bring back targets that were already hidden: clear them away again.
    if (p.careful || p.created) removeOverlay()
    return
  }
  if (!p.any) {
    // Only our own drawing was reported. Check once, a little later, that the canvas matches.
    if (p.echo) armSettle(false)
    return
  }
  liveRunning = true
  enqueue({ type: 'tt:live', mode: p.full ? 'full' : p.reparent ? 'reparent' : 'fast', careful: p.careful || p.full, settle: p.settle })
}

function liveDone(mode: ScanMode, wasSettle: boolean): void {
  liveRunning = false
  if (mode === 'full') {
    // Everything was just looked at: no need for the look after a pause.
    if (settleTimer !== undefined) clearTimeout(settleTimer)
    settleTimer = undefined
    settleFull = false
  } else if (!wasSettle && overlayOn) {
    // A light pass trusts what Figma reported. Look at everything once the designer pauses.
    armSettle(true)
  }
  if (pending.any || pending.echo || pending.created) scheduleLive()
}

function armSettle(full: boolean): void {
  if (full) settleFull = true
  const now = Date.now()
  if (settleTimer === undefined) settleDeadline = now + SETTLE_MAX_WAIT
  else clearTimeout(settleTimer)
  // Other people's edits keep arriving on a shared page: the max wait stops them postponing this for ever.
  const wait = Math.max(0, Math.min(SETTLE_DELAY, settleDeadline - now))
  settleTimer = setTimeout(() => {
    settleTimer = undefined
    if (!overlayOn) return
    pending.any = true
    pending.careful = true
    pending.settle = true
    if (settleFull) pending.full = true
    settleFull = false
    scheduleLive(0)
  }, wait) as unknown as number
}

/** True for a layer that is part of some overlay (ours or a teammate's). */
function isOverlayLayer(node: SceneNode): boolean {
  if (node.getPluginData(KEY_OVERLAY)) return true
  const p = node.parent
  return !!p && p.type !== 'PAGE' && p.type !== 'DOCUMENT' && !!p.getPluginData(KEY_OVERLAY)
}

function onNodeChange(event: NodeChangeEvent): void {
  const longAfterDrawing = Date.now() - lastOwnWrite > OWN_ECHO_WINDOW
  for (const c of event.nodeChanges) {
    if (c.type === 'CREATE') pending.created = true
    if (retiredIds.has(c.id)) {
      // A target we removed. Its removal being reported is expected; anything else means undo brought it back.
      if (c.type !== 'DELETE') {
        pending.any = true
        pending.careful = true
      }
      continue
    }
    if (ownIds.has(c.id)) {
      // A target we drew. We never delete one without retiring it first, so a deletion here is undo.
      // Other reports are our own drawing echoed back, unless they come long after we last drew.
      if (c.type === 'DELETE' || longAfterDrawing) {
        pending.any = true
        pending.careful = true
      } else {
        pending.echo = true
      }
      continue
    }
    const node = c.node
    // A teammate's plugin drawing its own targets is not a change to the design.
    if (c.origin === 'REMOTE' && !node.removed) {
      try {
        if (isOverlayLayer(node as SceneNode)) continue
      } catch (e) {
        // fall through and treat it as a design change
      }
    }
    pending.any = true
    if (c.type !== 'PROPERTY_CHANGE') {
      pending.full = true
      continue
    }
    for (const p of c.properties) {
      if (p === 'parent') {
        // Reordered or moved inside what was scanned: same layers. Arrived from elsewhere,
        // or a state layer changing owner: look again.
        let stateLayer = false
        try {
          stateLayer = !node.removed && isStateLayerName((node as SceneNode).name)
        } catch (e) {
          stateLayer = true
        }
        if (cache && cache.visited.has(c.id) && !stateLayer) pending.reparent = true
        else pending.full = true
      } else if (STRUCTURAL[p]) {
        pending.full = true
      } else if (p === 'width' || p === 'height') {
        // Size decides what counts as a screen. Near that size, look again; otherwise it is just a resize.
        let nearScreenSize = true
        try {
          const n = node as SceneNode
          nearScreenSize = !node.removed && n.width >= 280 && n.height >= 440
        } catch (e) {
          nearScreenSize = true
        }
        if (nearScreenSize) pending.full = true
        else pending.reparent = true // a resized parent can change the screen a target is kept in
      }
    }
  }
  if (pending.any || pending.echo || pending.created) scheduleLive()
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
  cache = null
  removeOverlay()
  removeLeftoverOverlays()
  watchCurrentPage()
  enqueue({ type: 'tt:selection' })
})

figma.on('close', () => {
  removeOverlay()
})
