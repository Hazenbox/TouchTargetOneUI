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
  function union(a, b) {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(right(a), right(b)) - x, h: Math.max(bottom(a), bottom(b)) - y };
  }
  function intersect(a, b) {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    return { x, y, w: Math.max(0, Math.min(right(a), right(b)) - x), h: Math.max(0, Math.min(bottom(a), bottom(b)) - y) };
  }
  function resolveTargets(items, floor) {
    const out = items.map((it) => {
      let desired = it.fixed ? union(it.fixed, it.visual) : expand(it.visual, it.min);
      let clipped = false;
      if (it.clip && overlapArea(it.visual, it.clip) > 0) {
        const c = union(intersect(desired, it.clip), intersect(it.visual, it.clip));
        clipped = c.w < desired.w - EPS || c.h < desired.h - EPS;
        desired = c;
      }
      return { id: it.id, desired, effective: __spreadValues({}, desired), status: "ok", clipped };
    });
    const pairs = [];
    for (let a = 0; a < items.length; a++) {
      for (let b = a + 1; b < items.length; b++) {
        if ((items[a].group || "") !== (items[b].group || "")) continue;
        const va = items[a].visual;
        const vb = items[b].visual;
        if (contains(va, vb) || contains(vb, va)) continue;
        if (overlapArea(va, vb) > 0) continue;
        const gx = Math.max(vb.x - right(va), va.x - right(vb));
        const gy = Math.max(vb.y - bottom(va), va.y - bottom(vb));
        const axis = gx >= gy ? "x" : "y";
        pairs.push({ a, b, axis, gap: Math.max(gx, gy) });
      }
    }
    pairs.sort((p, q) => p.gap - q.gap);
    for (const p of pairs) {
      const ea = out[p.a].effective;
      const eb = out[p.b].effective;
      if (overlapArea(ea, eb) === 0) continue;
      const va = items[p.a].visual;
      const vb = items[p.b].visual;
      if (p.axis === "x") {
        const aFirst = va.x <= vb.x;
        const first = aFirst ? p.a : p.b;
        const second = aFirst ? p.b : p.a;
        const mid = (right(items[first].visual) + items[second].visual.x) / 2;
        const f = out[first].effective;
        const s = out[second].effective;
        if (right(f) > mid) f.w = Math.max(0, mid - f.x);
        if (s.x < mid) {
          s.w = Math.max(0, right(s) - mid);
          s.x = mid;
        }
        const needed = Math.max(0, (out[first].desired.w - items[first].visual.w) / 2) + Math.max(0, (out[second].desired.w - items[second].visual.w) / 2);
        noteGap(out[first], { axis: "x", other: items[second].id, current: p.gap, needed });
        noteGap(out[second], { axis: "x", other: items[first].id, current: p.gap, needed });
      } else {
        const aFirst = va.y <= vb.y;
        const first = aFirst ? p.a : p.b;
        const second = aFirst ? p.b : p.a;
        const mid = (bottom(items[first].visual) + items[second].visual.y) / 2;
        const f = out[first].effective;
        const s = out[second].effective;
        if (bottom(f) > mid) f.h = Math.max(0, mid - f.y);
        if (s.y < mid) {
          s.h = Math.max(0, bottom(s) - mid);
          s.y = mid;
        }
        const needed = Math.max(0, (out[first].desired.h - items[first].visual.h) / 2) + Math.max(0, (out[second].desired.h - items[second].visual.h) / 2);
        noteGap(out[first], { axis: "y", other: items[second].id, current: p.gap, needed });
        noteGap(out[second], { axis: "y", other: items[first].id, current: p.gap, needed });
      }
    }
    out.forEach((o, i) => {
      o.status = statusOf(o.effective, items[i].min, floor);
    });
    return out;
  }
  function noteGap(o, hint) {
    if (!o.gap || hint.needed - hint.current > o.gap.needed - o.gap.current) o.gap = hint;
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
  function minFor(node) {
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
  async function namesOf(node) {
    if (node.type === "INSTANCE") {
      const names = [node.name];
      const main = await node.getMainComponentAsync();
      if (main) {
        const set = main.parent && main.parent.type === "COMPONENT_SET" ? main.parent : null;
        names.push(set ? set.name : main.name);
      }
      return names;
    }
    if (node.type === "COMPONENT") {
      const set = node.parent && node.parent.type === "COMPONENT_SET" ? node.parent : null;
      return [set ? set.name : node.name];
    }
    if (settings.matchLayerNames && (node.type === "FRAME" || node.type === "GROUP")) return [node.name];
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
          if (hasTapReaction(node)) reason = "prototype";
          else {
            const names = await namesOf(node);
            if (names && isTappableName(names, include, exclude)) reason = "name";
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
  async function scan() {
    await findToken(false);
    const roots = await scopeRoots();
    const found = await collect(roots);
    const inputs = found.map((f) => {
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
    const outs = resolveTargets(inputs, settings.floor);
    const nameById = {};
    found.forEach((f) => nameById[f.node.id] = f.node.name);
    const rows = found.map((f, i) => {
      const o = outs[i];
      const notes = [];
      if (o.status !== "ok" && o.status !== "off") {
        if (o.gap && o.gap.needed > o.gap.current) {
          const dir = o.gap.axis === "x" ? "side" : "row";
          notes.push(
            `Shares space with "${nameById[o.gap.other]}" (${dir}). Gap is ${fmt(o.gap.current)}, a full target needs ${fmt(o.gap.needed)}.`
          );
        }
        if (o.clipped) notes.push("Cut by the screen edge.");
      }
      if (f.insideInstance) notes.push("Inside a component instance: a container can only be added in the main component.");
      return {
        id: f.node.id,
        name: f.node.name,
        reason: f.reason,
        visual: `${fmt(inputs[i].visual.w)}\xD7${fmt(inputs[i].visual.h)}`,
        target: `${fmt(o.effective.w)}\xD7${fmt(o.effective.h)}`,
        min: inputs[i].min,
        status: o.status,
        note: notes.join(" "),
        wrapped: !!f.wrapper,
        insideInstance: f.insideInstance
      };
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
  function markSelection(value) {
    const sel = currentSelection();
    if (!sel.length) return "Select one or more layers first.";
    let done = 0;
    for (const n of sel) {
      try {
        n.setPluginData(KEY_MARK, value);
        done++;
      } catch (e) {
      }
    }
    const what = value === "yes" ? "tappable" : value === "no" ? "not tappable" : "automatic";
    return `${done} layer${done === 1 ? "" : "s"} set to ${what}.`;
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
  async function refresh(message) {
    const s = await scan();
    if (overlayOn) drawOverlay(s);
    const count = (st) => s.rows.filter((r) => r.status === st).length;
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
        small: count("small")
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
      case "selection": {
        await refresh();
        break;
      }
      case "overlay": {
        overlayOn = !overlayOn;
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
        await refresh(markSelection(msg.value));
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
  figma.showUI(__html__, { width: 340, height: 620, themeColors: true });
  figma.ui.onmessage = (msg) => enqueue(msg);
  var selectionTimer;
  figma.on("selectionchange", () => {
    if (!currentSelection().length) return;
    if (selectionTimer !== void 0) clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => enqueue({ type: "selection" }), 200);
  });
  figma.on("currentpagechange", () => {
    overlayOn = false;
    removeOverlay();
    scopeIds = [];
    enqueue({ type: "selection" });
  });
  figma.on("close", () => {
    removeOverlay();
  });
})();
