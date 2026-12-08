# TouchTargetOneUI

A Figma plugin proof of concept: touch targets as a toggle, instead of padding baked into components.

- **Show targets** draws each tappable layer's hit area over the selected screen. Nothing in the design moves.
- **Add containers** wraps each small tappable layer in a transparent container whose minimum size is bound to a Figma variable, so the layout reflows.
- **Remove containers** puts everything back.

The minimum size is read from a number variable (default name `touchTarget/min`), resolved per layer so variable modes apply.

## Status

Type-checks against Figma's plugin typings and passes unit tests on the geometry and name matching. Not yet run inside Figma.

## Try it

1. In Figma desktop: Plugins → Development → Import plugin from manifest.
2. Choose `manifest.json` in this folder.
3. Run it, open Settings, press "Insert a demo screen", then try the three buttons.

## Develop

```bash
npm install
npm run typecheck
npm run test
npm run build
```

`src/core.ts` holds the pure logic, `src/code.ts` the Figma side, `ui.html` the panel. `code.js` is the built file Figma loads.
