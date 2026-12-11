// One-off diagnostic for Touch Targets: reports what Figma tells a plugin about the selected layers,
// so the reason a control is not detected can be seen rather than guessed. It changes nothing.
figma.showUI(__html__, { width: 460, height: 450 })

const wait = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r('(no answer in ' + ms + ' ms)'), ms))])
const safe = async (f) => { try { return await f() } catch (e) { return '(error: ' + (e && e.message ? e.message : e) + ')' } }
const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
// The same rule the plugin uses to recognise the interaction-state collection.
function isInteraction(name, modes) {
  const w = words(name)
  for (let i = 0; i < w.length; i++) {
    if (w[i] === 'interactionstate' || w[i] === 'interactionstates') return true
    if (w[i] === 'interaction' && (w[i + 1] === 'state' || w[i + 1] === 'states')) return true
  }
  const has = (opts) => modes.some((m) => words(m).some((x) => opts.indexOf(x) >= 0))
  return has(['hover', 'hovered']) && has(['pressed', 'press'])
}

let libraries = null
async function libraryCollections() {
  if (libraries) return libraries
  libraries = await safe(() => wait(figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync(), 8000))
  return libraries
}

async function describeModes(label, node, lines) {
  const modes = await safe(() => node.explicitVariableModes)
  if (typeof modes === 'string') { lines.push(`  ${label} explicitVariableModes: ${modes}`); return }
  const ids = Object.keys(modes || {})
  lines.push(`  ${label} explicitVariableModes: ${ids.length} collection(s)`)
  for (const id of ids) {
    const c = await safe(() => wait(figma.variables.getVariableCollectionByIdAsync(id), 8000))
    if (c && typeof c === 'object') {
      const modeNames = c.modes.map((m) => m.name)
      const picked = (c.modes.find((m) => m.modeId === modes[id]) || {}).name
      lines.push(`    - "${c.name}" remote=${c.remote} key=${c.key} mode="${picked}" modes=[${modeNames.join(', ')}] -> plugin rule says: ${isInteraction(c.name, modeNames) ? 'INTERACTION' : 'not interaction'}`)
    } else {
      const libs = await libraryCollections()
      const key = id.split(':')[1] ? id.split(':')[1].split('/')[0] : ''
      const match = Array.isArray(libs) ? libs.find((l) => l.key === key) : null
      lines.push(`    - id ${id}: lookup gave ${c === null ? 'null' : c}; library list ${Array.isArray(libs) ? (match ? `has it as "${match.name}" from "${match.libraryName}"` : `(${libs.length} collections) does not have key ${key}`) : libs}`)
    }
  }
}

function tree(node, depth, lines, max) {
  if (lines.length > max) return
  lines.push(`    ${'  '.repeat(depth)}${node.type} "${node.name}"${node.visible === false ? ' (hidden)' : ''}`)
  if ('children' in node && depth < 3) for (const c of node.children) tree(c, depth + 1, lines, max)
}

async function variableName(alias) {
  if (!alias || !alias.id) return ''
  const v = await safe(() => wait(figma.variables.getVariableByIdAsync(alias.id), 8000))
  if (!v || typeof v !== 'object') return `(variable ${alias.id}: ${v})`
  const c = await safe(() => wait(figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId), 8000))
  return `"${v.name}" key=${v.key} in "${c && c.name ? c.name : '?'}"`
}
// The look of a note or connector: colours and their variables, text style, spacing.
async function describeStyle(node, lines, prefix) {
  const out = []
  const b = node.boundVariables || {}
  for (const field of ['fills', 'strokes']) {
    const paints = node[field]
    if (!Array.isArray(paints) || !paints.length) continue
    const vars = Array.isArray(b[field]) ? await Promise.all(b[field].map(variableName)) : []
    const p = paints[0]
    const hex = p.type === 'SOLID' ? '#' + [p.color.r, p.color.g, p.color.b].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('') : p.type
    out.push(`${field}: ${hex}${p.opacity !== undefined && p.opacity !== 1 ? ' @' + p.opacity : ''}${vars.length ? ' bound to ' + vars.join(', ') : ''}`)
  }
  for (const k of ['paddingLeft', 'paddingTop', 'itemSpacing', 'cornerRadius', 'strokeWeight', 'layoutMode', 'connectorLineType']) {
    if (k in node && typeof node[k] !== 'symbol' && node[k] !== undefined) out.push(`${k}=${String(node[k])}${b[k] ? ' bound to ' + (await variableName(b[k])) : ''}`)
  }
  if (node.type === 'CONNECTOR') out.push(`start=${JSON.stringify(node.connectorStart)} end=${JSON.stringify(node.connectorEnd)} caps=${node.connectorStartStrokeCap}/${node.connectorEndStrokeCap}`)
  if (node.type === 'TEXT') {
    const st = typeof node.textStyleId === 'string' && node.textStyleId ? await safe(() => wait(figma.getStyleByIdAsync(node.textStyleId), 8000)) : null
    out.push(`text="${node.characters.slice(0, 160)}"`)
    out.push(`textStyle=${st && st.name ? `"${st.name}" key=${st.key} remote=${st.remote}` : String(node.textStyleId)}`)
    out.push(`font=${JSON.stringify(node.fontName)} size=${String(node.fontSize)} lineHeight=${JSON.stringify(node.lineHeight)}`)
  }
  if (out.length) lines.push(prefix + out.join('\n' + prefix))
}

async function report(node) {
  const lines = [`${node.type} "${node.name}" ${node.id} ${Math.round(node.width)}x${Math.round(node.height)}`]
  let path = []
  for (let p = node.parent; p && p.type !== 'PAGE'; p = p.parent) path.push(`${p.type} "${p.name}"`)
  lines.push(`  inside: ${path.join(' < ') || '(page)'}`)
  await describeModes('own', node, lines)
  if (node.type === 'INSTANCE') {
    const main = await safe(() => wait(node.getMainComponentAsync(), 8000))
    if (main && typeof main === 'object') {
      const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null
      lines.push(`  main component: "${main.name}"${set ? ` in set "${set.name}"` : ''} remote=${main.remote}`)
      await describeModes('main', main, lines)
      if (set) await describeModes('set', set, lines)
    } else lines.push(`  main component: ${main}`)
  }
  await describeStyle(node, lines, '  ')
  if ('children' in node) for (const c of node.children.slice(0, 4)) if (c.type === 'TEXT') await describeStyle(c, lines, '  text child ')
  lines.push('  layers inside (3 levels):')
  tree(node, 0, lines, 60)
  return lines.join('\n')
}

// Tries, on throwaway copies, what the note needs: can a plugin copy your connector and point its ends at
// other layers, put it in a frame, create one from scratch, and copy the note and change its text?
// Every copy is deleted again before this returns.
async function connectorTest(sel) {
  const lines = ['CONNECTOR TEST (copies are made and deleted again)']
  const connector = sel.find((n) => n.type === 'CONNECTOR')
  const note = sel.find((n) => n.name.indexOf('touchTargetWarningNote') === 0)
  const target = sel.find((n) => n.type === 'INSTANCE')
  const made = []
  const step = async (label, f) => { try { const r = await f(); lines.push(`  ok    ${label}${r ? ': ' + r : ''}`) } catch (e) { lines.push(`  FAIL  ${label}: ${e && e.message ? e.message : e}`) } }
  try {
    await step('figma.createConnector() in this file', () => { const c = figma.createConnector(); made.push(c); return c.type })
    if (connector) {
      let copy = null
      await step('copy the selected connector', () => { copy = connector.clone(); made.push(copy); return `${copy.type} parent=${copy.parent && copy.parent.type}` })
      if (copy && note && target) {
        await step('attach its start to the note (left side)', () => { copy.connectorStart = { endpointNodeId: note.id, magnet: 'LEFT' }; return JSON.stringify(copy.connectorStart) })
        await step('attach its end to the instance (right side)', () => { copy.connectorEnd = { endpointNodeId: target.id, magnet: 'RIGHT' }; return JSON.stringify(copy.connectorEnd) })
        await step('end at a free point instead', () => { copy.connectorEnd = { position: { x: target.absoluteTransform[0][2], y: target.absoluteTransform[1][2] } }; return JSON.stringify(copy.connectorEnd) })
        await step('elbowed line type', () => { copy.connectorLineType = 'ELBOWED'; return copy.connectorLineType })
      } else lines.push('  (select the connector, the note and one instance to test attaching)')
      if (copy) {
        await step('put the copy inside a frame', () => { const f = figma.createFrame(); made.push(f); f.appendChild(copy); return `parent=${copy.parent.type}` })
        await step('lock the copy', () => { copy.locked = true; return 'locked' })
      }
    } else lines.push('  (no connector selected)')
    if (note) {
      await step('copy the note and change its text', async () => {
        const c = note.clone(); made.push(c)
        const t = c.findOne((n) => n.type === 'TEXT')
        if (!t) return 'no text inside'
        const fonts = t.getRangeAllFontNames(0, t.characters.length)
        for (const f of fonts) await figma.loadFontAsync(f)
        t.characters = 'Container touch targets can\'t be applied to an instance. Apply on Button.'
        return `fonts ${JSON.stringify(fonts)} loaded, text set`
      })
    }
  } finally {
    for (const n of made.reverse()) { try { if (!n.removed) n.remove() } catch (e) { lines.push('  could not delete a copy: ' + e.message) } }
    lines.push(`  ${made.length} copies deleted`)
  }
  return lines.join('\n')
}

figma.ui.onmessage = async () => {
  const sel = figma.currentPage.selection.slice(0, 6)
  if (!sel.length) { figma.ui.postMessage('Select a layer first.'); return }
  const parts = [`Figma plugin API ${figma.apiVersion}, ${sel.length} layer(s) selected`]
  for (const n of sel) parts.push(await safe(() => report(n)))
  parts.push(await safe(() => connectorTest(sel)))
  const libs = await libraryCollections()
  if (Array.isArray(libs)) parts.push('Library variable collections available to this file:\n' + libs.map((l) => `  "${l.name}" from "${l.libraryName}" key=${l.key}`).join('\n'))
  else parts.push('Library collections: ' + libs)
  figma.ui.postMessage(parts.join('\n\n'))
}
