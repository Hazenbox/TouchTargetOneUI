// Big frames: 30,000 layers; 2,000 tappable layers. Wall-clock is Node/V8 on this Mac; Figma's sandbox is slower.
const { makeWorld, button, report, summary, names, snapshot, health } = require('./lib')
function build(W, layers, tappables, perGroup) {
  const screen = new W.N('FRAME', 'Big', { w: 390, h: 844 }); W.page.appendChild(screen)
  const btns = []
  const cols = 8
  let group = screen
  for (let i = 0; i < tappables; i++) {
    const b = button(W, 'B' + i, { w: 24, h: 24, x: 4 + (i % cols) * 48, y: 4 + Math.floor(i / cols) * 48 }); W.attach(screen, b); btns.push(b)
  }
  let holder = null
  const made = tappables * 3
  for (let i = made; i < layers; i++) {
    if (!holder || holder.children.length >= 40) { holder = new W.N('FRAME', 'Filler', { w: 300, h: 10 }); W.attach(screen, holder) }
    W.attach(holder, new W.N('RECTANGLE', 'r' + i, { w: 4, h: 4 }))
  }
  return { screen, btns }
}
const time = async (f) => { const t = process.hrtime.bigint(); await f(); return Number(process.hrtime.bigint() - t) / 1e6 }
/** Longest stretch the plugin holds the thread without yielding (a frozen canvas in Figma). */
function longestBlock(W) {
  let worst = 0
  const realRun = W.step
  return { worst: () => worst, async drive(maxSteps) { for (let i = 0; i < maxSteps && W.timers(); i++) { const t = process.hrtime.bigint(); await realRun(1); worst = Math.max(worst, Number(process.hrtime.bigint() - t) / 1e6) } } }
}
;(async () => {
  for (const [layers, taps] of [[30000, 60], [30000, 2000], [8000, 2000]]) {
    const W = makeWorld(); const { screen, btns } = build(W, layers, taps)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen])
    const lb = longestBlock(W)
    A.raw({ type: 'tt:overlay' })
    const tShow = await time(() => lb.drive(100000))
    await W.run(3000)
    const okShow = A.state().overlayOn && W.rectsOf().length === taps && health(W, A, 'big show')
    report(`${layers} layers / ${taps} tappable: Show works (${Math.round(tShow)} ms in V8, longest uninterrupted stretch ${Math.round(lb.worst())} ms)`, okShow, { on: A.state().overlayOn, targets: W.rectsOf().length })
    const full = W.rectsOf().filter((r) => /full$/.test(r.name)).length
    // one light pass (a move)
    W.user(() => { btns[0].x = btns[0].x + 1 })
    const lb2 = longestBlock(W)
    const tMove = await time(() => lb2.drive(8))
    report(`  a single move: light pass holds the thread for ${Math.round(lb2.worst())} ms in V8`, true)
    await W.run(6000)
    // 50 moves in a row, as in a drag
    const scansBefore = W.ranTimers()
    const t0 = Date.now()
    for (let i = 0; i < 50; i++) { W.user(() => { btns[1].x = btns[1].x + 1 }); await W.run(30) }
    await W.run(8000)
    report(`  50 moves in 1.5 s: handled in ${Date.now() - t0} ms of real time, at rest afterwards, no errors`, W.timers() === 0 && health(W, A, 'drag'), W.timers())
    // structural change -> full look
    W.user(() => { btns[2].visible = false })
    const lb3 = longestBlock(W)
    const tFull = await time(() => lb3.drive(100000))
    await W.run(5000)
    report(`  hide one layer: full look ${Math.round(tFull)} ms in V8, longest stretch ${Math.round(lb3.worst())} ms; target gone`, W.rectsOf().length === taps - 1 && health(W, A, 'full'), W.rectsOf().length)
    // Add / Remove on everything
    const tAdd = await time(() => A.send('apply', undefined, 8000))
    const added = A.message()
    const tRem = await time(() => A.send('remove', undefined, 8000))
    report(`  Add then Remove on all of it: ${Math.round(tAdd)} / ${Math.round(tRem)} ms in V8, no errors`, health(W, A, 'big add') && new RegExp(`^${taps - 1} containers added`).test(added) && new RegExp(`^${taps - 1} containers cleared`).test(A.message()), [added, A.message()])
    await A.send('overlay', undefined, 3000)
    report('  Hide: clean, at rest', W.overlays().length === 0 && W.timers() === 0)
    const mem = process.memoryUsage().heapUsed / 1e6
    if (mem > 1500) report('  memory', false, mem)
  }
  summary()
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(2) })
