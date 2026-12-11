# Touch Targets

A Figma plugin that shows and checks touch targets, built as one accordion section ("Touch targets") in the style of the Jio OneUI plugin so it can be added there below Switchables. (The repository is named TouchTargetOneUI; in Figma the plugin is called Touch Targets.)

## What it does

- **Targets: Show / Hide.** Draws each tappable layer's hit area over the selected frame: green is full size, amber is reduced, red is too small. Nothing in the design moves. Targets follow the design as you edit: moving or resizing a layer moves its target a moment later. You can show targets on several screens: select another screen and press Show, and the first keeps its targets. Each screen keeps them until you press Hide with it (or a layer in it) selected. With nothing selected, Hide hides them on every screen. The button says what it will do for what is selected. Targets and notes stay in the file: closing the plugin or switching pages keeps them, until someone presses Hide. There is one shared set per page, like annotations: anyone who opens the plugin there picks it up, can show more screens or Hide them, and their panel follows when a teammate does.
- **Size.** Pick `iOS – 44` or `Android – 48` on a frame. These are the platforms' own minimums: Apple's guidelines ask for a 44 × 44 pt hit region, and Material Design and Google's Android accessibility guidance ask for 48 × 48 dp. Every layer inside the frame follows and shows `auto (iOS)` or `auto (Android)`. A nested frame can pick its own. With nothing picked anywhere, iOS is used.
- **Apply to a layer.** Turn a touch target on or off when the plugin gets a layer wrong; your choice always wins over what the plugin would decide. What it applies to follows Figma's own rule. On a main component (or a set of variants), every copy in this file follows, as with any change to a main component. On anything else (a copy, a wrapper frame, a group, a layer inside a copy), that layer only; a copy's own choice beats its main's, as an override does. A wrapper frame set to on gets a target, and a component inside it keeps its own. To change many copies of a library component at once, select them all (Select all matching layers).
- **Containers: Add / Remove.** Add wraps small tappable layers in a frame of the target size, so the layout shifts. Remove undoes it.
- **Notes for instances.** A container can't be added inside a component instance. When Add skips layers for that reason, a note appears beside the screen for the outermost instance (HeaderNative, not the PrimaryNav or icon buttons inside it): "Container touch targets can't be applied to an instance. Apply on <Component>.", with one connector to the copy nearest to the note. A note goes on the side of the screen its copy is nearer to; if that would cover another frame, it moves to the other side, then above or below the screen. Notes are drawn with the targets (Add shows them if they were off) and go when you press Hide or Remove. When the main component is in the same file, its name in the note links to it.
- **ⓘ beside the title** opens a short explanation in a bottom sheet.
- **Messages.** The panel only shows a message when something needs you or went wrong: nothing selected, nothing tappable found, a frame gone, Figma slow, or a change that failed. What each action did is sent with the plugin's state as a log, not shown.

The window can be resized by dragging its bottom-right corner.

## How it finds tappable layers

A component is tappable when either of these is true:

- It has its own layer called "State layer" (any spelling: "state-layer", "StateLayer").
- A mode of the Interaction state variable collection (idle, hover, pressed, focus) is set on it: on the copy, on its main component, or on the set of variants. Some components, such as the icon button, have no state layer at all and are marked only this way. The collection is recognised by its name ("Interaction state") or, under another name, by having both a hover and a pressed mode.

Only components and their copies are found this way. A mode set on a plain frame (to preview its contents in a state) does not make the frame a control.

Layers inside nested components and slots are checked on their own, so a card is not tappable just because it holds a button. A plain frame with a state layer directly inside it (a detached button) and any layer with a prototype tap also count. A detached control that has no state layer is not found: turn it on with Apply to a layer. A screen-sized layer (320 × 480 or larger) is treated as a screen, not a control.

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

- **The note's look** is the touch target warning in the Jio OneUI file. When the file has the OneUI Foundations library enabled, the note uses its tokens: fill `colour/surface/surface` with the modes Appearance warning, Surface subtle, 2500-1300 and 2500 (set on the targets layer), text `colour/content/medium` in the `body/XS/low` style, padding `dimensions/spacings/3` and `2-5`. Without the library it uses the same values, fixed, and the panel says so once. Reading the library needs Figma's "team library" permission, which the manifest asks for.
- **Connectors.** Figma does not let a plugin create or copy a connector in a Design file, so the note's connector is drawn as a line with an arrow, in the same colour, width and rounding as yours.
- **Targets layers from older versions** ("…removed when the plugin closes") are converted when the plugin opens on the page: the screens their targets sat on are shown again by this version, a layer someone dropped into them goes back onto the page, and the old layer is removed once the new one has saved those screens.
- **Links to library components.** Figma gives plugins no way to open a component in another file, so for a library component the note names it without a link. Use Figma's "Go to main component".
- **Clicking the note's link** may not work on the canvas, because the targets layer is locked. Not yet checked in Figma.

- **Add in a frame without auto layout.** Nothing makes room there, so a free-positioned layer that sits too close to another tappable layer is skipped, and the message says so.
- **Add inside a component instance.** Figma does not allow it. Add the container in the main component. What sits in a slot can be changed, so Add and Remove work there; they change that one copy only, also for content the slot got from its component.
- **A variable mode set on a component while targets are shown.** Figma does not tell the plugin about it. The plugin checks when you select something else, so the target appears then. A mode a teammate sets is seen after Hide, then Show.
- **Two versions on one file.** Use this version everywhere. An older copy of the plugin still reads and writes the old storage (see below), so the two would not see each other's choices.
- **Rotated or flipped layers** are not wrapped, because wrapping would move them.
- **Undo.** Figma keeps the plugin's drawing in the same undo history as your edits. Undo while targets are shown may step through target changes; the plugin repairs the targets, but redo may be lost. Undo after Hide brings the targets back.
- **While the plugin is closed** targets do not follow edits: Figma tells a plugin about changes only while it runs. When the plugin is opened on the page again, they are brought up to date at once.
- **Removing the targets layer** (by hand, by undo of a Show, or by redo of a Hide) is the same as Hide. A layer someone put inside it by hand is moved back onto the page first, never deleted.

## Checks

The plugin's owner has run it in Figma. These checks run outside Figma:

```bash
npm install
npm run check
```

`npm run check` runs all of these, which can also be run one at a time:

- `npm run typecheck`: the plugin against Figma's official typings, and the tests.
- `npm run test`: unit tests for the geometry, state-layer detection and platform inheritance.
- `npm run smoke`: about 360 scenarios that drive the built plugin through a strict mock of Figma (`test/strict/`). The mock reports every change back the way Figma does, throws on deleted layers and on invalid settings, and has a small auto-layout engine. Scenarios cover every panel action on every kind of selection, live editing, races (deleting a frame mid-scan, switching page, closing), containers, variable modes, slots, saved choices from earlier versions, damaged saved data, two people on one page, and very large frames.
- `npm run fuzz`: thousands of random layouts through the geometry, and hundreds of runs of random edits and button presses, each of which must end with no error, at rest, and with live targets equal to a fresh Show.

The mock is not Figma: real auto layout, Figma's undo stack and its speed can only be checked in Figma itself.

## Try it

1. In Figma desktop: Plugins → Development → Import plugin from manifest.
2. Choose `manifest.json` in this folder.
3. Select a frame and press Show.

## Where choices are stored

Apply to a layer, Size the note on each container and what is shown on each page are stored in the file as shared plugin data, under the namespace `touchtargets`. They do not depend on this plugin's id, and another plugin can read them:

| Key | On | Value |
| --- | --- | --- |
| `mark` | a layer | `yes` or `no` |
| `platform` | a layer | `ios` or `android` |
| `components` | the document | JSON: component key (a variant's or a set's) → `yes` or `no` |
| `container` | a container frame | JSON: how the layer inside was sized before |
| `overlay` | the targets layer on a page | JSON: the frames shown and the notes, so they are picked up again |
| `for` | each drawn target and note part | what it is drawn for, so any session can take it over |

Earlier versions stored these privately (`tt-mark`, `tt-platform`, `tt-components`, `tt-wrapper`). When a page is opened with the plugin running, what is stored on that page is copied to shared data. A page that has not been opened with this version yet, and choices on layers inside a component instance, are still read from the old place, which only this plugin id can do.

## Adding it to another plugin

`ui.html` holds one `<section class="tt">` with its styles under `.tt` (plus a two-line page reset) and its script in one function. Every message between the panel and the plugin code starts with `tt:`, so a host plugin can tell them apart from its own. `src/code.ts` still opens its own window and sets up its own listeners, so the host needs to take over those two parts.

## Files

`src/core.ts` holds the pure logic, `src/code.ts` the Figma side, `ui.html` the panel, `test/strict/` the mock, scenarios and fuzzers. `code.js` is the built file Figma loads; run `npm run build` after changing `src/`.
