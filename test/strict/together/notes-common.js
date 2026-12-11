const REPO = require('path').join(__dirname, '..', '..', '..')
const lib = require(REPO + '/test/strict/lib.js')
const ONEUI = {
  variables: {
    '093ec62b042dd50ce6f58d33b90ee5a2f629e632': { name: 'colour/surface/surface', collection: 'k-brand' },
    '40daa2243173c0b739b64bbd2657b891d7932103': { name: 'colour/content/medium', collection: 'k-brand' },
    '6e80f29db4b01368e0b4c490b5d15e8199f83c11': { name: 'dimensions/spacings/3', collection: 'k-brand' },
    '5e62011e1d1ee0e658b652004222f3ef68c4ec59': { name: 'dimensions/spacings/2-5', collection: 'k-brand' },
    'k-app-var': { name: 'Appearance/any', collection: '78bba76028eed9d021e6fba2844aac06108aae9b' },
    'k-surf-var': { name: 'Surface/any', collection: '367c97792c88ab4f266c9e8ee5d0dfc7bc5b1ba0' },
    'k-range-var': { name: 'Range/any', collection: 'bf11f46cc58cb243339e1bd1df4e8cad3fbfc0c8' },
    'k-1200-var': { name: 'Parent/any', collection: '25e11885c839544ec877592b3466f3a3baf67e7c' },
  },
  collections: {
    'k-brand': { name: '15 Brand', modes: ['Jio'] },
    '78bba76028eed9d021e6fba2844aac06108aae9b': { name: '01 Appearance', modes: ['neutral', 'primary', 'warning', 'negative'] },
    '367c97792c88ab4f266c9e8ee5d0dfc7bc5b1ba0': { name: '03 Surface', modes: ['default', 'ghost', 'subtle', 'bold'] },
    'bf11f46cc58cb243339e1bd1df4e8cad3fbfc0c8': { name: '16 Parent range', modes: ['2500-1300', '1200-100'] },
    '25e11885c839544ec877592b3466f3a3baf67e7c': { name: '18 Parent >1200', modes: ['2500', '2400'] },
  },
  styles: { 'a01bfce431c435be9513b6dc40a3143c281a5234': { name: 'body/XS/low', fontName: { family: 'Inter', style: 'Regular' } } },
}
function world(W) {
  const nav = new W.N('COMPONENT', 'PrimaryNav', { w: 390, h: 56, x: 0, y: 0 }); W.attach(W.page2, nav)
  const screen = new W.N('FRAME', 'Home', { w: 390, h: 844, x: 1000, y: 0 }); W.page.appendChild(screen)
  const header = new W.N('INSTANCE', 'PrimaryNav', { w: 390, h: 56, x: 0, y: 44, main: nav })
  const row = new W.N('FRAME', 'Row 1', { w: 120, h: 40, x: 260, y: 8 }); W.attach(header, row)
  for (let i = 0; i < 3; i++) W.attach(row, lib.button(W, 'Icon ' + i, { w: 24, h: 24, x: i * 40, y: 8 }))
  screen.appendChild(header)
  return { nav, screen, header, row }
}
const notesOf = (W, pg) => { const o = W.overlays(pg)[0]; return o ? o.children.filter((n) => n.type === 'FRAME' && n.name.indexOf('Touch target note') === 0) : [] }
module.exports = { REPO, lib, ONEUI, world, notesOf }
