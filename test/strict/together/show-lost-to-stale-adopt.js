// Two people on one page, A and B both have the plugin open. A shows a second screen; B starts reading the overlay
// again (tt:adopt). While B's adoptFromPage / refresh awaits Figma, A shows a third screen. B finishes with the
// state it read before, and its syncOverlay -> saveState() writes that older state over A's. A then reloads it:
// A's third Show is lost for everyone.
const L = '../lib'
const { makeWorld, button, scene, report, summary } = require(L)
;(async () => {
  for (let k = 0; k <= 40; k += 2) {
    const W = makeWorld({ asyncDelay: 20 })
    const S = scene(W)
    const mk = (name, x) => { const f = new W.N('FRAME', name, { w: 390, h: 844, x, y: 0 }); W.page.appendChild(f); W.attach(f, button(W, name + 'Btn', { w: 30, h: 30, x: 10, y: 10 })); return f }
    const s2 = mk('Second', 3000), s3 = mk('Third', 5000)
    const A = W.addPlugin('A'); await A.send('init', undefined, 1000)
    const B = W.addPlugin('B'); await B.send('init', undefined, 1000)
    await A.select([S.screen]); await A.send('overlay', undefined, 4000)
    W.user(() => { W.page.selection = [s2] }, 'A'); A.raw({ type: 'tt:overlay', expect: 'show' })
    await W.step(k)
    W.user(() => { W.page.selection = [s3] }, 'A'); A.raw({ type: 'tt:overlay', expect: 'show' })
    await W.run(15000)
    const st = W.overlays()[0] ? JSON.parse(W.overlays()[0].getSharedPluginData('touchtargets', 'overlay')) : null
    const third = W.rectsOf().some((r) => r.name.indexOf('ThirdBtn ·') === 0)
    report(`k=${k}: A's second Show (Third) survives B re-reading the overlay (pinned=${st && st.pinned.length}, Third drawn=${third})`, !!st && st.pinned.indexOf(s3.id) >= 0 && third)
  }
  summary()
})()
