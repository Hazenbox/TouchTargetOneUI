// Pure logic: no Figma API in this file, so it can be tested with Node.

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type Status = 'ok' | 'reduced' | 'small' | 'off'

export interface TargetIn {
  id: string
  /** The visible layer's bounds, in page coordinates. */
  visual: Rect
  /** Minimum target size for this layer (44 for iOS, 48 for Android). */
  min: number
  /** Bounds of an applied container, when the layer is already wrapped. */
  fixed?: Rect
  /** Screen bounds; a hit area cannot extend past them. */
  clip?: Rect
  /** Layers only compete for space with layers in the same group (same screen or same main component). */
  group?: string
}

export interface Insets {
  left: number
  top: number
  right: number
  bottom: number
}

/** Set when a full target does not fit: how much room there is on the tight axis. */
export interface RoomHint {
  axis: 'x' | 'y'
  available: number
  needed: number
}

export interface TargetOut {
  id: string
  /** The target centred on the layer, with nothing in its way. */
  desired: Rect
  /** The target after neighbours and screen edges are taken into account. */
  effective: Rect
  status: Status
  /** A screen edge is what keeps this target from full size. */
  clipped: boolean
  /** The target was moved off-centre to make room. */
  shifted: boolean
  /** The target still overlaps another target (for example two containers placed on top of each other). */
  overlaps: boolean
  /** How far the target reaches past the visible layer on each side. */
  insets: Insets
  room?: RoomHint
}

const EPS = 0.01

export const right = (r: Rect) => r.x + r.w
export const bottom = (r: Rect) => r.y + r.h

export type Platform = 'ios' | 'android'

/**
 * The platform a layer uses. `picked` lists what is picked on the layer itself, then on
 * each parent going outward ('' where nothing is picked). The nearest pick wins.
 */
export function firstPlatform(picked: readonly string[], fallback: Platform): Platform {
  for (const v of picked) if (v === 'ios' || v === 'android') return v
  return fallback
}

/** The parts of a Figma layer the state-layer check needs. */
export interface LayerLike {
  name: string
  type: string
  children?: readonly LayerLike[]
}

/**
 * "State layer", "state-layer", "StateLayer" and ".state layer" all count.
 * The two words must stand on their own: "Estate layers" is not a state layer.
 */
export function isStateLayerName(name: string): boolean {
  const w = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  for (let i = 0; i < w.length; i++) {
    if (w[i] === 'statelayer') return true
    if (w[i] === 'state' && w[i + 1] === 'layer') return true
  }
  return false
}

/**
 * True when a component has its own state layer, which is how the library marks an
 * interactive component. Nested components are not looked into: a card that holds a
 * button is not tappable just because the button is.
 */
export function hasStateLayer(node: LayerLike): boolean {
  const stack: LayerLike[] = (node.children || []).slice()
  while (stack.length) {
    const n = stack.pop() as LayerLike
    // Hidden counts too: the state layer is often invisible until the component is pressed.
    if (isStateLayerName(n.name)) return true
    // A slot holds content the designer dropped in; it is not part of this component either.
    if (n.type !== 'INSTANCE' && n.type !== 'SLOT' && n.children) for (const c of n.children) stack.push(c)
  }
  return false
}

/** For a plain frame (a detached button, a hand-built row): the state layer must sit directly inside it. */
export function hasDirectStateLayer(node: LayerLike): boolean {
  return (node.children || []).some((c) => isStateLayerName(c.name))
}

/** Splits a name into lower-case words: "4 Interaction state", "interaction-states" and "InteractionState" all give the same words. */
function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/**
 * True for the variable collection a library uses for interaction states: the one whose modes
 * are idle, hover, pressed, focus. A component with a mode of this collection set on it is
 * interactive, even when it has no layer called "State layer".
 * Recognised by its name ("Interaction state", "interaction-states") or, when it is named
 * something else, by its modes: it must have both a hover and a pressed mode.
 */
export function isInteractionCollection(name: string, modeNames: readonly string[]): boolean {
  const w = wordsOf(name)
  for (let i = 0; i < w.length; i++) {
    if (w[i] === 'interactionstate' || w[i] === 'interactionstates') return true
    if (w[i] === 'interaction' && (w[i + 1] === 'state' || w[i + 1] === 'states')) return true
  }
  const has = (options: string[]) => modeNames.some((m) => wordsOf(m).some((x) => options.indexOf(x) >= 0))
  return has(['hover', 'hovered']) && has(['pressed', 'press'])
}

export function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x - EPS &&
    inner.y >= outer.y - EPS &&
    right(inner) <= right(outer) + EPS &&
    bottom(inner) <= bottom(outer) + EPS
  )
}

export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x)
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y)
  return w > EPS && h > EPS ? w * h : 0
}

/** Grows a rect around its centre until it is at least min x min. */
export function expand(visual: Rect, min: number): Rect {
  const w = Math.max(visual.w, min)
  const h = Math.max(visual.h, min)
  return { x: visual.x - (w - visual.w) / 2, y: visual.y - (h - visual.h) / 2, w, h }
}

/** True when two rects touch or overlap. Unlike overlapArea, this also works for a layer with no width or height. */
export function touches(a: Rect, b: Rect): boolean {
  return a.x <= right(b) + EPS && right(a) >= b.x - EPS && a.y <= bottom(b) + EPS && bottom(a) >= b.y - EPS
}

/**
 * Where to draw the line in the gap between two layers. Each side says how far its centred
 * target would reach into the gap. A side that needs little keeps only what it needs and the
 * other side gets the rest; when both need more than half, the gap is split down the middle.
 */
export function divide(firstEdge: number, secondEdge: number, firstNeed: number, secondNeed: number): number {
  const gap = secondEdge - firstEdge
  if (gap <= 0) return (firstEdge + secondEdge) / 2
  const half = gap / 2
  const a = Math.max(0, firstNeed)
  const b = Math.max(0, secondNeed)
  if (a <= half) return firstEdge + Math.min(gap, Math.max(a, gap - b))
  if (b <= half) return secondEdge - b
  return firstEdge + half
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(right(a), right(b)) - x, h: Math.max(bottom(a), bottom(b)) - y }
}

/**
 * Works out the hit area each tappable layer gets, without moving any layer.
 *
 * Each layer starts with a target centred on it. Where two targets would overlap, the
 * line between them is drawn halfway between the two visible layers (the nearer layer
 * wins the tap, as on Android) and each target slides away from that line, still
 * containing its own layer. A target only ends up smaller than the minimum when it is
 * boxed in on both sides. A layer sitting inside another tappable layer is left alone.
 */
export function resolveTargets(items: TargetIn[], floor: number): TargetOut[] {
  interface Work {
    base: Rect
    w: number
    h: number
    loX: number
    hiX: number
    loY: number
    hiY: number
    rect: Rect
  }
  const work: Work[] = items.map((it) => {
    // An applied container is treated as the layer itself: it already takes its space.
    const base = it.fixed ? union(it.fixed, it.visual) : it.visual
    const wk: Work = {
      base,
      w: Math.max(base.w, it.min),
      h: Math.max(base.h, it.min),
      loX: -Infinity,
      hiX: Infinity,
      loY: -Infinity,
      hiY: Infinity,
      rect: { ...base },
    }
    // A hit area cannot reach past the screen. A layer outside the screen altogether is not limited by it.
    if (it.clip && touches(base, it.clip)) {
      wk.loX = Math.min(it.clip.x, base.x)
      wk.hiX = Math.max(right(it.clip), right(base))
      wk.loY = Math.min(it.clip.y, base.y)
      wk.hiY = Math.max(bottom(it.clip), bottom(base))
    }
    return wk
  })

  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
  const place = (wk: Work) => {
    const w = Math.min(wk.w, wk.hiX - wk.loX)
    const h = Math.min(wk.h, wk.hiY - wk.loY)
    wk.rect = {
      x: clamp(wk.base.x - (w - wk.base.w) / 2, wk.loX, wk.hiX - w),
      y: clamp(wk.base.y - (h - wk.base.h) / 2, wk.loY, wk.hiY - h),
      w,
      h,
    }
  }

  // Only layers close enough for their targets to ever meet need comparing. A target can
  // slide at most its own growth to either side, so that is how far it can reach. On a
  // screen with thousands of tappable layers this keeps the work near the number of
  // neighbours instead of every possible pair.
  const reach = work.map((w) => ({
    x0: w.base.x - (w.w - w.base.w),
    x1: right(w.base) + (w.w - w.base.w),
    y0: w.base.y - (w.h - w.base.h),
    y1: bottom(w.base) + (w.h - w.base.h),
  }))
  const order = items.map((_, i) => i).sort((p, q) => reach[p].x0 - reach[q].x0)
  const near: [number, number][] = []
  for (let i = 0; i < order.length; i++) {
    const a = order[i]
    for (let j = i + 1; j < order.length; j++) {
      const b = order[j]
      if (reach[b].x0 > reach[a].x1 + EPS) break
      if (reach[b].y0 > reach[a].y1 + EPS || reach[a].y0 > reach[b].y1 + EPS) continue
      if ((items[a].group || '') !== (items[b].group || '')) continue // different screens or components
      near.push(a < b ? [a, b] : [b, a])
    }
  }

  // Sliding a target can bring it up against a third layer, so repeat until nothing overlaps.
  // Limits only ever tighten, so this settles; the cap is a safety net.
  for (let round = 0; round < 12; round++) {
    work.forEach(place)
    const pairs: { a: number; b: number; axis: 'x' | 'y'; gap: number }[] = []
    for (const [a, b] of near) {
      const va = work[a].base
      const vb = work[b].base
      if (contains(va, vb) || contains(vb, va)) continue // nested: the inner one sits on top
      // Layers that overlap a little (segments sharing a border) may share that strip, nothing more.
      if (overlapArea(work[a].rect, work[b].rect) <= overlapArea(items[a].visual, items[b].visual) + EPS) continue
      const gx = Math.max(vb.x - right(va), va.x - right(vb))
      const gy = Math.max(vb.y - bottom(va), va.y - bottom(vb))
      pairs.push({ a, b, axis: gx >= gy ? 'x' : 'y', gap: Math.max(gx, gy) })
    }
    if (!pairs.length) break
    pairs.sort((p, q) => p.gap - q.gap || p.a - q.a || p.b - q.b)
    let tightened = false
    const lower = (w: Work, key: 'hiX' | 'hiY', v: number) => {
      if (v < w[key]) {
        w[key] = v
        tightened = true
      }
    }
    const raise = (w: Work, key: 'loX' | 'loY', v: number) => {
      if (v > w[key]) {
        w[key] = v
        tightened = true
      }
    }
    for (const p of pairs) {
      const va = work[p.a].base
      const vb = work[p.b].base
      if (p.axis === 'x') {
        const first = va.x <= vb.x ? work[p.a] : work[p.b]
        const second = first === work[p.a] ? work[p.b] : work[p.a]
        const line = divide(right(first.base), second.base.x, (first.w - first.base.w) / 2, (second.w - second.base.w) / 2)
        lower(first, 'hiX', Math.max(line, right(first.base)))
        raise(second, 'loX', Math.min(line, second.base.x))
      } else {
        const first = va.y <= vb.y ? work[p.a] : work[p.b]
        const second = first === work[p.a] ? work[p.b] : work[p.a]
        const line = divide(bottom(first.base), second.base.y, (first.h - first.base.h) / 2, (second.h - second.base.h) / 2)
        lower(first, 'hiY', Math.max(line, bottom(first.base)))
        raise(second, 'loY', Math.min(line, second.base.y))
      }
    }
    // Nothing left to tighten (for example two containers on top of each other): stop.
    if (!tightened) break
  }
  work.forEach(place)

  // Safety net: a target that still overlaps another is never reported as full.
  const overlapping = items.map(() => false)
  for (const [a, b] of near) {
    const va = work[a].base
    const vb = work[b].base
    if (contains(va, vb) || contains(vb, va)) continue
    if (overlapArea(work[a].rect, work[b].rect) > overlapArea(items[a].visual, items[b].visual) + EPS) overlapping[a] = overlapping[b] = true
  }

  return items.map((it, i) => {
    const wk = work[i]
    const r = wk.rect
    let status = statusOf(r, it.min, floor)
    if (overlapping[i] && status === 'ok') status = 'reduced'
    const out: TargetOut = {
      id: it.id,
      desired: expand(it.visual, it.min),
      effective: r,
      status,
      clipped: false,
      overlaps: overlapping[i],
      shifted:
        Math.abs(r.x + r.w / 2 - (wk.base.x + wk.base.w / 2)) > EPS ||
        Math.abs(r.y + r.h / 2 - (wk.base.y + wk.base.h / 2)) > EPS,
      insets: {
        left: Math.max(0, it.visual.x - r.x),
        top: Math.max(0, it.visual.y - r.y),
        right: Math.max(0, right(r) - right(it.visual)),
        bottom: Math.max(0, bottom(r) - bottom(it.visual)),
      },
    }
    if (status === 'reduced' || status === 'small') {
      const tightX = r.w < wk.w - EPS
      const tightY = r.h < wk.h - EPS
      if (tightX || tightY) {
        // Report the axis that is shortest of what it needs.
        const useX = tightX && (!tightY || wk.w - r.w >= wk.h - r.h)
        out.room = useX ? { axis: 'x', available: r.w, needed: wk.w } : { axis: 'y', available: r.h, needed: wk.h }
      }
      if (it.clip) {
        const c = it.clip
        const atEdge = (v: number, edge: number) => Math.abs(v - edge) < EPS
        out.clipped =
          (tightX && (atEdge(r.x, c.x) || atEdge(right(r), right(c)))) ||
          (tightY && (atEdge(r.y, c.y) || atEdge(bottom(r), bottom(c))))
      }
    }
    return out
  })
}

export function statusOf(effective: Rect, min: number, floor: number): Status {
  if (!(min > 0)) return 'off'
  if (effective.w >= min - EPS && effective.h >= min - EPS) return 'ok'
  const f = Math.min(floor, min)
  if (effective.w >= f - EPS && effective.h >= f - EPS) return 'reduced'
  return 'small'
}

export function fmt(n: number): string {
  return String(Math.round(n * 10) / 10)
}

// ---------------------------------------------------------------------------
// Notes beside a screen ("Container touch targets can't be applied to an instance...")
// ---------------------------------------------------------------------------

export interface Point {
  x: number
  y: number
}

export interface NoteIn {
  id: string
  /** The instances the note is about (copies of one component on one screen), topmost first. */
  targets: Rect[]
  /** The screen (or top-level frame) they sit in: notes go beside it, never over it. */
  area: Rect
  /** The note's own size. */
  w: number
  h: number
}

export type NoteSide = 'left' | 'right' | 'above' | 'below'

export interface NoteOut {
  id: string
  box: Rect
  side: NoteSide
  /** The connector, from the note's edge to the copy nearest it: straight, or with two bends. (One per note.) */
  lines: Point[][]
  /** The arrow head at the copy's end (an open chevron). */
  arrows: Point[][]
}

/**
 * Places one note per component beside its screen, with an arrow to each copy.
 * A note goes on the side its first instance is nearer to, level with it, pushed down where notes on the
 * same side would overlap. When that would cover another frame (a neighbouring screen, say), or another
 * note, it tries the other side, then above and below the screen. Connectors leave the note's inner edge
 * and bend in the gap beside the screen, each at a slightly different place so they can be told apart.
 */
export function placeNotes(items: readonly NoteIn[], obstacles: readonly Rect[] = [], gap = 48, spacing = 8): NoteOut[] {
  const cx = (r: Rect) => r.x + r.w / 2
  const cy = (r: Rect) => r.y + r.h / 2
  const hits = (r: Rect, list: readonly Rect[]) => list.some((o) => overlapArea(r, o) > 0)
  // How far each column has filled up: the next note goes after this.
  const fill = new Map<string, number>()
  const lanes = new Map<string, number>()
  const placedBoxes: Rect[] = []
  const order = items
    .map((it, i) => ({ it, i }))
    .filter((x) => x.it.targets.length > 0)
    .sort((a, b) => a.it.targets[0].y - b.it.targets[0].y || a.i - b.i)
  const out: NoteOut[] = []
  for (const { it } of order) {
    const first = it.targets[0]
    const areaKey = `${it.area.x},${it.area.y},${it.area.w},${it.area.h}`
    const near: NoteSide = cx(first) < cx(it.area) ? 'left' : 'right'
    const far: NoteSide = near === 'left' ? 'right' : 'left'
    const where = (side: NoteSide): Rect => {
      const key = `${areaKey}:${side}`
      const filled = fill.get(key)
      if (side === 'left' || side === 'right') {
        const x = side === 'left' ? it.area.x - gap - it.w : right(it.area) + gap
        const want = cy(first) - it.h / 2
        return { x, y: filled === undefined ? want : Math.max(want, filled), w: it.w, h: it.h }
      }
      const x = Math.min(Math.max(cx(first) - it.w / 2, it.area.x), right(it.area) - it.w)
      if (side === 'above') return { x, y: (filled === undefined ? it.area.y - gap : filled) - it.h, w: it.w, h: it.h }
      return { x, y: filled === undefined ? bottom(it.area) + gap : filled, w: it.w, h: it.h }
    }
    let side: NoteSide = near
    let box = where(near)
    for (const s of [near, far, 'above', 'below'] as NoteSide[]) {
      const b = where(s)
      if (!hits(b, obstacles) && !hits(b, placedBoxes)) {
        side = s
        box = b
        break
      }
    }
    const key = `${areaKey}:${side}`
    fill.set(key, side === 'above' ? box.y - spacing : box.y + box.h + spacing)
    placedBoxes.push(box)

    const lines: Point[][] = []
    const arrows: Point[][] = []
    // One connector per note, to the copy nearest to it: the note names the component, every copy follows.
    // The real distance between the note and a copy (0 when they touch); centre distance settles a tie.
    const gapTo = (t: Rect) => {
      const dx = Math.max(0, box.x - right(t), t.x - right(box))
      const dy = Math.max(0, box.y - bottom(t), t.y - bottom(box))
      return Math.hypot(dx, dy)
    }
    const centres = (t: Rect) => Math.hypot(cx(t) - cx(box), cy(t) - cy(box))
    const nearest = it.targets.slice().sort((a, b) => gapTo(a) - gapTo(b) || centres(a) - centres(b))[0]
    for (const t of [nearest]) {
      // Each connector in this column bends a little further out, so their upright parts never lie on top of each other.
      const lane = lanes.get(key) || 0
      lanes.set(key, lane + 1)
      const step = Math.min(lane, 5) * 4
      if (side === 'left' || side === 'right') {
        const left = side === 'left'
        const start = { x: left ? right(box) : box.x, y: cy(box) }
        const end = { x: left ? t.x : right(t), y: cy(t) }
        const bend = left ? it.area.x - gap / 2 + step : right(it.area) + gap / 2 - step
        lines.push(Math.abs(start.y - end.y) < 0.5 ? [start, end] : [start, { x: bend, y: start.y }, { x: bend, y: end.y }, end])
        const dir = left ? 1 : -1
        arrows.push([{ x: end.x - dir * 6, y: end.y - 5 }, end, { x: end.x - dir * 6, y: end.y + 5 }])
      } else {
        const up = side === 'above'
        const start = { x: cx(box), y: up ? bottom(box) : box.y }
        const end = { x: cx(t), y: up ? t.y : bottom(t) }
        const bend = up ? it.area.y - gap / 2 + step : bottom(it.area) + gap / 2 - step
        lines.push(Math.abs(start.x - end.x) < 0.5 ? [start, end] : [start, { x: start.x, y: bend }, { x: end.x, y: bend }, end])
        const dir = up ? 1 : -1
        arrows.push([{ x: end.x - 5, y: end.y - dir * 6 }, end, { x: end.x + 5, y: end.y - dir * 6 }])
      }
    }
    out.push({ id: it.id, box, side, lines, arrows })
  }
  return out
}
