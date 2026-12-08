# TouchTargetOneUI

A Figma plugin proof of concept: touch targets as a toggle, instead of padding baked into components.

## What it does

- **Show targets** draws each tappable layer's hit area over the selected screen. Nothing in the design moves. Where two targets would collide, each one shifts away from its neighbour and still contains its own layer, so two small icons side by side can both get a full target. While targets are shown they follow the design: swap, move or resize a layer and they redraw.
- **Details** lists every tappable layer with its visible size, its target size and how far the target extends on each side (the numbers a developer needs).
- **Adjust the selected layer** marks a layer (or every copy of its component) as tappable or not, and sets a target size for one layer only.
- **Make room in the layout** wraps each small tappable layer in a container of the target size, so neighbours are pushed apart. Remove puts everything back. This is the only part that changes the design.

The minimum size is read from a number variable (default name `touchTarget/min`), resolved per layer so variable modes such as iOS and Android apply.

Layers are recognised by the library component they come from, not by their layer name: a Button instance renamed to "ABCD" is still a Button.

## Status

Type-checks against Figma's plugin typings and passes unit tests on the geometry (including 400 random layouts) and name matching. The panel has been checked in a browser. Not yet run inside Figma.

## Try it

1. In Figma desktop: Plugins → Development → Import plugin from manifest.
2. Choose `manifest.json` in this folder.
3. Run it, open Settings, press "Insert a demo screen", then press "Show targets".

## Develop

```bash
npm install
npm run typecheck
npm run test
npm run build
```

`src/core.ts` holds the pure logic, `src/code.ts` the Figma side, `ui.html` the panel. `code.js` is the built file Figma loads.
