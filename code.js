"use strict";
(() => {
  var __defProp = Object.defineProperty;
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

  // src/core.ts
  var EPS = 0.01;
  var right = (r) => r.x + r.w;
  var bottom = (r) => r.y + r.h;
  function firstPlatform(picked, fallback) {
    for (const v of picked) if (v === "ios" || v === "android") return v;
    return fallback;
  }
  function isStateLayerName(name) {
    return name.toLowerCase().replace(/[^a-z0-9]/g, "").indexOf("statelayer") >= 0;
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
    for (let round = 0; round < 12; round++) {
      work.forEach(place);
      const pairs = [];
      for (let a = 0; a < items.length; a++) {
        for (let b = a + 1; b < items.length; b++) {
          if ((items[a].group || "") !== (items[b].group || "")) continue;
          const va = work[a].base;
          const vb = work[b].base;
          if (contains(va, vb) || contains(vb, va)) continue;
          if (overlapArea(work[a].rect, work[b].rect) <= overlapArea(items[a].visual, items[b].visual) + EPS) continue;
          const gx = Math.max(vb.x - right(va), va.x - right(vb));
          const gy = Math.max(vb.y - bottom(va), va.y - bottom(vb));
          pairs.push({ a, b, axis: gx >= gy ? "x" : "y", gap: Math.max(gx, gy) });
        }
      }
      if (!pairs.length) break;
      pairs.sort((p, q) => p.gap - q.gap);
      const before = work.map((w) => `${w.loX},${w.hiX},${w.loY},${w.hiY}`).join("|");
      for (const p of pairs) {
        const va = work[p.a].base;
        const vb = work[p.b].base;
        if (p.axis === "x") {
          const first = va.x <= vb.x ? work[p.a] : work[p.b];
          const second = first === work[p.a] ? work[p.b] : work[p.a];
          const line = divide(right(first.base), second.base.x, (first.w - first.base.w) / 2, (second.w - second.base.w) / 2);
          first.hiX = Math.min(first.hiX, Math.max(line, right(first.base)));
          second.loX = Math.max(second.loX, Math.min(line, second.base.x));
        } else {
          const first = va.y <= vb.y ? work[p.a] : work[p.b];
          const second = first === work[p.a] ? work[p.b] : work[p.a];
          const line = divide(bottom(first.base), second.base.y, (first.h - first.base.h) / 2, (second.h - second.base.h) / 2);
          first.hiY = Math.min(first.hiY, Math.max(line, bottom(first.base)));
          second.loY = Math.max(second.loY, Math.min(line, second.base.y));
        }
      }
      if (work.map((w) => `${w.loX},${w.hiX},${w.loY},${w.hiY}`).join("|") === before) break;
    }
    work.forEach(place);
    const overlapping = items.map(() => false);
    for (let a = 0; a < items.length; a++) {
      for (let b = a + 1; b < items.length; b++) {
        if ((items[a].group || "") !== (items[b].group || "")) continue;
        const va = work[a].base;
        const vb = work[b].base;
        if (contains(va, vb) || contains(vb, va)) continue;
        if (overlapArea(work[a].rect, work[b].rect) > overlapArea(items[a].visual, items[b].visual) + EPS) overlapping[a] = overlapping[b] = true;
      }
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

  // src/code.ts
  var KEY_OVERLAY = "tt-overlay";
  var KEY_WRAPPER = "tt-wrapper";
  var KEY_MARK = "tt-mark";
  var KEY_COMPONENTS = "tt-components";
  var KEY_PLATFORM = "tt-platform";
  var SIZES = { ios: 44, android: 48 };
  var DEFAULT_PLATFORM = "ios";
  var FLOOR = 24;
  var SESSION = `s${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
  var SESSIONS_KEY = "touch-target-sessions-v1";
  var earlierSessions = [];
  function ownPlatform(node) {
    if (node.type === "DOCUMENT" || node.type === "PAGE") return "";
    const v = node.getPluginData(KEY_PLATFORM);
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
  function hasInstanceAncestor(node) {
    let p = node.parent;
    while (p) {
      if (p.type === "INSTANCE") return true;
      p = p.parent;
    }
    return false;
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
    const raw = figma.root.getPluginData(KEY_COMPONENTS) || "{}";
    if (raw === componentMarksRaw) return;
    componentMarksRaw = raw;
    cache = null;
    try {
      componentMarks = JSON.parse(raw);
    } catch (e) {
      componentMarks = {};
    }
  }
  async function componentOf(node) {
    try {
      let main = null;
      if (node.type === "INSTANCE") main = await node.getMainComponentAsync();
      else if (node.type === "COMPONENT") main = node;
      if (!main) return null;
      const set = main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
      return set ? { key: set.key, name: set.name } : { key: main.key, name: main.name };
    } catch (e) {
      return null;
    }
  }
  function ownerComponent(node) {
    let p = node.parent;
    while (p) {
      if (p.type === "SLOT") return null;
      if (p.type === "INSTANCE" || p.type === "COMPONENT") return p;
      p = p.parent;
    }
    return null;
  }
  async function autoReason(node, anyComponentMarks) {
    if (node.type === "COMPONENT_SET" || node.type === "SECTION" || isScreen(node)) return null;
    const isComponent = node.type === "INSTANCE" || node.type === "COMPONENT";
    if (node.type !== "COMPONENT" && isStateLayerName(node.name)) return null;
    if (isComponent && anyComponentMarks) {
      const c = await componentOf(node);
      const forComponent = c ? componentMarks[c.key] : void 0;
      if (forComponent === "yes") return "component";
      if (forComponent === "no") return null;
    }
    if (isComponent && !isScreenSized(node) && hasStateLayer(node)) return "state";
    if (node.type === "FRAME" && hasDirectStateLayer(node)) {
      const owner = ownerComponent(node);
      if (!owner || isScreenSized(owner)) return "state";
    }
    if (hasTapReaction(node) && !isScreenSized(node)) return "prototype";
    return null;
  }
  function isWrapper(node) {
    return !!node && node.type === "FRAME" && node.getPluginData(KEY_WRAPPER) !== "";
  }
  var breathe = () => new Promise((resolve) => setTimeout(resolve, 0));
  async function collect(roots, visited) {
    const found = [];
    const anyComponentMarks = Object.keys(componentMarks).length > 0;
    let steps = 0;
    async function walk(node, insideInstance) {
      if (++steps % 400 === 0) await breathe();
      if (node.removed) return;
      if (!node.visible) return;
      if (node.getPluginData(KEY_OVERLAY)) return;
      if (visited) visited.add(node.id);
      if (!isWrapper(node)) {
        const mark = node.getPluginData(KEY_MARK);
        const reason = mark === "yes" ? "marked" : mark === "no" ? null : await autoReason(node, anyComponentMarks);
        const box = node.absoluteBoundingBox;
        if (reason && box && box.width > 0 && box.height > 0) {
          found.push({ node, reason, insideInstance, wrapper: isWrapper(node.parent) ? node.parent : null });
        }
      }
      if ("children" in node) {
        const inside = insideInstance || node.type === "INSTANCE";
        for (const child of node.children.slice()) await walk(child, inside);
      }
    }
    for (const root of roots) {
      try {
        await walk(root, hasInstanceAncestor(root));
      } catch (e) {
      }
    }
    return found;
  }
  var pinnedIds = null;
  function currentSelection() {
    return figma.currentPage.selection.filter((n) => !n.getPluginData(KEY_OVERLAY));
  }
  function isOnCurrentPage(node) {
    let p = node;
    while (p && p.type !== "PAGE") p = p.parent;
    return p === figma.currentPage;
  }
  async function nodesByIds(ids) {
    const nodes = [];
    for (const id of ids) {
      const n = await figma.getNodeByIdAsync(id);
      if (n && !n.removed && n.type !== "PAGE" && n.type !== "DOCUMENT" && isOnCurrentPage(n)) nodes.push(n);
    }
    return nodes;
  }
  async function scopeRoots() {
    return pinnedIds ? nodesByIds(pinnedIds) : [];
  }
  async function actionRoots() {
    const sel = currentSelection();
    if (sel.length) return sel;
    return pinnedIds ? nodesByIds(pinnedIds) : [];
  }
  var namesOf = (roots) => roots.length ? `"${roots[0].name}"${roots.length > 1 ? ` and ${roots.length - 1} more` : ""}` : "";
  function rectOf(node) {
    const b = node.absoluteBoundingBox;
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }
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
    if (top === node) return { group: node.parent ? node.parent.id : node.id, screenTop: null };
    const isScreenTop = top.type !== "COMPONENT_SET" && !!top.absoluteBoundingBox && isScreenSized(top);
    return { group: top.id, screenTop: isScreenTop ? top : null };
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
  async function buildCache(roots, rootKey) {
    const contexts = [];
    const seenContext = /* @__PURE__ */ new Set();
    for (const r of roots) {
      const c = contextRootOf(r);
      if (!seenContext.has(c.id)) {
        seenContext.add(c.id);
        contexts.push(c);
      }
    }
    const visited = /* @__PURE__ */ new Set();
    const seen = /* @__PURE__ */ new Set();
    const all = (await collect(contexts, visited)).filter((f) => seen.has(f.node.id) ? false : (seen.add(f.node.id), true));
    const inScope = scopeTest(roots);
    const entries = all.map((f) => {
      const ctx = contextOf(f.node);
      return { f, group: ctx.group, screenTop: ctx.screenTop, inScope: inScope(f.node) };
    });
    return { rootKey, entries, visited };
  }
  async function scan(mode) {
    const roots = await scopeRoots();
    const rootKey = roots.map((r) => r.id).join(",");
    let c = cache;
    const reusable = !!c && mode !== "full" && c.rootKey === rootKey && c.entries.every((e) => !e.f.node.removed && !(e.f.wrapper && e.f.wrapper.removed));
    if (!c || !reusable) {
      c = cache = await buildCache(roots, rootKey);
    } else if (mode === "reparent") {
      const inScope = scopeTest(roots);
      for (const e of c.entries) {
        const ctx = contextOf(e.f.node);
        e.group = ctx.group;
        e.screenTop = ctx.screenTop;
        e.inScope = inScope(e.f.node);
        e.f.wrapper = isWrapper(e.f.node.parent) ? e.f.node.parent : null;
        e.f.insideInstance = hasInstanceAncestor(e.f.node);
      }
    }
    const memo = /* @__PURE__ */ new Map();
    const screens = /* @__PURE__ */ new Map();
    const inputs = c.entries.map((e) => {
      let clip;
      if (e.screenTop) {
        clip = screens.get(e.screenTop.id);
        if (!clip && e.screenTop.absoluteBoundingBox) {
          clip = rectOf(e.screenTop);
          screens.set(e.screenTop.id, clip);
        }
      }
      return {
        id: e.f.node.id,
        visual: rectOf(e.f.node),
        min: minFor(e.f.node, memo),
        fixed: e.f.wrapper && e.f.wrapper.absoluteBoundingBox ? rectOf(e.f.wrapper) : void 0,
        clip,
        group: e.group
      };
    });
    const allOuts = resolveTargets(inputs, FLOOR);
    const found = [];
    const outs = [];
    c.entries.forEach((e, i) => {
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
  var differs = (a, b) => Math.abs(a - b) > 0.01;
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
  function removeOverlay() {
    if (overlayRef && !overlayRef.removed) {
      overlayRef.remove();
      lastOwnWrite = Date.now();
    }
    Array.from(ownIds).forEach(retire);
    overlayRef = null;
    drawn = /* @__PURE__ */ new Map();
    figma.currentPage.findChildren((n) => n.getPluginData(KEY_OVERLAY) === SESSION).forEach((n) => n.remove());
  }
  function removeLeftoverOverlays() {
    if (!earlierSessions.length) return;
    figma.currentPage.findChildren((n) => earlierSessions.indexOf(n.getPluginData(KEY_OVERLAY)) >= 0).forEach((n) => n.remove());
  }
  function syncOverlay(s, careful) {
    const shown = [];
    s.outs.forEach((o, i) => {
      if (o.status !== "off" && o.effective.w > 0 && o.effective.h > 0) shown.push({ o, name: s.found[i].node.name });
    });
    if (!shown.length) {
      removeOverlay();
      return;
    }
    let wrote = false;
    if (!overlayRef || overlayRef.removed) {
      removeOverlay();
      const minX = Math.min(...shown.map((x) => x.o.effective.x));
      const minY = Math.min(...shown.map((x) => x.o.effective.y));
      const maxX = Math.max(...shown.map((x) => x.o.effective.x + x.o.effective.w));
      const maxY = Math.max(...shown.map((x) => x.o.effective.y + x.o.effective.h));
      const frame2 = figma.createFrame();
      frame2.name = "Touch targets (overlay, removed when the plugin closes)";
      frame2.setPluginData(KEY_OVERLAY, SESSION);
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
        const rect = figma.createRectangle();
        frame.appendChild(rect);
        rect.cornerRadius = 4;
        rect.strokeWeight = 1;
        rect.strokeAlign = "INSIDE";
        rect.dashPattern = [3, 3];
        ownIds.add(rect.id);
        d = { rect, sig: "", status: "", label: "" };
        drawn.set(o.id, d);
      }
      if (d.sig !== sig) {
        d.rect.x = x;
        d.rect.y = y;
        d.rect.resize(w, h);
        d.sig = sig;
        wrote = true;
      }
      if (d.status !== o.status) {
        d.rect.fills = [{ type: "SOLID", color: COLORS[o.status], opacity: 0.14 }];
        d.rect.strokes = [{ type: "SOLID", color: COLORS[o.status] }];
        d.status = o.status;
        wrote = true;
      }
      const label = `${name} \xB7 ${fmt(e.w)}\xD7${fmt(e.h)} \xB7 ${STATUS_WORD[o.status]}`;
      if (d.label !== label) {
        d.rect.name = label;
        d.label = label;
        wrote = true;
      }
    }
    drawn.forEach((d, id) => {
      if (seen.has(id)) return;
      if (!d.rect.removed) d.rect.remove();
      retire(d.rect.id);
      drawn.delete(id);
      wrote = true;
    });
    if (careful) {
      const tracked = /* @__PURE__ */ new Set();
      drawn.forEach((d) => tracked.add(d.rect.id));
      for (const child of frame.children.slice()) {
        if (tracked.has(child.id)) continue;
        const id = child.id;
        child.remove();
        retire(id);
        wrote = true;
      }
      figma.currentPage.findChildren((n) => n !== frame && n.getPluginData(KEY_OVERLAY) === SESSION).forEach((n) => {
        n.remove();
        wrote = true;
      });
      const siblings = frame.parent ? frame.parent.children : [];
      const above = siblings.slice(siblings.indexOf(frame) + 1);
      if (frame.parent && above.some((n) => !n.getPluginData(KEY_OVERLAY))) {
        frame.parent.appendChild(frame);
        wrote = true;
      }
    }
    if (wrote) lastOwnWrite = Date.now();
  }
  function canHoldWrapper(parent) {
    if (!parent) return false;
    return parent.type === "FRAME" || parent.type === "GROUP" || parent.type === "COMPONENT" || parent.type === "SECTION" || parent.type === "PAGE";
  }
  function flowDirection(node) {
    if (!node || !("layoutMode" in node)) return null;
    return node.layoutMode === "HORIZONTAL" || node.layoutMode === "VERTICAL" ? node.layoutMode : null;
  }
  function isGrid(node) {
    return !!node && "layoutMode" in node && node.layoutMode === "GRID";
  }
  function setSizing(node, h, v) {
    if (!("layoutSizingHorizontal" in node)) return;
    try {
      if (node.layoutSizingHorizontal !== h) node.layoutSizingHorizontal = h;
    } catch (e) {
    }
    try {
      if (node.layoutSizingVertical !== v) node.layoutSizingVertical = v;
    } catch (e) {
    }
  }
  function applyContainers(found, roots) {
    const res = { wrapped: 0, alreadyBigEnough: 0, insideInstance: 0, notPossible: 0, failed: 0 };
    const inMain = (n) => {
      for (let p = n; p; p = p.parent) if (p.type === "COMPONENT") return true;
      return false;
    };
    const mainSelected = roots.some((r) => inMain(r));
    for (const f of found) {
      const node = f.node;
      if (f.wrapper) continue;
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
        continue;
      }
      const parent = node.parent;
      const rotated = "rotation" in node && Math.abs(node.rotation) > 0.01;
      if (node.type === "COMPONENT" || !canHoldWrapper(parent) || !("layoutPositioning" in node) || !("layoutSizingHorizontal" in node) || isGrid(parent) || rotated) {
        res.notPossible++;
        continue;
      }
      const direction = flowDirection(parent);
      const flow = direction !== null && node.layoutPositioning === "AUTO";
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
        if (flow) {
          setSizing(wrapper, saved.h === "FILL" ? "FILL" : "HUG", saved.v === "FILL" ? "FILL" : "HUG");
          setSizing(node, saved.h, saved.v);
        } else {
          setSizing(node, saved.h, saved.v);
          if (saved.abs) wrapper.layoutPositioning = "ABSOLUTE";
          if (saved.c) wrapper.constraints = saved.c;
          wrapper.x = x - (wrapper.width - w) / 2;
          wrapper.y = y - (wrapper.height - h) / 2;
        }
        wrapper.setPluginData(KEY_WRAPPER, JSON.stringify(saved));
        res.wrapped++;
      } catch (e) {
        try {
          if (wrapper && !wrapper.removed) {
            if (node.parent === wrapper) {
              parent.insertChild(index, node);
              restore(node, saved, x, y);
            }
            wrapper.remove();
          }
        } catch (e2) {
        }
        res.failed++;
      }
    }
    return res;
  }
  function restore(node, saved, x, y) {
    if (saved.flow) {
      setSizing(node, saved.h, saved.v);
      return;
    }
    if (saved.abs && "layoutPositioning" in node) node.layoutPositioning = "ABSOLUTE";
    if (saved.c && "constraints" in node) node.constraints = saved.c;
    node.x = x;
    node.y = y;
  }
  function syncContainers(roots) {
    let changed = 0;
    const visit = (n) => {
      if (isWrapper(n) && n.children.length === 1 && !hasInstanceAncestor(n)) {
        const min = minFor(n.children[0]);
        if (n.minWidth !== min || n.minHeight !== min) {
          try {
            n.minWidth = min;
            n.minHeight = min;
            changed++;
          } catch (e) {
          }
        }
      }
      if ("children" in n) n.children.forEach(visit);
    };
    roots.forEach((r) => {
      if (isWrapper(r.parent)) visit(r.parent);
      else visit(r);
    });
    return changed;
  }
  function removeContainers(roots) {
    const wrappers = [];
    const visit = (n) => {
      if (isWrapper(n)) wrappers.push(n);
      if ("children" in n) n.children.forEach(visit);
    };
    roots.forEach((r) => {
      if (isWrapper(r.parent)) wrappers.push(r.parent);
      visit(r);
    });
    const res = { removed: 0, kept: 0 };
    for (const wrapper of wrappers) {
      if (wrapper.removed) continue;
      const parent = wrapper.parent;
      if (!parent || hasInstanceAncestor(wrapper)) continue;
      if (wrapper.children.length === 0) {
        wrapper.remove();
        continue;
      }
      if (wrapper.children.length > 1) {
        res.kept++;
        continue;
      }
      const child = wrapper.children[0];
      let saved;
      try {
        saved = JSON.parse(wrapper.getPluginData(KEY_WRAPPER));
      } catch (e) {
        const dir = flowDirection(parent);
        saved = {
          h: wrapper.layoutSizingHorizontal === "FILL" ? "FILL" : child.type === "TEXT" ? "HUG" : "FIXED",
          v: wrapper.layoutSizingVertical === "FILL" ? "FILL" : child.type === "TEXT" ? "HUG" : "FIXED",
          flow: dir !== null && wrapper.layoutPositioning === "AUTO",
          abs: dir !== null && wrapper.layoutPositioning === "ABSOLUTE",
          c: wrapper.constraints
        };
      }
      const x = wrapper.x + child.x;
      const y = wrapper.y + child.y;
      const index = parent.children.indexOf(wrapper);
      try {
        parent.insertChild(index, child);
        restore(child, saved, x, y);
        wrapper.remove();
        res.removed++;
      } catch (e) {
        res.kept++;
      }
    }
    return res;
  }
  async function markSelection(value, wholeComponent) {
    const sel = currentSelection();
    if (!sel.length) return "Select a layer first.";
    const what = value === "yes" ? "tappable" : value === "no" ? "not tappable" : "back to automatic";
    if (wholeComponent) {
      loadComponentMarks();
      const names = [];
      for (const n of sel) {
        const c = await componentOf(n);
        if (!c) continue;
        if (value) componentMarks[c.key] = value;
        else delete componentMarks[c.key];
        if (names.indexOf(c.name) < 0) names.push(c.name);
      }
      if (!names.length) return "The selected layer is not a component.";
      figma.root.setPluginData(KEY_COMPONENTS, JSON.stringify(componentMarks));
      componentMarksRaw = "";
      loadComponentMarks();
      return `Every "${names.join('", "')}" in this file is now ${what}.`;
    }
    let done = 0;
    for (const n of sel) {
      try {
        n.setPluginData(KEY_MARK, value);
        done++;
      } catch (e) {
      }
    }
    if (!done) return "Figma did not allow a change on this layer.";
    return `${done} layer${done === 1 ? " is" : "s are"} now ${what}.`;
  }
  var overlayOn = false;
  async function selectedState() {
    loadComponentMarks();
    const sel = currentSelection();
    const first = sel[0];
    const sizeTargets = await sizeRoots();
    const sizeFirst = sizeTargets[0];
    const state = {
      count: sel.length,
      mark: first ? first.getPluginData(KEY_MARK) : "",
      /** What the plugin decides on its own, before any choice made for this one layer. */
      auto: "not tappable",
      isComponent: false,
      componentMark: "",
      /** What the plugin decides for the component with no choice made at all. */
      componentAuto: "not tappable",
      sizeCount: sizeTargets.length,
      /** The size in effect on that layer, for the hint beside the picker. */
      sizeNow: sizeFirst ? minFor(sizeFirst) : SIZES[DEFAULT_PLATFORM],
      /** The platform picked on this layer itself ('' when it follows its parents). */
      platform: sizeFirst ? ownPlatform(sizeFirst) : "",
      /** The platform it follows when nothing is picked on it. */
      platformAuto: sizeFirst ? inheritedPlatform(sizeFirst) : DEFAULT_PLATFORM,
      sizes: SIZES
    };
    if (!first) return state;
    state.auto = await autoReason(first, Object.keys(componentMarks).length > 0) ? "tappable" : "not tappable";
    const c = await componentOf(first);
    if (c) {
      state.isComponent = true;
      state.componentMark = componentMarks[c.key] || "";
      state.componentAuto = await autoReason(first, false) ? "tappable" : "not tappable";
    }
    return state;
  }
  async function sizeRoots() {
    const sel = currentSelection();
    if (sel.length) return sel;
    return pinnedIds ? nodesByIds(pinnedIds) : [];
  }
  async function setPlatform(value) {
    const targets = await sizeRoots();
    if (!targets.length) return "Select a frame first.";
    let done = 0;
    for (const n of targets) {
      try {
        n.setPluginData(KEY_PLATFORM, value);
        done++;
      } catch (e) {
      }
    }
    if (!done) return "Figma did not allow a change on this layer.";
    const resized = syncContainers(targets);
    const tail = resized ? ` ${resized} container${resized === 1 ? "" : "s"} resized.` : "";
    const where = namesOf(targets);
    if (!value) return `${where} now follows its parent: ${inheritedPlatform(targets[0]) === "ios" ? "iOS" : "Android"}.${tail}`;
    return `${where} and the layers inside it now use ${value === "ios" ? "iOS" : "Android"} targets (${SIZES[value]}).${tail}`;
  }
  async function refresh(message, mode = "full", careful = true) {
    loadComponentMarks();
    let s = null;
    if (overlayOn) {
      s = await scan(mode);
      if (!s.roots.length) {
        overlayOn = false;
        pinnedIds = null;
        cache = null;
        removeOverlay();
        message = "That frame is gone, so its targets were hidden.";
        s = null;
      } else {
        syncOverlay(s, careful || mode !== "fast");
      }
    }
    if (mode === "fast" && message === void 0) return s;
    figma.ui.postMessage({
      type: "tt:state",
      message: message === void 0 ? null : message,
      overlayOn,
      selected: await selectedState()
    });
    return s;
  }
  async function handle(msg) {
    switch (msg.type) {
      case "tt:init": {
        try {
          const stored = await figma.clientStorage.getAsync(SESSIONS_KEY);
          earlierSessions = Array.isArray(stored) ? stored.filter((x) => typeof x === "string" && x !== SESSION) : [];
          await figma.clientStorage.setAsync(SESSIONS_KEY, earlierSessions.concat(SESSION).slice(-8));
        } catch (e) {
          earlierSessions = [];
        }
        removeLeftoverOverlays();
        await refresh("");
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
        figma.ui.postMessage({ type: "tt:selected", selected: await selectedState() });
        break;
      }
      case "tt:overlay": {
        if (overlayOn) {
          overlayOn = false;
          pinnedIds = null;
          cache = null;
          removeOverlay();
          await refresh("");
          break;
        }
        const roots = currentSelection();
        if (!roots.length) {
          await refresh("Select a frame first.");
          break;
        }
        pinnedIds = roots.map((r) => r.id);
        overlayOn = true;
        try {
          const s = await refresh("");
          if (s && !s.found.length) figma.ui.postMessage({ type: "tt:note", message: `Nothing tappable found in ${namesOf(roots)}.` });
        } catch (e) {
          overlayOn = false;
          pinnedIds = null;
          cache = null;
          removeOverlay();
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
        loadComponentMarks();
        const resized = syncContainers(roots);
        const r = applyContainers(await collect(roots), roots);
        figma.commitUndo();
        const parts = [`${r.wrapped} container${r.wrapped === 1 ? "" : "s"} added in ${namesOf(roots)}.`];
        if (resized) parts.push(`${resized} resized.`);
        if (r.insideInstance) parts.push(`${r.insideInstance} skipped: inside a component.`);
        if (r.notPossible) parts.push(`${r.notPossible} skipped: rotated, in a grid, or part of a main component.`);
        if (r.failed) parts.push(`${r.failed} could not be wrapped and were put back.`);
        await refresh(parts.join(" "));
        break;
      }
      case "tt:remove": {
        const roots = await actionRoots();
        if (!roots.length) {
          await refresh("Select a frame first.");
          break;
        }
        const r = removeContainers(roots);
        figma.commitUndo();
        const parts = [`${r.removed} container${r.removed === 1 ? "" : "s"} removed from ${namesOf(roots)}.`];
        if (r.kept) parts.push(`${r.kept} kept: they hold more than one layer now.`);
        await refresh(parts.join(" "));
        break;
      }
      case "tt:mark": {
        await refresh(await markSelection(msg.value, msg.component === true));
        break;
      }
    }
  }
  var queue = Promise.resolve();
  function enqueue(msg) {
    queue = queue.then(async () => {
      try {
        await handle(msg);
      } catch (e) {
        figma.ui.postMessage({ type: "tt:error", message: e instanceof Error ? e.message : String(e) });
        try {
          await refresh();
        } catch (e2) {
        }
      }
    });
  }
  var WINDOW_KEY = "touch-target-window-v1";
  var MIN_WIDTH = 240;
  var MAX_WIDTH = 640;
  var MAX_HEIGHT = 900;
  var windowWidth = 280;
  var windowExtraHeight = 0;
  var panelHeight = 270;
  function fitWindow() {
    const w = Math.min(Math.max(Math.round(windowWidth), MIN_WIDTH), MAX_WIDTH);
    const h = Math.min(Math.max(Math.ceil(panelHeight + windowExtraHeight), 120), MAX_HEIGHT);
    figma.ui.resize(w, h);
  }
  figma.showUI(__html__, { width: windowWidth, height: panelHeight, themeColors: true });
  figma.clientStorage.getAsync(WINDOW_KEY).then(
    (saved) => {
      const v = saved;
      if (v && typeof v.w === "number" && v.w >= MIN_WIDTH && v.w <= MAX_WIDTH) windowWidth = v.w;
      if (v && typeof v.extra === "number" && v.extra >= 0 && v.extra <= MAX_HEIGHT) windowExtraHeight = v.extra;
      fitWindow();
    },
    () => void 0
  );
  figma.ui.onmessage = (msg) => {
    if (msg.type === "tt:resize") {
      const h = Number(msg.height);
      if (h > 0) panelHeight = h;
      fitWindow();
      return;
    }
    if (msg.type === "tt:drag") {
      const w = Number(msg.width);
      const h = Number(msg.height);
      if (w > 0) windowWidth = Math.min(Math.max(w, MIN_WIDTH), MAX_WIDTH);
      if (h > 0) windowExtraHeight = Math.min(Math.max(0, h - panelHeight), Math.max(0, MAX_HEIGHT - panelHeight));
      fitWindow();
      if (msg.done === true) figma.clientStorage.setAsync(WINDOW_KEY, { w: windowWidth, extra: windowExtraHeight }).then(() => void 0, () => void 0);
      return;
    }
    enqueue(msg);
  };
  var selectionTimer;
  figma.on("selectionchange", () => {
    if (selectionTimer !== void 0) clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => enqueue({ type: "tt:selected" }), 200);
  });
  var STRUCTURAL = {
    name: true,
    visible: true,
    pluginData: true,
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
  var freshPending = () => ({ any: false, full: false, reparent: false, careful: false, created: false, echo: false, settle: false });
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
    if (!overlayOn) {
      if (p.careful || p.created) removeOverlay();
      return;
    }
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
    if (pending.any || pending.echo || pending.created) scheduleLive();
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
    if (node.getPluginData(KEY_OVERLAY)) return true;
    const p = node.parent;
    return !!p && p.type !== "PAGE" && p.type !== "DOCUMENT" && !!p.getPluginData(KEY_OVERLAY);
  }
  function onNodeChange(event) {
    const longAfterDrawing = Date.now() - lastOwnWrite > OWN_ECHO_WINDOW;
    for (const c of event.nodeChanges) {
      if (c.type === "CREATE") pending.created = true;
      if (retiredIds.has(c.id)) {
        if (c.type !== "DELETE") {
          pending.any = true;
          pending.careful = true;
        }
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
      if (c.origin === "REMOTE" && !node.removed) {
        try {
          if (isOverlayLayer(node)) continue;
        } catch (e) {
        }
      }
      pending.any = true;
      if (c.type !== "PROPERTY_CHANGE") {
        pending.full = true;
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
          if (cache && cache.visited.has(c.id) && !stateLayer) pending.reparent = true;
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
    if (pending.any || pending.echo || pending.created) scheduleLive();
  }
  var watchedPage = null;
  function watchCurrentPage() {
    if (watchedPage) watchedPage.off("nodechange", onNodeChange);
    watchedPage = figma.currentPage;
    watchedPage.on("nodechange", onNodeChange);
  }
  watchCurrentPage();
  figma.on("currentpagechange", () => {
    overlayOn = false;
    pinnedIds = null;
    cache = null;
    removeOverlay();
    removeLeftoverOverlays();
    watchCurrentPage();
    enqueue({ type: "tt:selection" });
  });
  figma.on("close", () => {
    removeOverlay();
  });
})();
