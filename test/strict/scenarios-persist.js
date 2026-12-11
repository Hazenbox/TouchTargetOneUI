// Targets and notes stay in the file when the plugin closes, and are picked up again when it opens:
// one shared set per page, until someone presses Hide.
const { makeWorld, button, scene, report, summary, names, snapshot, sameDrawing, health } = require('./lib')

const NS = 'touchtargets'
const rect = (W, name) => W.rectsOf().find((r) => r.name.indexOf(name + ' ·') === 0)
const notesOf = (W) => (W.overlays()[0] ? W.overlays()[0].children.filter((n) => n.type === 'FRAME' && n.name.indexOf('Touch target note') === 0) : [])
const centreX = (n) => { const b = n.absoluteBoundingBox; return b.x + b.width / 2 }

/** A fresh Show of the same frames, drawn by a separate session, for comparison. */
async function freshOf(W, frames) {
  const F = W.addPlugin('F' + Math.random().toString(36).slice(2, 6)); await F.send('init'); await W.run(2000)
  // F has picked up the shared overlay; Hide it, then Show the frames again from scratch.
  await F.select([]); if (F.state().overlayOn) await F.send('overlay')
  await F.select(frames); await F.send('overlay'); await W.run(3000)
  const snap = snapshot(W)
  F.close()
  return snap
}

;(async () => {
  {
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A'); await A.send('init')
    await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    const before = snapshot(W)
    A.close(); await W.run(5000)
    report('closing the plugin: the targets stay, exactly as they were', W.overlays().length === 1 && sameDrawing(snapshot(W), before) && before.length === 6, { overlays: W.overlays().length, rects: W.rectsOf().length })
    report('...the layer says it is updated while the plugin is open', W.overlays()[0].name === 'Touch targets (overlay, updated while the plugin is open)', W.overlays()[0].name)
    const state = JSON.parse(W.overlays()[0].getSharedPluginData(NS, 'overlay'))
    report('...and it carries what is shown (the screen), as shared data', Array.isArray(state.pinned) && state.pinned.length === 1 && state.pinned[0] === S.screen.id, state)
    // edits while the plugin is closed: nothing follows (Figma tells closed plugins nothing)
    W.user(() => { S.edit.x = 40; S.send.remove() }); await W.run(5000)
    const stale = rect(W, 'Edit')
    report('edits while closed: the targets are not updated (no plugin running)', Math.abs(centreX(stale) - (S.edit.absoluteBoundingBox.x + 10)) > 1 && !!rect(W, 'Send'))
    // reopen: everything is picked up and brought up to date
    const B = W.addPlugin('B'); await B.send('init'); await W.run(4000)
    report('reopening: the plugin picks the targets up (panel on), still one overlay', B.state().overlayOn && W.overlays().length === 1 && health(W, B, 'reopen'), { on: B.state().overlayOn, overlays: W.overlays().length })
    report('...and brings them up to date with the edits made while it was closed', Math.abs(centreX(rect(W, 'Edit')) - (S.edit.absoluteBoundingBox.x + 10)) < 0.01 && !rect(W, 'Send'), names(W))
    const live = snapshot(W)
    await B.select([S.screen])
    report('...the button on that screen says Hide', B.selected().targets === 'hide', B.selected().targets)
    report('...the targets are the same as a fresh Show', sameDrawing(live, await freshOf(W, [S.screen])))
    // after the comparison (which hid and showed again), B is still in step
    await W.run(3000)
    await B.select([]); await B.send('overlay'); await W.run(2000)
    report('Hide (nothing selected) after reopening: the page is clean, and stays clean', W.overlays().length === 0 && !B.state().overlayOn && health(W, B, 'hide after reopen'))
    B.close(); const C = W.addPlugin('C'); await C.send('init'); await W.run(2000)
    report('...opening again after Hide: nothing is shown', W.overlays().length === 0 && !C.state().overlayOn)
  }
  {
    // Notes survive too
    const W = makeWorld()
    const comp = new W.N('COMPONENT', 'Header', { w: 390, h: 56 }); W.attach(W.page2, comp)
    const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
    const header = new W.N('INSTANCE', 'Header', { w: 390, h: 56, x: 0, y: 44, main: comp })
    W.attach(header, button(W, 'Back', { w: 24, h: 24, x: 8, y: 16 })); screen.appendChild(header)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([screen]); await A.send('apply'); await W.run(3000)
    const noteText = notesOf(W)[0] && notesOf(W)[0].children[0].characters
    A.close(); await W.run(2000)
    report('closing: the note stays', notesOf(W).length === 1, notesOf(W).length)
    W.user(() => { header.y = 300 }); await W.run(2000)
    const B = W.addPlugin('B'); await B.send('init'); await W.run(4000)
    const n = notesOf(W)
    report('reopening: still one note, same words, and it follows the header moved meanwhile', n.length === 1 && n[0].children[0].characters === noteText && Math.abs((n[0].absoluteBoundingBox.y + n[0].absoluteBoundingBox.height / 2) - (header.absoluteBoundingBox.y + 28)) < 0.01 && health(W, B, 'note reopen'), { notes: n.length, text: n[0] && n[0].children[0].characters })
    report('...with one connector and one arrow, not two of each', W.overlays()[0].children.filter((x) => x.type === 'VECTOR').length === 2, W.overlays()[0].children.map((x) => x.type))
  }
  {
    // A teammate opens the plugin on a page where someone else showed targets
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    A.close()
    const T = W.addPlugin('Teammate'); await T.send('init'); await W.run(3000)
    report('a teammate opens the plugin: they see the shared targets as shown, and can Hide them', T.state().overlayOn && W.overlays().length === 1 && W.rectsOf().length === 6, { on: T.state().overlayOn })
    await T.select([]); await T.send('overlay'); await W.run(1000)
    report('...their Hide clears them for everyone', W.overlays().length === 0 && health(W, T, 'teammate'))
  }
  {
    // The shown frame deleted while the plugin was closed; the overlay deleted or moved by hand
    const W = makeWorld(); const S = scene(W)
    const A = W.addPlugin('A'); await A.send('init'); await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    A.close()
    W.user(() => S.screen.remove()); await W.run(1000)
    const B = W.addPlugin('B'); await B.send('init'); await W.run(3000)
    report('the shown screen was deleted while closed: on opening, the leftover targets are cleared and nothing is shown', W.overlays().length === 0 && !B.state().overlayOn && health(W, B, 'frame gone'))

    const W2 = makeWorld(); const S2 = scene(W2)
    const A2 = W2.addPlugin('A'); await A2.send('init'); await A2.select([S2.screen]); await A2.send('overlay'); await W2.run(3000)
    A2.close()
    W2.user(() => { const o = W2.overlays()[0]; o.locked = false; o.x = o.x + 300; o.y = o.y - 120 }); await W2.run(1000)
    const B2 = W2.addPlugin('B'); await B2.send('init'); await W2.run(3000)
    const live2 = snapshot(W2)
    report('the overlay was dragged away by hand while closed: on opening, the targets line up with their layers again (same as a fresh Show)', W2.overlays().length === 1 && health(W2, B2, 'moved') && sameDrawing(live2, await freshOf(W2, [S2.screen])), live2)

    const W3 = makeWorld(); const S3 = scene(W3)
    const A3 = W3.addPlugin('A'); await A3.send('init'); await A3.select([S3.screen]); await A3.send('overlay'); await W3.run(3000)
    A3.close()
    W3.user(() => { const o = W3.overlays()[0]; o.locked = false; o.remove() }); await W3.run(1000)
    const B3 = W3.addPlugin('B'); await B3.send('init'); await W3.run(3000)
    report('the overlay was deleted by hand while closed: on opening, nothing is shown (deleting it is a Hide)', W3.overlays().length === 0 && !B3.state().overlayOn && health(W3, B3, 'deleted by hand'))
  }
  {
    // Two copies of the overlay (two people pressed Show at the same moment, then closed): merged into one
    const W = makeWorld(); const S = scene(W)
    const other = new W.N('FRAME', 'Other', { w: 390, h: 844, x: 3000, y: 0 }); W.page.appendChild(other); other.appendChild(button(W, 'Far', { w: 24, h: 24, x: 10, y: 10 }))
    const A = W.addPlugin('A'); await A.send('init'); await A.select([S.screen]); await A.send('overlay'); await W.run(3000)
    A.close()
    const copy = W.clone(W.overlays()[0]); W.user(() => W.page.appendChild(copy))
    copy.setSharedPluginData(NS, 'overlay', JSON.stringify({ v: 1, pinned: [other.id], notes: [] }))
    await W.run(1000)
    const B = W.addPlugin('B'); await B.send('init'); await W.run(4000)
    report('two copies of the overlay: on opening, one remains, showing both screens', W.overlays().length === 1 && !!rect(W, 'Far') && !!rect(W, 'Edit') && W.rectsOf().length === 7 && health(W, B, 'merge'), { overlays: W.overlays().length, rects: W.rectsOf().length })
  }
  {
    // An overlay left by an older version of the plugin (tagged with that run's session) is still cleared away
    const W = makeWorld(); const S = scene(W)
    const old = new W.N('FRAME', 'Touch targets (overlay, removed when the plugin closes)', { w: 10, h: 10, data: { 'tt-overlay': 'sabcdefgh1' } }); W.page.appendChild(old)
    const A = W.addPlugin('A', { storage: { 'touch-target-sessions-v1': ['sabcdefgh1'] } }); await A.send('init'); await W.run(1000)
    report('an older version\'s leftover overlay from this computer is cleared on opening, as before', old.removed && !A.state().overlayOn && health(W, A, 'legacy'))
  }
  summary()
})().catch((e) => { console.log('ISSUE scenario file crashed -> ' + (e && e.stack || e)); summary() })
