"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));

  // src/core.ts
  var EPS = 0.01;
  var right = (r) => r.x + r.w;
  var bottom = (r) => r.y + r.h;
  function firstPlatform(picked, fallback) {
    for (const v of picked) if (v === "ios" || v === "android") return v;
    return fallback;
  }
  function isStateLayerName(name) {
    const w = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    for (let i = 0; i < w.length; i++) {
      if (w[i] === "statelayer") return true;
      if (w[i] === "state" && w[i + 1] === "layer") return true;
    }
    return false;
  }
  function hasStateLayer(node) {
    const stack = (node.children || []).slice();
    while (stack.length) {
      const n = stack.pop();
      if (isStateLayerName(n.name)) return true;
      if (n.type !== "INSTANCE" && n.type !== "SLOT" && n.children) for (const c of n.children) stack.push(c);
    }
    return false;
  }
  function hasDirectStateLayer(node) {
    return (node.children || []).some((c) => isStateLayerName(c.name));
  }
  function wordsOf(name) {
    return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  }
  function isInteractionCollection(name, modeNames) {
    const w = wordsOf(name);
    for (let i = 0; i < w.length; i++) {
      if (w[i] === "interactionstate" || w[i] === "interactionstates") return true;
      if (w[i] === "interaction" && (w[i + 1] === "state" || w[i + 1] === "states")) return true;
    }
    const has = (options) => modeNames.some((m) => wordsOf(m).some((x) => options.indexOf(x) >= 0));
    return has(["hover", "hovered"]) && has(["pressed", "press"]);
  }
  function contains(outer, inner) {
    return inner.x >= outer.x - EPS && inner.y >= outer.y - EPS && right(inner) <= right(outer) + EPS && bottom(inner) <= bottom(outer) + EPS;
  }
  function overlapArea(a, b) {
    const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
    const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
    return w > EPS && h > EPS ? w * h : 0;
  }
  function expand(visual, min) {
    const w = Math.max(visual.w, min);
    const h = Math.max(visual.h, min);
    return { x: visual.x - (w - visual.w) / 2, y: visual.y - (h - visual.h) / 2, w, h };
  }
  function touches(a, b) {
    return a.x <= right(b) + EPS && right(a) >= b.x - EPS && a.y <= bottom(b) + EPS && bottom(a) >= b.y - EPS;
  }
  function divide(firstEdge, secondEdge, firstNeed, secondNeed) {
    const gap = secondEdge - firstEdge;
    if (gap <= 0) return (firstEdge + secondEdge) / 2;
    const half = gap / 2;
    const a = Math.max(0, firstNeed);
    const b = Math.max(0, secondNeed);
    if (a <= half) return firstEdge + Math.min(gap, Math.max(a, gap - b));
    if (b <= half) return secondEdge - b;
    return firstEdge + half;
  }
  function union(a, b) {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(right(a), right(b)) - x, h: Math.max(bottom(a), bottom(b)) - y };
  }
  function resolveTargets(items, floor) {
    const work = items.map((it) => {
      const base = it.fixed ? union(it.fixed, it.visual) : it.visual;
      const wk = {
        base,
        w: Math.max(base.w, it.min),
        h: Math.max(base.h, it.min),
        loX: -Infinity,
        hiX: Infinity,
        loY: -Infinity,
        hiY: Infinity,
        rect: __spreadValues({}, base)
      };
      if (it.clip && touches(base, it.clip)) {
        wk.loX = Math.min(it.clip.x, base.x);
        wk.hiX = Math.max(right(it.clip), right(base));
        wk.loY = Math.min(it.clip.y, base.y);
        wk.hiY = Math.max(bottom(it.clip), bottom(base));
      }
      return wk;
    });
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
    const place = (wk) => {
      const w = Math.min(wk.w, wk.hiX - wk.loX);
      const h = Math.min(wk.h, wk.hiY - wk.loY);
      wk.rect = {
        x: clamp(wk.base.x - (w - wk.base.w) / 2, wk.loX, wk.hiX - w),
        y: clamp(wk.base.y - (h - wk.base.h) / 2, wk.loY, wk.hiY - h),
        w,
        h
      };
    };
    const reach = work.map((w) => ({
      x0: w.base.x - (w.w - w.base.w),
      x1: right(w.base) + (w.w - w.base.w),
      y0: w.base.y - (w.h - w.base.h),
      y1: bottom(w.base) + (w.h - w.base.h)
    }));
    const order = items.map((_, i) => i).sort((p, q) => reach[p].x0 - reach[q].x0);
    const near = [];
    for (let i = 0; i < order.length; i++) {
      const a = order[i];
      for (let j = i + 1; j < order.length; j++) {
        const b = order[j];
        if (reach[b].x0 > reach[a].x1 + EPS) break;
        if (reach[b].y0 > reach[a].y1 + EPS || reach[a].y0 > reach[b].y1 + EPS) continue;
        if ((items[a].group || "") !== (items[b].group || "")) continue;
        near.push(a < b ? [a, b] : [b, a]);
      }
    }
    for (let round = 0; round < 12; round++) {
      work.forEach(place);
      const pairs = [];
      for (const [a, b] of near) {
        const va = work[a].base;
        const vb = work[b].base;
        if (contains(va, vb) || contains(vb, va)) continue;
        if (overlapArea(work[a].rect, work[b].rect) <= overlapArea(items[a].visual, items[b].visual) + EPS) continue;
        const gx = Math.max(vb.x - right(va), va.x - right(vb));
        const gy = Math.max(vb.y - bottom(va), va.y - bottom(vb));
        pairs.push({ a, b, axis: gx >= gy ? "x" : "y", gap: Math.max(gx, gy) });
      }
      if (!pairs.length) break;
      pairs.sort((p, q) => p.gap - q.gap || p.a - q.a || p.b - q.b);
      let tightened = false;
      const lower = (w, key, v) => {
        if (v < w[key]) {
          w[key] = v;
          tightened = true;
        }
      };
      const raise = (w, key, v) => {
        if (v > w[key]) {
          w[key] = v;
          tightened = true;
        }
      };
      for (const p of pairs) {
        const va = work[p.a].base;
        const vb = work[p.b].base;
        if (p.axis === "x") {
          const first = va.x <= vb.x ? work[p.a] : work[p.b];
          const second = first === work[p.a] ? work[p.b] : work[p.a];
          const line = divide(right(first.base), second.base.x, (first.w - first.base.w) / 2, (second.w - second.base.w) / 2);
          lower(first, "hiX", Math.max(line, right(first.base)));
          raise(second, "loX", Math.min(line, second.base.x));
        } else {
          const first = va.y <= vb.y ? work[p.a] : work[p.b];
          const second = first === work[p.a] ? work[p.b] : work[p.a];
          const line = divide(bottom(first.base), second.base.y, (first.h - first.base.h) / 2, (second.h - second.base.h) / 2);
          lower(first, "hiY", Math.max(line, bottom(first.base)));
          raise(second, "loY", Math.min(line, second.base.y));
        }
      }
      if (!tightened) break;
    }
    work.forEach(place);
    const overlapping = items.map(() => false);
    for (const [a, b] of near) {
      const va = work[a].base;
      const vb = work[b].base;
      if (contains(va, vb) || contains(vb, va)) continue;
      if (overlapArea(work[a].rect, work[b].rect) > overlapArea(items[a].visual, items[b].visual) + EPS) overlapping[a] = overlapping[b] = true;
    }
    return items.map((it, i) => {
      const wk = work[i];
      const r = wk.rect;
      let status = statusOf(r, it.min, floor);
      if (overlapping[i] && status === "ok") status = "reduced";
      const out = {
        id: it.id,
        desired: expand(it.visual, it.min),
        effective: r,
        status,
        clipped: false,
        overlaps: overlapping[i],
        shifted: Math.abs(r.x + r.w / 2 - (wk.base.x + wk.base.w / 2)) > EPS || Math.abs(r.y + r.h / 2 - (wk.base.y + wk.base.h / 2)) > EPS,
        insets: {
          left: Math.max(0, it.visual.x - r.x),
          top: Math.max(0, it.visual.y - r.y),
          right: Math.max(0, right(r) - right(it.visual)),
          bottom: Math.max(0, bottom(r) - bottom(it.visual))
        }
      };
      if (status === "reduced" || status === "small") {
        const tightX = r.w < wk.w - EPS;
        const tightY = r.h < wk.h - EPS;
        if (tightX || tightY) {
          const useX = tightX && (!tightY || wk.w - r.w >= wk.h - r.h);
          out.room = useX ? { axis: "x", available: r.w, needed: wk.w } : { axis: "y", available: r.h, needed: wk.h };
        }
        if (it.clip) {
          const c = it.clip;
          const atEdge = (v, edge) => Math.abs(v - edge) < EPS;
          out.clipped = tightX && (atEdge(r.x, c.x) || atEdge(right(r), right(c))) || tightY && (atEdge(r.y, c.y) || atEdge(bottom(r), bottom(c)));
        }
      }
      return out;
    });
  }
  function statusOf(effective, min, floor) {
    if (!(min > 0)) return "off";
    if (effective.w >= min - EPS && effective.h >= min - EPS) return "ok";
    const f = Math.min(floor, min);
    if (effective.w >= f - EPS && effective.h >= f - EPS) return "reduced";
    return "small";
  }
  function fmt(n) {
    return String(Math.round(n * 10) / 10);
  }
  function placeNotes(items, obstacles = [], gap = 48, spacing = 8) {
    const cx = (r) => r.x + r.w / 2;
    const cy = (r) => r.y + r.h / 2;
    const hits = (r, list) => list.some((o) => overlapArea(r, o) > 0);
    const fill = /* @__PURE__ */ new Map();
    const lanes = /* @__PURE__ */ new Map();
    const placedBoxes = [];
    const order = items.map((it, i) => ({ it, i })).filter((x) => x.it.targets.length > 0).sort((a, b) => a.it.targets[0].y - b.it.targets[0].y || a.i - b.i);
    const out = [];
    for (const { it } of order) {
      const first = it.targets[0];
      const areaKey = `${it.area.x},${it.area.y},${it.area.w},${it.area.h}`;
      const near = cx(first) < cx(it.area) ? "left" : "right";
      const far = near === "left" ? "right" : "left";
      const where = (side2) => {
        const key2 = `${areaKey}:${side2}`;
        const filled = fill.get(key2);
        if (side2 === "left" || side2 === "right") {
          const x2 = side2 === "left" ? it.area.x - gap - it.w : right(it.area) + gap;
          const want = cy(first) - it.h / 2;
          return { x: x2, y: filled === void 0 ? want : Math.max(want, filled), w: it.w, h: it.h };
        }
        const x = Math.min(Math.max(cx(first) - it.w / 2, it.area.x), right(it.area) - it.w);
        if (side2 === "above") return { x, y: (filled === void 0 ? it.area.y - gap : filled) - it.h, w: it.w, h: it.h };
        return { x, y: filled === void 0 ? bottom(it.area) + gap : filled, w: it.w, h: it.h };
      };
      let side = near;
      let box = where(near);
      for (const s of [near, far, "above", "below"]) {
        const b = where(s);
        if (!hits(b, obstacles) && !hits(b, placedBoxes)) {
          side = s;
          box = b;
          break;
        }
      }
      const key = `${areaKey}:${side}`;
      fill.set(key, side === "above" ? box.y - spacing : box.y + box.h + spacing);
      placedBoxes.push(box);
      const lines = [];
      const arrows = [];
      const gapTo = (t) => {
        const dx = Math.max(0, box.x - right(t), t.x - right(box));
        const dy = Math.max(0, box.y - bottom(t), t.y - bottom(box));
        return Math.hypot(dx, dy);
      };
      const centres = (t) => Math.hypot(cx(t) - cx(box), cy(t) - cy(box));
      const nearest = it.targets.slice().sort((a, b) => gapTo(a) - gapTo(b) || centres(a) - centres(b))[0];
      for (const t of [nearest]) {
        const lane = lanes.get(key) || 0;
        lanes.set(key, lane + 1);
        const step = Math.min(lane, 5) * 4;
        if (side === "left" || side === "right") {
          const left = side === "left";
          const start = { x: left ? right(box) : box.x, y: cy(box) };
          const end = { x: left ? t.x : right(t), y: cy(t) };
          const bend = left ? it.area.x - gap / 2 + step : right(it.area) + gap / 2 - step;
          lines.push(Math.abs(start.y - end.y) < 0.5 ? [start, end] : [start, { x: bend, y: start.y }, { x: bend, y: end.y }, end]);
          const dir = left ? 1 : -1;
          arrows.push([{ x: end.x - dir * 6, y: end.y - 5 }, end, { x: end.x - dir * 6, y: end.y + 5 }]);
        } else {
          const up = side === "above";
          const start = { x: cx(box), y: up ? bottom(box) : box.y };
          const end = { x: cx(t), y: up ? t.y : bottom(t) };
          const bend = up ? it.area.y - gap / 2 + step : bottom(it.area) + gap / 2 - step;
          lines.push(Math.abs(start.x - end.x) < 0.5 ? [start, end] : [start, { x: start.x, y: bend }, { x: end.x, y: bend }, end]);
          const dir = up ? 1 : -1;
          arrows.push([{ x: end.x - 5, y: end.y - dir * 6 }, end, { x: end.x + 5, y: end.y - dir * 6 }]);
        }
      }
      out.push({ id: it.id, box, side, lines, arrows });
    }
    return out;
  }

  // src/code.ts
  var KEY_OVERLAY = "tt-overlay";
  var OVERLAY_TAG = "shared";
  var OVERLAY_NAME = "Touch targets (overlay, updated while the plugin is open)";
  var SHARED = "touchtargets";
  var KEY_WRAPPER = { shared: "container", old: "tt-wrapper" };
  var KEY_MARK = { shared: "mark", old: "tt-mark" };
  var KEY_COMPONENTS = { shared: "components", old: "tt-components" };
  var KEY_PLATFORM = { shared: "platform", old: "tt-platform" };
  var KEY_STATE = "overlay";
  var KEY_FOR = "for";
  function isOverlayFrame(node) {
    try {
      return node.type === "FRAME" && node.getSharedPluginData(SHARED, KEY_STATE) !== "";
    } catch (e) {
      return false;
    }
  }
  function byId(a, b) {
    const pa = a.id.split(":").map(Number);
    const pb = b.id.split(":").map(Number);
    return pa[0] - pb[0] || (pa[1] || 0) - (pb[1] || 0);
  }
  function overlaysOnPage() {
    return figma.currentPage.children.filter((n) => isOverlayFrame(n)).sort(byId);
  }
  function readData(node, key) {
    const v = node.getSharedPluginData(SHARED, key.shared);
    return v !== "" ? v : node.getPluginData(key.old);
  }
  function moveOldChoices() {
    const copy = (node, key) => {
      const old = node.getPluginData(key.old);
      if (old !== "" && node.getSharedPluginData(SHARED, key.shared) === "") node.setSharedPluginData(SHARED, key.shared, old);
    };
    try {
      copy(figma.root, KEY_COMPONENTS);
    } catch (e) {
    }
    const keys = [KEY_MARK, KEY_PLATFORM, KEY_WRAPPER];
    let nodes = [];
    try {
      nodes = figma.currentPage.findAllWithCriteria({ pluginData: { keys: keys.map((k) => k.old) } });
    } catch (e) {
      return;
    }
    for (const n of nodes) {
      try {
        if (isGone(n) || lockedInInstance(n)) continue;
        for (const k of keys) copy(n, k);
      } catch (e) {
      }
    }
  }
  function writeData(node, key, value) {
    node.setSharedPluginData(SHARED, key.shared, value);
    if (node.getPluginData(key.old) !== "") node.setPluginData(key.old, "");
  }
  var SIZES = { ios: 44, android: 48 };
  var DEFAULT_PLATFORM = "ios";
  var FLOOR = 24;
  var SESSION = `s${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
  var isSessionTag = (x) => typeof x === "string" && /^s[a-z0-9]{8,}$/.test(x);
  function isGoneError(e) {
    const text = e instanceof Error ? e.message : String(e);
    return /does not exist|has been removed|was removed|no longer exists|removed node/i.test(text);
  }
  function isGone(node) {
    if (!node) return true;
    try {
      return node.removed;
    } catch (e) {
      return true;
    }
  }
  function bounded(work, fallback, ms = 8e3, note) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          if (note) {
            notes.push(note());
            slowUntil = Date.now() + 3e4;
          }
          resolve(fallback);
        }
      }, ms);
      work.then(
        (v) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(v);
          }
        },
        () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(fallback);
          }
        }
      );
    });
  }
  var slowUntil = 0;
  var slowNote = () => overlayOn ? "Figma was slow to answer, so some layers may be missing. Press Hide, then Show, to look again." : "Figma was slow to answer. Try again in a moment.";
  var notes = [];
  function takeNotes() {
    const unique = notes.filter((n, i) => notes.indexOf(n) === i);
    notes.length = 0;
    return unique.join(" ");
  }
  function ownPlatform(node) {
    if (node.type === "DOCUMENT" || node.type === "PAGE") return "";
    const v = readData(node, KEY_PLATFORM);
    return v === "ios" || v === "android" ? v : "";
  }
  function inheritedPlatform(node) {
    const picked = [];
    for (let p = node.parent; p; p = p.parent) picked.push(ownPlatform(p));
    return firstPlatform(picked, DEFAULT_PLATFORM);
  }
  function platformFor(node) {
    return ownPlatform(node) || inheritedPlatform(node);
  }
  function inheritedWithMemo(node, memo) {
    const p = node.parent;
    if (!p || p.type === "PAGE" || p.type === "DOCUMENT") return DEFAULT_PLATFORM;
    const known = memo.get(p.id);
    if (known) return known;
    const v = ownPlatform(p) || inheritedWithMemo(p, memo);
    memo.set(p.id, v);
    return v;
  }
  function minFor(node, memo) {
    if (!memo) return SIZES[platformFor(node)];
    return SIZES[ownPlatform(node) || inheritedWithMemo(node, memo)];
  }
  var isSlot = (node) => node.type === "SLOT";
  function lockedInInstance(node) {
    for (let p = node.parent; p; p = p.parent) {
      if (isSlot(p)) return false;
      if (p.type === "INSTANCE") return true;
    }
    return false;
  }
  function inSlotOfInstance(node) {
    let slot = false;
    for (let p = node.parent; p; p = p.parent) {
      if (isSlot(p)) slot = true;
      else if (slot && p.type === "INSTANCE") return true;
    }
    return false;
  }
  var interactionById = /* @__PURE__ */ new Map();
  var interactionLastKnown = /* @__PURE__ */ new Map();
  var interactionAt = 0;
  var collectionsSlowUntil = 0;
  function forgetCollections(olderThan) {
    if (Date.now() - interactionAt < olderThan) return;
    interactionById = /* @__PURE__ */ new Map();
    interactionAt = Date.now();
  }
  function isInteractionId(id) {
    const known = interactionById.get(id);
    if (known !== void 0) return Promise.resolve(known);
    if (!collectionAsks) return askInteractionId(id);
    let p = collectionAsks.get(id);
    if (!p) {
      p = askInteractionId(id);
      collectionAsks.set(id, p);
    }
    return p;
  }
  async function askInteractionId(id) {
    const before = interactionLastKnown.get(id) === true;
    if (Date.now() < collectionsSlowUntil) {
      notes.push(slowNote());
      return before;
    }
    let answer;
    try {
      answer = await bounded(
        figma.variables.getVariableCollectionByIdAsync(id).then(
          (c) => ({ c, failed: false }),
          () => ({ c: null, failed: true })
        ),
        null
      );
    } catch (e) {
      answer = { c: null, failed: true };
    }
    if (!answer) {
      collectionsSlowUntil = Date.now() + 3e4;
      notes.push(slowNote());
      return before;
    }
    if (answer.failed) {
      notes.push(overlayOn ? "Figma could not read a variable collection, so some layers may be missing. Press Hide, then Show, to look again." : "Figma could not read a variable collection. Try again in a moment.");
      interactionById.set(id, before);
      return before;
    }
    const found = !!answer.c && isInteractionCollection(answer.c.name, answer.c.modes.map((m) => m.name));
    interactionById.set(id, found);
    interactionLastKnown.set(id, found);
    return found;
  }
  async function anyInteraction(ids) {
    for (const id of ids) if (await isInteractionId(id)) return true;
    return false;
  }
  var mainAsks = null;
  var collectionAsks = null;
  function askMain(node) {
    let p = mainAsks ? mainAsks.get(node.id) : void 0;
    if (!p) {
      let work;
      try {
        work = node.getMainComponentAsync().then(
          (main) => ({ main }),
          () => ({ main: null })
        );
      } catch (e) {
        work = Promise.resolve({ main: null });
      }
      p = bounded(work, null, 8e3, slowNote);
      if (mainAsks) mainAsks.set(node.id, p);
    }
    return p;
  }
  function modeIds(node) {
    if (!node || !("explicitVariableModes" in node)) return [];
    const modes = node.explicitVariableModes;
    return modes ? Object.keys(modes) : [];
  }
  var mainModeById = /* @__PURE__ */ new Map();
  function setModeIds(component) {
    const set = component.parent;
    return set && set.type === "COMPONENT_SET" ? modeIds(set) : [];
  }
  async function hasInteractionMode(node) {
    if (await anyInteraction(modeIds(node))) return true;
    if (node.type === "COMPONENT") return anyInteraction(setModeIds(node));
    if (node.type !== "INSTANCE") return false;
    const known = mainModeById.get(node.id);
    if (known !== void 0) return known;
    if (Date.now() < slowUntil) return false;
    const answer = await askMain(node);
    if (!answer) return false;
    let yes = false;
    try {
      if (answer.main) yes = await anyInteraction(modeIds(answer.main).concat(setModeIds(answer.main)));
    } catch (e) {
      yes = false;
    }
    if (mainModeById.size > 5e4) mainModeById.clear();
    mainModeById.set(node.id, yes);
    return yes;
  }
  function hasTapReaction(node) {
    if (!("reactions" in node)) return false;
    return node.reactions.some((r) => {
      const t = r.trigger ? r.trigger.type : "";
      return t === "ON_CLICK" || t === "ON_PRESS" || t === "MOUSE_DOWN" || t === "MOUSE_UP";
    });
  }
  var isScreenSized = (node) => node.width >= 320 && node.height >= 480;
  function isScreen(node) {
    const p = node.parent;
    return !!p && (p.type === "PAGE" || p.type === "SECTION") && isScreenSized(node);
  }
  var componentMarks = {};
  var componentMarksRaw = "";
  function loadComponentMarks() {
    const raw = readData(figma.root, KEY_COMPONENTS) || "{}";
    if (raw === componentMarksRaw) return;
    componentMarksRaw = raw;
    cache = null;
    const clean = {};
    let readable = true;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const k of Object.keys(parsed)) if (parsed[k] === "yes" || parsed[k] === "no") clean[k] = parsed[k];
      } else {
        readable = false;
      }
    } catch (e) {
      readable = false;
    }
    if (!readable) notes.push("The saved choices for components could not be read, so they are not applied.");
    componentMarks = clean;
  }
  async function componentOf(node) {
    try {
      if (node.type === "COMPONENT_SET") return { keys: [node.key], name: node.name, remote: false };
      let main = null;
      if (node.type === "INSTANCE") {
        if (Date.now() < slowUntil) return null;
        const answer = await askMain(node);
        main = answer ? answer.main : null;
      } else if (node.type === "COMPONENT") main = node;
      if (!main) return null;
      const set = main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
      const remote = !!main.remote;
      return set ? { keys: [main.key, set.key], name: set.name, remote } : { keys: [main.key], name: main.name, remote };
    } catch (e) {
      return null;
    }
  }
  var isMain = (node) => node.type === "COMPONENT" || node.type === "COMPONENT_SET";
  function ownerComponent(node) {
    let p = node.parent;
    while (p) {
      if (p.type === "SLOT") return null;
      if (p.type === "INSTANCE" || p.type === "COMPONENT") return p;
      p = p.parent;
    }
    return null;
  }
  async function autoReason(node, anyComponentMarks, ignoreKeys = []) {
    if (node.type === "COMPONENT_SET" || node.type === "SECTION") return null;
    const isComponent = node.type === "INSTANCE" || node.type === "COMPONENT";
    if (isComponent && anyComponentMarks) {
      const c = await componentOf(node);
      for (const key of c ? c.keys : []) {
        if (ignoreKeys.indexOf(key) >= 0) continue;
        const forComponent = componentMarks[key];
        if (forComponent === "yes") return "component";
        if (forComponent === "no") return null;
      }
    }
    if (isScreen(node)) return null;
    if (node.type !== "COMPONENT" && isStateLayerName(node.name)) return null;
    if (isComponent && !isScreenSized(node) && hasStateLayer(node)) return "state";
    if (node.type === "FRAME" && hasDirectStateLayer(node)) {
      const owner = ownerComponent(node);
      if (!owner || isScreenSized(owner)) return "state";
    }
    if (isComponent && !isScreenSized(node) && await hasInteractionMode(node)) return "mode";
    if (hasTapReaction(node) && !isScreenSized(node)) return "prototype";
    return null;
  }
  function isWrapper(node) {
    return !!node && node.type === "FRAME" && readData(node, KEY_WRAPPER) !== "";
  }
  var breathe = () => new Promise((resolve) => setTimeout(resolve, 0));
  var ASK_AT_ONCE = 32;
  async function collect(roots, visited, sawInstance) {
    const anyComponentMarks = Object.keys(componentMarks).length > 0;
    forgetCollections(0);
    mainAsks = /* @__PURE__ */ new Map();
    collectionAsks = /* @__PURE__ */ new Map();
    try {
      return await collectNow(roots, anyComponentMarks, visited, sawInstance);
    } finally {
      mainAsks = null;
      collectionAsks = null;
    }
  }
  async function collectNow(roots, anyComponentMarks, visited, sawInstance) {
    let steps = 0;
    const items = [];
    async function walk(node, insideInstance) {
      if (++steps % 400 === 0) await breathe();
      let children = null;
      try {
        if (node.removed) return;
        if (!node.visible) return;
        if (node.getPluginData(KEY_OVERLAY)) return;
        if (visited) visited.add(node.id);
        if (sawInstance && node.type === "INSTANCE") sawInstance.yes = true;
        if (!isWrapper(node)) items.push({ node, insideInstance, mark: readData(node, KEY_MARK) });
        if ("children" in node) children = node.children.slice();
      } catch (e) {
        if (isGone(node)) return;
        throw e;
      }
      if (children) {
        const inside = isSlot(node) ? false : insideInstance || node.type === "INSTANCE";
        for (const child of children) await walk(child, inside);
      }
    }
    for (const root of roots) {
      if (isGone(root)) continue;
      await walk(root, lockedInInstance(root));
    }
    const reasons = new Array(items.length).fill(null);
    let next = 0;
    let looked = 0;
    let pause = null;
    let failed = false;
    async function worker() {
      while (next < items.length && !failed) {
        if (pause) await pause;
        if (failed || next >= items.length) return;
        const i = next++;
        const it = items[i];
        if (++looked % 400 === 0) pause = breathe().then(() => {
          pause = null;
        });
        try {
          if (it.node.removed) continue;
          reasons[i] = it.mark === "yes" ? "marked" : it.mark === "no" ? null : await autoReason(it.node, anyComponentMarks);
        } catch (e) {
          if (isGone(it.node)) continue;
          failed = true;
          throw e;
        }
      }
    }
    const workers = [];
    for (let w = 0; w < Math.min(ASK_AT_ONCE, items.length); w++) workers.push(worker());
    await Promise.all(workers);
    const found = [];
    for (let i = 0; i < items.length; i++) {
      const reason = reasons[i];
      if (!reason) continue;
      const node = items[i].node;
      try {
        if (node.removed) continue;
        const box = node.absoluteBoundingBox;
        if (box && box.width > 0 && box.height > 0) found.push({ node, reason, insideInstance: items[i].insideInstance, wrapper: isWrapper(node.parent) ? node.parent : null });
      } catch (e) {
        if (isGone(node)) continue;
        throw e;
      }
    }
    const once = /* @__PURE__ */ new Set();
    return found.filter((f) => {
      if (isGone(f.node) || once.has(f.node.id)) return false;
      once.add(f.node.id);
      return true;
    });
  }
  var pinned = null;
  function currentSelection() {
    return figma.currentPage.selection.filter((n) => {
      try {
        return !isOverlayLayer(n);
      } catch (e) {
        return false;
      }
    });
  }
  function isOnCurrentPage(node) {
    let p = node;
    while (p && p.type !== "PAGE") p = p.parent;
    return p === figma.currentPage;
  }
  function livePinned() {
    if (!pinned) return [];
    return pinned.filter((n) => {
      try {
        return !isGone(n) && isOnCurrentPage(n);
      } catch (e) {
        return false;
      }
    });
  }
  function outermost(nodes) {
    const ids = new Set(nodes.map((n) => n.id));
    return nodes.filter((n) => {
      for (let p = n.parent; p; p = p.parent) if (ids.has(p.id)) return false;
      return true;
    });
  }
  function isShown(node) {
    for (let p = node; p && p.type !== "PAGE" && p.type !== "DOCUMENT"; p = p.parent) {
      if ("visible" in p && !p.visible) return false;
    }
    return true;
  }
  async function scopeRoots() {
    return livePinned();
  }
  function targetsAction() {
    if (!overlayOn) return "show";
    const live = livePinned();
    if (!live.length) return "show";
    const sel = currentSelection();
    if (!sel.length) return "hide";
    return shownFramesOf(sel, live).every((p) => p !== null) ? "hide" : "show";
  }
  function shownFramesOf(sel, live) {
    const byId2 = new Map(live.map((n) => [n.id, n]));
    return sel.slice(0, 500).map((n) => {
      for (let p = n; p; p = p.parent) {
        const hit = byId2.get(p.id);
        if (hit) return hit;
      }
      return null;
    });
  }
  function hideAll() {
    instanceNotes = [];
    knownState = "";
    heldIds = [];
    overlayOn = false;
    pinned = null;
    cache = null;
    epoch++;
    removeOverlay(true);
  }
  async function actionRoots() {
    const sel = currentSelection();
    if (sel.length) return outermost(sel);
    return livePinned();
  }
  var namesOf = (roots) => roots.length ? `"${roots[0].name}"${roots.length > 1 ? ` and ${roots.length - 1} more` : ""}` : "";
  function placeOf(node) {
    let top = node;
    let component = node.type === "COMPONENT" ? node : null;
    let p = node.parent;
    while (p && p.type !== "PAGE" && p.type !== "DOCUMENT") {
      if (p.type !== "SECTION") {
        top = p;
        if (!component && p.type === "COMPONENT") component = top;
      }
      p = p.parent;
    }
    return { top, component };
  }
  function standsAlone(component, top) {
    const isVariant = !!component.parent && component.parent.type === "COMPONENT_SET";
    return isVariant || component === top || !isScreenSized(top);
  }
  function contextOf(node) {
    const { top, component } = placeOf(node);
    if (component && standsAlone(component, top)) return { group: component.id, screenTop: null };
    const isScreenTop = top !== node && top.type !== "COMPONENT_SET" && !!top.absoluteBoundingBox && isScreenSized(top);
    if (isScreenTop) return { group: top.id, screenTop: top };
    return { group: top.parent ? top.parent.id : top.id, screenTop: null };
  }
  function contextRootOf(node) {
    const { top, component } = placeOf(node);
    return component && standsAlone(component, top) ? component : top;
  }
  function isWithin(node, ids) {
    let p = node;
    while (p) {
      if (ids.has(p.id)) return true;
      p = p.parent;
    }
    return false;
  }
  var cache = null;
  var epoch = 0;
  var closed = false;
  function scopeTest(roots) {
    const rootIds = new Set(roots.map((r) => r.id));
    const ancestorIds = /* @__PURE__ */ new Set();
    for (const r of roots) {
      let p = r.parent;
      while (p) {
        ancestorIds.add(p.id);
        p = p.parent;
      }
    }
    return (node) => isWithin(node, rootIds) || ancestorIds.has(node.id);
  }
  function aroundOf(given, contexts) {
    const around = /* @__PURE__ */ new Set();
    for (const r of [...given, ...contexts]) {
      if (isGone(r)) continue;
      for (let p = r; p && p.type !== "DOCUMENT"; p = p.parent) around.add(p.id);
    }
    return around;
  }
  function insideOf(given, contexts) {
    const ids = /* @__PURE__ */ new Set();
    for (const r of [...given, ...contexts]) if (!isGone(r)) ids.add(r.id);
    return ids;
  }
  async function buildCache(given, rootKey) {
    const roots = given.filter((r) => !isGone(r) && isShown(r));
    const contexts = [];
    const seenContext = /* @__PURE__ */ new Set();
    for (const r of roots) {
      const c = contextRootOf(r);
      if (!seenContext.has(c.id)) {
        seenContext.add(c.id);
        contexts.push(c);
      }
    }
    const around = aroundOf(given, contexts);
    const visited = /* @__PURE__ */ new Set();
    const sawInstance = { yes: false };
    const all = await collect(contexts, visited, sawInstance);
    const alive = roots.filter((r) => !isGone(r));
    const inScope = scopeTest(alive);
    const entries = [];
    for (const f of all) {
      try {
        const ctx = contextOf(f.node);
        entries.push({ f, group: ctx.group, screenTop: ctx.screenTop, inScope: inScope(f.node) });
      } catch (e) {
        if (!isGone(f.node)) throw e;
      }
    }
    return { rootKey, entries, visited, around, inside: insideOf(given, contexts), contexts, instances: sawInstance.yes };
  }
  async function scan(mode) {
    const roots = await scopeRoots();
    const rootKey = roots.map((r) => r.id).join(",");
    let c = cache;
    const reusable = !!c && mode !== "full" && c.rootKey === rootKey && c.entries.every((e) => !e.f.node.removed && !(e.f.wrapper && e.f.wrapper.removed));
    if (!c || !reusable) {
      c = cache = await buildCache(roots, rootKey);
    } else if (mode === "reparent") {
      const inScope = scopeTest(roots.filter((r) => !isGone(r)));
      for (const e of c.entries) {
        const ctx = contextOf(e.f.node);
        e.group = ctx.group;
        e.screenTop = ctx.screenTop;
        e.inScope = inScope(e.f.node);
        e.f.wrapper = isWrapper(e.f.node.parent) ? e.f.node.parent : null;
        e.f.insideInstance = lockedInInstance(e.f.node);
      }
      c.around = aroundOf(roots, c.contexts);
      c.inside = insideOf(roots, c.contexts);
    }
    const memo = /* @__PURE__ */ new Map();
    const screens = /* @__PURE__ */ new Map();
    const toRect = (b) => ({ x: b.x, y: b.y, w: b.width, h: b.height });
    const measured = [];
    const inputs = [];
    for (const e of c.entries) {
      const box = e.f.node.absoluteBoundingBox;
      if (!box || !isFinite(box.x + box.y + box.width + box.height)) continue;
      let clip;
      if (e.screenTop) {
        let known = screens.get(e.screenTop.id);
        if (known === void 0) {
          const sb = e.screenTop.absoluteBoundingBox;
          known = sb ? toRect(sb) : null;
          screens.set(e.screenTop.id, known);
        }
        if (known) clip = known;
      }
      const wb = e.f.wrapper ? e.f.wrapper.absoluteBoundingBox : null;
      measured.push(e);
      inputs.push({
        id: e.f.node.id,
        visual: toRect(box),
        min: minFor(e.f.node, memo),
        fixed: wb ? toRect(wb) : void 0,
        clip,
        group: e.group
      });
    }
    const allOuts = resolveTargets(inputs, FLOOR);
    const found = [];
    const outs = [];
    measured.forEach((e, i) => {
      if (!e.inScope) return;
      found.push(e.f);
      outs.push(allOuts[i]);
    });
    return { roots, found, outs };
  }
  var COLORS = {
    ok: { r: 0.1, g: 0.62, b: 0.36 },
    reduced: { r: 0.9, g: 0.58, b: 0.05 },
    small: { r: 0.86, g: 0.2, b: 0.2 },
    off: { r: 0.5, g: 0.5, b: 0.5 }
  };
  var STATUS_WORD = { ok: "full", reduced: "reduced", small: "too small", off: "off" };
  var differs = (a, b) => Math.abs(a - b) > Math.max(1e-3, Math.abs(b) * 1e-6);
  var overlayRef = null;
  var overlayOrigin = { x: 0, y: 0 };
  var drawn = /* @__PURE__ */ new Map();
  var ownIds = /* @__PURE__ */ new Set();
  var retiredIds = /* @__PURE__ */ new Set();
  var lastOwnWrite = 0;
  function retire(id) {
    ownIds.delete(id);
    if (retiredIds.size > 2e4) retiredIds.clear();
    retiredIds.add(id);
  }
  function rescueDesign(frame) {
    try {
      if (isGone(frame)) return;
      const page = figma.currentPage;
      for (const child of frame.children.slice()) {
        if (child.getSharedPluginData(SHARED, KEY_FOR)) continue;
        const b = child.absoluteBoundingBox;
        page.appendChild(child);
        if (b && "x" in child) {
          child.x = b.x;
          child.y = b.y;
        }
      }
    } catch (e) {
    }
  }
  function removeOverlay(deep = false) {
    if (converting) {
      for (const o of converting.frames) {
        try {
          if (!o.removed) o.remove();
        } catch (e) {
        }
      }
      converting = null;
    }
    drawn.forEach((d) => {
      try {
        if (!isGone(d.rect) && d.rect.parent !== overlayRef) d.rect.remove();
      } catch (e) {
      }
    });
    if (overlayRef && !isGone(overlayRef)) {
      rescueDesign(overlayRef);
      overlayRef.remove();
      lastOwnWrite = Date.now();
    }
    noteDrawn.forEach((d) => {
      for (const n of noteParts(d)) {
        try {
          if (!isGone(n) && n.parent !== overlayRef) n.remove();
        } catch (e) {
        }
      }
    });
    Array.from(ownIds).forEach(retire);
    overlayRef = null;
    drawn = /* @__PURE__ */ new Map();
    noteDrawn = /* @__PURE__ */ new Map();
    figma.currentPage.findChildren((n) => n.getPluginData(KEY_OVERLAY) === SESSION || isOverlayFrame(n)).forEach((n) => {
      rescueDesign(n);
      n.remove();
    });
    if (deep) {
      clearStrayParts();
      try {
        figma.currentPage.findAllWithCriteria({ types: ["FRAME"], pluginData: { keys: [KEY_OVERLAY] } }).forEach((n) => {
          if (!isGone(n) && (n.getPluginData(KEY_OVERLAY) === SESSION || isOverlayFrame(n))) n.remove();
        });
      } catch (e) {
      }
    }
  }
  function isOldDrawing(n) {
    if (n.type === "RECTANGLE" && / · \d+×\d+/.test(n.name)) return true;
    if (n.type === "VECTOR") return true;
    if (n.type === "FRAME" && n.name.indexOf("Touch target note") === 0) return true;
    if (n.type === "FRAME") {
      const t = n.children.find((c) => c.type === "TEXT");
      if (t && n.children.length === 1 && t.characters.indexOf("Container touch targets can't be applied") === 0) return true;
    }
    return false;
  }
  var converting = null;
  function screenAt(parent, skip, x, y) {
    const kids = parent.children.slice().reverse();
    for (const t of kids) {
      if (skip.indexOf(t) >= 0 || !t.visible || t.getPluginData(KEY_OVERLAY) || isOverlayFrame(t)) continue;
      const tb = t.absoluteBoundingBox;
      if (!tb || x < tb.x || x > tb.x + tb.width || y < tb.y || y > tb.y + tb.height) continue;
      if (t.type === "SECTION") return screenAt(t, skip, x, y);
      return t;
    }
    return null;
  }
  function convertOldOverlays() {
    const page = figma.currentPage;
    const old = page.children.filter((n) => {
      if (n.type !== "FRAME" || n.getSharedPluginData(SHARED, KEY_STATE) !== "") return false;
      const tag = n.getPluginData(KEY_OVERLAY);
      return isSessionTag(tag) && tag !== SESSION;
    });
    if (!old.length) {
      converting = null;
      return [];
    }
    const screens = [];
    for (const o of old) {
      try {
        for (const child of o.children.slice()) {
          if (!isOldDrawing(child)) {
            const at = child.absoluteTransform;
            const b2 = child.absoluteBoundingBox;
            page.appendChild(child);
            if ("rotation" in child && child.rotation) {
              child.relativeTransform = at;
            } else if (b2) {
              child.x = at ? at[0][2] : b2.x;
              child.y = at ? at[1][2] : b2.y;
            }
            continue;
          }
          if (child.type !== "RECTANGLE") continue;
          const b = child.absoluteBoundingBox;
          if (!b) continue;
          const under = screenAt(page, old, b.x + b.width / 2, b.y + b.height / 2);
          if (under && screens.indexOf(under) < 0) screens.push(under);
        }
      } catch (e) {
      }
    }
    if (!screens.length) {
      for (const o of old) {
        try {
          o.remove();
        } catch (e) {
        }
      }
      converting = null;
      return [];
    }
    converting = { page, frames: old, screens: screens.slice() };
    return screens;
  }
  function clearConverted() {
    const c = converting;
    if (!c || c.page !== figma.currentPage) return false;
    let saved = [];
    try {
      saved = JSON.parse(knownState).pinned || [];
    } catch (e) {
      return false;
    }
    if (!c.screens.every((n) => isGone(n) || saved.indexOf(n.id) >= 0)) return false;
    converting = null;
    let removed = false;
    for (const o of c.frames) {
      try {
        if (!o.removed) {
          o.remove();
          removed = true;
        }
      } catch (e) {
      }
    }
    return removed;
  }
  function newTarget(frame, forId) {
    const rect = figma.createRectangle();
    frame.appendChild(rect);
    rect.setSharedPluginData(SHARED, KEY_FOR, `target:${forId}`);
    rect.cornerRadius = 4;
    rect.strokeWeight = 1;
    rect.strokeAlign = "INSIDE";
    rect.dashPattern = [3, 3];
    ownIds.add(rect.id);
    return { rect, sig: "", status: "", label: "" };
  }
  var lastLift = 0;
  function syncOverlay(s, careful) {
    const shown = [];
    s.outs.forEach((o, i) => {
      if (o.status !== "off" && o.effective.w > 0 && o.effective.h > 0) shown.push({ o, name: s.found[i].node.name });
    });
    const noteBoxes = [];
    for (const n of liveNotes()) for (const o of n.owners) noteBoxes.push(o.absoluteBoundingBox);
    const liveRoots = livePinned();
    if (!shown.length && !noteBoxes.length && !liveRoots.length) {
      removeOverlay();
      return;
    }
    let wrote = false;
    if (overlayRef && isGone(overlayRef)) {
      pending.reload = true;
      scheduleLive();
      return;
    }
    if (!overlayRef || isGone(overlayRef)) {
      const existing = overlaysOnPage()[0];
      if (existing) adoptFrame(existing);
    } else if (careful) {
      const first = overlaysOnPage()[0];
      if (first && first !== overlayRef) adoptFrame(first);
    }
    if (!overlayRef || overlayRef.removed) {
      removeOverlay();
      const rootBoxes = liveRoots.map((r) => r.absoluteBoundingBox).filter((b) => !!b);
      const boxes = shown.map((x) => x.o.effective).concat(noteBoxes.map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }))).concat(shown.length || noteBoxes.length ? [] : rootBoxes.map((b) => ({ x: b.x, y: b.y, w: 1, h: 1 })));
      const minX = Math.min(...boxes.map((b) => b.x));
      const minY = Math.min(...boxes.map((b) => b.y));
      const maxX = Math.max(...boxes.map((b) => b.x + b.w));
      const maxY = Math.max(...boxes.map((b) => b.y + b.h));
      const frame2 = figma.createFrame();
      frame2.name = OVERLAY_NAME;
      frame2.setPluginData(KEY_OVERLAY, OVERLAY_TAG);
      knownState = stateJson();
      frame2.setSharedPluginData(SHARED, KEY_STATE, knownState);
      frame2.fills = [];
      frame2.clipsContent = false;
      figma.currentPage.appendChild(frame2);
      frame2.x = minX;
      frame2.y = minY;
      frame2.resize(Math.max(1, maxX - minX), Math.max(1, maxY - minY));
      frame2.expanded = false;
      frame2.locked = true;
      overlayOrigin = { x: minX, y: minY };
      overlayRef = frame2;
      ownIds.add(frame2.id);
      wrote = true;
    }
    const frame = overlayRef;
    if (careful) adoptChildren(frame);
    if (careful && frame.parent !== figma.currentPage) {
      figma.currentPage.appendChild(frame);
      frame.x = overlayOrigin.x;
      frame.y = overlayOrigin.y;
      wrote = true;
    }
    if (careful && (differs(frame.x, overlayOrigin.x) || differs(frame.y, overlayOrigin.y))) {
      frame.x = overlayOrigin.x;
      frame.y = overlayOrigin.y;
      wrote = true;
    }
    const seen = /* @__PURE__ */ new Set();
    for (const { o, name } of shown) {
      seen.add(o.id);
      const e = o.effective;
      const x = e.x - overlayOrigin.x;
      const y = e.y - overlayOrigin.y;
      const w = Math.max(0.01, e.w);
      const h = Math.max(0.01, e.h);
      const sig = `${x},${y},${w},${h}`;
      let d = drawn.get(o.id);
      if (d && careful) {
        if (d.rect.removed) {
          retire(d.rect.id);
          drawn.delete(o.id);
          d = void 0;
        } else if (differs(d.rect.x, x) || differs(d.rect.y, y) || differs(d.rect.width, w) || differs(d.rect.height, h)) {
          d.sig = "";
        }
      }
      if (!d) {
        d = newTarget(frame, o.id);
        drawn.set(o.id, d);
      }
      const label = `${name} \xB7 ${fmt(e.w)}\xD7${fmt(e.h)} \xB7 ${STATUS_WORD[o.status]}`;
      const paint = (t) => {
        if (t.sig !== sig) {
          t.rect.x = x;
          t.rect.y = y;
          t.rect.resize(w, h);
          t.sig = sig;
          wrote = true;
        }
        if (t.status !== o.status) {
          t.rect.fills = [{ type: "SOLID", color: COLORS[o.status], opacity: 0.14 }];
          t.rect.strokes = [{ type: "SOLID", color: COLORS[o.status] }];
          t.status = o.status;
          wrote = true;
        }
        if (t.label !== label) {
          t.rect.name = label;
          t.label = label;
          wrote = true;
        }
      };
      try {
        paint(d);
      } catch (err) {
        if (!isGone(d.rect)) throw err;
        retire(d.rect.id);
        d = newTarget(frame, o.id);
        drawn.set(o.id, d);
        paint(d);
      }
    }
    drawn.forEach((d, id) => {
      if (seen.has(id)) return;
      if (!d.rect.removed) d.rect.remove();
      retire(d.rect.id);
      drawn.delete(id);
      wrote = true;
    });
    if (drawNotes(frame)) wrote = true;
    if (careful) {
      drawn.forEach((d) => {
        if (!isGone(d.rect) && d.rect.parent !== frame) {
          frame.appendChild(d.rect);
          d.rect.x = Number(d.sig.split(",")[0]);
          d.rect.y = Number(d.sig.split(",")[1]);
          wrote = true;
        }
      });
      const tracked = /* @__PURE__ */ new Set();
      drawn.forEach((d) => tracked.add(d.rect.id));
      noteDrawn.forEach((d) => noteParts(d).forEach((n) => tracked.add(n.id)));
      for (const child of frame.children.slice()) {
        if (tracked.has(child.id)) continue;
        if (!child.getSharedPluginData(SHARED, KEY_FOR)) continue;
        const id = child.id;
        child.remove();
        retire(id);
        wrote = true;
      }
      figma.currentPage.findChildren((n) => n !== frame && (n.getPluginData(KEY_OVERLAY) === SESSION || isOverlayFrame(n))).forEach((n) => {
        rescueDesign(n);
        n.remove();
        wrote = true;
      });
      const siblings = frame.parent ? frame.parent.children : [];
      const above = siblings.slice(siblings.indexOf(frame) + 1);
      if (frame.parent && above.some((n) => !n.getPluginData(KEY_OVERLAY)) && Date.now() - lastLift > 2e3) {
        frame.parent.appendChild(frame);
        lastLift = Date.now();
        wrote = true;
      }
    }
    if (saveState(frame)) wrote = true;
    if (clearConverted()) wrote = true;
    if (wrote) lastOwnWrite = Date.now();
  }
  var knownState = "";
  var heldIds = [];
  function stateJson() {
    const ids = livePinned().map((n) => n.id);
    for (const id of heldIds) if (ids.indexOf(id) < 0) ids.push(id);
    const state = {
      v: 1,
      pinned: ids,
      notes: instanceNotes.map((n) => ({ key: n.key, owners: n.owners.filter((o) => !isGone(o)).map((o) => o.id), component: n.component, localId: n.localId })).filter((n) => n.owners.length > 0)
    };
    return JSON.stringify(state);
  }
  function saveState(frame) {
    const json = stateJson();
    const now = frame.getSharedPluginData(SHARED, KEY_STATE);
    if (now === json) {
      knownState = json;
      return false;
    }
    if (knownState && now && now !== knownState) {
      pending.reload = true;
      scheduleLive();
      return false;
    }
    frame.setSharedPluginData(SHARED, KEY_STATE, json);
    knownState = json;
    return true;
  }
  function readState(frame) {
    const empty = { v: 1, pinned: [], notes: [] };
    try {
      const raw = JSON.parse(frame.getSharedPluginData(SHARED, KEY_STATE));
      if (!raw || typeof raw !== "object") return empty;
      const pinnedIds = Array.isArray(raw.pinned) ? raw.pinned.filter((x) => typeof x === "string") : [];
      const notes2 = Array.isArray(raw.notes) ? raw.notes.filter((n) => n && typeof n.key === "string" && Array.isArray(n.owners) && typeof n.component === "string").map((n) => ({ key: n.key, owners: n.owners.filter((x) => typeof x === "string"), component: n.component, localId: typeof n.localId === "string" ? n.localId : "" })) : [];
      return { v: 1, pinned: pinnedIds, notes: notes2 };
    } catch (e) {
      return empty;
    }
  }
  function adoptFrame(frame) {
    if (overlayRef === frame && !isGone(frame)) return;
    overlayRef = frame;
    overlayOrigin = { x: frame.x, y: frame.y };
    drawn = /* @__PURE__ */ new Map();
    noteDrawn = /* @__PURE__ */ new Map();
    own(frame.id);
    if (!frame.locked) frame.locked = true;
  }
  function own(id) {
    retiredIds.delete(id);
    ownIds.add(id);
  }
  function adoptChildren(frame) {
    const kids = frame.children.slice().sort(byId);
    const notes2 = /* @__PURE__ */ new Map();
    const part = (key) => {
      let n = notes2.get(key);
      if (!n) notes2.set(key, n = { lines: /* @__PURE__ */ new Map(), arrows: /* @__PURE__ */ new Map() });
      return n;
    };
    const extra = [];
    for (const child of kids) {
      let tag = "";
      try {
        tag = child.getSharedPluginData(SHARED, KEY_FOR);
      } catch (e) {
        continue;
      }
      if (tag.indexOf("target:") === 0 && child.type === "RECTANGLE") {
        const id = tag.slice(7);
        const d = drawn.get(id);
        if (d && !isGone(d.rect) && d.rect !== child) {
          if (byId(child, d.rect) < 0) {
            extra.push(d.rect);
            drawn.set(id, { rect: child, sig: "", status: "", label: "" });
            own(child.id);
          } else extra.push(child);
        } else if (!d || isGone(d.rect)) {
          drawn.set(id, { rect: child, sig: "", status: "", label: "" });
          own(child.id);
        }
      } else if (tag.indexOf("note:") === 0 && child.type === "FRAME") {
        const n = part(tag.slice(5));
        if (n.box) extra.push(child);
        else n.box = child;
      } else if ((tag.indexOf("line:") === 0 || tag.indexOf("arrow:") === 0) && child.type === "VECTOR") {
        const rest = tag.slice(tag.indexOf(":") + 1);
        const at = rest.lastIndexOf(":");
        const key = rest.slice(0, at);
        const i = Number(rest.slice(at + 1));
        const list = tag.indexOf("line:") === 0 ? part(key).lines : part(key).arrows;
        if (list.has(i)) extra.push(child);
        else list.set(i, child);
      }
    }
    notes2.forEach((n, key) => {
      const known = noteDrawn.get(key);
      const text = n.box && n.box.children[0] && n.box.children[0].type === "TEXT" ? n.box.children[0] : null;
      if (known || !n.box || !text) return;
      const lines = [];
      const arrows = [];
      for (let i = 0; n.lines.has(i) && n.arrows.has(i); i++) {
        lines.push(n.lines.get(i));
        arrows.push(n.arrows.get(i));
      }
      noteDrawn.set(key, { box: n.box, text, lines, arrows, sig: "", textSig: "", styled: "" });
      for (const x of [n.box, text, ...lines, ...arrows]) own(x.id);
    });
    for (const x of extra) {
      try {
        x.remove();
      } catch (e) {
      }
    }
  }
  var instanceNotes = [];
  var noteDrawn = /* @__PURE__ */ new Map();
  var MAX_ARROWS = 1;
  var rgb = (hex) => ({ r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 });
  var NOTE = { width: 283, padX: 12, padY: 10, radius: 12, fill: rgb("#FFDEC5"), text: rgb("#180200"), textOpacity: 0.7851766347885132, line: rgb("#FFDEC5"), lineWeight: 3, lineRadius: 11, size: 12, lineHeight: 18, gap: 48 };
  var ONEUI_NOTE = {
    fill: "093ec62b042dd50ce6f58d33b90ee5a2f629e632",
    // colour/surface/surface (15 Brand)
    text: "40daa2243173c0b739b64bbd2657b891d7932103",
    // colour/content/medium (15 Brand)
    padX: "6e80f29db4b01368e0b4c490b5d15e8199f83c11",
    // dimensions/spacings/3 (15 Brand)
    padY: "5e62011e1d1ee0e658b652004222f3ef68c4ec59",
    // dimensions/spacings/2-5 (15 Brand)
    textStyle: "a01bfce431c435be9513b6dc40a3143c281a5234",
    // body/XS/low
    modes: [
      ["78bba76028eed9d021e6fba2844aac06108aae9b", "warning"],
      // 01 Appearance
      ["367c97792c88ab4f266c9e8ee5d0dfc7bc5b1ba0", "subtle"],
      // 03 Surface
      ["bf11f46cc58cb243339e1bd1df4e8cad3fbfc0c8", "2500-1300"],
      // 16 Parent range
      ["25e11885c839544ec877592b3466f3a3baf67e7c", "2500"]
      // 18 Parent >1200
    ]
  };
  var noteTokens = null;
  var noteTokensTried = false;
  var modesSeen = "";
  var noteTokensRetryAt = 0;
  async function loadNoteTokens() {
    if (noteTokens || noteTokensTried && Date.now() < noteTokensRetryAt) return;
    noteTokensTried = true;
    let slow = false;
    const ask = async (work) => {
      const noAnswer2 = { none: true };
      let got2;
      try {
        got2 = await bounded(
          work().then(
            (v) => ({ v }),
            () => ({ failed: true })
          ),
          noAnswer2,
          8e3
        );
      } catch (e) {
        return null;
      }
      if (got2 === noAnswer2) {
        slow = true;
        return null;
      }
      return "v" in got2 ? got2.v : null;
    };
    const variable = (key) => ask(() => figma.variables.importVariableByKeyAsync(key));
    const textStyle = async () => {
      try {
        const style2 = await ask(() => figma.importStyleByKeyAsync(ONEUI_NOTE.textStyle));
        if (!style2 || style2.type !== "TEXT") return null;
        await figma.loadFontAsync(style2.fontName);
        return style2;
      } catch (e) {
        return null;
      }
    };
    const mode = async ([key, modeName]) => {
      try {
        const list = await ask(() => figma.teamLibrary.getVariablesInLibraryCollectionAsync(key)) || [];
        let one = null;
        for (const lv of list.slice(0, 3)) {
          one = await variable(lv.key);
          if (one) break;
        }
        const collection = one ? await ask(() => figma.variables.getVariableCollectionByIdAsync(one.variableCollectionId)) : null;
        const m = collection ? collection.modes.find((x) => x.name === modeName) : void 0;
        return collection && m ? { collection, modeId: m.modeId } : null;
      } catch (e) {
        return null;
      }
    };
    const all = Promise.all([
      variable(ONEUI_NOTE.fill),
      variable(ONEUI_NOTE.text),
      variable(ONEUI_NOTE.padX),
      variable(ONEUI_NOTE.padY),
      textStyle(),
      Promise.all(ONEUI_NOTE.modes.map(mode))
    ]);
    const noAnswer = { none: true };
    const got = await bounded(all, noAnswer, 12e3);
    if (got === noAnswer) slow = true;
    const [fill, text, padX, padY, style, found] = got === noAnswer ? [null, null, null, null, null, []] : got;
    const modes = found.filter((m) => !!m);
    noteTokens = fill && text && modes.length === ONEUI_NOTE.modes.length ? { fill, text, padX, padY, style, modes } : null;
    if (noteTokens) return;
    if (slow) {
      noteTokensRetryAt = Date.now() + 6e4;
      notes.push("Figma was slow to answer about the OneUI library, so the notes use fixed colours for now.");
    } else {
      noteTokensRetryAt = Date.now() + 10 * 6e4;
      notes.push("The OneUI Foundations library is not available in this file, so the notes use fixed colours.");
    }
  }
  var NOTE_LEAD = "Container touch targets can't be applied to an instance. Apply on ";
  var noteFonts = null;
  async function loadNoteFonts() {
    if (noteFonts) return true;
    try {
      const direct = { regular: { family: "JioType Var", style: "Regular" }, bold: { family: "JioType Var", style: "Bold" } };
      await Promise.all([figma.loadFontAsync(direct.regular), figma.loadFontAsync(direct.bold)]);
      noteFonts = direct;
      return true;
    } catch (e) {
    }
    const choices = [];
    try {
      const all = await bounded(figma.listAvailableFontsAsync(), [], 8e3);
      const jio = all.filter((f) => /jiotype/i.test(f.fontName.family));
      const families = jio.map((f) => f.fontName.family).filter((f, i, a) => a.indexOf(f) === i);
      families.sort((a, b) => (/var/i.test(b) ? 1 : 0) - (/var/i.test(a) ? 1 : 0));
      for (const family of families) {
        const styles = jio.filter((f) => f.fontName.family === family).map((f) => f.fontName.style);
        const regular = styles.find((x) => /^(regular|book|normal)$/i.test(x));
        const bold = styles.find((x) => /^bold$/i.test(x)) || styles.find((x) => /semi ?bold|medium/i.test(x));
        if (regular && bold) choices.push({ regular: { family, style: regular }, bold: { family, style: bold } });
      }
    } catch (e) {
    }
    choices.push({ regular: { family: "Inter", style: "Regular" }, bold: { family: "Inter", style: "Bold" } });
    for (const c of choices) {
      try {
        await Promise.all([figma.loadFontAsync(c.regular), figma.loadFontAsync(c.bold)]);
        noteFonts = c;
        return true;
      } catch (e) {
      }
    }
    return false;
  }
  function lockingInstance(node) {
    const outermost2 = (throughSlots) => {
      let found = null;
      for (let p = node.parent; p && p.type !== "PAGE" && p.type !== "DOCUMENT"; p = p.parent) {
        if (isSlot(p) && !throughSlots) break;
        if (p.type === "INSTANCE") found = p;
      }
      return found;
    };
    try {
      return outermost2(false) || outermost2(true);
    } catch (e) {
      return null;
    }
  }
  function related(a, b) {
    return isWithin(a, /* @__PURE__ */ new Set([b.id])) || isWithin(b, /* @__PURE__ */ new Set([a.id]));
  }
  function noteAreaNode(owner) {
    const { screenTop } = contextOf(owner);
    return screenTop || placeOf(owner).top;
  }
  async function notesFor(locked) {
    const owners = /* @__PURE__ */ new Map();
    for (const n of locked) {
      if (isGone(n)) continue;
      const o = lockingInstance(n);
      if (o && !isGone(o)) owners.set(o.id, o);
    }
    const byKey = /* @__PURE__ */ new Map();
    for (const owner of Array.from(owners.values())) {
      let component = "";
      let localId = "";
      let componentKey = "";
      try {
        component = owner.name;
        componentKey = "name:" + owner.name;
        if (owner.type === "INSTANCE" && Date.now() >= slowUntil) {
          const main = await bounded(owner.getMainComponentAsync(), null, 8e3, slowNote);
          if (main && !isGone(main)) {
            const set = main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
            component = set ? set.name : main.name;
            componentKey = set ? set.id : main.id;
            if (!main.remote) localId = main.id;
          }
        }
        if (isGone(owner)) continue;
        const key = `${noteAreaNode(owner).id}|${componentKey}`;
        const note = byKey.get(key);
        if (note) note.owners.push(owner);
        else byKey.set(key, { key, owners: [owner], component, localId });
      } catch (e) {
        if (!isGone(owner)) throw e;
      }
    }
    return Array.from(byKey.values());
  }
  var notesPrep = null;
  function prepareNotes() {
    if (notesPrep) return;
    notesPrep = Promise.all([loadNoteFonts(), loadNoteTokens()]).then(
      () => void 0,
      () => void 0
    ).then(() => {
      notesPrep = null;
      if (closed) return;
      pending.any = true;
      scheduleLive();
    });
  }
  function liveNotes() {
    if (!noteFonts) return [];
    const live = livePinned();
    const out = [];
    instanceNotes = instanceNotes.filter((n) => {
      n.owners = n.owners.filter((o) => !isGone(o));
      return n.owners.length > 0;
    });
    for (const note of instanceNotes) {
      const owners = note.owners.filter((o) => {
        try {
          return live.some((p) => related(p, o)) && isShown(o) && !!o.absoluteBoundingBox;
        } catch (e) {
          return false;
        }
      });
      if (owners.length) out.push({ note, owners });
    }
    return out;
  }
  var rectOfBox = (b) => ({ x: b.x, y: b.y, w: b.width, h: b.height });
  function notePaint(color, variable, opacity = 1) {
    const paint = { type: "SOLID", color, opacity };
    return variable ? figma.variables.setBoundVariableForPaint(paint, "color", variable) : paint;
  }
  function styleLine(v) {
    v.fills = [];
    v.strokes = [notePaint(NOTE.line, noteTokens ? noteTokens.fill : null)];
    v.strokeWeight = NOTE.lineWeight;
    v.strokeCap = "ROUND";
    v.strokeJoin = "ROUND";
    v.cornerRadius = NOTE.lineRadius;
  }
  function newVector(frame, tag) {
    const v = figma.createVector();
    v.setSharedPluginData(SHARED, KEY_FOR, tag);
    frame.insertChild(0, v);
    styleLine(v);
    ownIds.add(v.id);
    return v;
  }
  var styleSig = () => noteTokens ? "tokens" : "fixed";
  function styleBox(box, text) {
    box.layoutMode = "VERTICAL";
    box.counterAxisSizingMode = "FIXED";
    box.primaryAxisSizingMode = "AUTO";
    box.paddingLeft = box.paddingRight = NOTE.padX;
    box.paddingTop = box.paddingBottom = NOTE.padY;
    const t = noteTokens;
    if (t && t.padX) {
      box.setBoundVariable("paddingLeft", t.padX);
      box.setBoundVariable("paddingRight", t.padX);
    }
    if (t && t.padY) {
      box.setBoundVariable("paddingTop", t.padY);
      box.setBoundVariable("paddingBottom", t.padY);
    }
    box.cornerRadius = NOTE.radius;
    box.fills = [notePaint(NOTE.fill, t ? t.fill : null)];
    box.clipsContent = false;
    if (text) text.fills = [notePaint(NOTE.text, t ? t.text : null, t ? 1 : NOTE.textOpacity)];
  }
  function newNote(frame, fonts, key) {
    const box = figma.createFrame();
    frame.appendChild(box);
    box.setSharedPluginData(SHARED, KEY_FOR, `note:${key}`);
    box.layoutMode = "VERTICAL";
    box.resize(NOTE.width, 40);
    const text = figma.createText();
    box.appendChild(text);
    text.fontName = fonts.regular;
    text.fontSize = NOTE.size;
    text.lineHeight = { unit: "PIXELS", value: NOTE.lineHeight };
    styleBox(box, text);
    ownIds.add(box.id);
    ownIds.add(text.id);
    return { box, text, lines: [], arrows: [], sig: "", textSig: "", styled: styleSig() };
  }
  function writeNoteText(text, n, fonts) {
    const full = `${NOTE_LEAD}${n.component}.`;
    text.characters = full;
    const box = text.parent && text.parent.type === "FRAME" ? text.parent : null;
    const measured = box ? box.width - box.paddingLeft - box.paddingRight : NaN;
    const inside = isFinite(measured) && measured > 0 ? measured : NOTE.width - 2 * NOTE.padX;
    text.resize(Math.max(1, inside), Math.max(1, text.height));
    text.textAutoResize = "HEIGHT";
    text.setRangeFontName(0, full.length, fonts.regular);
    text.setRangeTextDecoration(0, full.length, "NONE");
    text.setRangeHyperlink(0, full.length, null);
    const start = NOTE_LEAD.length;
    const end = start + n.component.length;
    const name = () => {
      if (end <= start) return;
      text.setRangeFontName(start, end, fonts.bold);
      text.setRangeTextDecoration(start, end, "UNDERLINE");
      if (n.localId) text.setRangeHyperlink(start, end, { type: "NODE", value: n.localId });
    };
    name();
    const style = noteTokens ? noteTokens.style : null;
    if (style) {
      text.setTextStyleIdAsync(style.id).then(() => {
        if (isGone(text) || text.characters !== full) return;
        name();
        lastOwnWrite = Date.now();
        pending.any = true;
        scheduleLive();
      }).catch(() => {
      });
    }
  }
  function setPath(v, pts) {
    const minX = Math.min(...pts.map((p) => p.x));
    const minY = Math.min(...pts.map((p) => p.y));
    v.vectorPaths = [{ windingRule: "NONE", data: pts.map((p, i) => `${i ? "L" : "M"} ${p.x - minX} ${p.y - minY}`).join(" ") }];
    v.x = minX - overlayOrigin.x;
    v.y = minY - overlayOrigin.y;
  }
  function removeNodes(nodes) {
    for (const n of nodes) {
      try {
        if (!isGone(n)) n.remove();
      } catch (e) {
      }
      retire(n.id);
    }
  }
  function dropNote(key) {
    const d = noteDrawn.get(key);
    if (!d) return;
    removeNodes([d.box, ...d.lines, ...d.arrows]);
    retire(d.text.id);
    noteDrawn.delete(key);
  }
  var loadedTextFonts = /* @__PURE__ */ new Set();
  var unloadableNotes = /* @__PURE__ */ new Set();
  function textReady(text) {
    try {
      if (text.characters.length === 0) return true;
      const fonts = text.getRangeAllFontNames(0, text.characters.length);
      return fonts.every((f) => loadedTextFonts.has(`${f.family}/${f.style}`) || noteFonts !== null && [noteFonts.regular, noteFonts.bold].some((n) => n.family === f.family && n.style === f.style));
    } catch (e) {
      return true;
    }
  }
  function loadTextFonts(text, key) {
    if (unloadableNotes.has(key)) return;
    let fonts = [];
    try {
      fonts = text.getRangeAllFontNames(0, text.characters.length);
    } catch (e) {
      return;
    }
    Promise.all(fonts.map((f) => figma.loadFontAsync(f).then(() => loadedTextFonts.add(`${f.family}/${f.style}`)))).then(() => {
      pending.any = true;
      scheduleLive();
    }).catch(() => {
      unloadableNotes.add(key);
    });
  }
  var noteParts = (d) => [d.box, ...d.lines, ...d.arrows];
  function noteObstacles(areas) {
    const out = [];
    for (const n of figma.currentPage.children) {
      try {
        if (areas.has(n.id) || !n.visible || n.getPluginData(KEY_OVERLAY)) continue;
        const b = n.absoluteBoundingBox;
        if (b) out.push(rectOfBox(b));
      } catch (e) {
      }
    }
    return out;
  }
  function drawNotes(frame) {
    let wrote = false;
    if (notesPrep && instanceNotes.length) return false;
    const fonts = noteFonts;
    const want = fonts ? liveNotes() : [];
    if (want.length && noteTokens) {
      let now = "";
      try {
        now = JSON.stringify(frame.explicitVariableModes || {});
      } catch (e) {
        now = "";
      }
      if (now !== modesSeen) {
        for (const m of noteTokens.modes) {
          try {
            const set = frame.explicitVariableModes || {};
            if (set[m.collection.id] !== m.modeId) {
              frame.setExplicitVariableModeForCollection(m.collection, m.modeId);
              wrote = true;
            }
          } catch (e) {
          }
        }
        try {
          modesSeen = JSON.stringify(frame.explicitVariableModes || {});
        } catch (e) {
          modesSeen = now;
        }
      }
    }
    const seen = /* @__PURE__ */ new Set();
    const ins = [];
    const areas = /* @__PURE__ */ new Set();
    for (const { note, owners } of want) {
      if (!fonts) break;
      let d = noteDrawn.get(note.key);
      if (d && (isGone(d.text) || noteParts(d).some((x) => isGone(x) || x.parent !== frame))) {
        dropNote(note.key);
        d = void 0;
      }
      if (!d) {
        d = newNote(frame, fonts, note.key);
        noteDrawn.set(note.key, d);
        wrote = true;
      }
      if (d.styled !== styleSig()) {
        styleBox(d.box, d.text);
        for (const v of [...d.lines, ...d.arrows]) styleLine(v);
        d.styled = styleSig();
        d.textSig = "";
        wrote = true;
      }
      const textSig = `${note.component}|${note.localId}`;
      if (d.textSig !== textSig && !textReady(d.text)) {
        loadTextFonts(d.text, note.key);
      } else if (d.textSig !== textSig) {
        writeNoteText(d.text, note, fonts);
        d.box.name = `Touch target note \xB7 ${note.component}`;
        d.textSig = textSig;
        wrote = true;
      }
      seen.add(note.key);
      const copies = owners.map((o) => rectOfBox(o.absoluteBoundingBox)).sort((p, q) => p.y - q.y || p.x - q.x);
      const shown = copies.slice(0, MAX_ARROWS);
      while (d.lines.length < shown.length) {
        const i = d.lines.length;
        d.lines.push(newVector(frame, `line:${note.key}:${i}`));
        d.arrows.push(newVector(frame, `arrow:${note.key}:${i}`));
        wrote = true;
      }
      while (d.lines.length > shown.length) {
        removeNodes([d.lines.pop(), d.arrows.pop()]);
        d.sig = "";
        wrote = true;
      }
      const area = noteAreaNode(note.owners[0]);
      areas.add(area.id);
      const ab = area.absoluteBoundingBox;
      ins.push({ id: note.key, targets: copies, area: ab ? rectOfBox(ab) : copies[0], w: d.box.width, h: d.box.height });
    }
    for (const o of placeNotes(ins, noteObstacles(areas), NOTE.gap)) {
      const d = noteDrawn.get(o.id);
      const sig = JSON.stringify([o.box.x, o.box.y, o.lines, o.arrows, overlayOrigin]);
      if (d.sig === sig) continue;
      d.box.x = o.box.x - overlayOrigin.x;
      d.box.y = o.box.y - overlayOrigin.y;
      o.lines.forEach((l, i) => setPath(d.lines[i], l));
      o.arrows.forEach((l, i) => setPath(d.arrows[i], l));
      d.sig = sig;
      wrote = true;
    }
    Array.from(noteDrawn.keys()).forEach((key) => {
      if (!seen.has(key)) {
        dropNote(key);
        wrote = true;
      }
    });
    return wrote;
  }
  function canHoldWrapper(parent) {
    if (!parent) return false;
    return parent.type === "FRAME" || isSlot(parent) || parent.type === "GROUP" || parent.type === "COMPONENT" || parent.type === "SECTION" || parent.type === "PAGE";
  }
  function flowDirection(node) {
    if (!node || !("layoutMode" in node)) return null;
    return node.layoutMode === "HORIZONTAL" || node.layoutMode === "VERTICAL" ? node.layoutMode : null;
  }
  function isGrid(node) {
    return !!node && "layoutMode" in node && node.layoutMode === "GRID";
  }
  function setSizing(node, h, v) {
    if (!("layoutSizingHorizontal" in node)) return true;
    let ok = true;
    try {
      if (node.layoutSizingHorizontal !== h) node.layoutSizingHorizontal = h;
    } catch (e) {
      ok = false;
    }
    try {
      if (node.layoutSizingVertical !== v) node.layoutSizingVertical = v;
    } catch (e) {
      ok = false;
    }
    return ok;
  }
  function isUpright(node) {
    if (!("relativeTransform" in node)) return true;
    const t = node.relativeTransform;
    const near = (a, b) => Math.abs(a - b) < 1e-4;
    return near(t[0][0], 1) && near(t[0][1], 0) && near(t[1][0], 0) && near(t[1][1], 1);
  }
  async function applyContainers(found, roots) {
    const res = { wrapped: 0, already: 0, alreadyBigEnough: 0, insideInstance: 0, notPossible: 0, noRoom: 0, failed: 0, broken: 0, sizingLost: 0, reason: "", locked: [] };
    const inMain = (n) => {
      for (let p = n; p; p = p.parent) if (p.type === "COMPONENT") return true;
      return false;
    };
    const mainSelected = roots.some((r) => !isGone(r) && inMain(r));
    const wanted = found.map((f) => {
      try {
        const b = f.wrapper ? f.wrapper.absoluteBoundingBox : f.node.absoluteBoundingBox;
        if (!b) return null;
        const r = { x: b.x, y: b.y, w: b.width, h: b.height };
        return f.wrapper ? r : expand(r, minFor(f.node));
      } catch (e) {
        return null;
      }
    });
    const holds = (outer, inner) => {
      try {
        for (let p = inner.parent; p; p = p.parent) if (p === outer || p.id === outer.id) return true;
      } catch (e) {
      }
      return false;
    };
    const crowded = (i) => {
      const mine = wanted[i];
      if (!mine) return false;
      for (let j = 0; j < wanted.length; j++) {
        const other = wanted[j];
        if (j === i || !other) continue;
        if (contains(other, mine) || contains(mine, other)) continue;
        if (overlapArea(mine, other) <= 0) continue;
        if (holds(found[i].node, found[j].node) || holds(found[j].node, found[i].node)) continue;
        return true;
      }
      return false;
    };
    for (let i = 0; i < found.length; i++) {
      if (i > 0 && i % 40 === 0) await breathe();
      const f = found[i];
      const node = f.node;
      if (isGone(node)) continue;
      if (f.wrapper) {
        res.already++;
        continue;
      }
      if (!mainSelected && inMain(node.parent)) {
        res.notPossible++;
        continue;
      }
      const min = minFor(node);
      if (!(min > 0) || node.width >= min && node.height >= min) {
        res.alreadyBigEnough++;
        continue;
      }
      if (f.insideInstance) {
        res.insideInstance++;
        res.locked.push(node);
        continue;
      }
      const parent = node.parent;
      if (node.type === "COMPONENT" || !canHoldWrapper(parent) || !("layoutPositioning" in node) || !("layoutSizingHorizontal" in node) || isGrid(parent) || !isUpright(node)) {
        res.notPossible++;
        continue;
      }
      const direction = flowDirection(parent);
      const flow = direction !== null && node.layoutPositioning === "AUTO";
      if (!flow && crowded(i)) {
        res.noRoom++;
        continue;
      }
      const saved = {
        h: node.layoutSizingHorizontal,
        v: node.layoutSizingVertical,
        flow,
        abs: direction !== null && node.layoutPositioning === "ABSOLUTE",
        c: "constraints" in node ? node.constraints : null
      };
      const x = node.x;
      const y = node.y;
      const w = node.width;
      const h = node.height;
      const index = parent.children.indexOf(node);
      let wrapper = null;
      try {
        wrapper = figma.createFrame();
        wrapper.name = "touch-target";
        wrapper.fills = [];
        wrapper.clipsContent = false;
        wrapper.layoutMode = direction || "HORIZONTAL";
        wrapper.primaryAxisAlignItems = "CENTER";
        wrapper.counterAxisAlignItems = "CENTER";
        wrapper.primaryAxisSizingMode = "AUTO";
        wrapper.counterAxisSizingMode = "AUTO";
        parent.insertChild(index, wrapper);
        wrapper.appendChild(node);
        if (node.layoutPositioning !== "AUTO") node.layoutPositioning = "AUTO";
        wrapper.minWidth = min;
        wrapper.minHeight = min;
        let sized = true;
        if (flow) {
          sized = setSizing(wrapper, saved.h === "FILL" ? "FILL" : "HUG", saved.v === "FILL" ? "FILL" : "HUG") && sized;
          sized = setSizing(node, saved.h, saved.v) && sized;
        } else {
          sized = setSizing(node, saved.h, saved.v) && sized;
          if (saved.abs) wrapper.layoutPositioning = "ABSOLUTE";
          if (saved.c && (parent.type === "FRAME" || parent.type === "COMPONENT" || isSlot(parent))) wrapper.constraints = saved.c;
          wrapper.x = x - (wrapper.width - w) / 2;
          wrapper.y = y - (wrapper.height - h) / 2;
        }
        writeData(wrapper, KEY_WRAPPER, JSON.stringify(saved));
        res.wrapped++;
        if (!sized) res.sizingLost++;
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        const refused = inSlotOfInstance(node) && /instance/i.test(why);
        if (!refused && !res.reason) res.reason = why;
        let restored = true;
        try {
          if (wrapper && !wrapper.removed) {
            if (node.parent === wrapper) {
              parent.insertChild(index, node);
              restore(node, saved, flow, saved.abs, x, y);
            }
            wrapper.remove();
          }
        } catch (e2) {
          restored = false;
        }
        if (!restored) res.broken++;
        else if (refused) {
          res.insideInstance++;
          res.locked.push(node);
        } else res.failed++;
      }
    }
    return res;
  }
  function restore(node, saved, flow, abs, x, y) {
    if (flow) return setSizing(node, saved.h, saved.v);
    if (abs && "layoutPositioning" in node) node.layoutPositioning = "ABSOLUTE";
    const sized = setSizing(node, saved.h === "FILL" ? "FIXED" : saved.h, saved.v === "FILL" ? "FIXED" : saved.v);
    if (saved.c && "constraints" in node && node.parent && (node.parent.type === "FRAME" || node.parent.type === "COMPONENT" || isSlot(node.parent))) node.constraints = saved.c;
    node.x = x;
    node.y = y;
    return sized;
  }
  function syncContainers(roots) {
    const res = { changed: 0, stuck: 0 };
    const visit = (n) => {
      if (isWrapper(n) && n.children.length === 1 && !lockedInInstance(n)) {
        const child = n.children[0];
        const min = minFor(child);
        if (n.minWidth !== min || n.minHeight !== min) {
          try {
            const free = !(flowDirection(n.parent) !== null && n.layoutPositioning === "AUTO");
            const at = free ? { x: n.x + child.x, y: n.y + child.y } : null;
            n.minWidth = min;
            n.minHeight = min;
            if (at) {
              n.x += at.x - (n.x + child.x);
              n.y += at.y - (n.y + child.y);
            }
            res.changed++;
          } catch (e) {
            res.stuck++;
          }
        }
      }
      if ("children" in n) n.children.forEach(visit);
    };
    roots.forEach((r) => {
      if (isGone(r)) return;
      if (isWrapper(r.parent)) visit(r.parent);
      else visit(r);
    });
    return res;
  }
  async function removeContainers(roots) {
    const wrappers = [];
    const visit = (n) => {
      if (isWrapper(n)) wrappers.push(n);
      if ("children" in n) n.children.forEach(visit);
    };
    roots.forEach((r) => {
      if (isGone(r)) return;
      if (isWrapper(r.parent)) wrappers.push(r.parent);
      visit(r);
    });
    const res = { removed: 0, kept: 0, insideInstance: 0, notRestored: 0, failed: 0, empty: 0, reason: "" };
    const note = (e) => {
      if (!res.reason) res.reason = e instanceof Error ? e.message : String(e);
    };
    const seen = /* @__PURE__ */ new Set();
    let steps = 0;
    for (const wrapper of wrappers) {
      if (++steps % 40 === 0) await breathe();
      if (isGone(wrapper) || seen.has(wrapper.id)) continue;
      seen.add(wrapper.id);
      const parent = wrapper.parent;
      if (!parent) continue;
      if (lockedInInstance(wrapper)) {
        res.insideInstance++;
        continue;
      }
      if (wrapper.children.length === 0) {
        wrapper.remove();
        res.empty++;
        continue;
      }
      if (wrapper.children.length > 1) {
        res.kept++;
        continue;
      }
      const child = wrapper.children[0];
      let saved;
      try {
        saved = JSON.parse(readData(wrapper, KEY_WRAPPER));
        if (!saved || typeof saved !== "object") throw new Error("unreadable");
      } catch (e) {
        saved = {
          h: wrapper.layoutSizingHorizontal === "FILL" ? "FILL" : child.type === "TEXT" ? "HUG" : "FIXED",
          v: wrapper.layoutSizingVertical === "FILL" ? "FILL" : child.type === "TEXT" ? "HUG" : "FIXED",
          flow: false,
          abs: false,
          c: null
        };
      }
      const dir = flowDirection(parent);
      const flowNow = dir !== null && wrapper.layoutPositioning === "AUTO";
      const absNow = dir !== null && wrapper.layoutPositioning === "ABSOLUTE";
      const x = wrapper.x + child.x;
      const y = wrapper.y + child.y;
      const index = parent.children.indexOf(wrapper);
      try {
        parent.insertChild(index, child);
      } catch (e) {
        if (inSlotOfInstance(wrapper) && /instance/i.test(e instanceof Error ? e.message : String(e))) {
          res.insideInstance++;
          continue;
        }
        note(e);
        res.failed++;
        continue;
      }
      let exact = true;
      try {
        exact = restore(child, saved, flowNow, absNow, x, y);
      } catch (e) {
        note(e);
        exact = false;
      }
      try {
        if (!isGone(wrapper)) wrapper.remove();
      } catch (e) {
        note(e);
      }
      if (exact) res.removed++;
      else res.notRestored++;
    }
    return res;
  }
  var problem = (text) => ({ shown: text, log: text });
  var done = (log, problems = []) => ({ shown: problems.join(" "), log: [log].concat(problems).join(" ") });
  async function setTarget(value) {
    const picked = currentSelection();
    if (!picked.length) return problem("Select a layer first.");
    const sel = picked.filter((n) => !isWrapper(n));
    if (!sel.length) return problem(picked.length === 1 ? "That is a touch-target container. Select the layer inside it." : "Those are touch-target containers. Select the layers inside them.");
    loadComponentMarks();
    let layers = 0;
    let refused = 0;
    const components = [];
    let registryChanged = false;
    for (const n of sel) {
      try {
        if (isMain(n)) {
          const c = await componentOf(n);
          if (!c) {
            refused++;
            continue;
          }
          if (readData(n, KEY_MARK)) writeData(n, KEY_MARK, "");
          const key = c.keys[0];
          if (value) componentMarks[key] = value;
          else delete componentMarks[key];
          registryChanged = true;
          const name = n.type === "COMPONENT" && n.parent && n.parent.type === "COMPONENT_SET" ? `${n.parent.name} (${n.name})` : n.name;
          if (components.indexOf(name) < 0) components.push(name);
        } else {
          writeData(n, KEY_MARK, value);
          layers++;
          if (!value && Object.keys(componentMarks).length) {
            const c = await componentOf(n);
            if (c && c.remote && c.keys.some((k) => componentMarks[k])) {
              for (const k of c.keys) delete componentMarks[k];
              registryChanged = true;
              if (components.indexOf(c.name) < 0) components.push(c.name);
            }
          }
        }
      } catch (e) {
        if (isGoneError(e)) continue;
        refused++;
      }
    }
    if (registryChanged) {
      writeData(figma.root, KEY_COMPONENTS, JSON.stringify(componentMarks));
      componentMarksRaw = "";
      loadComponentMarks();
    }
    if (!layers && !components.length) return problem("Figma did not allow that change.");
    const issues = [];
    if (refused) issues.push(`${refused} could not be changed.`);
    if (value === "yes") {
      const flat = sel.filter((n) => !isMain(n) && !(n.width > 0 && n.height > 0)).length;
      if (flat) issues.push(`${flat} ${flat === 1 ? "has" : "have"} no width or height, so no target can be drawn for ${flat === 1 ? "it" : "them"}.`);
    }
    const what = [layers ? `${layers} layer${layers === 1 ? "" : "s"}` : "", components.length ? `every copy of "${components.join('", "')}" in this file` : ""].filter(Boolean).join(" and ");
    const verb = value === "yes" ? "Touch target on for" : value === "no" ? "Touch target off for" : "Back to auto for";
    return done(`${verb} ${what}.`, issues);
  }
  function chosenFor(node, c) {
    if (isMain(node)) {
      const forCopies = c && c.keys.length ? componentMarks[c.keys[0]] : void 0;
      if (forCopies) return forCopies;
    }
    const own2 = readData(node, KEY_MARK);
    if (own2 === "yes" || own2 === "no") return own2;
    if (!isMain(node) && c && c.remote) {
      for (const k of c.keys) if (componentMarks[k]) return componentMarks[k];
    }
    return "";
  }
  var overlayOn = false;
  async function selectedState() {
    const blank = {
      count: 0,
      /** 'yes' | 'no' | '' for the selection, or 'mixed' when the selected layers differ. */
      mark: "",
      /** What the plugin decides on its own, before any choice made for this one layer. */
      auto: "not tappable",
      sizeCount: 0,
      /** The platform picked on the layer itself ('' when it follows what is around it, 'mixed' when layers differ). */
      platform: "",
      /** The platform it follows when nothing is picked on it. */
      platformAuto: DEFAULT_PLATFORM,
      sizes: SIZES,
      /** What the Show / Hide button does now: 'show' or 'hide'. */
      targets: overlayOn ? "hide" : "show"
    };
    try {
      loadComponentMarks();
      forgetCollections(3e3);
      const sel = currentSelection();
      const first = sel[0];
      const sizeTargets = await sizeRoots();
      const sizeFirst = sizeTargets[0];
      const state = __spreadProps(__spreadValues({}, blank), { count: sel.length, sizeCount: sizeTargets.length, targets: targetsAction() });
      const some = (list) => list.slice(0, 200);
      if (sizeFirst) {
        const picks = some(sizeTargets).map((n) => ownPlatform(n));
        state.platform = picks.every((v) => v === picks[0]) ? picks[0] : "mixed";
        state.platformAuto = inheritedPlatform(sizeFirst);
      }
      if (!first) return state;
      const anyComponentMarks = Object.keys(componentMarks).length > 0;
      const infoOf = async (n) => isMain(n) || anyComponentMarks ? componentOf(n) : null;
      const marks = [];
      for (const n of some(sel)) marks.push(chosenFor(n, await infoOf(n)));
      state.mark = marks.every((v) => v === marks[0]) ? marks[0] : "mixed";
      const sample = first.type === "COMPONENT_SET" ? first.children.filter((n) => n.type === "COMPONENT")[0] || first : first;
      const ignore = [];
      if (isMain(first)) {
        const own2 = await componentOf(first);
        if (own2) ignore.push(own2.keys[0]);
        if (sample !== first) {
          const v = await componentOf(sample);
          if (v) ignore.push(v.keys[0]);
        }
      }
      state.auto = await autoReason(sample, anyComponentMarks, ignore) ? "tappable" : "not tappable";
      return state;
    } catch (e) {
      if (isGoneError(e)) {
        try {
          return __spreadProps(__spreadValues({}, blank), { targets: targetsAction() });
        } catch (e2) {
          return blank;
        }
      }
      throw e;
    }
  }
  async function sizeRoots() {
    const sel = currentSelection();
    if (sel.length) return sel;
    return livePinned();
  }
  async function setPlatform(value) {
    const targets = await sizeRoots();
    if (!targets.length) return problem("Select a frame first.");
    let changedCount = 0;
    const changed = [];
    for (const n of targets) {
      try {
        writeData(n, KEY_PLATFORM, value);
        changed.push(n);
        changedCount++;
      } catch (e) {
      }
    }
    if (!changedCount) return problem("Figma did not allow that change.");
    const refused = targets.length - changedCount;
    const sync = syncContainers(changed);
    const resized = sync.changed ? ` ${sync.changed} container${sync.changed === 1 ? "" : "s"} resized.` : "";
    const issues = [];
    if (sync.stuck) issues.push(`${sync.stuck} container${sync.stuck === 1 ? "" : "s"} could not be resized: auto layout was removed from ${sync.stuck === 1 ? "it" : "them"}.`);
    if (refused) issues.push(`${refused} selected layer${refused === 1 ? "" : "s"} could not be changed.`);
    const where = namesOf(changed);
    const one = changed.length === 1;
    if (!value) {
      const follows = inheritedPlatform(changed[0]) === "ios" ? "iOS" : "Android";
      return done(`${where} now ${one ? "follows what is around it" : "follow what is around them"}: ${follows}.${resized}`, issues);
    }
    const holdsLayers = changed.some((n) => "children" in n && n.children.length > 0);
    const first = `${where} now ${one ? "uses" : "use"} ${value === "ios" ? "iOS" : "Android"} targets (${SIZES[value]}).`;
    return done(`${first}${holdsLayers ? " Layers inside follow, unless they have their own pick." : ""}${resized}`, issues);
  }
  var join = (a, b) => a ? `${a} ${b}` : b;
  var nothingIn = null;
  async function refresh(said, mode = "full", careful = true, ifNothing) {
    let message = typeof said === "object" ? said.shown : said;
    let log = typeof said === "object" ? said.log : said;
    const add = (text) => {
      message = join(message, text);
      log = join(log, text);
    };
    loadComponentMarks();
    let s = null;
    if (overlayOn) {
      const started = epoch;
      const count = pinned ? pinned.length : 1;
      try {
        s = await scan(mode);
      } catch (e) {
        if (!isGoneError(e)) throw e;
        cache = null;
        s = await scan("full");
      }
      if (closed) return null;
      if (started !== epoch || !overlayOn) {
        s = null;
      } else {
        s.roots = s.roots.filter((r) => !isGone(r));
        if (!s.roots.length) {
          instanceNotes = [];
          overlayOn = false;
          pinned = null;
          cache = null;
          epoch++;
          removeOverlay(true);
          add(count === 1 ? "That frame is gone, so its targets were hidden." : "Those frames are gone, so their targets were hidden.");
          s = null;
        } else {
          syncOverlay(s, careful || mode !== "fast");
          const ids = nothingIn;
          if (!s.found.length && ifNothing) {
            add(ifNothing);
            nothingIn = new Set(s.roots.map((r) => r.id));
          } else if (ids && s.found.some((f) => isWithin(f.node, ids))) {
            nothingIn = null;
            if (message === void 0) message = "";
          }
        }
      }
    }
    if (!overlayOn) nothingIn = null;
    const noted = takeNotes();
    if (noted) add(noted);
    if (mode === "fast" && message === void 0) return s;
    const selected = await selectedState();
    lastLabel = selected.targets;
    figma.ui.postMessage({
      type: "tt:state",
      message: message === void 0 ? null : message,
      log: log === void 0 ? null : log,
      overlayOn,
      selected
    });
    const late = takeNotes();
    if (late) figma.ui.postMessage({ type: "tt:note", message: late });
    return s;
  }
  function clearStrayParts() {
    let tagged = [];
    try {
      tagged = figma.currentPage.findAllWithCriteria({ sharedPluginData: { namespace: SHARED, keys: [KEY_FOR] } });
    } catch (e) {
      return;
    }
    const frame = overlayRef && !isGone(overlayRef) ? overlayRef : null;
    for (const n of tagged) {
      try {
        if (isGone(n) || frame && (n.parent === frame || n.parent && n.parent.parent === frame)) continue;
        let inCopy = false;
        for (let p = n.parent; p && p.type !== "PAGE"; p = p.parent) if (p !== frame && isOverlayFrame(p)) inCopy = true;
        if (inCopy) continue;
        if (n.parent && n.parent.type === "FRAME" && n.parent.getSharedPluginData(SHARED, KEY_FOR).indexOf("note:") === 0) continue;
        if (!ownIds.has(n.id) && !retiredIds.has(n.id)) continue;
        const id = n.id;
        n.remove();
        retire(id);
      } catch (e) {
      }
    }
  }
  async function adoptFromPage() {
    const page = figma.currentPage;
    let fromOld = [];
    try {
      fromOld = convertOldOverlays();
    } catch (e) {
      fromOld = [];
    }
    if (fromOld.length) {
      pinned = outermost(livePinned().concat(fromOld));
      overlayOn = true;
      cache = null;
      epoch++;
    }
    const started = epoch;
    const frames = overlaysOnPage();
    const readAs = frames.map((f) => `${f.id}=${f.getSharedPluginData(SHARED, KEY_STATE)}`).join("|");
    if (!frames.length) {
      if (fromOld.length) return;
      if (overlayOn || pinned || instanceNotes.length) {
        overlayOn = false;
        pinned = null;
        instanceNotes = [];
        cache = null;
        epoch++;
        overlayRef = null;
        drawn = /* @__PURE__ */ new Map();
        noteDrawn = /* @__PURE__ */ new Map();
      }
      return;
    }
    const ids = [];
    const saved = /* @__PURE__ */ new Map();
    for (const f of frames) {
      const st = readState(f);
      for (const id of st.pinned) if (ids.indexOf(id) < 0) ids.push(id);
      for (const n of st.notes) if (!saved.has(n.key)) saved.set(n.key, n);
    }
    const held = [];
    const noAnswer = { none: true };
    const resolve = async (id) => {
      try {
        const n = await bounded(figma.getNodeByIdAsync(id), noAnswer, 8e3, slowNote);
        if (n === noAnswer) {
          held.push(id);
          return null;
        }
        const node = n;
        if (!node || isGone(node) || node.type === "PAGE" || node.type === "DOCUMENT" || !isOnCurrentPage(node)) return null;
        if (isOverlayLayer(node)) return null;
        return node;
      } catch (e) {
        return null;
      }
    };
    const roots = [];
    for (const id of ids) {
      const n = await resolve(id);
      if (n) roots.push(n);
    }
    const restored = [];
    for (const n of Array.from(saved.values())) {
      const owners = [];
      for (const id of n.owners) {
        const o = await resolve(id);
        if (o) owners.push(o);
      }
      if (owners.length) restored.push({ key: n.key, owners, component: n.component, localId: n.localId });
    }
    if (closed || figma.currentPage !== page || epoch !== started) return;
    const nowFrames = overlaysOnPage();
    if (nowFrames.map((f) => `${f.id}=${f.getSharedPluginData(SHARED, KEY_STATE)}`).join("|") !== readAs) {
      pending.reload = true;
      scheduleLive();
      return;
    }
    const first = nowFrames[0];
    if (!first) return;
    knownState = first.getSharedPluginData(SHARED, KEY_STATE);
    heldIds = held;
    adoptFrame(first);
    clearStrayParts();
    for (const n of fromOld) if (!isGone(n) && roots.indexOf(n) < 0) roots.push(n);
    pinned = roots.length ? outermost(roots) : null;
    overlayOn = roots.length > 0;
    instanceNotes = overlayOn ? restored : [];
    if (instanceNotes.length && !(noteFonts && noteTokensTried)) prepareNotes();
    cache = null;
    epoch++;
    if (!overlayOn && !held.length) removeOverlay(true);
  }
  async function handle(msg) {
    if (msg.type !== "tt:init" && overlayRef && isGone(overlayRef)) {
      pending.reload = false;
      await adoptFromPage();
    }
    switch (msg.type) {
      case "tt:init": {
        moveOldChoices();
        watchSelection();
        await adoptFromPage();
        await refresh("");
        break;
      }
      case "tt:adopt": {
        await adoptFromPage();
        await refresh(void 0, "full", true);
        break;
      }
      case "tt:size": {
        const v = msg.value;
        const m = await setPlatform(v === "ios" || v === "android" ? v : "");
        await refresh(m);
        break;
      }
      case "tt:selection": {
        await refresh();
        break;
      }
      case "tt:live": {
        const mode = msg.mode === "fast" || msg.mode === "reparent" ? msg.mode : "full";
        try {
          await refresh(void 0, mode, msg.careful === true);
        } finally {
          liveDone(mode, msg.settle === true);
        }
        break;
      }
      case "tt:selected": {
        const selected = await selectedState();
        lastLabel = selected.targets;
        figma.ui.postMessage({ type: "tt:selected", selected });
        const noted = takeNotes();
        if (noted) figma.ui.postMessage({ type: "tt:note", message: noted });
        break;
      }
      case "tt:overlay": {
        const action = targetsAction();
        if ((msg.expect === "show" || msg.expect === "hide") && msg.expect !== action) {
          await refresh();
          break;
        }
        const sel = outermost(currentSelection());
        const live = livePinned();
        if (action === "hide") {
          const hit = /* @__PURE__ */ new Set();
          const liveById = new Map(live.map((n) => [n.id, n]));
          for (const n of sel.slice(0, 500)) for (let p = n; p; p = p.parent) {
            const f = liveById.get(p.id);
            if (f) hit.add(f);
          }
          const keep = sel.length ? live.filter((p) => !hit.has(p)) : [];
          if (!keep.length) {
            hideAll();
            await refresh("");
            break;
          }
          const hidden = live.filter((p) => keep.indexOf(p) < 0);
          instanceNotes = instanceNotes.filter((n) => !n.owners.some((o) => !isGone(o) && hidden.some((p) => related(p, o))));
          pinned = keep;
          cache = null;
          epoch++;
          await refresh(done(`Hidden on ${namesOf(hidden)}. Still shown on ${namesOf(keep)}.`));
          break;
        }
        if (!sel.length) {
          await refresh("Select a frame first.");
          break;
        }
        const liveIds = new Set(live.map((n) => n.id));
        const added = sel.filter((n) => !isWithin(n, liveIds));
        const first = !live.length;
        pinned = outermost(live.concat(added));
        if (first) mainModeById.clear();
        overlayOn = true;
        cache = null;
        epoch++;
        const nothing = `Nothing tappable found in ${namesOf(added)}.`;
        try {
          const s = await refresh("", "full", true, first ? nothing : void 0);
          if (s && !first) {
            const addedIds = new Set(added.map((n) => n.id));
            if (!s.found.some((f) => isWithin(f.node, addedIds))) {
              nothingIn = addedIds;
              figma.ui.postMessage({ type: "tt:note", message: nothing });
            }
          }
        } catch (e) {
          if (first) hideAll();
          else {
            pinned = live;
            cache = null;
            epoch++;
          }
          throw e;
        }
        break;
      }
      case "tt:apply": {
        const roots = await actionRoots();
        if (!roots.length) {
          await refresh("Select a frame first.");
          break;
        }
        const where = namesOf(roots);
        loadComponentMarks();
        const sync = syncContainers(roots);
        const found = await collect(roots);
        let r;
        try {
          r = await applyContainers(found, roots);
        } finally {
          figma.commitUndo();
        }
        const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
        const parts = [`${n(r.wrapped, "container", "containers")} added in ${where}.`];
        if (r.already) parts.push(`${n(r.already, "layer", "layers")} already had one.`);
        if (sync.changed) parts.push(`${sync.changed} resized.`);
        const issues = [];
        if (sync.stuck) issues.push(`${sync.stuck} could not be resized: auto layout was removed from ${sync.stuck === 1 ? "it" : "them"}.`);
        if (r.sizingLost) issues.push(`${n(r.sizingLost, "layer", "layers")} could not keep ${r.sizingLost === 1 ? "its" : "their"} fill or hug setting.`);
        const live = roots.filter((x) => !isGone(x));
        instanceNotes = instanceNotes.filter((n2) => !n2.owners.some((o) => !isGone(o) && live.some((x) => related(x, o))));
        if (r.insideInstance) {
          const fresh = await notesFor(r.locked);
          const names = fresh.map((n2) => n2.component).filter((x, i, a) => a.indexOf(x) === i);
          const where2 = names.length ? ` Add ${r.insideInstance === 1 ? "it" : "them"} in the main component${names.length > 1 ? "s" : ""}: ${names.join(", ")}.` : "";
          parts.push(`${r.insideInstance} skipped: inside a component instance.${where2}`);
          if (fresh.length) {
            const addPage = figma.currentPage;
            const [fontsOk] = await Promise.all([loadNoteFonts(), loadNoteTokens()]);
            if (!fontsOk) issues.push("The notes could not be drawn: no font could be loaded.");
            if (noteFonts && figma.currentPage === addPage) {
              instanceNotes = instanceNotes.concat(fresh);
              const shown = livePinned();
              const shownIds = new Set(shown.map((x) => x.id));
              const alive = live.filter((x) => !isGone(x));
              const added = alive.filter((x) => !isWithin(x, shownIds));
              if (added.length) {
                pinned = outermost(shown.concat(added));
                overlayOn = true;
                cache = null;
                epoch++;
              }
            }
          }
        }
        if (r.notPossible) parts.push(`${r.notPossible} skipped: rotated or flipped, in a grid, or part of a main component.`);
        if (r.noRoom) parts.push(`${r.noRoom} skipped: placed freely and too close to another tappable layer.`);
        if (r.failed) issues.push(`${r.failed} could not be wrapped and ${r.failed === 1 ? "was" : "were"} put back${r.reason ? ` (${r.reason})` : ""}.`);
        if (r.broken) issues.push(`${r.broken} could not be wrapped or put back${r.reason && !r.failed ? ` (${r.reason})` : ""}. Use Figma's undo (Cmd or Ctrl + Z) to restore ${r.broken === 1 ? "it" : "them"}; that undoes this whole Add.`);
        await refresh(done(parts.join(" "), issues));
        figma.commitUndo();
        break;
      }
      case "tt:remove": {
        const roots = await actionRoots();
        if (!roots.length) {
          await refresh("Select a frame first.");
          break;
        }
        const where = namesOf(roots);
        instanceNotes = instanceNotes.filter((n) => !n.owners.some((o) => !isGone(o) && roots.some((x) => !isGone(x) && related(x, o))));
        let r;
        try {
          r = await removeContainers(roots);
        } finally {
          figma.commitUndo();
        }
        const removedCount = r.removed + r.notRestored;
        const parts = [`${removedCount} container${removedCount === 1 ? "" : "s"} cleared from ${where}.`];
        const issues = [];
        if (r.notRestored) issues.push(`${r.notRestored} layer${r.notRestored === 1 ? "" : "s"} could not get ${r.notRestored === 1 ? "its" : "their"} old size setting or position back${r.reason ? ` (${r.reason})` : ""}.`);
        if (r.empty) parts.push(`${r.empty} empty container${r.empty === 1 ? "" : "s"} cleared.`);
        if (r.kept) parts.push(`${r.kept} kept: ${r.kept === 1 ? "it holds" : "they hold"} more than one layer now.`);
        if (r.insideInstance) issues.push(`${r.insideInstance} container${r.insideInstance === 1 ? " is" : "s are"} inside a component instance. Clear ${r.insideInstance === 1 ? "it" : "them"} in the main component.`);
        if (r.failed) issues.push(`${r.failed} could not be cleared${r.reason ? ` (${r.reason})` : ""}.`);
        await refresh(done(parts.join(" "), issues));
        break;
      }
      case "tt:target":
      case "tt:mark": {
        const v = msg.value;
        await refresh(await setTarget(v === "yes" || v === "no" ? v : ""));
        break;
      }
    }
  }
  function report(e) {
    figma.ui.postMessage({ type: "tt:error", message: e instanceof Error ? e.message : String(e) });
  }
  var queue = Promise.resolve();
  function enqueue(msg) {
    queue = queue.then(async () => {
      try {
        await handle(msg);
      } catch (e) {
        report(e);
        try {
          await refresh();
        } catch (e2) {
        }
      }
    });
  }
  var WINDOW_KEY = "touch-target-window-v2";
  var MIN_WIDTH = 240;
  var MAX_WIDTH = 640;
  var MAX_HEIGHT = 900;
  var windowWidth = 280;
  var chosenHeight = 0;
  var panelHeight = 270;
  function fitWindow() {
    const w = Math.min(Math.max(Math.round(windowWidth), MIN_WIDTH), MAX_WIDTH);
    const h = Math.min(Math.max(Math.ceil(panelHeight), Math.round(chosenHeight), 40), MAX_HEIGHT);
    try {
      figma.ui.resize(w, h);
    } catch (e) {
    }
  }
  figma.showUI(__html__, { width: windowWidth, height: panelHeight, themeColors: true });
  figma.clientStorage.getAsync(WINDOW_KEY).then(
    (saved) => {
      const v = saved;
      if (v && typeof v.w === "number" && v.w >= MIN_WIDTH && v.w <= MAX_WIDTH) windowWidth = v.w;
      if (v && typeof v.h === "number" && v.h >= 0 && v.h <= MAX_HEIGHT) chosenHeight = v.h;
      fitWindow();
    },
    () => void 0
    // no saved size: the default is used
  );
  figma.ui.onmessage = (msg) => {
    if (!msg || typeof msg.type !== "string") return;
    if (msg.type === "tt:resize") {
      const h = Number(msg.height);
      if (h > 0 && h < 1e4) panelHeight = h;
      fitWindow();
      return;
    }
    if (msg.type === "tt:drag") {
      const w = Number(msg.width);
      if (w > 0) windowWidth = Math.min(Math.max(w, MIN_WIDTH), MAX_WIDTH);
      if (msg.height !== void 0) {
        const h = Number(msg.height);
        if (h > 0) chosenHeight = h > panelHeight + 4 ? Math.min(h, MAX_HEIGHT) : 0;
      }
      fitWindow();
      if (msg.done === true) figma.clientStorage.setAsync(WINDOW_KEY, { w: windowWidth, h: chosenHeight }).then(() => void 0, () => void 0);
      return;
    }
    enqueue(msg);
  };
  var watchedModes = [];
  function modesOf(node) {
    try {
      if (isGone(node) || !("explicitVariableModes" in node)) return "";
      const m = node.explicitVariableModes || {};
      return Object.keys(m).sort().map((k) => `${k}=${m[k]}`).join(";");
    } catch (e) {
      return "";
    }
  }
  function watchSelection() {
    let sel = [];
    try {
      sel = figma.currentPage.selection.slice(0, 50);
    } catch (e) {
      sel = [];
    }
    watchedModes = sel.map((node) => ({ node, modes: modesOf(node) }));
  }
  var selectionTimer;
  figma.on("selectionchange", () => {
    const changed = watchedModes.filter((w) => !isGone(w.node) && modesOf(w.node) !== w.modes);
    if (changed.some((w) => w.node.type === "COMPONENT" || w.node.type === "COMPONENT_SET")) mainModeById.clear();
    if (overlayOn && changed.length) {
      pending.any = true;
      pending.full = true;
      scheduleLive();
    }
    watchSelection();
    if (selectionTimer !== void 0) clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => enqueue({ type: "tt:selected" }), 200);
  });
  var STRUCTURAL = {
    name: true,
    visible: true,
    pluginData: true,
    // Not in Figma's list of reported properties today; here in case a mode change is reported under its own name.
    explicitVariableModes: true,
    reactions: true,
    type: true,
    componentProperties: true,
    componentPropertyDefinitions: true,
    componentPropertyReferences: true
  };
  var LIVE_DELAY = 60;
  var OWN_ECHO_WINDOW = 800;
  var SETTLE_DELAY = 1500;
  var SETTLE_MAX_WAIT = 4e3;
  var freshPending = () => ({ any: false, full: false, reparent: false, careful: false, created: false, echo: false, settle: false, reload: false });
  var pending = freshPending();
  var liveTimer;
  var liveRunning = false;
  var settleTimer;
  var settleDeadline = 0;
  var settleFull = false;
  function scheduleLive(delay = LIVE_DELAY) {
    if (liveTimer === void 0) liveTimer = setTimeout(fireLive, delay);
  }
  function fireLive() {
    liveTimer = void 0;
    if (liveRunning) return;
    const p = pending;
    pending = freshPending();
    if (p.reload || !overlayOn && (p.careful || p.created)) {
      enqueue({ type: "tt:adopt" });
      return;
    }
    if (!overlayOn) return;
    if (!p.any) {
      if (p.echo) armSettle(false);
      return;
    }
    liveRunning = true;
    enqueue({ type: "tt:live", mode: p.full ? "full" : p.reparent ? "reparent" : "fast", careful: p.careful || p.full, settle: p.settle });
  }
  function liveDone(mode, wasSettle) {
    liveRunning = false;
    if (mode === "full") {
      if (settleTimer !== void 0) clearTimeout(settleTimer);
      settleTimer = void 0;
      settleFull = false;
    } else if (!wasSettle && overlayOn) {
      armSettle(true);
    }
    if (pending.any || pending.echo || pending.created || pending.reload) scheduleLive();
  }
  function armSettle(full) {
    if (full) settleFull = true;
    const now = Date.now();
    if (settleTimer === void 0) settleDeadline = now + SETTLE_MAX_WAIT;
    else clearTimeout(settleTimer);
    const wait = Math.max(0, Math.min(SETTLE_DELAY, settleDeadline - now));
    settleTimer = setTimeout(() => {
      settleTimer = void 0;
      if (!overlayOn) return;
      pending.any = true;
      pending.careful = true;
      pending.settle = true;
      if (settleFull) pending.full = true;
      settleFull = false;
      scheduleLive(0);
    }, wait);
  }
  function isOverlayLayer(node) {
    let depth = 0;
    for (let p = node; p && p.type !== "PAGE" && p.type !== "DOCUMENT" && depth < 3; p = p.parent, depth++) {
      if (p.getPluginData(KEY_OVERLAY)) return true;
    }
    return false;
  }
  function onNodeChange(event) {
    try {
      classify(event);
    } catch (e) {
      pending.any = true;
      pending.full = true;
    }
    if (pending.any || pending.echo || pending.created || pending.reload) scheduleLive();
    if (overlayOn && event.nodeChanges.some((c) => c.type !== "PROPERTY_CHANGE" || c.properties.indexOf("parent") >= 0)) scheduleLabelCheck();
  }
  var lastLabel = "";
  var labelTimer;
  function scheduleLabelCheck() {
    if (labelTimer !== void 0) return;
    labelTimer = setTimeout(() => {
      labelTimer = void 0;
      let now = "";
      try {
        now = targetsAction();
      } catch (e) {
        now = "";
      }
      if (now !== lastLabel) enqueue({ type: "tt:selected" });
    }, 100);
  }
  function concerns(c) {
    if (!cache) return true;
    if (cache.visited.has(c.id) || cache.around.has(c.id)) return true;
    const node = c.node;
    if (node.removed) return cache.instances;
    for (let p = node; p && p.type !== "DOCUMENT"; p = p.parent) {
      if (p !== node && (cache.visited.has(p.id) || cache.inside.has(p.id))) return true;
      if (cache.instances && (p.type === "COMPONENT" || p.type === "COMPONENT_SET")) return true;
    }
    return false;
  }
  function classify(event) {
    const longAfterDrawing = Date.now() - lastOwnWrite > OWN_ECHO_WINDOW;
    for (const c of event.nodeChanges) {
      if (c.type === "CREATE") pending.created = true;
      if (c.origin === "REMOTE" && overlayRef && c.id === overlayRef.id && (c.type === "DELETE" || c.type === "PROPERTY_CHANGE" && c.properties.indexOf("pluginData") >= 0)) {
        pending.reload = true;
        continue;
      }
      if (retiredIds.has(c.id)) {
        if (c.type !== "DELETE") {
          pending.any = true;
          pending.careful = true;
        }
        continue;
      }
      if (overlayRef && c.id === overlayRef.id && c.type === "DELETE") {
        pending.reload = true;
        continue;
      }
      if (ownIds.has(c.id)) {
        if (c.type === "DELETE" || longAfterDrawing) {
          pending.any = true;
          pending.careful = true;
        } else {
          pending.echo = true;
        }
        continue;
      }
      const node = c.node;
      mainModeById.delete(c.id);
      try {
        if (node.type === "COMPONENT" || node.type === "COMPONENT_SET") mainModeById.clear();
      } catch (e) {
        mainModeById.clear();
      }
      {
        let overlayFrame = false;
        try {
          overlayFrame = !node.removed && isOverlayFrame(node);
        } catch (e) {
          overlayFrame = false;
        }
        try {
          if (overlayFrame && (!node.parent || node.parent.type !== "PAGE")) overlayFrame = false;
        } catch (e) {
          overlayFrame = false;
        }
        const ours = !!overlayRef && c.id === overlayRef.id;
        if ((ours || overlayFrame) && c.origin === "REMOTE" && (c.type !== "PROPERTY_CHANGE" || c.properties.indexOf("pluginData") >= 0)) {
          pending.reload = true;
          continue;
        }
        if (overlayFrame && c.type === "CREATE" && !ownIds.has(c.id)) {
          pending.reload = true;
          continue;
        }
      }
      if (c.origin === "REMOTE" && !node.removed) {
        try {
          if (isOverlayLayer(node)) continue;
        } catch (e) {
        }
      }
      try {
        const top = !node.removed && !!node.parent && node.parent.type === "PAGE";
        if (top && (c.type === "CREATE" || c.type === "PROPERTY_CHANGE" && c.properties.indexOf("parent") >= 0)) {
          pending.any = true;
          pending.careful = true;
        }
      } catch (e) {
        pending.any = true;
        pending.careful = true;
      }
      let relevant = true;
      try {
        relevant = concerns(c);
      } catch (e) {
        relevant = true;
      }
      if (!relevant) continue;
      pending.any = true;
      if (c.type !== "PROPERTY_CHANGE") {
        if (c.type === "DELETE" && cache && !cache.visited.has(c.id) && !cache.around.has(c.id)) pending.reparent = true;
        else pending.full = true;
        continue;
      }
      for (const p of c.properties) {
        if (p === "parent") {
          let stateLayer = false;
          try {
            stateLayer = !node.removed && isStateLayerName(node.name);
          } catch (e) {
            stateLayer = true;
          }
          if (cache && cache.visited.has(c.id) && !cache.around.has(c.id) && !stateLayer) pending.reparent = true;
          else pending.full = true;
        } else if (STRUCTURAL[p]) {
          pending.full = true;
        } else if (p === "width" || p === "height") {
          let nearScreenSize = true;
          try {
            const n = node;
            nearScreenSize = !node.removed && n.width >= 280 && n.height >= 440;
          } catch (e) {
            nearScreenSize = true;
          }
          if (nearScreenSize) pending.full = true;
          else pending.reparent = true;
        }
      }
    }
  }
  var watchedPage = null;
  function watchCurrentPage() {
    if (watchedPage) watchedPage.off("nodechange", onNodeChange);
    watchedPage = figma.currentPage;
    watchedPage.on("nodechange", onNodeChange);
  }
  watchCurrentPage();
  figma.on("currentpagechange", () => {
    mainModeById.clear();
    instanceNotes = [];
    overlayOn = false;
    pinned = null;
    cache = null;
    epoch++;
    knownState = "";
    heldIds = [];
    overlayRef = null;
    drawn = /* @__PURE__ */ new Map();
    noteDrawn = /* @__PURE__ */ new Map();
    try {
      watchCurrentPage();
    } catch (e) {
      report(e);
    }
    try {
      moveOldChoices();
      watchSelection();
    } catch (e) {
      report(e);
    }
    enqueue({ type: "tt:adopt" });
  });
  figma.on("close", () => {
    closed = true;
    epoch++;
  });
})();
