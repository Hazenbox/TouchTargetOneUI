# TouchTargetOneUI

A Figma plugin that shows and checks touch targets, built as one accordion section ("Touch targets") in the style of the Jio OneUI plugin so it can be added there below Switchables.

## What it does

- **Targets: Show / Hide.** Draws each tappable layer's hit area over the selected frame: green is full size, amber is reduced, red is too small. Nothing in the design moves. The targets stay on that frame until you press Hide, and follow the design as you edit: moving or resizing a layer moves its target a moment later.
- **Size.** Pick `iOS – 44` or `Android – 48` on a frame. These are the platforms' own minimums: Apple's guidelines ask for a 44 × 44 pt hit region, and Material Design and Google's Android accessibility guidance ask for 48 × 48 dp. Every layer inside it follows and shows `auto (iOS)` or `auto (Android)`. A nested frame can pick its own. With nothing picked anywhere, iOS is used.
- **This layer / This component.** Turn a touch target on or off for one layer, or for every copy of a component in the file. Use it when the plugin gets a layer wrong.
- **Containers: Add / Remove.** Add wraps small tappable layers in a frame of the target size, so the layout shifts. Remove undoes it.

The window can be resized by dragging its bottom-right corner.

## How it keeps up with the design

Figma runs plugins on its main thread and has no overlay for them, so the plugin keeps its work per change small:

- It remembers which layers are tappable. A move only re-reads their positions.
- Targets are moved in place. Only new ones are created.
- Figma reports the plugin's own drawing back to it; those reports are ignored.
- Adding, deleting, renaming, hiding or re-parenting a layer triggers a full look, and one more runs shortly after you pause.

Targets follow just after a change, not during a drag: Figma tells a plugin about a change only once it has happened.

## How it finds tappable layers

A component is tappable when it has its own layer called "State layer" (any spelling). Layers inside nested components and slots are checked on their own, so a card is not tappable just because it holds a button. A plain frame with a state layer directly inside it (a detached button) and any layer with a prototype tap also count. A screen-sized layer is treated as a screen, not a control. Your own choice in "This layer" or "This component" always wins.

Where two targets in the same frame would collide, each one shifts away from its neighbour and still contains its own layer, so two small icons side by side can both get a full target.

## Status

The plugin runs in Figma. Checks outside Figma:

- `npm run typecheck`: against Figma's official plugin typings.
- `npm run test`: unit tests for the geometry (including 2,000 random layouts), state-layer detection and platform inheritance.
- `npm run smoke`: drives the built plugin through a mock of Figma: show and hide, pinning, sizes, layer and component switches, live redraw, undo leftovers, two people on one page, containers, deleted frames.

The mock has no layout engine, so positions inside auto layout are only checked in Figma itself.

## Try it

1. In Figma desktop: Plugins → Development → Import plugin from manifest.
2. Choose `manifest.json` in this folder.
3. Select a frame and press Show.

## Adding it to another plugin

`ui.html` holds one `<section class="tt">` with its styles under `.tt` and its script in one function. Every message between the panel and the plugin code starts with `tt:`, so a host plugin can tell them apart from its own. `src/code.ts` still opens its own window and sets up its own listeners, so the host needs to take over those two parts.

## Develop

```bash
npm install
npm run typecheck
npm run test
npm run smoke
npm run build
```

`src/core.ts` holds the pure logic, `src/code.ts` the Figma side, `ui.html` the panel, `test/` the Figma mock and smoke test. `code.js` is the built file Figma loads.
