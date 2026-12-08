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
  /** Minimum target size for this layer (already resolved from the token). */
  min: number
  /** Bounds of an applied container, when the layer is already wrapped. */
  fixed?: Rect
  /** Screen bounds; a hit area cannot extend past them. */
  clip?: Rect
  /** Layers only compete for space with layers in the same group (same screen or same main component). */
  group?: string
}

export interface GapHint {
  axis: 'x' | 'y'
  other: string
  current: number
  needed: number
}

export interface TargetOut {
  id: string
  /** The target the layer would get with nothing in its way. */
  desired: Rect
  /** The target after neighbours and screen edges are taken into account. */
  effective: Rect
  status: Status
  clipped: boolean
  /** Set when a neighbour cuts this target short. */
  gap?: GapHint
}

const EPS = 0.01

export const right = (r: Rect) => r.x + r.w
export const bottom = (r: Rect) => r.y + r.h

/** Splits a name into lower-case words: "IconButton/close-sm" -> icon, button, close, sm. */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/** True when the pattern's words appear in the name as whole, consecutive words. */
export function matchesPattern(name: string, pattern: string): boolean {
  const n = words(name)
  const p = words(pattern)
  if (p.length === 0) return false
  for (let i = 0; i + p.length <= n.length; i++) {
    let hit = true
    for (let j = 0; j < p.length; j++) {
      if (n[i + j] !== p[j]) {
        hit = false
        break
      }
    }
    if (hit) return true
  }
  return false
}

export function parsePatterns(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** A layer counts as tappable when one of its names matches an include pattern and none matches an exclude pattern. */
export function isTappableName(names: string[], include: string[], exclude: string[]): boolean {
  // Include patterns look at the whole name ("Button/Primary"). Exclude patterns look only at the
  // last part, so "Tab bar/Tab" stays tappable while "Tab bar" does not.
  const last = (n: string) => n.split('/').pop() || n
  const included = names.some((n) => include.some((p) => matchesPattern(n, p)))
  const excluded = names.some((n) => exclude.some((p) => matchesPattern(last(n), p)))
  return included && !excluded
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

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(right(a), right(b)) - x, h: Math.max(bottom(a), bottom(b)) - y }
}

function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return { x, y, w: Math.max(0, Math.min(right(a), right(b)) - x), h: Math.max(0, Math.min(bottom(a), bottom(b)) - y) }
}

/**
 * Works out the hit area each tappable layer really gets.
 *
 * Each layer starts with a target centred on it. Where two targets would
 * overlap, the shared space is split halfway between the two visible layers,
 * which is how Android resolves it (the nearer layer wins the tap).
 * A layer sitting inside another tappable layer is left alone.
 */
export function resolveTargets(items: TargetIn[], floor: number): TargetOut[] {
  const out: TargetOut[] = items.map((it) => {
    let desired = it.fixed ? union(it.fixed, it.visual) : expand(it.visual, it.min)
    let clipped = false
    // A layer that sits outside the screen altogether is not clipped by it.
    if (it.clip && overlapArea(it.visual, it.clip) > 0) {
      const c = union(intersect(desired, it.clip), intersect(it.visual, it.clip))
      clipped = c.w < desired.w - EPS || c.h < desired.h - EPS
      desired = c
    }
    return { id: it.id, desired, effective: { ...desired }, status: 'ok' as Status, clipped }
  })

  interface Pair {
    a: number
    b: number
    axis: 'x' | 'y'
    gap: number
  }
  const pairs: Pair[] = []
  for (let a = 0; a < items.length; a++) {
    for (let b = a + 1; b < items.length; b++) {
      if ((items[a].group || '') !== (items[b].group || '')) continue // different screens or components
      const va = items[a].visual
      const vb = items[b].visual
      if (contains(va, vb) || contains(vb, va)) continue // nested: the inner one sits on top
      if (overlapArea(va, vb) > 0) continue // overlapping layers: no clean split
      const gx = Math.max(vb.x - right(va), va.x - right(vb))
      const gy = Math.max(vb.y - bottom(va), va.y - bottom(vb))
      const axis = gx >= gy ? 'x' : 'y'
      pairs.push({ a, b, axis, gap: Math.max(gx, gy) })
    }
  }
  pairs.sort((p, q) => p.gap - q.gap)

  for (const p of pairs) {
    const ea = out[p.a].effective
    const eb = out[p.b].effective
    if (overlapArea(ea, eb) === 0) continue
    const va = items[p.a].visual
    const vb = items[p.b].visual
    if (p.axis === 'x') {
      const aFirst = va.x <= vb.x
      const first = aFirst ? p.a : p.b
      const second = aFirst ? p.b : p.a
      const mid = (right(items[first].visual) + items[second].visual.x) / 2
      const f = out[first].effective
      const s = out[second].effective
      if (right(f) > mid) f.w = Math.max(0, mid - f.x)
      if (s.x < mid) {
        s.w = Math.max(0, right(s) - mid)
        s.x = mid
      }
      const needed =
        Math.max(0, (out[first].desired.w - items[first].visual.w) / 2) +
        Math.max(0, (out[second].desired.w - items[second].visual.w) / 2)
      noteGap(out[first], { axis: 'x', other: items[second].id, current: p.gap, needed })
      noteGap(out[second], { axis: 'x', other: items[first].id, current: p.gap, needed })
    } else {
      const aFirst = va.y <= vb.y
      const first = aFirst ? p.a : p.b
      const second = aFirst ? p.b : p.a
      const mid = (bottom(items[first].visual) + items[second].visual.y) / 2
      const f = out[first].effective
      const s = out[second].effective
      if (bottom(f) > mid) f.h = Math.max(0, mid - f.y)
      if (s.y < mid) {
        s.h = Math.max(0, bottom(s) - mid)
        s.y = mid
      }
      const needed =
        Math.max(0, (out[first].desired.h - items[first].visual.h) / 2) +
        Math.max(0, (out[second].desired.h - items[second].visual.h) / 2)
      noteGap(out[first], { axis: 'y', other: items[second].id, current: p.gap, needed })
      noteGap(out[second], { axis: 'y', other: items[first].id, current: p.gap, needed })
    }
  }

  out.forEach((o, i) => {
    o.status = statusOf(o.effective, items[i].min, floor)
  })
  return out
}

function noteGap(o: TargetOut, hint: GapHint) {
  // Keep the tightest neighbour: the one that needs the most extra room.
  if (!o.gap || hint.needed - hint.current > o.gap.needed - o.gap.current) o.gap = hint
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
