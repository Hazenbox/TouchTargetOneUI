// State ids that resolve to something unexpected.
const L = '../lib'
const { makeWorld, button, scene, report, summary, health } = require(L)
const NS = 'touchtargets'
async function shownThenClosed() {
  const W = makeWorld(); const S = scene(W)
  const A = W.addPlugin('A'); await A.send('init', undefined, 1000)
  await A.select([S.screen]); await A.send('overlay', undefined, 4000); A.close()
  return { W, S }
}
;(async () => {
  for (const what of ['overlay itself', 'a target rect in it', 'a note-less text inside screen', 'the page']) {
    const { W, S } = await shownThenClosed()
    const o = W.overlays()[0]
    const st = JSON.parse(o.getSharedPluginData(NS, 'overlay'))
    const id = what === 'overlay itself' ? o.id : what === 'a target rect in it' ? o.children[0].id : what === 'the page' ? W.page.id : S.edit.children[1].id
    st.pinned.push(id); o.setSharedPluginData(NS, 'overlay', JSON.stringify(st))
    const B = W.addPlugin('B'); await B.send('init', undefined, 5000)
    const after = JSON.parse(W.overlays()[0] ? W.overlays()[0].getSharedPluginData(NS, 'overlay') : '{"pinned":[]}')
    const self = W.overlays()[0] ? W.overlays()[0].children.filter((r) => /overlay|Touch target/.test(r.name)).length : 0
    report(`pinned id = ${what}: reopening stays sane (overlays=${W.overlays().length}, rects=${W.rectsOf().length}, pinned=${JSON.stringify(after.pinned.length)}, msg="${B.message()}")`, health(W, B, what) && W.overlays().length === 1 && W.rectsOf().length === 6 && after.pinned.indexOf(id) < 0)
  }
  {
    // A shown screen moved to another page while closed, and the copy-pasted back (new id)
    const { W, S } = await shownThenClosed()
    W.user(() => { W.page2.appendChild(S.screen) }); await W.run(500)
    const B = W.addPlugin('B'); await B.send('init', undefined, 4000)
    report(`shown screen moved to another page while closed: page cleaned (overlays=${W.overlays().length}, page2 overlays=${W.overlays(W.page2).length})`, W.overlays().length === 0 && !B.state().overlayOn)
  }
  summary()
})()
