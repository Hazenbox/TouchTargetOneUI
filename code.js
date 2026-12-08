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
  function words(name) {
    return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  }
  function matchesPattern(name, pattern) {
    const n = words(name);
    const p = words(pattern);
    if (p.length === 0) return false;
    for (let i = 0; i + p.length <= n.length; i++) {
      let hit = true;
      for (let j = 0; j < p.length; j++) {
        if (n[i + j] !== p[j]) {
          hit = false;
          break;
        }
      }
      if (hit) return true;
    }
    return false;
  }
  function parsePatterns(text) {
    return text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  }
  function isTappableName(names, include, exclude) {
    const last = (n) => n.split("/").pop() || n;
    const included = names.some((n) => include.some((p) => matchesPattern(n, p)));
    const excluded = names.some((n) => exclude.some((p) => matchesPattern(last(n), p)));
    return included && !excluded;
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
  var KEY_SIZE = "tt-size";
  var KEY_COMPONENTS = "tt-components";
  var SETTINGS_KEY = "touch-target-settings-v1";
  var DEFAULTS = {
    variableName: "touchTarget/min",
    manualSize: 44,
    floor: 24,
    include: "button, icon button, checkbox, radio, switch, toggle, chip, tab, link, fab",
    exclude: "group, bar, list, set, container, label, content, preview, card, banner",
    matchLayerNames: false,
    clipToScreen: true
  };
  var settings = __spreadValues({}, DEFAULTS);
  var token = { variable: null, collection: null, source: "none", lookedUp: "" };
  var norm = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  function pickByName(list, wanted) {
    return list.find((v) => norm(v.name) === wanted) || list.find((v) => norm(v.name).endsWith(wanted));
  }
  async function findToken(force) {
    const wanted = norm(settings.variableName);
    if (!force && token.lookedUp === wanted) return token;
    token = { variable: null, collection: null, source: "none", lookedUp: wanted };
    if (!wanted) return token;
    const local = pickByName(await figma.variables.getLocalVariablesAsync("FLOAT"), wanted);
    if (local) {
      token.variable = local;
      token.collection = await figma.variables.getVariableCollectionByIdAsync(local.variableCollectionId);
      token.source = "local";
      return token;
    }
    try {
      const collections = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
      for (const c of collections) {
        const vars = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key);
        const hit = pickByName(vars.filter((v) => v.resolvedType === "FLOAT"), wanted);
        if (hit) {
          const imported = await figma.variables.importVariableByKeyAsync(hit.key);
          token.variable = imported;
          token.collection = await figma.variables.getVariableCollectionByIdAsync(imported.variableCollectionId);
          token.source = "library";
          return token;
        }
      }
    } catch (e) {
    }
    return token;
  }
  function customSizeOf(node) {
    const v = Number(node.getPluginData(KEY_SIZE));
    return v > 0 ? v : 0;
  }
  function minFor(node) {
    const custom = customSizeOf(node);
    if (custom) return custom;
    if (token.variable) {
      try {
        const v = token.variable.resolveForConsumer(node).value;
        if (typeof v === "number") return v;
      } catch (e) {
      }
    }
    return settings.manualSize;
  }
  async function createTokens() {
    const name = settings.variableName.trim() || DEFAULTS.variableName;
    const existing = await findToken(true);
    if (existing.variable) return `"${name}" already exists, so nothing was created.`;
    const collection = figma.variables.createVariableCollection("Touch target");
    const variable = figma.variables.createVariable(name, collection, "FLOAT");
    variable.scopes = ["WIDTH_HEIGHT"];
    variable.description = "Minimum touch target. Read by the Touch Targets plugin.";
    const first = collection.modes[0].modeId;
    collection.renameMode(first, "iOS");
    variable.setValueForMode(first, 44);
    const skipped = [];
    for (const [modeName, value] of [
      ["Android", 48],
      ["Relaxed", 32]
    ]) {
      try {
        const id = collection.addMode(modeName);
        variable.setValueForMode(id, value);
      } catch (e) {
        skipped.push(modeName);
      }
    }
    await findToken(true);
    return skipped.length ? `Created "${name}" with the iOS mode only. This plan did not allow: ${skipped.join(", ")}.` : `Created "${name}" with modes iOS 44, Android 48 and Relaxed 32.`;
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
  function isScreen(node) {
    const p = node.parent;
    return !!p && (p.type === "PAGE" || p.type === "SECTION") && node.width >= 320 && node.height >= 480;
  }
  var componentMarks = {};
  function loadComponentMarks() {
    try {
      componentMarks = JSON.parse(figma.root.getPluginData(KEY_COMPONENTS) || "{}");
    } catch (e) {
      componentMarks = {};
    }
  }
  async function identityOf(node) {
    if (node.type === "INSTANCE") {
      const main = await node.getMainComponentAsync();
      if (!main) return { names: [node.name], key: "" };
      const set = main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
      return { names: [set ? set.name : main.name], key: set ? set.key : main.key };
    }
    if (node.type === "COMPONENT") {
      const set = node.parent && node.parent.type === "COMPONENT_SET" ? node.parent : null;
      return { names: [set ? set.name : node.name], key: set ? set.key : node.key };
    }
    if (settings.matchLayerNames && (node.type === "FRAME" || node.type === "GROUP")) return { names: [node.name], key: "" };
    return null;
  }
  function isWrapper(node) {
    return !!node && node.type === "FRAME" && node.getPluginData(KEY_WRAPPER) !== "";
  }
  async function collect(roots) {
    const include = parsePatterns(settings.include);
    const exclude = parsePatterns(settings.exclude);
    const found = [];
    async function walk(node, insideInstance) {
      if (!node.visible) return;
      if (node.getPluginData(KEY_OVERLAY)) return;
      if (!isWrapper(node) && node.type !== "COMPONENT_SET" && node.type !== "SECTION") {
        const mark = node.getPluginData(KEY_MARK);
        let reason = null;
        if (mark === "yes") reason = "marked";
        else if (mark !== "no" && !isScreen(node)) {
          const identity = await identityOf(node);
          const forComponent = identity && identity.key ? componentMarks[identity.key] : void 0;
          if (forComponent === "yes") reason = "component";
          else if (forComponent !== "no") {
            if (hasTapReaction(node)) reason = "prototype";
            else if (identity && isTappableName(identity.names, include, exclude)) reason = "name";
          }
        }
        if (reason && node.absoluteBoundingBox) {
          found.push({ node, reason, insideInstance, wrapper: isWrapper(node.parent) ? node.parent : null });
        }
      }
      if ("children" in node) {
        const inside = insideInstance || node.type === "INSTANCE";
        for (const child of node.children) await walk(child, inside);
      }
    }
    for (const root of roots) await walk(root, hasInstanceAncestor(root));
    return found;
  }
  var scopeIds = [];
  function currentSelection() {
    return figma.currentPage.selection.filter((n) => !n.getPluginData(KEY_OVERLAY));
  }
  function isOnCurrentPage(node) {
    let p = node;
    while (p && p.type !== "PAGE") p = p.parent;
    return p === figma.currentPage;
  }
  async function scopeRoots() {
    const sel = currentSelection();
    if (sel.length) {
      scopeIds = sel.map((n) => n.id);
      return sel;
    }
    const nodes = [];
    for (const id of scopeIds) {
      const n = await figma.getNodeByIdAsync(id);
      if (n && !n.removed && n.type !== "PAGE" && n.type !== "DOCUMENT" && isOnCurrentPage(n)) nodes.push(n);
    }
    return nodes;
  }
  function rectOf(node) {
    const b = node.absoluteBoundingBox;
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }
  function contextOf(node) {
    let top = node;
    let component = node.type === "COMPONENT" ? node.id : null;
    let p = node.parent;
    while (p && p.type !== "PAGE" && p.type !== "DOCUMENT") {
      if (p.type !== "SECTION") {
        top = p;
        if (!component && p.type === "COMPONENT") component = p.id;
      }
      p = p.parent;
    }
    if (component) return { group: component };
    let screen;
    if (top !== node && (top.type === "FRAME" || top.type === "INSTANCE") && top.absoluteBoundingBox) {
      const r = rectOf(top);
      if (r.w >= 320 && r.h >= 480) screen = r;
    }
    return { group: top.id, screen };
  }
  function contextRootOf(node) {
    let top = node;
    let p = node;
    while (p && p.type !== "PAGE" && p.type !== "DOCUMENT") {
      if (p.type === "COMPONENT") return p;
      if (p.type !== "SECTION") top = p;
      p = p.parent;
    }
    return top;
  }
  function isWithin(node, ids) {
    let p = node;
    while (p) {
      if (ids.has(p.id)) return true;
      p = p.parent;
    }
    return false;
  }
  async function scan() {
    await findToken(false);
    const roots = await scopeRoots();
    const contexts = [];
    const seenContext = /* @__PURE__ */ new Set();
    for (const r of roots) {
      const c = contextRootOf(r);
      if (!seenContext.has(c.id)) {
        seenContext.add(c.id);
        contexts.push(c);
      }
    }
    const seen = /* @__PURE__ */ new Set();
    const all = (await collect(contexts)).filter((f) => seen.has(f.node.id) ? false : (seen.add(f.node.id), true));
    const inputs = all.map((f) => {
      const ctx = contextOf(f.node);
      return {
        id: f.node.id,
        visual: rectOf(f.node),
        min: minFor(f.node),
        fixed: f.wrapper && f.wrapper.absoluteBoundingBox ? rectOf(f.wrapper) : void 0,
        clip: settings.clipToScreen ? ctx.screen : void 0,
        group: ctx.group
      };
    });
    const allOuts = resolveTargets(inputs, settings.floor);
    const rootIds = new Set(roots.map((r) => r.id));
    const found = [];
    const outs = [];
    const rows = [];
    all.forEach((f, i) => {
      if (!isWithin(f.node, rootIds)) return;
      const o = allOuts[i];
      const notes = [];
      if (o.status === "reduced" || o.status === "small") {
        if (o.room) {
          const what = o.room.axis === "x" ? "wide" : "tall";
          notes.push(`Boxed in: only ${fmt(o.room.available)} of ${fmt(o.room.needed)} ${what} fits${o.clipped ? " before the screen edge" : " between its neighbours"}.`);
        }
      } else if (o.shifted) {
        notes.push("Shifted off-centre to make room.");
      }
      if (customSizeOf(f.node)) notes.push(`Custom size ${fmt(inputs[i].min)}.`);
      const e = o.insets;
      found.push(f);
      outs.push(o);
      rows.push({
        id: f.node.id,
        name: f.node.name,
        reason: f.reason,
        visual: `${fmt(inputs[i].visual.w)}\xD7${fmt(inputs[i].visual.h)}`,
        target: `${fmt(o.effective.w)}\xD7${fmt(o.effective.h)}`,
        min: inputs[i].min,
        status: o.status,
        note: notes.join(" "),
        extends: `left ${fmt(e.left)} \xB7 right ${fmt(e.right)} \xB7 top ${fmt(e.top)} \xB7 bottom ${fmt(e.bottom)}`,
        wrapped: !!f.wrapper,
        insideInstance: f.insideInstance
      });
    });
    return { roots, found, outs, rows };
  }
  var COLORS = {
    ok: { r: 0.1, g: 0.62, b: 0.36 },
    reduced: { r: 0.9, g: 0.58, b: 0.05 },
    small: { r: 0.86, g: 0.2, b: 0.2 },
    off: { r: 0.5, g: 0.5, b: 0.5 }
  };
  var overlayRef = null;
  function removeOverlay() {
    if (overlayRef && !overlayRef.removed) overlayRef.remove();
    overlayRef = null;
    figma.currentPage.findChildren((n) => n.getPluginData(KEY_OVERLAY) !== "").forEach((n) => n.remove());
  }
  function drawOverlay(s) {
    removeOverlay();
    const shown = s.outs.filter((o) => o.status !== "off" && o.effective.w > 0 && o.effective.h > 0);
    if (!shown.length) return;
    const minX = Math.min(...shown.map((o) => o.effective.x));
    const minY = Math.min(...shown.map((o) => o.effective.y));
    const maxX = Math.max(...shown.map((o) => o.effective.x + o.effective.w));
    const maxY = Math.max(...shown.map((o) => o.effective.y + o.effective.h));
    const frame = figma.createFrame();
    frame.name = "Touch targets (overlay, removed when the plugin closes)";
    frame.setPluginData(KEY_OVERLAY, "1");
    frame.fills = [];
    frame.clipsContent = false;
    figma.currentPage.appendChild(frame);
    frame.x = minX;
    frame.y = minY;
    frame.resize(Math.max(1, maxX - minX), Math.max(1, maxY - minY));
    const nameById = {};
    s.found.forEach((f) => nameById[f.node.id] = f.node.name);
    for (const o of shown) {
      const r = figma.createRectangle();
      r.name = `${nameById[o.id]} \xB7 ${fmt(o.effective.w)}\xD7${fmt(o.effective.h)} \xB7 ${o.status}`;
      frame.appendChild(r);
      r.x = o.effective.x - minX;
      r.y = o.effective.y - minY;
      r.resize(Math.max(0.01, o.effective.w), Math.max(0.01, o.effective.h));
      r.cornerRadius = 4;
      r.fills = [{ type: "SOLID", color: COLORS[o.status], opacity: 0.14 }];
      r.strokes = [{ type: "SOLID", color: COLORS[o.status] }];
      r.strokeWeight = 1;
      r.strokeAlign = "INSIDE";
      r.dashPattern = [3, 3];
    }
    frame.expanded = false;
    frame.locked = true;
    overlayRef = frame;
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
  function applyContainers(found) {
    const res = { wrapped: 0, alreadyBigEnough: 0, insideInstance: 0, notPossible: 0, failed: 0 };
    for (const f of found) {
      const node = f.node;
      if (f.wrapper) continue;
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
        if (token.variable) {
          wrapper.setBoundVariable("minWidth", token.variable);
          wrapper.setBoundVariable("minHeight", token.variable);
        } else {
          wrapper.minWidth = min;
          wrapper.minHeight = min;
        }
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
    if (!sel.length) return "Select one or more layers first.";
    const what = value === "yes" ? "tappable" : value === "no" ? "not tappable" : "automatic";
    if (wholeComponent) {
      const names = [];
      for (const n of sel) {
        const identity = await identityOf(n);
        if (!identity || !identity.key) continue;
        if (value) componentMarks[identity.key] = value;
        else delete componentMarks[identity.key];
        if (names.indexOf(identity.names[0]) < 0) names.push(identity.names[0]);
      }
      if (!names.length) return "None of the selected layers is a component instance.";
      figma.root.setPluginData(KEY_COMPONENTS, JSON.stringify(componentMarks));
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
    return `${done} layer${done === 1 ? "" : "s"} set to ${what}.`;
  }
  function setCustomSize(value) {
    const sel = currentSelection();
    if (!sel.length) return "Select one or more layers first.";
    let done = 0;
    for (const n of sel) {
      try {
        n.setPluginData(KEY_SIZE, value > 0 ? String(value) : "");
        done++;
      } catch (e) {
      }
    }
    return value > 0 ? `Target size ${fmt(value)} set on ${done} layer${done === 1 ? "" : "s"}.` : `${done} layer${done === 1 ? "" : "s"} back to the token size.`;
  }
  function setMode(modeId) {
    if (!token.collection) return "No token collection found.";
    const collection = token.collection;
    const sel = currentSelection();
    if (!sel.length) return "Select a frame first. The mode is set on what you select.";
    let done = 0;
    for (const t of sel) {
      if (!("setExplicitVariableModeForCollection" in t)) continue;
      try {
        if (modeId === "auto") t.clearExplicitVariableModeForCollection(collection);
        else t.setExplicitVariableModeForCollection(collection, modeId);
        done++;
      } catch (e) {
      }
    }
    const mode = collection.modes.find((m) => m.modeId === modeId);
    const label = modeId === "auto" ? "Auto" : mode ? mode.name : modeId;
    return done ? `Mode "${label}" set on ${done} selected layer${done === 1 ? "" : "s"}.` : "The selected layers cannot carry a mode. Select a frame.";
  }
  var solid = (r, g, b) => ({ type: "SOLID", color: { r, g, b } });
  function hug(frame) {
    frame.primaryAxisSizingMode = "AUTO";
    frame.counterAxisSizingMode = "AUTO";
  }
  async function insertDemo() {
    let font = true;
    try {
      await figma.loadFontAsync({ family: "Inter", style: "Medium" });
    } catch (e) {
      font = false;
    }
    const origin = figma.viewport.center;
    const iconButton = figma.createComponent();
    iconButton.name = "Icon button";
    iconButton.resize(24, 24);
    iconButton.cornerRadius = 12;
    iconButton.fills = [solid(0.16, 0.18, 0.22)];
    const glyph = figma.createRectangle();
    glyph.name = "glyph";
    glyph.resize(10, 10);
    glyph.cornerRadius = 2;
    glyph.fills = [solid(1, 1, 1)];
    iconButton.appendChild(glyph);
    glyph.x = 7;
    glyph.y = 7;
    glyph.constraints = { horizontal: "SCALE", vertical: "SCALE" };
    const chip = figma.createComponent();
    chip.name = "Chip";
    chip.layoutMode = "HORIZONTAL";
    hug(chip);
    chip.counterAxisAlignItems = "CENTER";
    chip.itemSpacing = 6;
    chip.paddingLeft = 12;
    chip.paddingRight = 6;
    chip.paddingTop = 6;
    chip.paddingBottom = 6;
    chip.cornerRadius = 16;
    chip.fills = [solid(0.93, 0.94, 0.96)];
    if (font) {
      const t = figma.createText();
      t.fontName = { family: "Inter", style: "Medium" };
      t.characters = "Receipt.pdf";
      t.fontSize = 13;
      t.fills = [solid(0.16, 0.18, 0.22)];
      chip.appendChild(t);
    }
    const chipRemove = iconButton.createInstance();
    chipRemove.name = "Icon button";
    chipRemove.resize(16, 16);
    chip.appendChild(chipRemove);
    const button = figma.createComponent();
    button.name = "Button";
    button.layoutMode = "HORIZONTAL";
    hug(button);
    button.primaryAxisAlignItems = "CENTER";
    button.counterAxisAlignItems = "CENTER";
    button.paddingLeft = 16;
    button.paddingRight = 16;
    button.paddingTop = 8;
    button.paddingBottom = 8;
    button.cornerRadius = 16;
    button.fills = [solid(0.15, 0.39, 0.92)];
    if (font) {
      const t = figma.createText();
      t.fontName = { family: "Inter", style: "Medium" };
      t.characters = "Send";
      t.fontSize = 13;
      t.fills = [solid(1, 1, 1)];
      button.appendChild(t);
    } else {
      button.resize(64, 32);
    }
    const parts = figma.createFrame();
    parts.name = "Demo \xB7 components";
    parts.layoutMode = "HORIZONTAL";
    hug(parts);
    parts.itemSpacing = 24;
    parts.paddingLeft = parts.paddingRight = parts.paddingTop = parts.paddingBottom = 24;
    parts.counterAxisAlignItems = "CENTER";
    parts.fills = [solid(0.97, 0.97, 0.98)];
    parts.appendChild(iconButton);
    parts.appendChild(chip);
    parts.appendChild(button);
    const screen = figma.createFrame();
    screen.name = "Demo \xB7 chat composer";
    screen.resize(390, 560);
    screen.fills = [solid(1, 1, 1)];
    screen.layoutMode = "VERTICAL";
    screen.primaryAxisSizingMode = "FIXED";
    screen.counterAxisSizingMode = "FIXED";
    screen.itemSpacing = 20;
    screen.paddingLeft = screen.paddingRight = 16;
    screen.paddingTop = screen.paddingBottom = 24;
    const header = figma.createFrame();
    header.name = "Header";
    header.layoutMode = "HORIZONTAL";
    header.primaryAxisAlignItems = "MAX";
    header.fills = [];
    screen.appendChild(header);
    header.layoutSizingHorizontal = "FILL";
    header.layoutSizingVertical = "HUG";
    header.appendChild(iconButton.createInstance());
    const attachment = figma.createFrame();
    attachment.name = "Attachment";
    attachment.resize(112, 112);
    attachment.cornerRadius = 12;
    attachment.clipsContent = false;
    attachment.fills = [solid(0.82, 0.86, 0.92)];
    screen.appendChild(attachment);
    const actions = figma.createFrame();
    actions.name = "Actions";
    actions.layoutMode = "HORIZONTAL";
    hug(actions);
    actions.itemSpacing = 4;
    actions.fills = [];
    actions.clipsContent = false;
    attachment.appendChild(actions);
    for (const label of ["Icon button / edit", "Icon button / delete"]) {
      const i = iconButton.createInstance();
      i.name = label;
      i.resize(20, 20);
      actions.appendChild(i);
    }
    actions.x = 112 - 6 - actions.width;
    actions.y = 6;
    actions.constraints = { horizontal: "MAX", vertical: "MIN" };
    const chips = figma.createFrame();
    chips.name = "Chips";
    chips.layoutMode = "HORIZONTAL";
    hug(chips);
    chips.itemSpacing = 8;
    chips.fills = [];
    chips.clipsContent = false;
    screen.appendChild(chips);
    chips.appendChild(chip.createInstance());
    chips.appendChild(chip.createInstance());
    const toolbar = figma.createFrame();
    toolbar.name = "Toolbar";
    toolbar.layoutMode = "HORIZONTAL";
    toolbar.itemSpacing = 8;
    toolbar.counterAxisAlignItems = "CENTER";
    toolbar.fills = [];
    toolbar.clipsContent = false;
    screen.appendChild(toolbar);
    toolbar.layoutSizingHorizontal = "FILL";
    toolbar.layoutSizingVertical = "HUG";
    for (let n = 0; n < 3; n++) toolbar.appendChild(iconButton.createInstance());
    const spacer = figma.createFrame();
    spacer.name = "Spacer";
    spacer.fills = [];
    spacer.resize(8, 1);
    toolbar.appendChild(spacer);
    spacer.layoutSizingHorizontal = "FILL";
    toolbar.appendChild(button.createInstance());
    figma.currentPage.appendChild(screen);
    figma.currentPage.appendChild(parts);
    screen.x = Math.round(origin.x - 195);
    screen.y = Math.round(origin.y - 280);
    parts.x = screen.x + 390 + 80;
    parts.y = screen.y;
    figma.currentPage.selection = [screen];
    figma.viewport.scrollAndZoomIntoView([screen, parts]);
    return 'Demo added. The screen is selected: press "Show targets".';
  }
  var overlayOn = false;
  var lastDrawn = "";
  async function refresh(message) {
    const s = await scan();
    if (overlayOn) {
      const print = s.outs.map((o) => `${o.id}:${o.effective.x},${o.effective.y},${o.effective.w},${o.effective.h},${o.status}`).join("|");
      if (print !== lastDrawn || !overlayRef || overlayRef.removed) {
        drawOverlay(s);
        lastDrawn = print;
      }
    }
    const count = (st) => s.rows.filter((r) => r.status === st).length;
    const sel = currentSelection();
    figma.ui.postMessage({
      type: "state",
      settings,
      message: message || "",
      overlayOn,
      scope: s.roots.length ? s.roots[0].name + (s.roots.length > 1 ? ` + ${s.roots.length - 1} more` : "") : "",
      token: {
        source: token.source,
        name: token.variable ? token.variable.name : "",
        collection: token.collection ? token.collection.name : "",
        modes: token.collection ? token.collection.modes.map((m) => ({ id: m.modeId, name: m.name })) : []
      },
      summary: {
        total: s.rows.length,
        ok: count("ok"),
        reduced: count("reduced"),
        small: count("small"),
        containers: s.rows.filter((r) => r.wrapped).length
      },
      selected: {
        count: sel.length,
        customSize: sel.length ? customSizeOf(sel[0]) : 0,
        hasComponent: sel.some((n) => n.type === "INSTANCE" || n.type === "COMPONENT")
      },
      rows: s.rows
    });
  }
  function cleanSettings(input) {
    const next = __spreadValues(__spreadValues({}, settings), input);
    if (!(next.manualSize > 0)) next.manualSize = settings.manualSize;
    if (!(next.floor >= 0)) next.floor = settings.floor;
    return next;
  }
  async function handle(msg) {
    switch (msg.type) {
      case "init": {
        const saved = await figma.clientStorage.getAsync(SETTINGS_KEY);
        settings = cleanSettings(__spreadValues(__spreadValues({}, DEFAULTS), saved || {}));
        loadComponentMarks();
        removeOverlay();
        await refresh();
        break;
      }
      case "settings": {
        settings = cleanSettings(msg.settings);
        await figma.clientStorage.setAsync(SETTINGS_KEY, settings);
        await findToken(true);
        await refresh("Settings saved.");
        break;
      }
      case "scan": {
        await findToken(true);
        await refresh();
        break;
      }
      case "selection":
      case "live": {
        await refresh();
        break;
      }
      case "overlay": {
        overlayOn = !overlayOn;
        lastDrawn = "";
        if (!overlayOn) removeOverlay();
        await refresh();
        break;
      }
      case "apply": {
        await findToken(true);
        const roots = await scopeRoots();
        if (!roots.length) {
          await refresh("Select a frame first. Containers are only added inside what you select.");
          break;
        }
        const r = applyContainers(await collect(roots));
        figma.commitUndo();
        const parts = [`${r.wrapped} container${r.wrapped === 1 ? "" : "s"} added.`];
        if (r.insideInstance) parts.push(`${r.insideInstance} left as they are: inside a component instance.`);
        if (r.notPossible) parts.push(`${r.notPossible} left as they are: rotated, in a grid, or a main component.`);
        if (r.failed) parts.push(`${r.failed} could not be wrapped and were put back.`);
        await refresh(parts.join(" "));
        break;
      }
      case "remove": {
        const roots = await scopeRoots();
        const r = removeContainers(roots);
        figma.commitUndo();
        const parts = [`${r.removed} container${r.removed === 1 ? "" : "s"} removed.`];
        if (r.kept) parts.push(`${r.kept} kept: they hold more than one layer now.`);
        await refresh(parts.join(" "));
        break;
      }
      case "mark": {
        await refresh(await markSelection(msg.value, msg.component === true));
        break;
      }
      case "size": {
        await refresh(setCustomSize(Number(msg.value)));
        break;
      }
      case "create-tokens": {
        await refresh(await createTokens());
        break;
      }
      case "mode": {
        await refresh(setMode(String(msg.modeId)));
        break;
      }
      case "demo": {
        const m = await insertDemo();
        figma.commitUndo();
        await refresh(m);
        break;
      }
      case "select": {
        const node = await figma.getNodeByIdAsync(String(msg.id));
        if (node && node.type !== "PAGE" && node.type !== "DOCUMENT") figma.viewport.scrollAndZoomIntoView([node]);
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
        figma.ui.postMessage({ type: "error", message: e instanceof Error ? e.message : String(e) });
        try {
          await refresh();
        } catch (e2) {
        }
      }
    });
  }
  figma.showUI(__html__, { width: 320, height: 520, themeColors: true });
  figma.ui.onmessage = (msg) => enqueue(msg);
  var selectionTimer;
  figma.on("selectionchange", () => {
    if (!currentSelection().length) return;
    if (selectionTimer !== void 0) clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => enqueue({ type: "selection" }), 200);
  });
  var liveTimer;
  function onNodeChange() {
    if (!overlayOn) return;
    if (liveTimer !== void 0) clearTimeout(liveTimer);
    liveTimer = setTimeout(() => enqueue({ type: "live" }), 350);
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
    lastDrawn = "";
    removeOverlay();
    scopeIds = [];
    watchCurrentPage();
    enqueue({ type: "selection" });
  });
  figma.on("close", () => {
    removeOverlay();
  });
})();
