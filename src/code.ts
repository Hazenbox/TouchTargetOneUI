import { NoteIn, Platform, Point, Rect, Status, TargetIn, TargetOut, contains, expand, firstPlatform, fmt, placeNotes, hasDirectStateLayer, hasStateLayer, isInteractionCollection, isStateLayerName, overlapArea, resolveTargets } from './core'

// ---------------------------------------------------------------------------
// Keys and sizes
// ---------------------------------------------------------------------------

const KEY_OVERLAY = 'tt-overlay' // private tag on an overlay frame ('shared' now; older versions wrote a session tag)
/** The private tag on the overlay that stays in the file. Not a session tag, so the cleanup of crashed runs never matches it. */
const OVERLAY_TAG = 'shared'
const OVERLAY_NAME = 'Touch targets (overlay, updated while the plugin is open)'

/**
 * What the designer chose is stored as shared plugin data, so it does not depend on this
 * plugin's id: it survives the plugin being published under a new id, and another plugin
 * (the Jio OneUI plugin) can read it. Earlier versions stored it privately under `old`;
 * that is still read, and moved over the next time the value is written.
 */
const SHARED = 'touchtargets'
interface DataKey {
  shared: string
  old: string
}
const KEY_WRAPPER: DataKey = { shared: 'container', old: 'tt-wrapper' } // on an applied container
const KEY_MARK: DataKey = { shared: 'mark', old: 'tt-mark' } // 'yes' | 'no' on a layer the designer marked by hand
const KEY_COMPONENTS: DataKey = { shared: 'components', old: 'tt-components' } // on the document: component key -> 'yes' | 'no'
const KEY_PLATFORM: DataKey = { shared: 'platform', old: 'tt-platform' } // 'ios' | 'android' on a layer; layers inside it follow
/** Shared, on the overlay frame: what is shown on this page (frames and notes), so it survives the plugin closing. */
const KEY_STATE = 'overlay'
/** Shared, on each layer drawn in the overlay: what it is drawn for ('target:<id>', 'note:<key>', 'line:<key>:<n>', 'arrow:<key>:<n>'). */
const KEY_FOR = 'for'

/** True for the overlay that holds the targets on a page (the one that stays in the file). */
function isOverlayFrame(node: BaseNode): node is FrameNode {
  try {
    return node.type === 'FRAME' && node.getSharedPluginData(SHARED, KEY_STATE) !== ''
  } catch (e) {
    return false
  }
}

/** Figma's layer ids ("12:345") in creation order, so every session picks the same overlay when there are two. */
function byId(a: BaseNode, b: BaseNode): number {
  const pa = a.id.split(':').map(Number)
  const pb = b.id.split(':').map(Number)
  return pa[0] - pb[0] || (pa[1] || 0) - (pb[1] || 0)
}

function overlaysOnPage(): FrameNode[] {
  return (figma.currentPage.children.filter((n) => isOverlayFrame(n)) as FrameNode[]).sort(byId)
}

function readData(node: BaseNode, key: DataKey): string {
  const v = node.getSharedPluginData(SHARED, key.shared)
  return v !== '' ? v : node.getPluginData(key.old)
}

/**
 * Copies what an earlier version stored privately on this page (and on the document) into
 * shared data, so it no longer depends on the plugin's id. Done when a page is opened.
 * Layers that are part of a component instance are left as they are: they follow their
 * component, and are still read from the old place.
 */
function moveOldChoices(): void {
  const copy = (node: BaseNode, key: DataKey) => {
    const old = node.getPluginData(key.old)
    if (old !== '' && node.getSharedPluginData(SHARED, key.shared) === '') node.setSharedPluginData(SHARED, key.shared, old)
  }
  try {
    copy(figma.root, KEY_COMPONENTS)
  } catch (e) {
    // Still read from the old place.
  }
  const keys = [KEY_MARK, KEY_PLATFORM, KEY_WRAPPER]
  let nodes: SceneNode[] = []
  try {
    nodes = figma.currentPage.findAllWithCriteria({ pluginData: { keys: keys.map((k) => k.old) } })
  } catch (e) {
    return
  }
  for (const n of nodes) {
    try {
      if (isGone(n) || lockedInInstance(n)) continue
      for (const k of keys) copy(n, k)
    } catch (e) {
      // This layer is still read from the old place.
    }
  }
}

/** Writes a choice ('' clears it). The copy an earlier version left is cleared too, or it would come back as the fallback. */
function writeData(node: BaseNode, key: DataKey, value: string): void {
  node.setSharedPluginData(SHARED, key.shared, value)
  if (node.getPluginData(key.old) !== '') node.setPluginData(key.old, '')
}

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
/**
 * What a tag written by this plugin looks like. Checked before anything is deleted by tag:
 * an empty or damaged tag must never match, because layers with no tag at all read as "".
 */
const isSessionTag = (x: unknown): x is string => typeof x === 'string' && /^s[a-z0-9]{8,}$/.test(x)

// ---------------------------------------------------------------------------
// Small safety helpers
// ---------------------------------------------------------------------------

/** Figma's error for touching a layer that has been deleted. */
function isGoneError(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String(e)
  return /does not exist|has been removed|was removed|no longer exists|removed node/i.test(text)
}

/** True when a layer no longer exists. Reading anything else on such a layer throws. */
function isGone(node: BaseNode | null | undefined): boolean {
  if (!node) return true
  try {
    return node.removed
  } catch (e) {
    return true
  }
}

/**
 * Waits for Figma, but not for ever: one call that never answers (a library component that
 * cannot be reached, say) must not leave the whole plugin waiting behind it.
 */
function bounded<T>(work: Promise<T>, fallback: T, ms = 8000, note?: () => string): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        if (note) {
          notes.push(note())
          slowUntil = Date.now() + 30000
        }
        resolve(fallback)
      }
    }, ms)
    work.then(
      (v) => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          resolve(v)
        }
      },
      () => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          resolve(fallback)
        }
      },
    )
  })
}

/** Things the designer should be told about, gathered while working and shown with the next message. */
/** After one lookup has timed out, further lookups are skipped until this time: otherwise each one would wait in turn. */
let slowUntil = 0
const slowNote = () => (overlayOn ? 'Figma was slow to answer, so some layers may be missing. Press Hide, then Show, to look again.' : 'Figma was slow to answer. Try again in a moment.')
const notes: string[] = []
function takeNotes(): string {
  const unique = notes.filter((n, i) => notes.indexOf(n) === i)
  notes.length = 0
  return unique.join(' ')
}

// ---------------------------------------------------------------------------
// Platform: picked on a layer, followed by everything inside it
// ---------------------------------------------------------------------------

function ownPlatform(node: BaseNode): Platform | '' {
  if (node.type === 'DOCUMENT' || node.type === 'PAGE') return ''
  const v = readData(node, KEY_PLATFORM)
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

type Reason = 'state' | 'mode' | 'prototype' | 'marked' | 'component'

interface Found {
  node: SceneNode
  reason: Reason
  insideInstance: boolean
  wrapper: FrameNode | null
}

/** A Figma slot: the place in a component where the designer drops their own content. */
const isSlot = (node: BaseNode) => (node.type as string) === 'SLOT'

/**
 * True when a layer is part of a component instance, where Figma lets nothing be moved or
 * wrapped. Content the designer dropped into a slot is their own, although the slot itself
 * sits in an instance: that is not locked.
 */
function lockedInInstance(node: BaseNode): boolean {
  for (let p = node.parent; p; p = p.parent) {
    if (isSlot(p)) return false
    if (p.type === 'INSTANCE') return true
  }
  return false
}

/** True when a layer sits in a slot that belongs to an instance (Figma may still refuse a change there, in a nested instance). */
function inSlotOfInstance(node: BaseNode): boolean {
  let slot = false
  for (let p = node.parent; p; p = p.parent) {
    if (isSlot(p)) slot = true
    else if (slot && p.type === 'INSTANCE') return true
  }
  return false
}

/**
 * Variable collections asked about during this look: id -> is it the interaction-state collection?
 * Emptied before each look, so a renamed collection or a library that has just loaded is seen.
 */
let interactionById = new Map<string, boolean>()
/** The last real answer for each collection: used when Figma does not answer this time, so known controls do not vanish. */
const interactionLastKnown = new Map<string, boolean>()
let interactionAt = 0
/** After a collection lookup timed out, further ones are skipped until this time. Separate from the wait on components. */
let collectionsSlowUntil = 0
function forgetCollections(olderThan: number): void {
  if (Date.now() - interactionAt < olderThan) return
  interactionById = new Map()
  interactionAt = Date.now()
}

function isInteractionId(id: string): Promise<boolean> {
  const known = interactionById.get(id)
  if (known !== undefined) return Promise.resolve(known)
  if (!collectionAsks) return askInteractionId(id)
  let p = collectionAsks.get(id)
  if (!p) {
    p = askInteractionId(id)
    collectionAsks.set(id, p)
  }
  return p
}

async function askInteractionId(id: string): Promise<boolean> {
  const before = interactionLastKnown.get(id) === true
  if (Date.now() < collectionsSlowUntil) {
    // Figma stopped answering a moment ago: do not wait again for each collection, and say so.
    notes.push(slowNote())
    return before
  }
  interface Answer {
    c: VariableCollection | null
    failed: boolean
  }
  let answer: Answer | null
  try {
    answer = await bounded<Answer | null>(
      figma.variables.getVariableCollectionByIdAsync(id).then(
        (c) => ({ c, failed: false }),
        () => ({ c: null, failed: true }),
      ),
      null,
    )
  } catch (e) {
    answer = { c: null, failed: true }
  }
  if (!answer) {
    // No answer in time. Unknown is not "no": go by the last real answer, and ask again next time.
    collectionsSlowUntil = Date.now() + 30000
    notes.push(slowNote())
    return before
  }
  if (answer.failed) {
    notes.push(overlayOn ? 'Figma could not read a variable collection, so some layers may be missing. Press Hide, then Show, to look again.' : 'Figma could not read a variable collection. Try again in a moment.')
    // Remembered for this look only, so each layer does not ask again.
    interactionById.set(id, before)
    return before
  }
  const found = !!answer.c && isInteractionCollection(answer.c.name, answer.c.modes.map((m) => m.name))
  interactionById.set(id, found)
  interactionLastKnown.set(id, found)
  return found
}

async function anyInteraction(ids: readonly string[]): Promise<boolean> {
  for (const id of ids) if (await isInteractionId(id)) return true
  return false
}

/**
 * Questions to Figma already on their way during a look, so the same one is not asked twice when layers are
 * looked at side by side: a copy's main component, a variable collection. They exist only while a look runs:
 * outside one (the picker, a choice) everything is asked afresh, as a swap or a rename may have happened since.
 */
let mainAsks: Map<string, Promise<{ main: ComponentNode | null } | null>> | null = null
let collectionAsks: Map<string, Promise<boolean>> | null = null

/** A copy's main component, asked once per look. Null: no answer in time. */
function askMain(node: InstanceNode): Promise<{ main: ComponentNode | null } | null> {
  let p = mainAsks ? mainAsks.get(node.id) : undefined
  if (!p) {
    let work: Promise<{ main: ComponentNode | null }>
    try {
      work = node.getMainComponentAsync().then(
        (main) => ({ main }),
        () => ({ main: null }),
      )
    } catch (e) {
      work = Promise.resolve({ main: null })
    }
    p = bounded<{ main: ComponentNode | null } | null>(work, null, 8000, slowNote)
    if (mainAsks) mainAsks.set(node.id, p)
  }
  return p
}

function modeIds(node: BaseNode | null): string[] {
  if (!node || !('explicitVariableModes' in node)) return []
  const modes = node.explicitVariableModes
  return modes ? Object.keys(modes) : []
}

/**
 * For a copy of a component that reports no interaction mode itself: does its main component
 * (or the set that component is a variant of) carry one? Figma is expected to report a
 * component's modes on its copies, but that is not taken on trust, and a mode set on a whole
 * set of variants is never reported on a copy. Asked once per copy and kept until the next
 * Show, a page change, or a change to that copy.
 */
const mainModeById = new Map<string, boolean>()

/** The modes on the set a variant belongs to. */
function setModeIds(component: BaseNode): string[] {
  const set = component.parent
  return set && set.type === 'COMPONENT_SET' ? modeIds(set) : []
}

/**
 * True when the layer is marked as interactive by an interaction-state mode (idle, hover,
 * pressed, focus): set on the layer itself, or, for a copy, on its main component.
 * Some controls have no "State layer" inside and are marked only this way.
 */
async function hasInteractionMode(node: SceneNode): Promise<boolean> {
  if (await anyInteraction(modeIds(node))) return true
  if (node.type === 'COMPONENT') return anyInteraction(setModeIds(node))
  if (node.type !== 'INSTANCE') return false
  const known = mainModeById.get(node.id)
  if (known !== undefined) return known
  // Figma stopped answering a moment ago (the designer has been told): do not wait for each copy in turn.
  if (Date.now() < slowUntil) return false
  const answer = await askMain(node)
  // No answer in time: unknown, so it is asked again on the next look.
  if (!answer) return false
  let yes = false
  try {
    // A component that cannot be reached (a library that is gone) has nothing more to say than its copy did.
    if (answer.main) yes = await anyInteraction(modeIds(answer.main).concat(setModeIds(answer.main)))
  } catch (e) {
    yes = false
  }
  if (mainModeById.size > 50000) mainModeById.clear()
  mainModeById.set(node.id, yes)
  return yes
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
  const raw = readData(figma.root, KEY_COMPONENTS) || '{}'
  if (raw === componentMarksRaw) return
  componentMarksRaw = raw
  cache = null // which layers are tappable may have changed
  const clean: { [key: string]: 'yes' | 'no' } = {}
  let readable = true
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const k of Object.keys(parsed)) if (parsed[k] === 'yes' || parsed[k] === 'no') clean[k] = parsed[k]
    } else {
      readable = false
    }
  } catch (e) {
    readable = false
  }
  if (!readable) notes.push('The saved choices for components could not be read, so they are not applied.')
  componentMarks = clean
}

/**
 * The components a layer comes from, most specific first: its variant (or component), then the set the
 * variant belongs to. A choice stored for either applies; the variant's wins. `name` is what a designer
 * calls it: the set's name for a variant.
 */
async function componentOf(node: SceneNode): Promise<{ keys: string[]; name: string; remote: boolean } | null> {
  try {
    if (node.type === 'COMPONENT_SET') return { keys: [node.key], name: node.name, remote: false }
    let main: ComponentNode | null = null
    if (node.type === 'INSTANCE') {
      // Figma stopped answering a moment ago: do not wait for each of these in turn.
      if (Date.now() < slowUntil) return null
      const answer = await askMain(node)
      main = answer ? answer.main : null
    }
    else if (node.type === 'COMPONENT') main = node
    if (!main) return null
    const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null
    // A library component: its main cannot be selected in this file.
    const remote = !!main.remote
    return set ? { keys: [main.key, set.key], name: set.name, remote } : { keys: [main.key], name: main.name, remote }
  } catch (e) {
    return null // a missing or unreachable library component
  }
}

/** True for a main component or a set of variants: a choice made on one applies to every copy. */
const isMain = (node: BaseNode) => node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'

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
async function autoReason(node: SceneNode, anyComponentMarks: boolean, ignoreKeys: readonly string[] = []): Promise<Reason | null> {
  if (node.type === 'COMPONENT_SET' || node.type === 'SECTION') return null
  const isComponent = node.type === 'INSTANCE' || node.type === 'COMPONENT'
  // What the designer chose for the component comes first, whatever the plugin would have guessed.
  if (isComponent && anyComponentMarks) {
    const c = await componentOf(node)
    for (const key of c ? c.keys : []) {
      if (ignoreKeys.indexOf(key) >= 0) continue
      const forComponent = componentMarks[key]
      if (forComponent === 'yes') return 'component'
      if (forComponent === 'no') return null
    }
  }
  if (isScreen(node)) return null
  // The state layer itself is never the tappable thing. (A variant may mention it in its name.)
  if (node.type !== 'COMPONENT' && isStateLayerName(node.name)) return null
  // A screen-sized component is a screen template, not a control: its state layers belong to the rows inside.
  if (isComponent && !isScreenSized(node) && hasStateLayer(node)) return 'state'
  // A detached button or a hand-built row: a plain frame holding a state layer directly.
  // Inside a control the component speaks for it; inside a screen template it stands on its own.
  if (node.type === 'FRAME' && hasDirectStateLayer(node)) {
    const owner = ownerComponent(node)
    if (!owner || isScreenSized(owner)) return 'state'
  }
  // The library's other mark: an interaction-state mode set on the component. Some controls
  // (an icon button, a text button) have no layer called "State layer" at all.
  // Only components and their copies: a designer sets a mode on a plain frame to preview its contents in a state.
  if (isComponent && !isScreenSized(node) && (await hasInteractionMode(node))) return 'mode'
  // "Tap anywhere" on a whole screen is navigation, not a control.
  if (hasTapReaction(node) && !isScreenSized(node)) return 'prototype'
  return null
}

function isWrapper(node: BaseNode | null): node is FrameNode {
  return !!node && node.type === 'FRAME' && readData(node, KEY_WRAPPER) !== ''
}

/** Lets Figma handle input for a moment. A long scan would otherwise freeze the canvas. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** How many layers are asked about at once. Each question to Figma waits for an answer; one at a time, a big screen takes ages. */
const ASK_AT_ONCE = 32

async function collect(roots: readonly SceneNode[], visited?: Set<string>, sawInstance?: { yes: boolean }): Promise<Found[]> {
  const anyComponentMarks = Object.keys(componentMarks).length > 0
  // Each look asks about variable collections afresh: an answer from an earlier look may be out of date.
  forgetCollections(0)
  mainAsks = new Map()
  collectionAsks = new Map()
  try {
    return await collectNow(roots, anyComponentMarks, visited, sawInstance)
  } finally {
    mainAsks = null
    collectionAsks = null
  }
}

async function collectNow(roots: readonly SceneNode[], anyComponentMarks: boolean, visited?: Set<string>, sawInstance?: { yes: boolean }): Promise<Found[]> {
  let steps = 0

  // First every layer is listed (quick, nothing asked of Figma); then the layers are looked at side by side.
  interface Item {
    node: SceneNode
    insideInstance: boolean
    mark: string
  }
  const items: Item[] = []
  async function walk(node: SceneNode, insideInstance: boolean): Promise<void> {
    if (++steps % 400 === 0) await breathe()
    let children: readonly SceneNode[] | null = null
    try {
      // The scan pauses now and then, and a layer can be deleted in the meantime.
      if (node.removed) return
      if (!node.visible) return
      if (node.getPluginData(KEY_OVERLAY)) return
      if (visited) visited.add(node.id)
      if (sawInstance && node.type === 'INSTANCE') sawInstance.yes = true
      if (!isWrapper(node)) items.push({ node, insideInstance, mark: readData(node, KEY_MARK) })
      if ('children' in node) children = node.children.slice()
    } catch (e) {
      // A layer deleted while we were looking is simply no longer there. Anything else is a real problem.
      if (isGone(node)) return
      throw e
    }
    if (children) {
      // What sits in a slot was put there by the designer: it is not locked, whatever is above the slot.
      const inside = isSlot(node) ? false : insideInstance || node.type === 'INSTANCE'
      for (const child of children) await walk(child, inside)
    }
  }

  for (const root of roots) {
    if (isGone(root)) continue
    await walk(root, lockedInInstance(root))
  }

  const reasons: (Reason | null)[] = new Array(items.length).fill(null)
  let next = 0
  let looked = 0
  // One pause for all: every 400 layers, every worker waits while Figma gets a turn (the canvas stays responsive).
  let pause: Promise<void> | null = null
  let failed = false
  async function worker(): Promise<void> {
    while (next < items.length && !failed) {
      if (pause) await pause
      if (failed || next >= items.length) return
      const i = next++
      const it = items[i]
      if (++looked % 400 === 0) pause = breathe().then(() => {
        pause = null
      })
      try {
        if (it.node.removed) continue
        reasons[i] = it.mark === 'yes' ? 'marked' : it.mark === 'no' ? null : await autoReason(it.node, anyComponentMarks)
      } catch (e) {
        if (isGone(it.node)) continue
        failed = true // the look has failed: the others stop asking
        throw e
      }
    }
  }
  const workers: Promise<void>[] = []
  for (let w = 0; w < Math.min(ASK_AT_ONCE, items.length); w++) workers.push(worker())
  await Promise.all(workers)

  const found: Found[] = []
  for (let i = 0; i < items.length; i++) {
    const reason = reasons[i]
    if (!reason) continue
    const node = items[i].node
    try {
      if (node.removed) continue
      const box = node.absoluteBoundingBox
      if (box && box.width > 0 && box.height > 0) found.push({ node, reason, insideInstance: items[i].insideInstance, wrapper: isWrapper(node.parent) ? node.parent : null })
    } catch (e) {
      if (isGone(node)) continue
      throw e
    }
  }
  // A layer can also vanish after it was found, while the rest was being looked at.
  // And a layer reached through two selected roots counts once.
  const once = new Set<string>()
  return found.filter((f) => {
    if (isGone(f.node) || once.has(f.node.id)) return false
    once.add(f.node.id)
    return true
  })
}

// While targets are shown they stay pinned to the frame they were shown for, whatever the
// designer clicks afterwards.
let pinned: SceneNode[] | null = null

function currentSelection(): SceneNode[] {
  // The drawn targets are not part of the design: selecting one (to read its name) selects nothing.
  return figma.currentPage.selection.filter((n) => {
    try {
      return !isOverlayLayer(n)
    } catch (e) {
      return false // deleted meanwhile
    }
  })
}

function isOnCurrentPage(node: BaseNode): boolean {
  let p: BaseNode | null = node
  while (p && p.type !== 'PAGE') p = p.parent
  return p === figma.currentPage
}

/** The pinned frames that still exist on this page. No lookup is needed: the layers themselves are kept. */
function livePinned(): SceneNode[] {
  if (!pinned) return []
  return pinned.filter((n) => {
    try {
      return !isGone(n) && isOnCurrentPage(n)
    } catch (e) {
      return false
    }
  })
}

/** Drops layers that sit inside another layer of the same list, so nothing is handled twice. */
function outermost(nodes: readonly SceneNode[]): SceneNode[] {
  const ids = new Set(nodes.map((n) => n.id))
  return nodes.filter((n) => {
    for (let p = n.parent; p; p = p.parent) if (ids.has(p.id)) return false
    return true
  })
}

/** True when a layer and everything above it is visible. A layer inside a hidden frame is not on the canvas. */
function isShown(node: SceneNode): boolean {
  for (let p: BaseNode | null = node; p && p.type !== 'PAGE' && p.type !== 'DOCUMENT'; p = p.parent) {
    if ('visible' in p && !p.visible) return false
  }
  return true
}

/** The frames the targets are shown for. */
async function scopeRoots(): Promise<SceneNode[]> {
  return livePinned()
}

/**
 * What the Show / Hide button does for what is selected now. Targets can be shown on several
 * frames at once, and each stays shown until Hide is pressed for it:
 * - something selected that has no targets shown: Show adds it;
 * - everything selected already has its targets shown (it is a shown frame, or inside one): Hide;
 * - nothing selected: Hide when targets are shown anywhere (it hides them all), else Show.
 */
function targetsAction(): 'show' | 'hide' {
  if (!overlayOn) return 'show'
  const live = livePinned()
  if (!live.length) return 'show'
  const sel = currentSelection()
  if (!sel.length) return 'hide'
  return shownFramesOf(sel, live).every((p) => p !== null) ? 'hide' : 'show'
}

/**
 * For each selected layer (at most the first 500, so a huge selection stays quick): the shown
 * frame it is, or is inside, or null. Each layer's parents are walked once.
 */
function shownFramesOf(sel: readonly SceneNode[], live: readonly SceneNode[]): (SceneNode | null)[] {
  const byId = new Map(live.map((n) => [n.id, n] as [string, SceneNode]))
  return sel.slice(0, 500).map((n) => {
    for (let p: BaseNode | null = n; p; p = p.parent) {
      const hit = byId.get(p.id)
      if (hit) return hit
    }
    return null
  })
}

/** Switches targets off everywhere on this page. */
function hideAll(): void {
  instanceNotes = []
  knownState = ''
  heldIds = []
  overlayOn = false
  pinned = null
  cache = null
  epoch++
  removeOverlay(true)
}

/** What Add / Remove containers act on: the current selection, else the frame targets are shown for. */
async function actionRoots(): Promise<SceneNode[]> {
  const sel = currentSelection()
  if (sel.length) return outermost(sel)
  return livePinned()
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
  // A screen keeps to itself: its targets only compete with each other, and stay inside it.
  // Anything smaller sitting on the page or in a section (a loose button, a card, a small
  // frame) competes with what is shown beside it, so targets drawn together never overlap.
  const isScreenTop = top !== node && top.type !== 'COMPONENT_SET' && !!top.absoluteBoundingBox && isScreenSized(top)
  if (isScreenTop) return { group: top.id, screenTop: top }
  return { group: top.parent ? top.parent.id : top.id, screenTop: null }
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
  /** The layers above what was scanned (sections, parents): a change there moves or re-sizes everything below. */
  around: Set<string>
  /** The pinned frames and the frames that were scanned: a change anywhere inside one of them matters, even if a scan has not reached it yet. */
  inside: Set<string>
  /** The top-level frames that were scanned. */
  contexts: SceneNode[]
  /** True when component instances were seen: then a change to a main component matters too. */
  instances: boolean
}
let cache: Cache | null = null

/** Goes up each time targets are switched on or off or the page changes, so a scan that was waiting knows it is out of date. */
let epoch = 0
/** Set when the plugin window is closed. Nothing may be drawn after that. */
let closed = false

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

/**
 * The pinned frames, the frames that were scanned, and everything above them. These always
 * matter, shown or not: un-hiding a parent, or moving one, changes what is on the canvas.
 */
function aroundOf(given: readonly SceneNode[], contexts: readonly SceneNode[]): Set<string> {
  const around = new Set<string>()
  for (const r of [...given, ...contexts]) {
    if (isGone(r)) continue
    for (let p: BaseNode | null = r; p && p.type !== 'DOCUMENT'; p = p.parent) around.add(p.id)
  }
  return around
}

function insideOf(given: readonly SceneNode[], contexts: readonly SceneNode[]): Set<string> {
  const ids = new Set<string>()
  for (const r of [...given, ...contexts]) if (!isGone(r)) ids.add(r.id)
  return ids
}

async function buildCache(given: readonly SceneNode[], rootKey: string): Promise<Cache> {
  // A frame inside a hidden parent is not on the canvas: it has no targets to show.
  const roots = given.filter((r) => !isGone(r) && isShown(r))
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
  const around = aroundOf(given, contexts)
  const visited = new Set<string>()
  const sawInstance = { yes: false }
  const all = await collect(contexts, visited, sawInstance)
  // The scan waited along the way: a pinned frame may have been deleted meanwhile.
  const alive = roots.filter((r) => !isGone(r))
  const inScope = scopeTest(alive)
  const entries: Entry[] = []
  for (const f of all) {
    try {
      const ctx = contextOf(f.node)
      entries.push({ f, group: ctx.group, screenTop: ctx.screenTop, inScope: inScope(f.node) })
    } catch (e) {
      if (!isGone(f.node)) throw e
    }
  }
  return { rootKey, entries, visited, around, inside: insideOf(given, contexts), contexts, instances: sawInstance.yes }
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
    const inScope = scopeTest(roots.filter((r) => !isGone(r)))
    for (const e of c.entries) {
      const ctx = contextOf(e.f.node)
      e.group = ctx.group
      e.screenTop = ctx.screenTop
      e.inScope = inScope(e.f.node)
      e.f.wrapper = isWrapper(e.f.node.parent) ? e.f.node.parent : null
      e.f.insideInstance = lockedInInstance(e.f.node)
    }
    // A frame moved into a section has new parents: they matter from now on.
    c.around = aroundOf(roots, c.contexts)
    c.inside = insideOf(roots, c.contexts)
  }

  // Measure: one position read per tappable layer, one per screen, one platform read per parent.
  const memo: PlatformMemo = new Map()
  const screens = new Map<string, Rect | null>()
  const toRect = (b: { x: number; y: number; width: number; height: number }): Rect => ({ x: b.x, y: b.y, w: b.width, h: b.height })
  const measured: Entry[] = []
  const inputs: TargetIn[] = []
  for (const e of c.entries) {
    // Figma gives no position for a layer it is not laying out (inside a hidden parent, for one). Leave it out.
    const box = e.f.node.absoluteBoundingBox
    if (!box || !isFinite(box.x + box.y + box.width + box.height)) continue
    let clip: Rect | undefined
    if (e.screenTop) {
      let known = screens.get(e.screenTop.id)
      if (known === undefined) {
        const sb = e.screenTop.absoluteBoundingBox
        known = sb ? toRect(sb) : null
        screens.set(e.screenTop.id, known)
      }
      if (known) clip = known
    }
    const wb = e.f.wrapper ? e.f.wrapper.absoluteBoundingBox : null
    measured.push(e)
    inputs.push({
      id: e.f.node.id,
      visual: toRect(box),
      min: minFor(e.f.node, memo),
      fixed: wb ? toRect(wb) : undefined,
      clip,
      group: e.group,
    })
  }
  const allOuts = resolveTargets(inputs, FLOOR)

  const found: Found[] = []
  const outs: TargetOut[] = []
  measured.forEach((e, i) => {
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
/**
 * True when a position on the canvas is not what we wrote. Figma stores positions with limited
 * precision, so far from the origin a small difference is expected; anything a designer could see is not.
 */
const differs = (a: number, b: number) => Math.abs(a - b) > Math.max(0.001, Math.abs(b) * 1e-6)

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

/**
 * Takes the targets off the canvas. `deep` also looks inside frames for a copy of the
 * overlay the designer may have made by hand; used when targets are switched off for good.
 */
/**
 * Moves layers that are not the plugin's drawing out of an overlay, onto the page where they are now, so
 * removing the overlay never removes part of the design (something put in it by hand while it was unlocked).
 */
function rescueDesign(frame: FrameNode): void {
  try {
    if (isGone(frame)) return
    const page = figma.currentPage
    for (const child of frame.children.slice()) {
      if (child.getSharedPluginData(SHARED, KEY_FOR)) continue
      const b = child.absoluteBoundingBox
      page.appendChild(child)
      if (b && 'x' in child) {
        child.x = b.x
        child.y = b.y
      }
    }
  } catch (e) {
    // The overlay or the layer was deleted meanwhile.
  }
}

function removeOverlay(deep = false): void {
  // Older-version targets layers still being converted go with the targets.
  if (converting) {
    for (const o of converting.frames) {
      try {
        if (!o.removed) o.remove()
      } catch (e) {
        // already gone
      }
    }
    converting = null
  }
  // A target the designer dragged out of the overlay is still ours to clean up.
  drawn.forEach((d) => {
    try {
      if (!isGone(d.rect) && d.rect.parent !== overlayRef) d.rect.remove()
    } catch (e) {
      // already gone
    }
  })
  // The reference covers an overlay left on a page the designer has since navigated away from.
  if (overlayRef && !isGone(overlayRef)) {
    rescueDesign(overlayRef)
    overlayRef.remove()
    lastOwnWrite = Date.now()
  }
  noteDrawn.forEach((d) => {
    for (const n of noteParts(d)) {
      try {
        if (!isGone(n) && n.parent !== overlayRef) n.remove()
      } catch (e) {
        // already gone
      }
    }
  })
  Array.from(ownIds).forEach(retire)
  overlayRef = null
  drawn = new Map()
  noteDrawn = new Map()
  // The overlay is shared by everyone on the page: Hide takes away every copy of it.
  figma.currentPage.findChildren((n) => n.getPluginData(KEY_OVERLAY) === SESSION || isOverlayFrame(n)).forEach((n) => {
    rescueDesign(n as FrameNode)
    n.remove()
  })
  if (deep) {
    clearStrayParts()
    try {
      figma.currentPage.findAllWithCriteria({ types: ['FRAME'], pluginData: { keys: [KEY_OVERLAY] } }).forEach((n) => {
        if (!isGone(n) && (n.getPluginData(KEY_OVERLAY) === SESSION || isOverlayFrame(n))) n.remove()
      })
    } catch (e) {
      // This only looks for a hand-made copy of the overlay inside a frame. The overlay itself is already gone.
    }
  }
}

/** True for a layer an older build drew in its targets layer: a target ("Send · 44×44 · full"), a note, a line. */
function isOldDrawing(n: SceneNode): boolean {
  if (n.type === 'RECTANGLE' && / · \d+×\d+/.test(n.name)) return true
  if (n.type === 'VECTOR') return true // its lines and arrow heads; nobody puts a loose vector in a targets layer
  if (n.type === 'FRAME' && n.name.indexOf('Touch target note') === 0) return true
  // A note whose renaming never ran: known by its words.
  if (n.type === 'FRAME') {
    const t = n.children.find((c) => c.type === 'TEXT') as TextNode | undefined
    if (t && n.children.length === 1 && t.characters.indexOf("Container touch targets can't be applied") === 0) return true
  }
  return false
}

/** Old targets layers being converted, kept on the page until this version has saved the screens they showed. */
let converting: { page: PageNode; frames: FrameNode[]; screens: SceneNode[] } | null = null

/** The frame a point falls on: the topmost screen, looking inside sections. */
function screenAt(parent: ChildrenMixin, skip: SceneNode[], x: number, y: number): SceneNode | null {
  const kids = parent.children.slice().reverse() // topmost first
  for (const t of kids) {
    if (skip.indexOf(t) >= 0 || !t.visible || t.getPluginData(KEY_OVERLAY) || isOverlayFrame(t)) continue
    const tb = t.absoluteBoundingBox
    if (!tb || x < tb.x || x > tb.x + tb.width || y < tb.y || y > tb.y + tb.height) continue
    if (t.type === 'SECTION') return screenAt(t, skip, x, y)
    return t
  }
  return null
}

/**
 * Turns targets layers drawn by older versions of the plugin ("…removed when the plugin closes") into this version's.
 * They carry a session tag and none of the state this version keeps, so they cannot be picked up as they are. The
 * screens their targets sat on are worked out from where the targets are, and returned to be shown again; a layer
 * someone put in such a layer by hand is moved back onto the page. The old layer itself goes only once this version
 * has saved those screens (clearConverted), so an interruption (page change, closing) cannot lose them. Whoever drew it.
 */
function convertOldOverlays(): SceneNode[] {
  const page = figma.currentPage
  const old = page.children.filter((n) => {
    if (n.type !== 'FRAME' || n.getSharedPluginData(SHARED, KEY_STATE) !== '') return false
    const tag = n.getPluginData(KEY_OVERLAY)
    return isSessionTag(tag) && tag !== SESSION
  }) as FrameNode[]
  if (!old.length) {
    converting = null
    return []
  }
  const screens: SceneNode[] = []
  for (const o of old) {
    try {
      for (const child of o.children.slice()) {
        if (!isOldDrawing(child)) {
          // Someone's own layer: back onto the page, where it is now (rotation included).
          const at = child.absoluteTransform
          const b = child.absoluteBoundingBox
          page.appendChild(child)
          if ('rotation' in child && child.rotation) {
            child.relativeTransform = at
          } else if (b) {
            child.x = at ? at[0][2] : b.x
            child.y = at ? at[1][2] : b.y
          }
          continue
        }
        if (child.type !== 'RECTANGLE') continue
        const b = child.absoluteBoundingBox
        if (!b) continue
        const under = screenAt(page, old, b.x + b.width / 2, b.y + b.height / 2)
        if (under && screens.indexOf(under) < 0) screens.push(under)
      }
    } catch (e) {
      // deleted meanwhile
    }
  }
  if (!screens.length) {
    // Nothing of it to show again: it can go now.
    for (const o of old) {
      try {
        o.remove()
      } catch (e) {
        // already gone
      }
    }
    converting = null
    return []
  }
  converting = { page, frames: old, screens: screens.slice() }
  return screens
}

/** Removes the old targets layers being converted once the saved state lists their screens. True when it removed. */
function clearConverted(): boolean {
  const c = converting
  if (!c || c.page !== figma.currentPage) return false
  let saved: string[] = []
  try {
    saved = (JSON.parse(knownState) as SavedState).pinned || []
  } catch (e) {
    return false
  }
  if (!c.screens.every((n) => isGone(n) || saved.indexOf(n.id) >= 0)) return false
  converting = null
  let removed = false
  for (const o of c.frames) {
    try {
      if (!o.removed) {
        o.remove()
        removed = true
      }
    } catch (e) {
      // already gone
    }
  }
  return removed
}

function newTarget(frame: FrameNode, forId: string): Drawn {
  const rect = figma.createRectangle()
  frame.appendChild(rect)
  rect.setSharedPluginData(SHARED, KEY_FOR, `target:${forId}`)
  rect.cornerRadius = 4
  rect.strokeWeight = 1
  rect.strokeAlign = 'INSIDE'
  rect.dashPattern = [3, 3]
  ownIds.add(rect.id)
  return { rect, sig: '', status: '', label: '' }
}

/** When the overlay was last lifted back on top, so two tools that both want the top spot cannot fight for ever. */
let lastLift = 0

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
  const noteBoxes: { x: number; y: number; width: number; height: number }[] = []
  for (const n of liveNotes()) for (const o of n.owners) noteBoxes.push(o.absoluteBoundingBox as { x: number; y: number; width: number; height: number })
  // The overlay also keeps what is shown, so it stays while any frame is shown, even one with nothing tappable.
  const liveRoots = livePinned()
  if (!shown.length && !noteBoxes.length && !liveRoots.length) {
    removeOverlay()
    return
  }
  let wrote = false

  // The overlay has gone (removed by hand, undo, redo, or a teammate's Hide): that is a Hide. Figma reports it a
  // moment later, and the page is read again then. Until then, draw nothing.
  if (overlayRef && isGone(overlayRef)) {
    pending.reload = true
    scheduleLive()
    return
  }
  // There is only one overlay per page, shared by everyone. A teammate (or an earlier run) may have made it:
  // use the first one, and let the careful pass below clear away any copies.
  if (!overlayRef || isGone(overlayRef)) {
    const existing = overlaysOnPage()[0]
    if (existing) adoptFrame(existing)
  } else if (careful) {
    const first = overlaysOnPage()[0]
    if (first && first !== overlayRef) adoptFrame(first)
  }

  if (!overlayRef || overlayRef.removed) {
    removeOverlay()
    const rootBoxes = liveRoots.map((r) => r.absoluteBoundingBox).filter((b): b is Rect & { width: number; height: number } => !!b)
    const boxes = shown
      .map((x) => x.o.effective)
      .concat(noteBoxes.map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height })))
      .concat(shown.length || noteBoxes.length ? [] : rootBoxes.map((b) => ({ x: b.x, y: b.y, w: 1, h: 1 })))
    const minX = Math.min(...boxes.map((b) => b.x))
    const minY = Math.min(...boxes.map((b) => b.y))
    const maxX = Math.max(...boxes.map((b) => b.x + b.w))
    const maxY = Math.max(...boxes.map((b) => b.y + b.h))
    const frame = figma.createFrame()
    frame.name = OVERLAY_NAME
    frame.setPluginData(KEY_OVERLAY, OVERLAY_TAG)
    knownState = stateJson()
    frame.setSharedPluginData(SHARED, KEY_STATE, knownState)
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
  // Layers drawn by another session (a teammate, or this person before the plugin was closed) are taken over,
  // so they are moved and updated rather than drawn a second time.
  if (careful) adoptChildren(frame)
  if (careful && frame.parent !== figma.currentPage) {
    // The overlay was dragged into a frame: every target would be drawn offset. Put it back on the page.
    figma.currentPage.appendChild(frame)
    frame.x = overlayOrigin.x
    frame.y = overlayOrigin.y
    wrote = true
  }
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
      d = newTarget(frame, o.id)
      drawn.set(o.id, d)
    }
    const label = `${name} · ${fmt(e.w)}×${fmt(e.h)} · ${STATUS_WORD[o.status]}`
    const paint = (t: Drawn) => {
      if (t.sig !== sig) {
        t.rect.x = x
        t.rect.y = y
        t.rect.resize(w, h)
        t.sig = sig
        wrote = true
      }
      if (t.status !== o.status) {
        t.rect.fills = [{ type: 'SOLID', color: COLORS[o.status], opacity: 0.14 }]
        t.rect.strokes = [{ type: 'SOLID', color: COLORS[o.status] }]
        t.status = o.status
        wrote = true
      }
      if (t.label !== label) {
        t.rect.name = label
        t.label = label
        wrote = true
      }
    }
    try {
      paint(d)
    } catch (err) {
      // The target was deleted behind our back (undo, usually) before Figma told us. Draw it again.
      if (!isGone(d.rect)) throw err
      retire(d.rect.id)
      d = newTarget(frame, o.id)
      drawn.set(o.id, d)
      paint(d)
    }
  }

  drawn.forEach((d, id) => {
    if (seen.has(id)) return
    if (!d.rect.removed) d.rect.remove()
    retire(d.rect.id)
    drawn.delete(id)
    wrote = true
  })
  if (drawNotes(frame)) wrote = true

  if (careful) {
    // A target the designer dragged out of the overlay goes back in, and is placed again.
    drawn.forEach((d) => {
      if (!isGone(d.rect) && d.rect.parent !== frame) {
        frame.appendChild(d.rect)
        d.rect.x = Number(d.sig.split(',')[0])
        d.rect.y = Number(d.sig.split(',')[1])
        wrote = true
      }
    })
    // Undo can bring back a single target we had removed: anything in the overlay we are not tracking goes.
    const tracked = new Set<string>()
    drawn.forEach((d) => tracked.add(d.rect.id))
    noteDrawn.forEach((d) => noteParts(d).forEach((n) => tracked.add(n.id)))
    for (const child of frame.children.slice()) {
      if (tracked.has(child.id)) continue
      // Only the plugin's own drawing goes. A layer someone put in the overlay by hand is theirs: left alone.
      if (!child.getSharedPluginData(SHARED, KEY_FOR)) continue
      const id = child.id
      child.remove()
      retire(id)
      wrote = true
    }
    // Undo, or two people showing targets at the same moment, can leave a second overlay: keep only this one.
    figma.currentPage.findChildren((n) => n !== frame && (n.getPluginData(KEY_OVERLAY) === SESSION || isOverlayFrame(n))).forEach((n) => {
      rescueDesign(n as FrameNode)
      n.remove()
      wrote = true
    })
    // If part of the design was brought in front of the targets, lift them back on top.
    // Another person's targets may sit above ours: lifting past those would never end.
    const siblings = frame.parent ? frame.parent.children : []
    const above = siblings.slice(siblings.indexOf(frame) + 1)
    if (frame.parent && above.some((n) => !n.getPluginData(KEY_OVERLAY)) && Date.now() - lastLift > 2000) {
      frame.parent.appendChild(frame)
      lastLift = Date.now()
      wrote = true
    }
  }
  // What is shown is kept on the overlay, so it is there again when the plugin is next opened, by anyone.
  if (saveState(frame)) wrote = true
  if (clearConverted()) wrote = true
  if (wrote) lastOwnWrite = Date.now()
}

/** The state this session last read from the overlay or wrote to it. Anything else there was written by someone else since. */
let knownState = ''
/** Frames in the saved state that Figma did not answer about in time: kept, so they are not dropped from the file. */
let heldIds: string[] = []

/** What is shown on this page, as stored on the overlay. */
interface SavedState {
  v: 1
  pinned: string[]
  notes: { key: string; owners: string[]; component: string; localId: string }[]
}

function stateJson(): string {
  const ids = livePinned().map((n) => n.id)
  for (const id of heldIds) if (ids.indexOf(id) < 0) ids.push(id)
  const state: SavedState = {
    v: 1,
    pinned: ids,
    notes: instanceNotes
      .map((n) => ({ key: n.key, owners: n.owners.filter((o) => !isGone(o)).map((o) => o.id), component: n.component, localId: n.localId }))
      .filter((n) => n.owners.length > 0),
  }
  return JSON.stringify(state)
}

/** Writes what is shown onto the overlay when it changed. Returns true when it wrote. */
function saveState(frame: FrameNode): boolean {
  const json = stateJson()
  const now = frame.getSharedPluginData(SHARED, KEY_STATE)
  if (now === json) {
    knownState = json
    return false
  }
  // Someone else changed what is shown since this session last looked: read theirs, do not write over it.
  if (knownState && now && now !== knownState) {
    pending.reload = true
    scheduleLive()
    return false
  }
  frame.setSharedPluginData(SHARED, KEY_STATE, json)
  knownState = json
  return true
}

function readState(frame: FrameNode): SavedState {
  const empty: SavedState = { v: 1, pinned: [], notes: [] }
  try {
    const raw = JSON.parse(frame.getSharedPluginData(SHARED, KEY_STATE))
    if (!raw || typeof raw !== 'object') return empty
    const pinnedIds = Array.isArray(raw.pinned) ? raw.pinned.filter((x: unknown) => typeof x === 'string') : []
    const notes = Array.isArray(raw.notes)
      ? raw.notes
          .filter((n: any) => n && typeof n.key === 'string' && Array.isArray(n.owners) && typeof n.component === 'string')
          .map((n: any) => ({ key: n.key, owners: n.owners.filter((x: unknown) => typeof x === 'string'), component: n.component, localId: typeof n.localId === 'string' ? n.localId : '' }))
      : []
    return { v: 1, pinned: pinnedIds, notes }
  } catch (e) {
    return empty
  }
}

/** Makes an existing overlay frame this session's own: its targets are taken over by the next careful pass. */
function adoptFrame(frame: FrameNode): void {
  // The same overlay again: what this session tracks in it is still right.
  if (overlayRef === frame && !isGone(frame)) return
  overlayRef = frame
  overlayOrigin = { x: frame.x, y: frame.y }
  drawn = new Map()
  noteDrawn = new Map()
  own(frame.id)
  // Someone may have unlocked it to look inside: lock it again, so it is not edited by accident.
  if (!frame.locked) frame.locked = true
}

/** Counts a layer as this session's own drawing. Undo can bring back a layer that was retired: it is ours again. */
function own(id: string): void {
  retiredIds.delete(id)
  ownIds.add(id)
}

/**
 * Takes over the layers in the overlay that are not tracked yet, by what each is drawn for. A second layer
 * drawn for the same thing (two sessions drawing at once) is removed: the one Figma made first stays.
 */
function adoptChildren(frame: FrameNode): void {
  const kids = frame.children.slice().sort(byId)
  const notes = new Map<string, { box?: FrameNode; lines: Map<number, VectorNode>; arrows: Map<number, VectorNode> }>()
  const part = (key: string) => {
    let n = notes.get(key)
    if (!n) notes.set(key, (n = { lines: new Map(), arrows: new Map() }))
    return n
  }
  const extra: SceneNode[] = []
  for (const child of kids) {
    let tag = ''
    try {
      tag = child.getSharedPluginData(SHARED, KEY_FOR)
    } catch (e) {
      continue
    }
    if (tag.indexOf('target:') === 0 && child.type === 'RECTANGLE') {
      const id = tag.slice(7)
      const d = drawn.get(id)
      if (d && !isGone(d.rect) && d.rect !== child) {
        // Two drawn for one target (two sessions at once): every session keeps the one Figma made first.
        if (byId(child, d.rect) < 0) {
          extra.push(d.rect)
          drawn.set(id, { rect: child, sig: '', status: '', label: '' })
          own(child.id)
        } else extra.push(child)
      } else if (!d || isGone(d.rect)) {
        drawn.set(id, { rect: child, sig: '', status: '', label: '' })
        own(child.id)
      }
    } else if (tag.indexOf('note:') === 0 && child.type === 'FRAME') {
      const n = part(tag.slice(5))
      if (n.box) extra.push(child)
      else n.box = child
    } else if ((tag.indexOf('line:') === 0 || tag.indexOf('arrow:') === 0) && child.type === 'VECTOR') {
      const rest = tag.slice(tag.indexOf(':') + 1)
      const at = rest.lastIndexOf(':')
      const key = rest.slice(0, at)
      const i = Number(rest.slice(at + 1))
      const list = tag.indexOf('line:') === 0 ? part(key).lines : part(key).arrows
      if (list.has(i)) extra.push(child)
      else list.set(i, child)
    }
  }
  notes.forEach((n, key) => {
    const known = noteDrawn.get(key)
    const text = n.box && n.box.children[0] && n.box.children[0].type === 'TEXT' ? (n.box.children[0] as TextNode) : null
    if (known || !n.box || !text) return // the untracked parts are cleared below, and the note drawn again
    const lines: VectorNode[] = []
    const arrows: VectorNode[] = []
    for (let i = 0; n.lines.has(i) && n.arrows.has(i); i++) {
      lines.push(n.lines.get(i) as VectorNode)
      arrows.push(n.arrows.get(i) as VectorNode)
    }
    noteDrawn.set(key, { box: n.box, text, lines, arrows, sig: '', textSig: '', styled: '' })
    for (const x of [n.box, text, ...lines, ...arrows]) own(x.id)
  })
  for (const x of extra) {
    try {
      x.remove()
    } catch (e) {
      // already gone
    }
  }
}

// ---------------------------------------------------------------------------
// Notes: "Container touch targets can't be applied to an instance. Apply on <Component>."
// ---------------------------------------------------------------------------

/**
 * One note per component per screen, for the copies that kept Add from wrapping a layer inside them,
 * with an arrow to each copy. Drawn with the targets, gone on Hide.
 */
interface Note {
  key: string
  owners: SceneNode[]
  /** The main component to add the container in. */
  component: string
  /** Its id when it is in this file, so it can be linked; '' for a library component. */
  localId: string
}
let instanceNotes: Note[] = []

interface NoteDrawn {
  box: FrameNode
  text: TextNode
  lines: VectorNode[]
  arrows: VectorNode[]
  sig: string
  textSig: string
  /** The look it was drawn with ('tokens' or 'fixed'; '' when picked up from another session). */
  styled: string
}
let noteDrawn = new Map<string, NoteDrawn>()
/** One connector per note, to the copy nearest to it (the note names the component; every copy follows). */
const MAX_ARROWS = 1

const rgb = (hex: string): RGB => ({ r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 })
/**
 * The look of the touch target warning in the Jio OneUI file: warning appearance with a subtle
 * fill, Body XS Low (12 / 16, regular), and a light connector ending in an arrow.
 */
const NOTE = { width: 283, padX: 12, padY: 10, radius: 12, fill: rgb('#FFDEC5'), text: rgb('#180200'), textOpacity: 0.7851766347885132, line: rgb('#FFDEC5'), lineWeight: 3, lineRadius: 11, size: 12, lineHeight: 18, gap: 48 }

/**
 * The OneUI tokens of the touch target warning in the Jio OneUI file (library keys, read with the diagnostic):
 * the note's fill and connectors, its text colour, its padding and its text style, and the modes that give the
 * fill its warning look. When a file has the OneUI Foundations library, the note uses these, so it follows the
 * library; otherwise the same values, fixed.
 */
const ONEUI_NOTE = {
  fill: '093ec62b042dd50ce6f58d33b90ee5a2f629e632', // colour/surface/surface (15 Brand)
  text: '40daa2243173c0b739b64bbd2657b891d7932103', // colour/content/medium (15 Brand)
  padX: '6e80f29db4b01368e0b4c490b5d15e8199f83c11', // dimensions/spacings/3 (15 Brand)
  padY: '5e62011e1d1ee0e658b652004222f3ef68c4ec59', // dimensions/spacings/2-5 (15 Brand)
  textStyle: 'a01bfce431c435be9513b6dc40a3143c281a5234', // body/XS/low
  modes: [
    ['78bba76028eed9d021e6fba2844aac06108aae9b', 'warning'], // 01 Appearance
    ['367c97792c88ab4f266c9e8ee5d0dfc7bc5b1ba0', 'subtle'], // 03 Surface
    ['bf11f46cc58cb243339e1bd1df4e8cad3fbfc0c8', '2500-1300'], // 16 Parent range
    ['25e11885c839544ec877592b3466f3a3baf67e7c', '2500'], // 18 Parent >1200
  ] as [string, string][],
}

interface NoteTokens {
  fill: Variable
  text: Variable
  padX: Variable | null
  padY: Variable | null
  style: TextStyle | null
  modes: { collection: VariableCollection; modeId: string }[]
}
/** The OneUI tokens, once found in this file; null when they are not available (fixed values are used then). */
let noteTokens: NoteTokens | null = null
let noteTokensTried = false
/** The modes on the targets layer as last seen right after setting them. */
let modesSeen = ''

/** When the OneUI tokens were last looked for without an answer (Figma slow): asked again after a while. */
let noteTokensRetryAt = 0

async function loadNoteTokens(): Promise<void> {
  if (noteTokens || (noteTokensTried && Date.now() < noteTokensRetryAt)) return
  noteTokensTried = true
  let slow = false
  /**
   * Figma's answer, or null. An error is an answer (the variable is not in the library, or the library is not
   * enabled); only silence past the deadline counts as Figma being slow.
   */
  const ask = async <T>(work: () => Promise<T>): Promise<T | null> => {
    const noAnswer = { none: true }
    let got: { v: T } | { failed: true } | typeof noAnswer
    try {
      got = await bounded<{ v: T } | { failed: true } | typeof noAnswer>(
        work().then(
          (v) => ({ v }),
          () => ({ failed: true as const }),
        ),
        noAnswer,
        8000,
      )
    } catch (e) {
      return null
    }
    if (got === noAnswer) {
      slow = true
      return null
    }
    return 'v' in got ? got.v : null
  }
  const variable = (key: string): Promise<Variable | null> => ask(() => figma.variables.importVariableByKeyAsync(key))
  const textStyle = async (): Promise<TextStyle | null> => {
    try {
      const style = await ask(() => figma.importStyleByKeyAsync(ONEUI_NOTE.textStyle))
      if (!style || style.type !== 'TEXT') return null
      await figma.loadFontAsync((style as TextStyle).fontName)
      return style as TextStyle
    } catch (e) {
      return null // the style is not in the library, or its font cannot be loaded here
    }
  }
  // A mode is set through its collection, and a library collection is reached through one of its variables.
  const mode = async ([key, modeName]: [string, string]): Promise<NoteTokens['modes'][0] | null> => {
    try {
      const list = (await ask(() => figma.teamLibrary.getVariablesInLibraryCollectionAsync(key))) || []
      // Any variable of the collection leads to it: try a few, in case one cannot be imported.
      let one: Variable | null = null
      for (const lv of list.slice(0, 3)) {
        one = await variable(lv.key)
        if (one) break
      }
      const collection = one ? await ask(() => figma.variables.getVariableCollectionByIdAsync(one!.variableCollectionId)) : null
      const m = collection ? collection.modes.find((x) => x.name === modeName) : undefined
      return collection && m ? { collection, modeId: m.modeId } : null
    } catch (e) {
      return null
    }
  }
  // Everything is asked at once, under one deadline: a slow library costs one wait, not one per call.
  const all = Promise.all([
    variable(ONEUI_NOTE.fill),
    variable(ONEUI_NOTE.text),
    variable(ONEUI_NOTE.padX),
    variable(ONEUI_NOTE.padY),
    textStyle(),
    Promise.all(ONEUI_NOTE.modes.map(mode)),
  ])
  const noAnswer = { none: true }
  const got = await bounded<typeof noAnswer | [Variable | null, Variable | null, Variable | null, Variable | null, TextStyle | null, (NoteTokens['modes'][0] | null)[]]>(all, noAnswer, 12000)
  if (got === noAnswer) slow = true
  const [fill, text, padX, padY, style, found] = got === noAnswer ? [null, null, null, null, null, []] : (got as [Variable | null, Variable | null, Variable | null, Variable | null, TextStyle | null, (NoteTokens['modes'][0] | null)[]])
  const modes = (found as (NoteTokens['modes'][0] | null)[]).filter((m): m is NoteTokens['modes'][0] => !!m)
  // The colours only mean "warning" with every one of their modes set: use the tokens only when all came through.
  noteTokens = fill && text && modes.length === ONEUI_NOTE.modes.length ? { fill, text, padX, padY, style, modes } : null
  if (noteTokens) return
  if (slow) {
    // Not an answer: ask again in a minute, and say only what is known.
    noteTokensRetryAt = Date.now() + 60000
    notes.push('Figma was slow to answer about the OneUI library, so the notes use fixed colours for now.')
  } else {
    noteTokensRetryAt = Date.now() + 10 * 60000
    notes.push('The OneUI Foundations library is not available in this file, so the notes use fixed colours.')
  }
}

const NOTE_LEAD = "Container touch targets can't be applied to an instance. Apply on "

let noteFonts: { regular: FontName; bold: FontName } | null = null

/** The library's typeface (JioType) when it is installed, else Inter, which every Figma has. */
async function loadNoteFonts(): Promise<boolean> {
  if (noteFonts) return true
  // Most files have JioType Var: load it straight away. Listing every installed font is slow in Figma.
  try {
    const direct = { regular: { family: 'JioType Var', style: 'Regular' }, bold: { family: 'JioType Var', style: 'Bold' } }
    await Promise.all([figma.loadFontAsync(direct.regular), figma.loadFontAsync(direct.bold)])
    noteFonts = direct
    return true
  } catch (e) {
    // Not installed under that name: look through what is.
  }
  const choices: { regular: FontName; bold: FontName }[] = []
  try {
    const all = await bounded(figma.listAvailableFontsAsync(), [] as Font[], 8000)
    const jio = all.filter((f) => /jiotype/i.test(f.fontName.family))
    const families = jio.map((f) => f.fontName.family).filter((f, i, a) => a.indexOf(f) === i)
    families.sort((a, b) => (/var/i.test(b) ? 1 : 0) - (/var/i.test(a) ? 1 : 0))
    for (const family of families) {
      const styles = jio.filter((f) => f.fontName.family === family).map((f) => f.fontName.style)
      const regular = styles.find((x) => /^(regular|book|normal)$/i.test(x))
      const bold = styles.find((x) => /^bold$/i.test(x)) || styles.find((x) => /semi ?bold|medium/i.test(x))
      if (regular && bold) choices.push({ regular: { family, style: regular }, bold: { family, style: bold } })
    }
  } catch (e) {
    // Fall back to Inter below.
  }
  choices.push({ regular: { family: 'Inter', style: 'Regular' }, bold: { family: 'Inter', style: 'Bold' } })
  for (const c of choices) {
    try {
      await Promise.all([figma.loadFontAsync(c.regular), figma.loadFontAsync(c.bold)])
      noteFonts = c
      return true
    } catch (e) {
      // Try the next one.
    }
  }
  return false
}

/**
 * The instance a locked layer is part of, as the designer sees it: the outermost one (HeaderNative, not
 * the PrimaryNav or icon button inside it). One note for it covers everything locked inside. Content the
 * designer dropped into a slot is their own, so the search stops at a slot.
 */
function lockingInstance(node: BaseNode): SceneNode | null {
  const outermost = (throughSlots: boolean): SceneNode | null => {
    let found: SceneNode | null = null
    for (let p = node.parent; p && p.type !== 'PAGE' && p.type !== 'DOCUMENT'; p = p.parent) {
      if (isSlot(p) && !throughSlots) break
      if (p.type === 'INSTANCE') found = p
    }
    return found
  }
  try {
    // Nothing locked it before a slot: Figma refused a change in the slot of a nested instance.
    // The note then goes to the outermost instance around that slot.
    return outermost(false) || outermost(true)
  } catch (e) {
    return null // deleted meanwhile
  }
}

/** True when one layer is the other or sits inside it, either way round. */
function related(a: BaseNode, b: BaseNode): boolean {
  return isWithin(a, new Set([b.id])) || isWithin(b, new Set([a.id]))
}

/** The top-level frame a note goes beside: the screen its instance is on, else its top-level frame. */
function noteAreaNode(owner: SceneNode): SceneNode {
  const { screenTop } = contextOf(owner)
  return screenTop || placeOf(owner).top
}

/** Groups the copies that blocked Add by screen and component, and names the component to change. */
async function notesFor(locked: readonly SceneNode[]): Promise<Note[]> {
  const owners = new Map<string, SceneNode>()
  for (const n of locked) {
    if (isGone(n)) continue
    const o = lockingInstance(n)
    if (o && !isGone(o)) owners.set(o.id, o)
  }
  const byKey = new Map<string, Note>()
  for (const owner of Array.from(owners.values())) {
    let component = ''
    let localId = ''
    let componentKey = ''
    try {
      component = owner.name
      componentKey = 'name:' + owner.name
      if (owner.type === 'INSTANCE' && Date.now() >= slowUntil) {
        const main = await bounded(owner.getMainComponentAsync(), null, 8000, slowNote)
        if (main && !isGone(main)) {
          const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null
          component = set ? set.name : main.name
          componentKey = set ? set.id : main.id
          if (!main.remote) localId = main.id
        }
      }
      // The copy may have been deleted while Figma was asked about its component.
      if (isGone(owner)) continue
      const key = `${noteAreaNode(owner).id}|${componentKey}`
      const note = byKey.get(key)
      if (note) note.owners.push(owner)
      else byKey.set(key, { key, owners: [owner], component, localId })
    } catch (e) {
      if (!isGone(owner)) throw e
    }
  }
  return Array.from(byKey.values())
}

/** Fonts and library tokens being loaded for notes picked up on opening; the notes are left as they are meanwhile. */
let notesPrep: Promise<void> | null = null

function prepareNotes(): void {
  if (notesPrep) return
  notesPrep = Promise.all([loadNoteFonts(), loadNoteTokens()])
    .then(
      () => undefined,
      () => undefined,
    )
    .then(() => {
      notesPrep = null
      if (closed) return
      pending.any = true
      scheduleLive()
    })
}

/** The notes to draw now, each with the copies that still exist, are visible and belong to a shown frame. */
function liveNotes(): { note: Note; owners: SceneNode[] }[] {
  if (!noteFonts) return []
  const live = livePinned()
  const out: { note: Note; owners: SceneNode[] }[] = []
  instanceNotes = instanceNotes.filter((n) => {
    n.owners = n.owners.filter((o) => !isGone(o))
    return n.owners.length > 0
  })
  for (const note of instanceNotes) {
    const owners = note.owners.filter((o) => {
      try {
        return live.some((p) => related(p, o)) && isShown(o) && !!o.absoluteBoundingBox
      } catch (e) {
        return false
      }
    })
    if (owners.length) out.push({ note, owners })
  }
  return out
}

const rectOfBox = (b: { x: number; y: number; width: number; height: number }): Rect => ({ x: b.x, y: b.y, w: b.width, h: b.height })

/** A solid paint, bound to a OneUI colour when the tokens are there. */
function notePaint(color: RGB, variable: Variable | null, opacity = 1): SolidPaint {
  const paint: SolidPaint = { type: 'SOLID', color, opacity }
  return variable ? figma.variables.setBoundVariableForPaint(paint, 'color', variable) : paint
}

/** The connector, as in the touch target warning: the note's colour, 3 wide, rounded bends. */
function styleLine(v: VectorNode): void {
  v.fills = []
  v.strokes = [notePaint(NOTE.line, noteTokens ? noteTokens.fill : null)]
  v.strokeWeight = NOTE.lineWeight
  v.strokeCap = 'ROUND'
  v.strokeJoin = 'ROUND'
  v.cornerRadius = NOTE.lineRadius
}

function newVector(frame: FrameNode, tag: string): VectorNode {
  const v = figma.createVector()
  v.setSharedPluginData(SHARED, KEY_FOR, tag)
  // Lines go under the notes: insert at the bottom of the overlay.
  frame.insertChild(0, v)
  styleLine(v)
  ownIds.add(v.id)
  return v
}

/** What the note looks like now (OneUI tokens or fixed values): a note drawn with another look is restyled. */
const styleSig = () => (noteTokens ? 'tokens' : 'fixed')

/** The note's frame and text colours and spacing: OneUI tokens when the file has them, else the same values fixed. */
function styleBox(box: FrameNode, text: TextNode | null): void {
  box.layoutMode = 'VERTICAL'
  box.counterAxisSizingMode = 'FIXED'
  box.primaryAxisSizingMode = 'AUTO' // the height follows the text
  box.paddingLeft = box.paddingRight = NOTE.padX
  box.paddingTop = box.paddingBottom = NOTE.padY
  const t = noteTokens
  if (t && t.padX) {
    box.setBoundVariable('paddingLeft', t.padX)
    box.setBoundVariable('paddingRight', t.padX)
  }
  if (t && t.padY) {
    box.setBoundVariable('paddingTop', t.padY)
    box.setBoundVariable('paddingBottom', t.padY)
  }
  box.cornerRadius = NOTE.radius
  box.fills = [notePaint(NOTE.fill, t ? t.fill : null)]
  box.clipsContent = false
  // Bound to the token, the colour carries its own transparency; the measured 78.5 % is only for the fixed colour.
  if (text) text.fills = [notePaint(NOTE.text, t ? t.text : null, t ? 1 : NOTE.textOpacity)]
}

function newNote(frame: FrameNode, fonts: { regular: FontName; bold: FontName }, key: string): NoteDrawn {
  const box = figma.createFrame()
  frame.appendChild(box)
  box.setSharedPluginData(SHARED, KEY_FOR, `note:${key}`)
  box.layoutMode = 'VERTICAL'
  box.resize(NOTE.width, 40)
  const text = figma.createText()
  box.appendChild(text)
  text.fontName = fonts.regular
  text.fontSize = NOTE.size
  text.lineHeight = { unit: 'PIXELS', value: NOTE.lineHeight }
  styleBox(box, text)
  ownIds.add(box.id)
  ownIds.add(text.id)
  return { box, text, lines: [], arrows: [], sig: '', textSig: '', styled: styleSig() }
}

/** The note's words, with the component's name in bold and underlined, and linked when it is in this file. */
function writeNoteText(text: TextNode, n: Note, fonts: { regular: FontName; bold: FontName }): void {
  const full = `${NOTE_LEAD}${n.component}.`
  text.characters = full
  // A fixed width, the note's inside width, with the height following the text. ("Fill container" is not
  // relied on: a new text layer can keep its own tiny width, which wraps the text one letter per line.)
  const box = text.parent && text.parent.type === 'FRAME' ? (text.parent as FrameNode) : null
  const measured = box ? box.width - box.paddingLeft - box.paddingRight : NaN
  const inside = isFinite(measured) && measured > 0 ? measured : NOTE.width - 2 * NOTE.padX
  text.resize(Math.max(1, inside), Math.max(1, text.height))
  text.textAutoResize = 'HEIGHT'
  text.setRangeFontName(0, full.length, fonts.regular)
  text.setRangeTextDecoration(0, full.length, 'NONE')
  text.setRangeHyperlink(0, full.length, null)
  const start = NOTE_LEAD.length
  const end = start + n.component.length
  const name = () => {
    if (end <= start) return
    text.setRangeFontName(start, end, fonts.bold)
    text.setRangeTextDecoration(start, end, 'UNDERLINE')
    if (n.localId) text.setRangeHyperlink(start, end, { type: 'NODE', value: n.localId })
  }
  name()
  // The library's text style (body/XS/low), when it is there. Applying it resets the whole text, so the
  // component's name is made bold, underlined and linked again afterwards.
  const style = noteTokens ? noteTokens.style : null
  if (style) {
    text
      .setTextStyleIdAsync(style.id)
      .then(() => {
        if (isGone(text) || text.characters !== full) return
        name()
        // The style's line height changes the note's height: place the notes again.
        lastOwnWrite = Date.now()
        pending.any = true
        scheduleLive()
      })
      .catch(() => {
        // The note keeps the same values, set directly.
      })
  }
}

function setPath(v: VectorNode, pts: readonly Point[]): void {
  const minX = Math.min(...pts.map((p) => p.x))
  const minY = Math.min(...pts.map((p) => p.y))
  v.vectorPaths = [{ windingRule: 'NONE', data: pts.map((p, i) => `${i ? 'L' : 'M'} ${p.x - minX} ${p.y - minY}`).join(' ') }]
  v.x = minX - overlayOrigin.x
  v.y = minY - overlayOrigin.y
}

function removeNodes(nodes: readonly SceneNode[]): void {
  for (const n of nodes) {
    try {
      if (!isGone(n)) n.remove()
    } catch (e) {
      // already gone
    }
    retire(n.id)
  }
}

function dropNote(key: string): void {
  const d = noteDrawn.get(key)
  if (!d) return
  removeNodes([d.box, ...d.lines, ...d.arrows])
  retire(d.text.id)
  noteDrawn.delete(key)
}

/** Fonts loaded for notes picked up from other sessions, and notes whose fonts could not be loaded. */
const loadedTextFonts = new Set<string>()
const unloadableNotes = new Set<string>()

/** True when every font the text uses now is loaded, so its words can be rewritten. */
function textReady(text: TextNode): boolean {
  try {
    if (text.characters.length === 0) return true
    const fonts = text.getRangeAllFontNames(0, text.characters.length)
    return fonts.every((f) => loadedTextFonts.has(`${f.family}/${f.style}`) || (noteFonts !== null && [noteFonts.regular, noteFonts.bold].some((n) => n.family === f.family && n.style === f.style)))
  } catch (e) {
    return true
  }
}

function loadTextFonts(text: TextNode, key: string): void {
  if (unloadableNotes.has(key)) return
  let fonts: FontName[] = []
  try {
    fonts = text.getRangeAllFontNames(0, text.characters.length)
  } catch (e) {
    return
  }
  Promise.all(fonts.map((f) => figma.loadFontAsync(f).then(() => loadedTextFonts.add(`${f.family}/${f.style}`))))
    .then(() => {
      pending.any = true
      scheduleLive()
    })
    .catch(() => {
      // Not installed here: the note keeps the words it has.
      unloadableNotes.add(key)
    })
}

/** Every layer of a drawn note that sits directly in the overlay. */
const noteParts = (d: NoteDrawn): SceneNode[] => [d.box, ...d.lines, ...d.arrows]

/** The other frames on the page that a note must not cover (screens next to this one, say). */
function noteObstacles(areas: Set<string>): Rect[] {
  const out: Rect[] = []
  for (const n of figma.currentPage.children) {
    try {
      if (areas.has(n.id) || !n.visible || n.getPluginData(KEY_OVERLAY)) continue
      const b = n.absoluteBoundingBox
      if (b) out.push(rectOfBox(b))
    } catch (e) {
      // a layer deleted meanwhile
    }
  }
  return out
}

/** Brings the drawn notes in line with the notes that should show. Returns true when anything was written. */
function drawNotes(frame: FrameNode): boolean {
  let wrote = false
  // Still loading their fonts and colours: the notes on the page stay exactly as they are until then.
  if (notesPrep && instanceNotes.length) return false
  const fonts = noteFonts
  const want = fonts ? liveNotes() : []
  // The note's colours mean "warning" through these modes, set once on the targets layer that holds the notes.
  // Checked against what is really on the layer, so undo or a teammate taking them away puts them back. What Figma
  // reports right after setting them is remembered: if it lists a library collection under another id, they are not
  // set again on every pass.
  if (want.length && noteTokens) {
    let now = ''
    try {
      now = JSON.stringify(frame.explicitVariableModes || {})
    } catch (e) {
      now = ''
    }
    if (now !== modesSeen) {
      for (const m of noteTokens.modes) {
        try {
          const set = frame.explicitVariableModes || {}
          if (set[m.collection.id] !== m.modeId) {
            frame.setExplicitVariableModeForCollection(m.collection, m.modeId)
            wrote = true
          }
        } catch (e) {
          // This mode cannot be set here: the note keeps the colours it has.
        }
      }
      try {
        modesSeen = JSON.stringify(frame.explicitVariableModes || {})
      } catch (e) {
        modesSeen = now
      }
    }
  }
  const seen = new Set<string>()
  const ins: NoteIn[] = []
  const areas = new Set<string>()
  for (const { note, owners } of want) {
    if (!fonts) break
    let d = noteDrawn.get(note.key)
    if (d && (isGone(d.text) || noteParts(d).some((x) => isGone(x) || x.parent !== frame))) {
      dropNote(note.key)
      d = undefined
    }
    if (!d) {
      d = newNote(frame, fonts, note.key)
      noteDrawn.set(note.key, d)
      wrote = true
    }
    // A note picked up from another session, or drawn before the tokens were found, gets the current look.
    if (d.styled !== styleSig()) {
      styleBox(d.box, d.text)
      for (const v of [...d.lines, ...d.arrows]) styleLine(v)
      d.styled = styleSig()
      d.textSig = ''
      wrote = true
    }
    const textSig = `${note.component}|${note.localId}`
    if (d.textSig !== textSig && !textReady(d.text)) {
      // A note drawn by another session may use a font not loaded here yet: load it, then draw again.
      loadTextFonts(d.text, note.key)
    } else if (d.textSig !== textSig) {
      writeNoteText(d.text, note, fonts)
      d.box.name = `Touch target note · ${note.component}`
      d.textSig = textSig
      wrote = true
    }
    seen.add(note.key)
    // Every copy goes to the placement, which points the one connector at the copy nearest to the note.
    const copies = owners
      .map((o) => rectOfBox(o.absoluteBoundingBox as { x: number; y: number; width: number; height: number }))
      .sort((p, q) => p.y - q.y || p.x - q.x)
    const shown = copies.slice(0, MAX_ARROWS)
    while (d.lines.length < shown.length) {
      const i = d.lines.length
      d.lines.push(newVector(frame, `line:${note.key}:${i}`))
      d.arrows.push(newVector(frame, `arrow:${note.key}:${i}`))
      wrote = true
    }
    while (d.lines.length > shown.length) {
      removeNodes([d.lines.pop() as VectorNode, d.arrows.pop() as VectorNode])
      d.sig = ''
      wrote = true
    }
    const area = noteAreaNode(note.owners[0])
    areas.add(area.id)
    const ab = area.absoluteBoundingBox
    ins.push({ id: note.key, targets: copies, area: ab ? rectOfBox(ab) : copies[0], w: d.box.width, h: d.box.height })
  }
  for (const o of placeNotes(ins, noteObstacles(areas), NOTE.gap)) {
    const d = noteDrawn.get(o.id) as NoteDrawn
    const sig = JSON.stringify([o.box.x, o.box.y, o.lines, o.arrows, overlayOrigin])
    if (d.sig === sig) continue
    d.box.x = o.box.x - overlayOrigin.x
    d.box.y = o.box.y - overlayOrigin.y
    o.lines.forEach((l, i) => setPath(d.lines[i], l))
    o.arrows.forEach((l, i) => setPath(d.arrows[i], l))
    d.sig = sig
    wrote = true
  }
  Array.from(noteDrawn.keys()).forEach((key) => {
    if (!seen.has(key)) {
      dropNote(key)
      wrote = true
    }
  })
  return wrote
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
  /** Already had a container from an earlier Add. */
  already: number
  alreadyBigEnough: number
  insideInstance: number
  notPossible: number
  /** Free-positioned and too close to a neighbour: a container would overlap it. */
  noRoom: number
  /** Could not be wrapped; the layer is back as it was. */
  failed: number
  /** Could not be wrapped AND could not be put back: the designer must undo. */
  broken: number
  /** Wrapped, but Figma refused a fill / hug setting. */
  sizingLost: number
  /** The first error Figma gave, for the message. */
  reason: string
  /** The layers that were skipped because they are part of a component instance. */
  locked: SceneNode[]
}

function canHoldWrapper(parent: BaseNode | null): parent is BaseNode & ChildrenMixin {
  if (!parent) return false
  return (
    parent.type === 'FRAME' ||
    isSlot(parent) ||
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

/** Sets fill / hug / fixed on both axes. Returns false when Figma refused one of them, so the caller can say so. */
function setSizing(node: SceneNode, h: Sizing, v: Sizing): boolean {
  if (!('layoutSizingHorizontal' in node)) return true
  let ok = true
  // Each setter has its own preconditions (hug needs an auto-layout frame or text), so try them one by one.
  try {
    if (node.layoutSizingHorizontal !== h) node.layoutSizingHorizontal = h
  } catch (e) {
    ok = false
  }
  try {
    if (node.layoutSizingVertical !== v) node.layoutSizingVertical = v
  } catch (e) {
    ok = false
  }
  return ok
}

/** True for a layer that is neither rotated nor flipped. Wrapping moves anything else. */
function isUpright(node: SceneNode): boolean {
  if (!('relativeTransform' in node)) return true
  const t = node.relativeTransform
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-4
  return near(t[0][0], 1) && near(t[0][1], 0) && near(t[1][0], 0) && near(t[1][1], 1)
}

async function applyContainers(found: Found[], roots: readonly SceneNode[]): Promise<ApplyResult> {
  const res: ApplyResult = { wrapped: 0, already: 0, alreadyBigEnough: 0, insideInstance: 0, notPossible: 0, noRoom: 0, failed: 0, broken: 0, sizingLost: 0, reason: '', locked: [] }
  // Wrapping inside a main component changes every copy of it. Only do that when the
  // designer selected the component (or something in it) on purpose.
  const inMain = (n: BaseNode | null): boolean => {
    for (let p = n; p; p = p.parent) if (p.type === 'COMPONENT') return true
    return false
  }
  const mainSelected = roots.some((r) => !isGone(r) && inMain(r))
  // In a frame without auto layout nothing makes room: a container there simply lies on
  // top of whatever is next to it. So first see where each container would land.
  const wanted: (Rect | null)[] = found.map((f) => {
    try {
      const b = f.wrapper ? f.wrapper.absoluteBoundingBox : f.node.absoluteBoundingBox
      if (!b) return null
      const r = { x: b.x, y: b.y, w: b.width, h: b.height }
      return f.wrapper ? r : expand(r, minFor(f.node))
    } catch (e) {
      return null
    }
  })
  const holds = (outer: SceneNode, inner: SceneNode): boolean => {
    try {
      for (let p = inner.parent; p; p = p.parent) if (p === outer || p.id === outer.id) return true
    } catch (e) {
      // a layer deleted meanwhile
    }
    return false
  }
  const crowded = (i: number): boolean => {
    const mine = wanted[i]
    if (!mine) return false
    for (let j = 0; j < wanted.length; j++) {
      const other = wanted[j]
      if (j === i || !other) continue
      // A layer inside another tappable layer (a remove button in a chip) is meant to overlap it.
      if (contains(other, mine) || contains(mine, other)) continue
      if (overlapArea(mine, other) <= 0) continue
      // The same holds when the inner layer's target pokes out of the outer one (a 16 px button at the edge of a 28 px chip).
      if (holds(found[i].node, found[j].node) || holds(found[j].node, found[i].node)) continue
      return true
    }
    return false
  }
  for (let i = 0; i < found.length; i++) {
    // On a very large frame this loop runs for a while: let Figma breathe now and then.
    if (i > 0 && i % 40 === 0) await breathe()
    const f = found[i]
    const node = f.node
    if (isGone(node)) continue
    if (f.wrapper) {
      res.already++
      continue
    }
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
      res.locked.push(node)
      continue
    }
    const parent = node.parent
    if (
      node.type === 'COMPONENT' ||
      !canHoldWrapper(parent) ||
      !('layoutPositioning' in node) ||
      !('layoutSizingHorizontal' in node) ||
      isGrid(parent) ||
      !isUpright(node)
    ) {
      res.notPossible++
      continue
    }

    const direction = flowDirection(parent)
    const flow = direction !== null && node.layoutPositioning === 'AUTO'
    if (!flow && crowded(i)) {
      res.noRoom++
      continue
    }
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

      let sized = true
      if (flow) {
        // A layer that filled its parent: the container fills, and the layer fills the container.
        sized = setSizing(wrapper, saved.h === 'FILL' ? 'FILL' : 'HUG', saved.v === 'FILL' ? 'FILL' : 'HUG') && sized
        sized = setSizing(node, saved.h, saved.v) && sized
      } else {
        // Free-positioned layer: grow the container around it so the layer stays where it was.
        sized = setSizing(node, saved.h, saved.v) && sized
        if (saved.abs) wrapper.layoutPositioning = 'ABSOLUTE'
        // Constraints only mean something inside a frame; on the page or in a section there is nothing to pin to.
        if (saved.c && (parent.type === 'FRAME' || parent.type === 'COMPONENT' || isSlot(parent))) wrapper.constraints = saved.c
        wrapper.x = x - (wrapper.width - w) / 2
        wrapper.y = y - (wrapper.height - h) / 2
      }
      writeData(wrapper, KEY_WRAPPER, JSON.stringify(saved))
      res.wrapped++
      if (!sized) res.sizingLost++
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e)
      // A slot in a nested instance can be closed to changes after all: that is "inside an instance", not a fault.
      const refused = inSlotOfInstance(node) && /instance/i.test(why)
      if (!refused && !res.reason) res.reason = why
      // Put the layer back exactly as it was and drop the half-built container.
      let restored = true
      try {
        if (wrapper && !wrapper.removed) {
          if (node.parent === wrapper) {
            parent.insertChild(index, node)
            restore(node, saved, flow, saved.abs, x, y)
          }
          wrapper.remove()
        }
      } catch (e2) {
        restored = false
      }
      if (!restored) res.broken++
      else if (refused) {
        res.insideInstance++
        res.locked.push(node)
      } else res.failed++
    }
  }
  return res
}

/**
 * Puts a layer back the way it was before it was wrapped. `flow` and `abs` describe where
 * it sits NOW (in an auto-layout flow, or absolutely placed inside one), which may differ
 * from when it was wrapped. Returns false when a size setting could not be put back.
 */
function restore(node: SceneNode, saved: Saved, flow: boolean, abs: boolean, x: number, y: number): boolean {
  if (flow) return setSizing(node, saved.h, saved.v)
  if (abs && 'layoutPositioning' in node) node.layoutPositioning = 'ABSOLUTE'
  // Outside an auto-layout flow nothing can "fill": fall back to a fixed size there.
  const sized = setSizing(node, saved.h === 'FILL' ? 'FIXED' : saved.h, saved.v === 'FILL' ? 'FIXED' : saved.v)
  if (saved.c && 'constraints' in node && node.parent && (node.parent.type === 'FRAME' || node.parent.type === 'COMPONENT' || isSlot(node.parent))) node.constraints = saved.c
  node.x = x
  node.y = y
  return sized
}

/** Makes containers already in place follow the platform their layer uses now. */
function syncContainers(roots: readonly SceneNode[]): { changed: number; stuck: number } {
  const res = { changed: 0, stuck: 0 }
  const visit = (n: SceneNode) => {
    if (isWrapper(n) && n.children.length === 1 && !lockedInInstance(n)) {
      const child = n.children[0]
      const min = minFor(child)
      if (n.minWidth !== min || n.minHeight !== min) {
        try {
          // In an auto-layout flow the parent places the container. Anywhere else it grows from
          // its corner, which would drag the layer along: note where the layer is, and move the
          // container so the layer ends up exactly there again.
          const free = !(flowDirection(n.parent) !== null && n.layoutPositioning === 'AUTO')
          const at = free ? { x: n.x + child.x, y: n.y + child.y } : null
          n.minWidth = min
          n.minHeight = min
          if (at) {
            n.x += at.x - (n.x + child.x)
            n.y += at.y - (n.y + child.y)
          }
          res.changed++
        } catch (e) {
          // A minimum size needs auto layout; someone removed it from this container.
          res.stuck++
        }
      }
    }
    if ('children' in n) n.children.forEach(visit)
  }
  roots.forEach((r) => {
    if (isGone(r)) return
    if (isWrapper(r.parent)) visit(r.parent)
    else visit(r)
  })
  return res
}

interface RemoveResult {
  removed: number
  /** Holds more than one layer now: left alone. */
  kept: number
  /** Inside a component instance: only the main component can change. */
  insideInstance: number
  /** Removed, but the layer could not be put back exactly. */
  notRestored: number
  /** Could not be taken apart at all. */
  failed: number
  /** Empty containers cleared away. */
  empty: number
  reason: string
}

async function removeContainers(roots: readonly SceneNode[]): Promise<RemoveResult> {
  const wrappers: FrameNode[] = []
  const visit = (n: SceneNode) => {
    if (isWrapper(n)) wrappers.push(n)
    if ('children' in n) n.children.forEach(visit)
  }
  roots.forEach((r) => {
    if (isGone(r)) return
    // A selected layer may itself sit inside a container.
    if (isWrapper(r.parent)) wrappers.push(r.parent)
    visit(r)
  })

  const res: RemoveResult = { removed: 0, kept: 0, insideInstance: 0, notRestored: 0, failed: 0, empty: 0, reason: '' }
  const note = (e: unknown) => {
    if (!res.reason) res.reason = e instanceof Error ? e.message : String(e)
  }
  const seen = new Set<string>()
  let steps = 0
  for (const wrapper of wrappers) {
    if (++steps % 40 === 0) await breathe()
    if (isGone(wrapper) || seen.has(wrapper.id)) continue
    seen.add(wrapper.id)
    const parent = wrapper.parent
    if (!parent) continue
    if (lockedInInstance(wrapper)) {
      res.insideInstance++
      continue
    }
    if (wrapper.children.length === 0) {
      wrapper.remove()
      res.empty++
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
      saved = JSON.parse(readData(wrapper, KEY_WRAPPER)) as Saved
      if (!saved || typeof saved !== 'object') throw new Error('unreadable')
    } catch (e) {
      // Older or edited data: go by how the container is sized now.
      saved = {
        h: wrapper.layoutSizingHorizontal === 'FILL' ? 'FILL' : child.type === 'TEXT' ? 'HUG' : 'FIXED',
        v: wrapper.layoutSizingVertical === 'FILL' ? 'FILL' : child.type === 'TEXT' ? 'HUG' : 'FIXED',
        flow: false,
        abs: false,
        c: null,
      }
    }
    // Go by where the container sits NOW: the designer may have moved it or changed the parent's layout since.
    const dir = flowDirection(parent)
    const flowNow = dir !== null && wrapper.layoutPositioning === 'AUTO'
    const absNow = dir !== null && wrapper.layoutPositioning === 'ABSOLUTE'
    const x = wrapper.x + child.x
    const y = wrapper.y + child.y
    const index = parent.children.indexOf(wrapper)
    try {
      parent.insertChild(index, child)
    } catch (e) {
      // A slot in a nested instance can be closed to changes after all: the same answer Add gives.
      if (inSlotOfInstance(wrapper) && /instance/i.test(e instanceof Error ? e.message : String(e))) {
        res.insideInstance++
        continue
      }
      note(e)
      res.failed++
      continue
    }
    let exact = true
    try {
      exact = restore(child, saved, flowNow, absNow, x, y)
    } catch (e) {
      note(e)
      exact = false
    }
    try {
      // The layer is out, so the container goes whatever happened above: never leave an empty shell.
      if (!isGone(wrapper)) wrapper.remove()
    } catch (e) {
      note(e)
    }
    if (exact) res.removed++
    else res.notRestored++
  }
  return res
}

// ---------------------------------------------------------------------------
// Marking
// ---------------------------------------------------------------------------

/**
 * What an action has to say. `shown` goes in the panel: only something the designer has to act on, or a
 * problem. `log` is the full result (what was done, what was skipped): kept out of the panel, as the designer
 * asked, but still sent with the state for anyone looking at the plugin's messages.
 */
interface Said {
  shown: string
  log: string
}
const problem = (text: string): Said => ({ shown: text, log: text })
const done = (log: string, problems: readonly string[] = []): Said => ({ shown: problems.join(' '), log: [log].concat(problems).join(' ') })

/**
 * Touch target on, off or auto for the selection. What it applies to follows Figma's own rule:
 * - on a main component or a set of variants: every copy follows (as with any change to a main component);
 *   a copy with its own choice keeps it, as an override does;
 * - on anything else (a copy, a wrapper frame, a group, a layer inside a copy): that layer only.
 */
async function setTarget(value: 'yes' | 'no' | ''): Promise<Said> {
  const picked = currentSelection()
  if (!picked.length) return problem('Select a layer first.')
  // A touch-target container is the plugin's own frame, not a layer of the design.
  const sel = picked.filter((n) => !isWrapper(n))
  if (!sel.length) return problem(picked.length === 1 ? 'That is a touch-target container. Select the layer inside it.' : 'Those are touch-target containers. Select the layers inside them.')

  loadComponentMarks() // start from what is stored: a teammate may have added to it
  let layers = 0
  let refused = 0
  const components: string[] = []
  let registryChanged = false
  for (const n of sel) {
    try {
      if (isMain(n)) {
        const c = await componentOf(n)
        if (!c) {
          refused++
          continue
        }
        // A choice stored on the main component's own layer (by an earlier version) would hide this one.
        if (readData(n, KEY_MARK)) writeData(n, KEY_MARK, '')
        // Its own key: a variant's choice stays with that variant, a set's with the whole set.
        const key = c.keys[0]
        if (value) componentMarks[key] = value
        else delete componentMarks[key]
        registryChanged = true
        // A variant is named with its set, as a designer says it: Button (Type=Text).
        const name = n.type === 'COMPONENT' && n.parent && n.parent.type === 'COMPONENT_SET' ? `${n.parent.name} (${n.name})` : n.name
        if (components.indexOf(name) < 0) components.push(name)
      } else {
        writeData(n, KEY_MARK, value)
        layers++
        // An earlier version could set "every copy" from a copy of a library component, whose main is never on
        // a page here. Auto on such a copy clears that choice, the way it was made.
        if (!value && Object.keys(componentMarks).length) {
          const c = await componentOf(n)
          if (c && c.remote && c.keys.some((k) => componentMarks[k])) {
            for (const k of c.keys) delete componentMarks[k]
            registryChanged = true
            if (components.indexOf(c.name) < 0) components.push(c.name)
          }
        }
      }
    } catch (e) {
      if (isGoneError(e)) continue
      refused++
    }
  }
  if (registryChanged) {
    writeData(figma.root, KEY_COMPONENTS, JSON.stringify(componentMarks))
    componentMarksRaw = ''
    loadComponentMarks()
  }
  if (!layers && !components.length) return problem('Figma did not allow that change.')
  const issues: string[] = []
  if (refused) issues.push(`${refused} could not be changed.`)
  if (value === 'yes') {
    // A line, or anything else with no width or height, has no area to draw a target around.
    const flat = sel.filter((n) => !isMain(n) && !(n.width > 0 && n.height > 0)).length
    if (flat) issues.push(`${flat} ${flat === 1 ? 'has' : 'have'} no width or height, so no target can be drawn for ${flat === 1 ? 'it' : 'them'}.`)
  }
  const what = [layers ? `${layers} layer${layers === 1 ? '' : 's'}` : '', components.length ? `every copy of "${components.join('", "')}" in this file` : ''].filter(Boolean).join(' and ')
  const verb = value === 'yes' ? 'Touch target on for' : value === 'no' ? 'Touch target off for' : 'Back to auto for'
  return done(`${verb} ${what}.`, issues)
}

/**
 * What the picker shows for one layer: the choice that layer carries ('' for auto).
 * - a main component: what its copies follow (its entry for every copy; an older choice on its own layer only if
 *   it has none);
 * - a copy of a library component: its own choice, else a choice an earlier version made for every copy of it
 *   (it can only be cleared from a copy);
 * - anything else: its own choice.
 */
function chosenFor(node: SceneNode, c: { keys: string[]; remote: boolean } | null): string {
  if (isMain(node)) {
    const forCopies = c && c.keys.length ? componentMarks[c.keys[0]] : undefined
    if (forCopies) return forCopies
  }
  const own = readData(node, KEY_MARK)
  if (own === 'yes' || own === 'no') return own
  if (!isMain(node) && c && c.remote) for (const k of c.keys) if (componentMarks[k]) return componentMarks[k]
  return ''
}

// ---------------------------------------------------------------------------
// Panel wiring
// ---------------------------------------------------------------------------

let overlayOn = false

type Verdict = 'tappable' | 'not tappable'

/** What the panel needs to know about the selected layer. */
async function selectedState() {
  const blank = {
    count: 0,
    /** 'yes' | 'no' | '' for the selection, or 'mixed' when the selected layers differ. */
    mark: '',
    /** What the plugin decides on its own, before any choice made for this one layer. */
    auto: 'not tappable' as Verdict,
    sizeCount: 0,
    /** The platform picked on the layer itself ('' when it follows what is around it, 'mixed' when layers differ). */
    platform: '',
    /** The platform it follows when nothing is picked on it. */
    platformAuto: DEFAULT_PLATFORM,
    sizes: SIZES,
    /** What the Show / Hide button does now: 'show' or 'hide'. */
    targets: (overlayOn ? 'hide' : 'show') as 'show' | 'hide',
  }
  try {
    loadComponentMarks()
    forgetCollections(3000)
    const sel = currentSelection()
    const first = sel[0]
    // The Size picker works on the selection, or on the pinned frame when nothing is selected.
    const sizeTargets = await sizeRoots()
    const sizeFirst = sizeTargets[0]
    const state = { ...blank, count: sel.length, sizeCount: sizeTargets.length, targets: targetsAction() }
    // Looking at a huge selection layer by layer would be slow: beyond this many, the first ones speak for all.
    const some = <T>(list: T[]) => list.slice(0, 200)
    if (sizeFirst) {
      const picks = some(sizeTargets).map((n) => ownPlatform(n))
      state.platform = picks.every((v) => v === picks[0]) ? picks[0] : 'mixed'
      state.platformAuto = inheritedPlatform(sizeFirst)
    }
    if (!first) return state
    // The picker: what the selected layers carry, and what the plugin decides for them on auto.
    // A copy is only asked which component it comes from when some choice is stored for a component.
    const anyComponentMarks = Object.keys(componentMarks).length > 0
    const infoOf = async (n: SceneNode) => (isMain(n) || anyComponentMarks ? componentOf(n) : null)
    const marks: string[] = []
    for (const n of some(sel)) marks.push(chosenFor(n, await infoOf(n)))
    state.mark = marks.every((v) => v === marks[0]) ? marks[0] : 'mixed'
    // For a main component, "auto" is what its copies get without its own choice. A set is judged by its
    // first variant's build alone: neither the set's choice nor that variant's own counts.
    const sample = first.type === 'COMPONENT_SET' ? first.children.filter((n) => n.type === 'COMPONENT')[0] || first : first
    const ignore: string[] = []
    if (isMain(first)) {
      const own = await componentOf(first)
      if (own) ignore.push(own.keys[0])
      if (sample !== first) {
        const v = await componentOf(sample)
        if (v) ignore.push(v.keys[0])
      }
    }
    state.auto = (await autoReason(sample, anyComponentMarks, ignore)) ? 'tappable' : 'not tappable'
    return state
  } catch (e) {
    // The selected layer was deleted while we were asking about it: there is nothing selected to describe.
    if (isGoneError(e)) {
      try {
        return { ...blank, targets: targetsAction() }
      } catch (e2) {
        return blank
      }
    }
    throw e
  }
}

async function sizeRoots(): Promise<SceneNode[]> {
  const sel = currentSelection()
  if (sel.length) return sel
  return livePinned()
}

async function setPlatform(value: Platform | ''): Promise<Said> {
  const targets = await sizeRoots()
  if (!targets.length) return problem('Select a frame first.')
  let changedCount = 0
  const changed: SceneNode[] = []
  for (const n of targets) {
    try {
      writeData(n, KEY_PLATFORM, value)
      changed.push(n)
      changedCount++
    } catch (e) {
      // Counted below.
    }
  }
  if (!changedCount) return problem('Figma did not allow that change.')
  const refused = targets.length - changedCount
  const sync = syncContainers(changed)
  const resized = sync.changed ? ` ${sync.changed} container${sync.changed === 1 ? '' : 's'} resized.` : ''
  const issues: string[] = []
  if (sync.stuck) issues.push(`${sync.stuck} container${sync.stuck === 1 ? '' : 's'} could not be resized: auto layout was removed from ${sync.stuck === 1 ? 'it' : 'them'}.`)
  if (refused) issues.push(`${refused} selected layer${refused === 1 ? '' : 's'} could not be changed.`)
  const where = namesOf(changed)
  const one = changed.length === 1
  if (!value) {
    const follows = inheritedPlatform(changed[0]) === 'ios' ? 'iOS' : 'Android'
    return done(`${where} now ${one ? 'follows what is around it' : 'follow what is around them'}: ${follows}.${resized}`, issues)
  }
  const holdsLayers = changed.some((n) => 'children' in n && n.children.length > 0)
  const first = `${where} now ${one ? 'uses' : 'use'} ${value === 'ios' ? 'iOS' : 'Android'} targets (${SIZES[value]}).`
  // True whatever is nested inside: a layer further down with its own pick keeps it.
  return done(`${first}${holdsLayers ? ' Layers inside follow, unless they have their own pick.' : ''}${resized}`, issues)
}

const join = (a: string | undefined, b: string) => (a ? `${a} ${b}` : b)
/**
 * The frames the panel's "Nothing tappable found in…" is about, while it is shown, so it is
 * cleared when something tappable appears in one of them (and not because another frame has targets).
 */
let nothingIn: Set<string> | null = null

/**
 * `message` undefined keeps whatever the panel is showing; a string replaces it.
 * `mode` and `careful` say how much to look at again; a plain move uses the lightest.
 * `ifNothing` is added to the message when the scan finds nothing tappable.
 */
async function refresh(said?: string | Said, mode: ScanMode = 'full', careful = true, ifNothing?: string): Promise<Scan | null> {
  let message = typeof said === 'object' ? said.shown : said
  let log = typeof said === 'object' ? said.log : said
  // What the plugin adds on its own (a frame gone, nothing tappable, Figma slow) is shown and logged.
  const add = (text: string) => {
    message = join(message, text)
    log = join(log, text)
  }
  loadComponentMarks() // re-read each time: undo or a teammate may have changed it
  // Scanning is only needed while targets are on screen. The rest of the panel is cheap.
  let s: Scan | null = null
  if (overlayOn) {
    const started = epoch
    const count = pinned ? pinned.length : 1
    try {
      s = await scan(mode)
    } catch (e) {
      // A layer deleted while the scan was waiting. Look once more from scratch; a second failure is a real one.
      if (!isGoneError(e)) throw e
      cache = null
      s = await scan('full')
    }
    // The plugin was closed while the scan was waiting: nothing may be drawn or sent any more.
    if (closed) return null
    if (started !== epoch || !overlayOn) {
      // Targets were switched off, or the page changed, meanwhile: the scan is out of date and
      // drawing it would leave targets behind. The message of the action that asked is still shown.
      s = null
    } else {
      s.roots = s.roots.filter((r) => !isGone(r))
      if (!s.roots.length) {
        // The frame the targets were shown for is gone (deleted, cut, or on another page).
        instanceNotes = []
        overlayOn = false
        pinned = null
        cache = null
        epoch++
        removeOverlay(true)
        add(count === 1 ? 'That frame is gone, so its targets were hidden.' : 'Those frames are gone, so their targets were hidden.')
        s = null
      } else {
        syncOverlay(s, careful || mode !== 'fast')
        const ids = nothingIn
        if (!s.found.length && ifNothing) {
          add(ifNothing)
          nothingIn = new Set(s.roots.map((r) => r.id))
        } else if (ids && s.found.some((f) => isWithin(f.node, ids))) {
          // Something tappable has appeared since: "Nothing tappable found" is no longer true.
          nothingIn = null
          if (message === undefined) message = ''
        }
      }
    }
  }
  if (!overlayOn) nothingIn = null
  // Anything noted along the way (a slow answer from Figma, unreadable saved choices) is shown, never dropped.
  const noted = takeNotes()
  if (noted) add(noted)
  // A plain move changes nothing in the panel.
  if (mode === 'fast' && message === undefined) return s
  const selected = await selectedState()
  lastLabel = selected.targets
  figma.ui.postMessage({
    type: 'tt:state',
    message: message === undefined ? null : message,
    log: log === undefined ? null : log,
    overlayOn,
    selected,
  })
  // Looking at the selection can itself raise a note (Figma slow to answer): show it now, not with the next result.
  const late = takeNotes()
  if (late) figma.ui.postMessage({ type: 'tt:note', message: late })
  return s
}

/**
 * Drawn layers (targets, note parts) that ended up outside the overlay, dragged out by hand or left in a copy
 * of it: they belong to no one any more, so they go. Looked for only when the overlay is read again or hidden.
 */
function clearStrayParts(): void {
  let tagged: SceneNode[] = []
  try {
    tagged = figma.currentPage.findAllWithCriteria({ sharedPluginData: { namespace: SHARED, keys: [KEY_FOR] } }) as SceneNode[]
  } catch (e) {
    return
  }
  const frame = overlayRef && !isGone(overlayRef) ? overlayRef : null
  for (const n of tagged) {
    try {
      if (isGone(n) || (frame && (n.parent === frame || (n.parent && n.parent.parent === frame)))) continue
      // Inside a copy of the overlay: that copy goes as a whole when it is found.
      let inCopy = false
      for (let p = n.parent; p && p.type !== 'PAGE'; p = p.parent) if (p !== frame && isOverlayFrame(p)) inCopy = true
      if (inCopy) continue
      // A note's text is inside its note: it goes with it.
      if (n.parent && n.parent.type === 'FRAME' && (n.parent as FrameNode).getSharedPluginData(SHARED, KEY_FOR).indexOf('note:') === 0) continue
      // Only what this session drew and lost track of. A target or note copied into the design on purpose stays.
      if (!ownIds.has(n.id) && !retiredIds.has(n.id)) continue
      const id = n.id
      n.remove()
      retire(id)
    } catch (e) {
      // deleted meanwhile
    }
  }
}

/**
 * Picks up what is shown on this page from the overlay in the file: on opening the plugin, on changing page,
 * and when a teammate shows or hides targets. With no overlay on the page, nothing is shown.
 */
async function adoptFromPage(): Promise<void> {
  const page = figma.currentPage
  // Targets drawn by an older version become this version's: the screens they were on are shown again.
  let fromOld: SceneNode[] = []
  try {
    fromOld = convertOldOverlays()
  } catch (e) {
    fromOld = []
  }
  if (fromOld.length) {
    pinned = outermost(livePinned().concat(fromOld))
    overlayOn = true
    cache = null
    epoch++
  }
  const started = epoch
  const frames = overlaysOnPage()
  const readAs = frames.map((f) => `${f.id}=${f.getSharedPluginData(SHARED, KEY_STATE)}`).join('|')
  if (!frames.length) {
    if (fromOld.length) return // drawn by the next pass, in a layer of this version
    if (overlayOn || pinned || instanceNotes.length) {
      overlayOn = false
      pinned = null
      instanceNotes = []
      cache = null
      epoch++
      overlayRef = null
      drawn = new Map()
      noteDrawn = new Map()
    }
    return
  }
  // Copies of the overlay (two people at once, or undo) are read together; the first one is kept.
  const ids: string[] = []
  const saved = new Map<string, SavedState['notes'][0]>()
  for (const f of frames) {
    const st = readState(f)
    for (const id of st.pinned) if (ids.indexOf(id) < 0) ids.push(id)
    for (const n of st.notes) if (!saved.has(n.key)) saved.set(n.key, n)
  }
  const held: string[] = []
  const noAnswer = { none: true }
  const resolve = async (id: string): Promise<SceneNode | null> => {
    try {
      const n = await bounded<BaseNode | null | typeof noAnswer>(figma.getNodeByIdAsync(id), noAnswer, 8000, slowNote)
      // Figma did not answer in time: not known to be gone, so it stays in the file.
      if (n === noAnswer) {
        held.push(id)
        return null
      }
      const node = n as BaseNode | null
      if (!node || isGone(node) || node.type === 'PAGE' || node.type === 'DOCUMENT' || !isOnCurrentPage(node)) return null
      // A saved id that points into the overlay itself (damaged or hand-edited state) is not a frame of the design.
      if (isOverlayLayer(node as SceneNode)) return null
      return node as SceneNode
    } catch (e) {
      return null
    }
  }
  const roots: SceneNode[] = []
  for (const id of ids) {
    const n = await resolve(id)
    if (n) roots.push(n)
  }
  const restored: Note[] = []
  for (const n of Array.from(saved.values())) {
    const owners: SceneNode[] = []
    for (const id of n.owners) {
      const o = await resolve(id)
      if (o) owners.push(o)
    }
    if (owners.length) restored.push({ key: n.key, owners, component: n.component, localId: n.localId })
  }
  // The page changed, or something was shown or hidden, while Figma was being asked: this reading is out of date.
  if (closed || figma.currentPage !== page || epoch !== started) return
  // A teammate showed or hid something while this was being read: read again rather than act on old state.
  const nowFrames = overlaysOnPage()
  if (nowFrames.map((f) => `${f.id}=${f.getSharedPluginData(SHARED, KEY_STATE)}`).join('|') !== readAs) {
    pending.reload = true
    scheduleLive()
    return
  }
  const first = nowFrames[0]
  if (!first) return
  knownState = first.getSharedPluginData(SHARED, KEY_STATE)
  heldIds = held
  adoptFrame(first)
  clearStrayParts()
  for (const n of fromOld) if (!isGone(n) && roots.indexOf(n) < 0) roots.push(n)
  pinned = roots.length ? outermost(roots) : null
  overlayOn = roots.length > 0
  instanceNotes = overlayOn ? restored : []
  // Their fonts and colours load alongside: the panel and the targets do not wait for them.
  if (instanceNotes.length && !(noteFonts && noteTokensTried)) prepareNotes()
  cache = null
  epoch++
  // An overlay whose frames are all gone shows nothing: it is cleared away (unless Figma could not say).
  if (!overlayOn && !held.length) removeOverlay(true)
}

async function handle(msg: { type: string; [k: string]: unknown }): Promise<void> {
  // The targets layer was deleted (by hand, undo, a teammate's Hide) and the plugin has not caught up yet: that
  // Hide comes first, so it applies to what was shown before this press, not to what the press shows.
  if (msg.type !== 'tt:init' && overlayRef && isGone(overlayRef)) {
    pending.reload = false
    await adoptFromPage()
  }
  switch (msg.type) {
    case 'tt:init': {
      moveOldChoices()
      watchSelection()
      // Targets shown earlier (by anyone) are still on the page: take them over and bring them up to date.
      await adoptFromPage()
      await refresh('')
      break
    }
    case 'tt:adopt': {
      await adoptFromPage()
      await refresh(undefined, 'full', true)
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
      const selected = await selectedState()
      lastLabel = selected.targets
      figma.ui.postMessage({ type: 'tt:selected', selected })
      const noted = takeNotes()
      if (noted) figma.ui.postMessage({ type: 'tt:note', message: noted })
      break
    }
    case 'tt:overlay': {
      const action = targetsAction()
      // The button showed a label that is out of date (the selection changed a moment ago): do
      // nothing the designer did not ask for. Show the right label; the next press acts on it.
      if ((msg.expect === 'show' || msg.expect === 'hide') && msg.expect !== action) {
        await refresh()
        break
      }
      const sel = outermost(currentSelection())
      const live = livePinned()
      if (action === 'hide') {
        // Nothing selected: hide them all. Otherwise the shown frames the selection is in: all of them, since a
        // shown frame can end up inside another one (dragged there), and hiding only the inner one would change nothing.
        const hit = new Set<SceneNode>()
        const liveById = new Map(live.map((n) => [n.id, n] as [string, SceneNode]))
        for (const n of sel.slice(0, 500)) for (let p: BaseNode | null = n; p; p = p.parent) { const f = liveById.get(p.id); if (f) hit.add(f) }
        const keep = sel.length ? live.filter((p) => !hit.has(p)) : []
        if (!keep.length) {
          hideAll()
          await refresh('')
          break
        }
        const hidden = live.filter((p) => keep.indexOf(p) < 0)
        instanceNotes = instanceNotes.filter((n) => !n.owners.some((o) => !isGone(o) && hidden.some((p) => related(p, o))))
        pinned = keep
        cache = null
        epoch++
        await refresh(done(`Hidden on ${namesOf(hidden)}. Still shown on ${namesOf(keep)}.`))
        break
      }
      if (!sel.length) {
        await refresh('Select a frame first.')
        break
      }
      // Show: the selected frames join the ones already shown. Each stays until Hide is pressed for it.
      const liveIds = new Set(live.map((n) => n.id))
      const added = sel.filter((n) => !isWithin(n, liveIds))
      const first = !live.length
      pinned = outermost(live.concat(added))
      if (first) mainModeById.clear() // a fresh Show asks every component again
      overlayOn = true
      cache = null
      epoch++
      const nothing = `Nothing tappable found in ${namesOf(added)}.`
      try {
        const s = await refresh('', 'full', true, first ? nothing : undefined)
        if (s && !first) {
          // Other frames already have targets: say so only if the one just added has none of its own.
          const addedIds = new Set(added.map((n) => n.id))
          if (!s.found.some((f) => isWithin(f.node, addedIds))) {
            nothingIn = addedIds
            figma.ui.postMessage({ type: 'tt:note', message: nothing })
          }
        }
      } catch (e) {
        // Never leave the panel saying Hide for targets that are not there: go back to what was shown before.
        if (first) hideAll()
        else {
          pinned = live
          cache = null
          epoch++
        }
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
      const where = namesOf(roots) // read now: the layers may be re-parented below
      loadComponentMarks()
      const sync = syncContainers(roots)
      const found = await collect(roots)
      let r: ApplyResult
      try {
        r = await applyContainers(found, roots)
      } finally {
        // One undo step for everything that was added, even if it stopped part-way.
        figma.commitUndo()
      }
      const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
      const parts = [`${n(r.wrapped, 'container', 'containers')} added in ${where}.`]
      if (r.already) parts.push(`${n(r.already, 'layer', 'layers')} already had one.`)
      if (sync.changed) parts.push(`${sync.changed} resized.`)
      const issues: string[] = []
      if (sync.stuck) issues.push(`${sync.stuck} could not be resized: auto layout was removed from ${sync.stuck === 1 ? 'it' : 'them'}.`)
      if (r.sizingLost) issues.push(`${n(r.sizingLost, 'layer', 'layers')} could not keep ${r.sizingLost === 1 ? 'its' : 'their'} fill or hug setting.`)
      // The notes for these frames are replaced by what this Add found.
      const live = roots.filter((x) => !isGone(x))
      instanceNotes = instanceNotes.filter((n) => !n.owners.some((o) => !isGone(o) && live.some((x) => related(x, o))))
      if (r.insideInstance) {
        // One note per component per screen, beside the screen, naming the main component to change.
        const fresh = await notesFor(r.locked)
        const names = fresh.map((n) => n.component).filter((x, i, a) => a.indexOf(x) === i)
        const where = names.length ? ` Add ${r.insideInstance === 1 ? 'it' : 'them'} in the main component${names.length > 1 ? 's' : ''}: ${names.join(', ')}.` : ''
        parts.push(`${r.insideInstance} skipped: inside a component instance.${where}`)
        if (fresh.length) {
          const addPage = figma.currentPage
          const [fontsOk] = await Promise.all([loadNoteFonts(), loadNoteTokens()])
          if (!fontsOk) issues.push('The notes could not be drawn: no font could be loaded.')
          // The page changed while the fonts and the library were looked up: the notes belong to the page left behind.
          if (noteFonts && figma.currentPage === addPage) {
            instanceNotes = instanceNotes.concat(fresh)
            // The notes are drawn with the targets: show the targets on these frames too, if they are not
            // shown yet (the same test as Show: a frame is shown when it, or a frame around it, is pinned).
            const shown = livePinned()
            const shownIds = new Set(shown.map((x) => x.id))
            const alive = live.filter((x) => !isGone(x))
            const added = alive.filter((x) => !isWithin(x, shownIds))
            if (added.length) {
              pinned = outermost(shown.concat(added))
              overlayOn = true
              cache = null
              epoch++
            }
          }
        }
      }
      if (r.notPossible) parts.push(`${r.notPossible} skipped: rotated or flipped, in a grid, or part of a main component.`)
      if (r.noRoom) parts.push(`${r.noRoom} skipped: placed freely and too close to another tappable layer.`)
      if (r.failed) issues.push(`${r.failed} could not be wrapped and ${r.failed === 1 ? 'was' : 'were'} put back${r.reason ? ` (${r.reason})` : ''}.`)
      if (r.broken) issues.push(`${r.broken} could not be wrapped or put back${r.reason && !r.failed ? ` (${r.reason})` : ''}. Use Figma's undo (Cmd or Ctrl + Z) to restore ${r.broken === 1 ? 'it' : 'them'}; that undoes this whole Add.`)
      await refresh(done(parts.join(' '), issues))
      // Drawing the targets and notes is its own undo step: the first undo after Add reaches the Add itself
      // only if this drawing is closed off from it. (The plugin draws them again if they are undone.)
      figma.commitUndo()
      break
    }
    case 'tt:remove': {
      const roots = await actionRoots()
      if (!roots.length) {
        await refresh('Select a frame first.')
        break
      }
      const where = namesOf(roots) // read now: a selected container is deleted below
      instanceNotes = instanceNotes.filter((n) => !n.owners.some((o) => !isGone(o) && roots.some((x) => !isGone(x) && related(x, o))))
      let r: RemoveResult
      try {
        r = await removeContainers(roots)
      } finally {
        figma.commitUndo()
      }
      const removedCount = r.removed + r.notRestored
      const parts = [`${removedCount} container${removedCount === 1 ? '' : 's'} cleared from ${where}.`]
      const issues: string[] = []
      if (r.notRestored) issues.push(`${r.notRestored} layer${r.notRestored === 1 ? '' : 's'} could not get ${r.notRestored === 1 ? 'its' : 'their'} old size setting or position back${r.reason ? ` (${r.reason})` : ''}.`)
      if (r.empty) parts.push(`${r.empty} empty container${r.empty === 1 ? '' : 's'} cleared.`)
      if (r.kept) parts.push(`${r.kept} kept: ${r.kept === 1 ? 'it holds' : 'they hold'} more than one layer now.`)
      // Nothing on the canvas says this one: the designer has to go to the main component, so it is shown.
      if (r.insideInstance) issues.push(`${r.insideInstance} container${r.insideInstance === 1 ? ' is' : 's are'} inside a component instance. Clear ${r.insideInstance === 1 ? 'it' : 'them'} in the main component.`)
      if (r.failed) issues.push(`${r.failed} could not be cleared${r.reason ? ` (${r.reason})` : ''}.`)
      await refresh(done(parts.join(' '), issues))
      break
    }
    case 'tt:target':
    case 'tt:mark': {
      // tt:mark is the older name for the same picker, from before This layer and This component were one.
      const v = msg.value
      await refresh(await setTarget(v === 'yes' || v === 'no' ? v : ''))
      break
    }
  }
}

/** Shows a problem in the panel. Used where there is no action in progress to attach it to. */
function report(e: unknown): void {
  figma.ui.postMessage({ type: 'tt:error', message: e instanceof Error ? e.message : String(e) })
}

// Everything runs one after another, so a double click or a selection change
// can never start a second pass while the first is still editing layers.
let queue: Promise<void> = Promise.resolve()
function enqueue(msg: { type: string; [k: string]: unknown }): void {
  queue = queue.then(async () => {
    try {
      await handle(msg)
    } catch (e) {
      report(e)
      try {
        await refresh() // keeps the error on screen
      } catch (e2) {
        /* the error message is already shown */
      }
    }
  })
}

// The window: the designer can drag it wider or taller. It is never shorter than the panel,
// and a height the designer chose stays put when a message comes and goes.
const WINDOW_KEY = 'touch-target-window-v2'
const MIN_WIDTH = 240
const MAX_WIDTH = 640
const MAX_HEIGHT = 900
let windowWidth = 280
let chosenHeight = 0 // 0: fit the panel
let panelHeight = 270

function fitWindow(): void {
  const w = Math.min(Math.max(Math.round(windowWidth), MIN_WIDTH), MAX_WIDTH)
  const h = Math.min(Math.max(Math.ceil(panelHeight), Math.round(chosenHeight), 40), MAX_HEIGHT)
  try {
    figma.ui.resize(w, h)
  } catch (e) {
    // A size Figma refuses is not worth a message: the window simply stays as it is.
  }
}

figma.showUI(__html__, { width: windowWidth, height: panelHeight, themeColors: true })
figma.clientStorage.getAsync(WINDOW_KEY).then(
  (saved) => {
    const v = saved as { w?: unknown; h?: unknown } | undefined
    if (v && typeof v.w === 'number' && v.w >= MIN_WIDTH && v.w <= MAX_WIDTH) windowWidth = v.w
    if (v && typeof v.h === 'number' && v.h >= 0 && v.h <= MAX_HEIGHT) chosenHeight = v.h
    fitWindow()
  },
  () => undefined, // no saved size: the default is used
)

figma.ui.onmessage = (msg: { type: string; [k: string]: unknown }) => {
  if (!msg || typeof msg.type !== 'string') return
  // The panel reports its own height so a message is never cut off.
  if (msg.type === 'tt:resize') {
    const h = Number(msg.height)
    if (h > 0 && h < 10000) panelHeight = h
    fitWindow()
    return
  }
  // The designer is dragging the corner.
  if (msg.type === 'tt:drag') {
    const w = Number(msg.width)
    if (w > 0) windowWidth = Math.min(Math.max(w, MIN_WIDTH), MAX_WIDTH)
    // The panel only sends a height for a real up-or-down drag. Dragged back to the panel's own height means "fit".
    if (msg.height !== undefined) {
      const h = Number(msg.height)
      if (h > 0) chosenHeight = h > panelHeight + 4 ? Math.min(h, MAX_HEIGHT) : 0
    }
    fitWindow()
    if (msg.done === true) figma.clientStorage.setAsync(WINDOW_KEY, { w: windowWidth, h: chosenHeight }).then(() => undefined, () => undefined)
    return
  }
  enqueue(msg)
}

/**
 * The variable modes on the selected layers, as they were when selected. Figma does not list
 * a mode change among the changes it reports, and a mode can only be set on a selected layer:
 * so when the selection moves on, the modes are compared and the targets looked at again if one changed.
 */
let watchedModes: { node: SceneNode; modes: string }[] = []
function modesOf(node: SceneNode): string {
  try {
    if (isGone(node) || !('explicitVariableModes' in node)) return ''
    const m = node.explicitVariableModes || {}
    return Object.keys(m)
      .sort()
      .map((k) => `${k}=${m[k]}`)
      .join(';')
  } catch (e) {
    return ''
  }
}
function watchSelection(): void {
  let sel: readonly SceneNode[] = []
  try {
    sel = figma.currentPage.selection.slice(0, 50)
  } catch (e) {
    sel = []
  }
  watchedModes = sel.map((node) => ({ node, modes: modesOf(node) }))
}

let selectionTimer: number | undefined
figma.on('selectionchange', () => {
  const changed = watchedModes.filter((w) => !isGone(w.node) && modesOf(w.node) !== w.modes)
  // A mode set on a main component or a set of variants changes what its copies are.
  if (changed.some((w) => w.node.type === 'COMPONENT' || w.node.type === 'COMPONENT_SET')) mainModeById.clear()
  if (overlayOn && changed.length) {
    pending.any = true
    pending.full = true
    scheduleLive()
  }
  watchSelection()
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
  // Not in Figma's list of reported properties today; here in case a mode change is reported under its own name.
  explicitVariableModes: true,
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

const freshPending = () => ({ any: false, full: false, reparent: false, careful: false, created: false, echo: false, settle: false, reload: false })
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
  // A teammate showed or hid targets, or undo brought an overlay back: read what is shown from the overlay.
  if (p.reload || (!overlayOn && (p.careful || p.created))) {
    enqueue({ type: 'tt:adopt' })
    return
  }
  if (!overlayOn) return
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
  if (pending.any || pending.echo || pending.created || pending.reload) scheduleLive()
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
  // The targets sit directly in the overlay; a note's text sits one level deeper.
  let depth = 0
  for (let p: BaseNode | null = node; p && p.type !== 'PAGE' && p.type !== 'DOCUMENT' && depth < 3; p = p.parent, depth++) {
    if (p.getPluginData(KEY_OVERLAY)) return true
  }
  return false
}

function onNodeChange(event: NodeChangeEvent): void {
  try {
    classify(event)
  } catch (e) {
    // If a report cannot be read, assume the most: look at everything again.
    pending.any = true
    pending.full = true
  }
  if (pending.any || pending.echo || pending.created || pending.reload) scheduleLive()
  // Moving a selected layer into or out of a shown frame changes what Show / Hide does, even
  // when nothing drawn changes (the frame may be hidden): check the button again.
  if (overlayOn && event.nodeChanges.some((c) => c.type !== 'PROPERTY_CHANGE' || c.properties.indexOf('parent') >= 0)) scheduleLabelCheck()
}

/** What the Show / Hide button last told the designer. */
let lastLabel: 'show' | 'hide' | '' = ''
let labelTimer: number | undefined
function scheduleLabelCheck(): void {
  if (labelTimer !== undefined) return
  labelTimer = setTimeout(() => {
    labelTimer = undefined
    let now: 'show' | 'hide' | '' = ''
    try {
      now = targetsAction()
    } catch (e) {
      now = ''
    }
    if (now !== lastLabel) enqueue({ type: 'tt:selected' })
  }, 100) as unknown as number
}

/**
 * True when a reported change can affect the targets on screen: it is in what was scanned,
 * above it (a section that was moved, say), or a new or newly shown layer inside it.
 * A teammate editing another frame on the same page is none of these.
 */
function concerns(c: NodeChange): boolean {
  if (!cache) return true
  if (cache.visited.has(c.id) || cache.around.has(c.id)) return true
  const node = c.node
  // A deleted layer we never looked at. It was hidden or elsewhere, so it had no target itself.
  // But it may have been part of a main component whose copies are on screen.
  if (node.removed) return cache.instances
  for (let p: BaseNode | null = node as SceneNode; p && p.type !== 'DOCUMENT'; p = p.parent) {
    if (p !== node && (cache.visited.has(p.id) || cache.inside.has(p.id))) return true
    // Editing a main component changes its copies, and Figma does not report those copies changing.
    if (cache.instances && (p.type === 'COMPONENT' || p.type === 'COMPONENT_SET')) return true
  }
  return false
}

function classify(event: NodeChangeEvent): void {
  const longAfterDrawing = Date.now() - lastOwnWrite > OWN_ECHO_WINDOW
  for (const c of event.nodeChanges) {
    if (c.type === 'CREATE') pending.created = true
    // A teammate removed the overlay or changed what it shows (their Hide or Show): follow it, never redraw over it.
    if (c.origin === 'REMOTE' && overlayRef && c.id === overlayRef.id && (c.type === 'DELETE' || (c.type === 'PROPERTY_CHANGE' && c.properties.indexOf('pluginData') >= 0))) {
      pending.reload = true
      continue
    }
    if (retiredIds.has(c.id)) {
      // A target we removed. Its removal being reported is expected; anything else means undo brought it back.
      if (c.type !== 'DELETE') {
        pending.any = true
        pending.careful = true
      }
      continue
    }
    if (overlayRef && c.id === overlayRef.id && c.type === 'DELETE') {
      // The whole overlay was removed: by hand, by undo of a Show, by redo of a Hide, or by a teammate's Hide.
      // All of these mean "hide": read what the page shows now (nothing, unless another overlay is there).
      pending.reload = true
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
    // Whatever changed on this layer, what was learned about its component is asked again.
    mainModeById.delete(c.id)
    // A change to a main component (or a set of variants) can change what every copy of it is: ask them all again.
    // A deleted layer still reports its type, so a deleted main component counts too.
    try {
      if (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') mainModeById.clear()
    } catch (e) {
      mainModeById.clear()
    }
    // What is shown is kept on the overlay. A teammate changing it (Show, Hide), or an overlay appearing that this
    // session did not make (a teammate's first Show, or undo), means reading it again.
    {
      let overlayFrame = false
      try {
        overlayFrame = !node.removed && isOverlayFrame(node)
      } catch (e) {
        overlayFrame = false
      }
      // Only the overlay at the top of the page is the overlay; a copy made inside a frame is not.
      try {
        if (overlayFrame && (!(node as SceneNode).parent || ((node as SceneNode).parent as BaseNode).type !== 'PAGE')) overlayFrame = false
      } catch (e) {
        overlayFrame = false
      }
      const ours = !!overlayRef && c.id === overlayRef.id
      if ((ours || overlayFrame) && c.origin === 'REMOTE' && (c.type !== 'PROPERTY_CHANGE' || c.properties.indexOf('pluginData') >= 0)) {
        pending.reload = true
        continue
      }
      if (overlayFrame && c.type === 'CREATE' && !ownIds.has(c.id)) {
        pending.reload = true
        continue
      }
    }
    // A teammate's plugin drawing its own targets is not a change to the design.
    if (c.origin === 'REMOTE' && !node.removed) {
      try {
        if (isOverlayLayer(node as SceneNode)) continue
      } catch (e) {
        // fall through and treat it as a design change
      }
    }
    // Something new at the top of the page can cover the targets, and may be a hand-made copy of the
    // overlay: have the next pass check what is really on the canvas.
    try {
      const top = !node.removed && !!(node as SceneNode).parent && ((node as SceneNode).parent as BaseNode).type === 'PAGE'
      if (top && (c.type === 'CREATE' || (c.type === 'PROPERTY_CHANGE' && c.properties.indexOf('parent') >= 0))) {
        pending.any = true
        pending.careful = true
      }
    } catch (e) {
      pending.any = true
      pending.careful = true
    }
    let relevant = true
    try {
      relevant = concerns(c)
    } catch (e) {
      relevant = true // if in doubt, look
    }
    if (!relevant) continue
    pending.any = true
    if (c.type !== 'PROPERTY_CHANGE') {
      // A deleted layer we never scanned can only matter through a main component: positions are
      // re-read now, and the look after a pause settles the rest.
      if (c.type === 'DELETE' && cache && !cache.visited.has(c.id) && !cache.around.has(c.id)) pending.reparent = true
      else pending.full = true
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
        // A parent of the shown frame changing place changes what is above it: look at everything.
        if (cache && cache.visited.has(c.id) && !cache.around.has(c.id) && !stateLayer) pending.reparent = true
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
}
let watchedPage: PageNode | null = null
function watchCurrentPage(): void {
  if (watchedPage) watchedPage.off('nodechange', onNodeChange)
  watchedPage = figma.currentPage
  watchedPage.on('nodechange', onNodeChange)
}
watchCurrentPage()

figma.on('currentpagechange', () => {
  mainModeById.clear()
  instanceNotes = []
  overlayOn = false
  pinned = null
  cache = null
  epoch++
  // The targets on the page left behind stay there: they are part of the file. Only this session lets go of them.
  knownState = ''
  heldIds = []
  overlayRef = null
  drawn = new Map()
  noteDrawn = new Map()
  // Each step on its own: a failure in one must not stop the plugin listening on the new page.
  try {
    watchCurrentPage()
  } catch (e) {
    report(e)
  }
  try {
    moveOldChoices()
    watchSelection()
  } catch (e) {
    report(e)
  }
  // Whatever is shown on the new page is picked up.
  enqueue({ type: 'tt:adopt' })
})

figma.on('close', () => {
  // The targets and notes stay in the file until someone presses Hide. They are brought up to date the next
  // time the plugin is opened on this page, by anyone.
  closed = true
  epoch++
})
