// Every panel action against awkward selections, malformed messages and corrupt stored values.
const { makeWorld, button, report, summary, scene, names, health } = require('./lib')
const ACTIONS = [
  ['overlay'], ['overlay'], ['size', { value: 'android' }], ['size', { value: 'ios' }], ['size', { value: '' }],
  ['mark', { value: 'yes', component: false }], ['mark', { value: 'no', component: false }], ['mark', { value: '', component: false }],
  ['mark', { value: 'yes', component: true }], ['mark', { value: 'no', component: true }], ['mark', { value: '', component: true }],
  ['apply'], ['apply'], ['remove'], ['remove'], ['selected'], ['selection'],
]
async function fresh(o) { const W = makeWorld(o); const S = scene(W); const A = W.addPlugin('A'); await A.send('init'); return { W, S, A } }

;(async () => {
  // 1. Every action with nothing selected, targets off and on
  {
    const { W, S, A } = await fresh()
    const log = []
    for (const [t, x] of ACTIONS) { await A.send(t, x); log.push(`${t}${x ? JSON.stringify(x) : ''} => ${JSON.stringify(A.message())}`) }
    report('nothing selected: no errors, no overlay, design untouched', health(W, A, 'nothing selected') && W.overlays().length === 0 && !A.state().overlayOn)
    report('nothing selected: every action explains itself', log.every((l) => /Select a (frame|layer) first/.test(l) || /selected|selection/.test(l)), log.filter((l) => !/Select a (frame|layer) first/.test(l)))
  }
  // 2. Awkward selections, each through every action (targets shown on the screen first, and not)
  const kinds = {
    'multi (3 buttons)': (W, S) => [S.edit, S.del, S.send],
    'frame and a layer inside it': (W, S) => [S.screen, S.edit],
    'locked layer': (W, S) => { W.user(() => { S.edit.locked = true }); return [S.edit] },
    'hidden layer': (W, S) => { W.user(() => { S.edit.visible = false }); return [S.edit] },
    'hidden screen': (W, S) => { W.user(() => { S.screen.visible = false }); return [S.screen] },
    'rotated layer': (W, S) => { W.user(() => { S.edit.rotation = 30 }); return [S.edit] },
    'rotated screen': (W, S) => { W.user(() => { S.screen.rotation = 90 }); return [S.screen] },
    'zero-height line with a tap': (W, S) => { const l = new W.N('LINE', 'Divider', { w: 100, h: 0, x: 20, y: 400, reactions: [{ trigger: { type: 'ON_CLICK' } }] }); W.user(() => S.screen.appendChild(l)); return [l] },
    'text with a tap': (W, S) => { const l = new W.N('TEXT', 'Link', { w: 40, h: 12, x: 20, y: 420, reactions: [{ trigger: { type: 'ON_CLICK' } }] }); W.user(() => S.screen.appendChild(l)); return [l] },
    'layer inside an instance (state layer)': (W, S) => [S.edit.children[0]],
    'layer inside an instance (label)': (W, S) => [S.edit.children[1]],
    'section holding the screen': (W, S) => { const sec = new W.N('SECTION', 'Section', { w: 3000, h: 2000, x: 0, y: 0 }); W.user(() => { W.page.appendChild(sec); sec.appendChild(S.screen) }); return [sec] },
    'component set': (W, S) => {
      const set = new W.N('COMPONENT_SET', 'Button', { w: 200, h: 80, x: 0, y: 3000 })
      for (let i = 0; i < 3; i++) { const v = new W.N('COMPONENT', 'State=' + i, { w: 30, h: 30, x: 10 + i * 34, y: 10 }); v.appendChild(new W.N('RECTANGLE', 'State layer', { w: 30, h: 30 })); set.appendChild(v) }
      W.user(() => W.page.appendChild(set)); return [set]
    },
    'one variant': (W, S) => {
      const set = new W.N('COMPONENT_SET', 'Button', { w: 200, h: 80, x: 0, y: 3000 })
      const vs = []
      for (let i = 0; i < 3; i++) { const v = new W.N('COMPONENT', 'State=' + i, { w: 30, h: 30, x: 10 + i * 34, y: 10 }); v.appendChild(new W.N('RECTANGLE', 'State layer', { w: 30, h: 30 })); set.appendChild(v); vs.push(v) }
      W.user(() => W.page.appendChild(set)); return [vs[1]]
    },
    'group of buttons': (W, S) => { const g = new W.N('GROUP', 'Group', {}); W.user(() => { S.toolbar.appendChild(g); g.appendChild(S.edit); g.appendChild(S.del) }); return [g] },
    'the page-level loose button': (W, S) => { const b = button(W, 'Loose', { w: 20, h: 20, x: 0, y: 5000 }); W.user(() => W.page.appendChild(b)); return [b] },
    'huge coordinates': (W, S) => { W.user(() => { S.screen.x = 9.9e8; S.screen.y = -9.9e8 }); return [S.screen] },
    'tiny layer 0.01': (W, S) => { W.user(() => { S.edit.resize(0.01, 0.01) }); return [S.edit] },
  }
  for (const [kind, make] of Object.entries(kinds)) {
    for (const shownFirst of [false, true]) {
      const { W, S, A } = await fresh()
      const label = `${kind}${shownFirst ? ' (targets shown on the screen)' : ''}`
      try {
        if (shownFirst) { await A.select([S.screen]); await A.send('overlay') }
        const sel = make(W, S)
        await W.run(200)
        await A.select(sel)
        const log = []
        for (const [t, x] of ACTIONS) {
          await A.send(t, x)
          log.push(`${t}${x ? JSON.stringify(x) : ''} => on=${A.state().overlayOn} targets=${W.rectsOf().length} ${JSON.stringify(A.message())}`)
          // panel and canvas must agree about whether targets are on
          if (!A.state().overlayOn && W.overlays().length) report(`${label}: ${t} leaves an overlay while the panel says Show`, false)
        }
        await W.run(6000)
        const okay = health(W, A, label) && W.timers() === 0
        report(`${label}: all actions without errors, and it comes to rest`, okay, { timers: W.timers() })
        if (process.argv.includes('-v')) console.log('   ' + log.join('\n   '))
        // leave nothing behind: with nothing selected, Hide hides every shown frame
        if (A.state().overlayOn) { await A.select([]); await A.send('overlay') }
        if (W.overlays().length) report(`${label}: Hide leaves an overlay behind`, false, W.overlays().length)
      } catch (e) { report(`${label}: scenario crashed`, false, e.message) }
    }
  }

  // 3. Malformed messages
  {
    const { W, S, A } = await fresh()
    await A.select([S.screen]); await A.send('overlay')
    const junk = [null, undefined, 42, 'tt:overlay', [], {}, { type: 5 }, { type: null }, { type: 'tt:nope' }, { type: 'tt:mark' }, { type: 'tt:mark', value: 7, component: 'yes' },
      { type: 'tt:mark', value: 'maybe' }, { type: 'tt:mark', value: 'maybe', component: true }, { type: 'tt:size' }, { type: 'tt:size', value: {} }, { type: 'tt:size', value: 'IOS' },
      { type: 'tt:resize' }, { type: 'tt:resize', height: 'abc' }, { type: 'tt:resize', height: -5 }, { type: 'tt:resize', height: Infinity }, { type: 'tt:resize', height: 1e9 },
      { type: 'tt:drag' }, { type: 'tt:drag', width: NaN, height: NaN, done: true }, { type: 'tt:drag', width: Infinity, height: Infinity, done: true }, { type: 'tt:drag', width: '300', height: '400', done: 1 },
      { type: 'tt:live' }, { type: 'tt:live', mode: 'fast', careful: 'x', settle: 1 }, { type: 'tt:live', mode: 'bogus' }, { type: 'tt:selected', extra: { deep: [1, 2] } }, { type: 'tt:init' }, { type: 'tt:init' }]
    const bad = []
    for (const m of junk) {
      const before = W.uncaught.length, eb = A.errors().length
      A.raw(m); await W.run(150)
      if (W.uncaught.length > before) bad.push(`${JSON.stringify(m)} -> uncaught ${W.uncaught[W.uncaught.length - 1].message}`)
      if (A.errors().length > eb) bad.push(`${JSON.stringify(m)} -> tt:error ${A.errors().slice(-1)[0]}`)
    }
    await W.run(6000)
    report('malformed messages: none throws or shows an error', bad.length === 0, bad)
    report('malformed messages: window size stays sane', A.uiSize && A.resizeCalls.every(([w, h]) => w >= 240 && w <= 640 && h >= 120 && h <= 900), A.resizeCalls.slice(-6))
    report('malformed messages: stored window size stays sane', (() => { const v = A.storage['touch-target-window-v2']; return !v || (Number.isFinite(v.w) && Number.isFinite(v.h)) })(), A.storage['touch-target-window-v2'])
    report('malformed messages: targets still on and working afterwards', A.state().overlayOn && W.rectsOf().length === 6 && W.timers() === 0, [A.state().overlayOn, W.rectsOf().length, W.timers()])
    await A.select([S.send])
    await A.send('mark', { value: 'maybe' })
    report('mark with an unknown value: panel picker has a matching option', ['', 'yes', 'no'].includes(A.state().selected.mark), `mark stored as ${JSON.stringify(A.state().selected.mark)}; message ${JSON.stringify(A.message())}`)
    await A.send('mark', { value: '' })
  }

  // 4. Corrupt stored values
  const stores = [
    ['sessions is a string', { 'touch-target-sessions-v1': 'oops' }],
    ['sessions is an object', { 'touch-target-sessions-v1': { length: 3 } }],
    ['sessions holds junk', { 'touch-target-sessions-v1': [1, null, {}, ['x'], '', 'old'] }],
    ['sessions is huge', { 'touch-target-sessions-v1': Array.from({ length: 50000 }, (_, i) => 's' + i) }],
    ['window is null', { 'touch-target-window-v2': null }],
    ['window is a string', { 'touch-target-window-v2': 'wide' }],
    ['window has strings', { 'touch-target-window-v2': { w: '400', h: '50' } }],
    ['window has NaN / negative', { 'touch-target-window-v2': { w: NaN, h: -1 } }],
    ['window has Infinity', { 'touch-target-window-v2': { w: Infinity, h: Infinity } }],
    ['window has fractions', { 'touch-target-window-v2': { w: 333.3333, h: 10.5 } }],
  ]
  for (const [label, storage] of stores) {
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A', { storage })
    await A.send('init'); await A.send('resize', { height: 270 })
    await A.select([S.screen]); await A.send('overlay')
    const sizeOk = A.resizeCalls.every(([w, h]) => Number.isInteger(w) && Number.isInteger(h) && w >= 240 && w <= 640 && h >= 120 && h <= 900)
    report(`corrupt storage (${label}): starts, shows targets, sane window`, health(W, A, label) && A.state().overlayOn && W.rectsOf().length === 6 && sizeOk, { size: A.resizeCalls, on: A.state().overlayOn })
    // The list of earlier runs is no longer kept (older targets layers are converted, whoever drew them): whatever
    // an older version left there is simply not read.
    report(`corrupt storage (${label}): an old session list is not read or rewritten`, JSON.stringify(A.storage['touch-target-sessions-v1']) === JSON.stringify(storage['touch-target-sessions-v1']), A.storage['touch-target-sessions-v1'])
  }
  {
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A', { storageThrows: true })
    await A.send('init'); await A.select([S.screen]); await A.send('overlay')
    A.raw({ type: 'tt:drag', width: 300, height: 400, done: true }); await W.run(100)
    report('storage unavailable: plugin still works', health(W, A, 'storage throws') && A.state() && A.state().overlayOn && W.rectsOf().length === 6)
  }
  {
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A', { getNodeHangs: true })
    await A.send('init'); await A.select([S.screen]); await A.send('overlay', undefined, 5000)
    const stuckAt = A.posted.length
    await A.send('overlay', undefined, 5000); await A.send('apply', undefined, 5000); await A.select([S.edit], 5000)
    report('a Figma call that never answers: panel keeps responding (no queue stall)', A.posted.length > stuckAt, `no message reached the panel after Show; every later press is queued behind it for ever`)
  }
  // The file-wide component choices live on the document, where a host plugin with the same id or an old version can write them.
  for (const rawValue of ['null', '[1,2]', '{bad json', '"text"', '5', 'true', '{"k-Send":"maybe"}', '{"k-Send":null}', '{"__proto__":"yes","constructor":"no"}', '{"k-Send":"no","k-Icon":"yes"}']) {
    const W = makeWorld(); const S = scene(W)
    W.root.setSharedPluginData('touchtargets', 'components', rawValue)
    const A = W.addPlugin('A')
    await A.send('init'); await A.select([S.screen]); await A.send('overlay')
    await A.select([S.send]); await A.send('mark', { value: 'no', component: true }); await A.send('mark', { value: '', component: true })
    await A.select([S.icon]); await A.send('mark', { value: 'yes', component: true })
    const shown = names(W)
    await A.send('mark', { value: '', component: true })
    await A.select([]); await A.send('overlay'); await A.select([S.screen]); await A.send('overlay')
    report(`component choices stored as ${rawValue}: no errors and still usable`, health(W, A, rawValue) && A.state().overlayOn && shown.includes('Icon') && W.rectsOf().length >= 5, { on: A.state() && A.state().overlayOn, shown, now: names(W), stored: W.root.tt('components') })
  }
  summary()
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(2) })
