# Touch Targets

A Figma plugin that shows and checks touch targets, built as one accordion section ("Touch targets") in the style of the Jio OneUI plugin so it can be added there below Switchables. (The repository is named TouchTargetOneUI; in Figma the plugin is called Touch Targets.)

## What it does

- **Targets: Show / Hide.** Draws each tappable layer's hit area over the selected frame: green is full size, amber is reduced, red is too small. Nothing in the design moves. The targets stay on that frame until you press Hide, and follow the design as you edit: moving or resizing a layer moves its target a moment later.
- **Size.** Pick `iOS – 44` or `Android – 48` on a frame. These are the platforms' own minimums: Apple's guidelines ask for a 44 × 44 pt hit region, and Material Design and Google's Android accessibility guidance ask for 48 × 48 dp. Every layer inside the frame follows and shows `auto (iOS)` or `auto (Android)`. A nested frame can pick its own. With nothing picked anywhere, iOS is used.
- **This layer / This component.** Turn a touch target on or off for one layer, or for every copy of a component in the file. Use it when the plugin gets a layer wrong. Your choice always wins over what the plugin would decide.
- **Containers: Add / Remove.** Add wraps small tappable layers in a frame of the target size, so the layout shifts. Remove undoes it. The message after each press says exactly what was done and what was skipped, with the reason.

The window can be resized by dragging its bottom-right corner.

## How it finds tappable layers

A component is tappable when it has its own layer called "State layer" (any spelling: "state-layer", "StateLayer"). Layers inside nested components and slots are checked on their own, so a card is not tappable just because it holds a button. A plain frame with a state layer directly inside it (a detached button) and any layer with a prototype tap also count. A screen-sized layer (320 × 480 or larger) is treated as a screen, not a control.

Where two targets would collide, each one shifts away from its neighbour and still contains its own layer, so two small icons side by side can both get a full target. A screen keeps its targets inside itself; smaller frames shown together compete with each other, so targets drawn together never overlap.

## How it keeps up with the design

Figma runs plugins on its main thread and has no overlay for them, so the plugin keeps its work per change small:

- It remembers which layers are tappable. A move only re-reads their positions.
- Targets are moved in place. Only new ones are created.
- Figma reports the plugin's own drawing back to it; those reports are ignored.
- Changes somewhere else on the page (a teammate working in another frame) cost nothing.
- Adding, deleting, renaming or hiding a layer, or moving one in from outside, triggers a full look. One more runs shortly after you pause, as a safety net.

Targets follow just after a change, not during a drag: Figma tells a plugin about a change only once it has happened.

## Known limits

- **Add in a frame without auto layout.** Nothing makes room there, so a free-positioned layer that sits too close to another tappable layer is skipped, and the message says so.
- **Add inside a component instance.** Figma does not allow it. Add the container in the main component.
- **Rotated or flipped layers** are not wrapped, because wrapping would move them.
- **Undo.** Figma keeps the plugin's drawing in the same undo history as your edits. Undo while targets are shown may step through target changes; the plugin repairs the targets, but redo may be lost. After the plugin is closed, undo can bring the overlay back; it is cleared the next time the plugin opens on that page.
- **Saved choices** (This layer, This component, Size) are stored with the plugin's id. If the plugin is later published under a new id, they will not be read.

## Checks

The plugin's owner has run it in Figma. These checks run outside Figma:

```bash
npm install
npm run check
```

`npm run check` runs all of these, which can also be run one at a time:

- `npm run typecheck`: the plugin against Figma's official typings, and the tests.
- `npm run test`: unit tests for the geometry, state-layer detection and platform inheritance.
- `npm run smoke`: about 300 scenarios that drive the built plugin through a strict mock of Figma (`test/strict/`). The mock reports every change back the way Figma does, throws on deleted layers and on invalid settings, and has a small auto-layout engine. Scenarios cover every panel action on every kind of selection, live editing, races (deleting a frame mid-scan, switching page, closing), containers, damaged saved data, two people on one page, and very large frames.
- `npm run fuzz`: thousands of random layouts through the geometry, and hundreds of runs of random edits and button presses, each of which must end with no error, at rest, and with live targets equal to a fresh Show.

The mock is not Figma: real auto layout, Figma's undo stack and its speed can only be checked in Figma itself.

## Try it

1. In Figma desktop: Plugins → Development → Import plugin from manifest.
2. Choose `manifest.json` in this folder.
3. Select a frame and press Show.

## Adding it to another plugin

`ui.html` holds one `<section class="tt">` with its styles under `.tt` (plus a two-line page reset) and its script in one function. Every message between the panel and the plugin code starts with `tt:`, so a host plugin can tell them apart from its own. `src/code.ts` still opens its own window and sets up its own listeners, so the host needs to take over those two parts.

## Files

`src/core.ts` holds the pure logic, `src/code.ts` the Figma side, `ui.html` the panel, `test/strict/` the mock, scenarios and fuzzers. `code.js` is the built file Figma loads; run `npm run build` after changing `src/`.
