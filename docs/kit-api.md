# Margin notes kit API (`src/kit/`, KIT_REV 2)

The kit draws margin notes and their links. It never calls the Roam API and never reads the graph: the host passes data in and gets callbacks out. Two hosts use it:

- **Plexus Diagram's reader** (PDF, web, EPUB panes) has no margin, so it uses the whole thing: `createColumn` with chips, connectors and pick mode inside.
- **roam-margin-notes** on Roam pages has Roam's native Side view as its margin, so it uses the pieces alone: `createChips`, `openLabelEditor`, `createConnectors`, `createPick`.

## Using it

- Copy `src/kit/` byte for byte (Diagram: `src/vendor/margin/kit/`). Every file imports only from its own folder.
- Load `kit.css` with the host's stylesheet. Every rule is under `.mgn-root`; colours come from `--mgn-*` variables with light and dark values.
- Import from `index.js`. `KIT_REV` changes when the API, the behaviour or the DOM changes, so a vendored copy can tell it is stale. Revisions:
  - **1**: first release.
  - **2**: the label editor opens above its anchor near the window bottom; a chip's preview text sits in its own `span.mgn-chip__text`, is cut at 80 characters and goes below the label on two lines when the chip is under 15em wide (container query); the column passes its `owner` to its chips.
- The kit adds the class `mgn-root` (plus `mgn-light` or `mgn-dark`) to every top-level element it creates. Nested kit elements without a theme class inherit their parent's colours.
- The host root (the element you pass as `root`) must be a positioning context (`position: relative` or similar) and must be inside the element that scrolls, or be that element. The kit does not style it.

## Data shapes

**Rect**, always in root coordinates (origin at the root's top-left, scroll included): `{ x, y, w, h }`.

**Link**: the core's `readLinks` / `buildMargin` link. The kit reads these fields; all others pass through untouched to your callbacks.

| Field | Used for |
|---|---|
| `label` | chip label; `""` with `implicit: true` is the child form (no rename, no unlink) |
| `target` | block uid; passed to `host.open(target, link)`; shown as `((uid))` when nothing better is known |
| `anchorId` | anchor the link ends on in this view; `null` when the target is elsewhere |
| `elsewhere` | target is not one of this view's anchors: chip shows `↗`, still opens |
| `missing` | target block no longer exists: chip shows "missing block" and a remove action (which calls unlink) |
| `implicit`, `form` | `implicit: true` or `form: "child"` with an empty label is the child link. The core sends `form: "parent"` with `implicit: true` (label `""`) for a note that sits under an anchor block |
| `preview` | optional short text for the chip (else `quote`, else `((target))`) |
| `attrUid`, `valueUid`, `quote`, `index` | chip identity (`linkKey`) so chips survive updates |

**Model** for `column.setData(model)`: the `buildMargin` result, plus optional anchor previews.

```js
{
  notes: [{ uid, links: [Link], anchorId?, anchors? }],   // reading order; `id` accepted in place of `uid`
  byAnchor?: Map | { [anchorId]: [entry] },                 // derived from links when absent
  anchors?: Map | { [anchorId]: { preview?, text?, quote?, missing? } },
}
```

A `byAnchor` entry is a note id string, a note object (`uid`, else `id`), or the core's `{ note, link }` where `note` is an id or a note object. Entries that give no id are dropped and each note id is kept once per anchor, in first-seen order (the core lists a note once per link, so a note with two links to one anchor appears twice).

A note's first anchor (where its box sits) is `note.anchorId`, else `note.anchors[0]`, else the first link with an anchor. Which anchor a link ends on is `host.anchorOf(link)` when given, else `link.anchorId`, else `link.target` when the link has no `anchorId` field and is neither `elsewhere` nor `missing`.

## Entry points and the owner marker

Every `create*` / `open*` entry point takes `owner` (a string naming the host, e.g. `"plexus-diagram"`) and refuses to mount inside an element whose ancestor-or-self carries a different `data-mgn-owner`. Refusal returns `{ ok: false, reason: "owned", owner: "<the marker's value>" }`; a missing root returns `{ ok: false, reason: "no-root" }`. Success returns an object with `ok: true`. Always check `ok`.

| Export | Signature |
|---|---|
| `OWNER_ATTR` | `"data-mgn-owner"` |
| `markOwner(el, owner)` | sets the marker; returns `unmark()` which restores the earlier value |
| `ownerOf(el)` | the nearest marker value, or `null` |
| `checkMount(root, owner)` | `{ ok: true }` or the refusal above |

The kit never sets the marker itself. A host that owns a pane marks it (`markOwner(pane, "plexus-diagram")`), so the other extension's entry points refuse to draw there.

## `placeNotes(items, { top = 0, bottom = Infinity, gap = 0 })`

Pure. `items`: `[{ id, y, height }]` in stacking order (sort by wanted y first). Returns `[{ id, y }]` in the same order: no overlaps (`gap` between boxes), first box at or below `top`, last box ending at or above `bottom` when everything fits (otherwise the stack keeps `top` and runs past `bottom`), and the total displacement `Σ|placed − wanted|` is minimal. Clusters are merged and placed at the median of their wishes, not pushed down. An item whose `y` is `null` follows the previous one. 300 items take well under 2 ms.

`totalDisplacement(items, placed)` returns that sum (used by tests and tuning).

## Theme

| Export | What |
|---|---|
| `resolveTheme(el, explicit)` | `"light"` or `"dark"`. Order: `explicit` (`"light"`/`"dark"`; anything else is ignored), Roam's dark markers (`DARK_MARKERS`: `html.bp3-dark`, `body.rm-dark-theme`, `body.roam-body.dark`, `body.bt-theme-dark`, or a `.bp3-dark` ancestor), the measured luminance of the first painted background walking up from `el` (Roam paints only `<body>`), and the OS `prefers-color-scheme` only when `el` is not mounted. Mounted with no painted background: `"light"` |
| `applyTheme(node, theme)` | toggles `mgn-light` / `mgn-dark` |
| `measuredTheme(el)` | the luminance step alone, or `null` |
| `parseColor(css)`, `luminance(rgb)` | helpers (`rgb()`, `rgba()`, space syntax, `#hex`, `transparent`) |
| `DARK_MARKERS` | the marker list above |

Every component has `refreshTheme(explicit?)`; call it when the host's theme changes.

## `createChips(container, options)`

Renders the chips of one note into `container` (appends `div.mgn-root.mgn-chipset > ul.mgn-chips`).

| Option | |
|---|---|
| `links` | `[Link]` to render first |
| `describe(link)` | optional `{ text?, missing?, elsewhere? }`; overrides the link's own fields |
| `onRename(link, labelButton)` | label clicked; open the label editor anchored on `labelButton` |
| `onUnlink(link)` | × clicked (also the remove action of a missing target) |
| `onOpen(link)` | preview clicked |
| `onHover(link \| null)` | pointer or focus entered or left a chip (draw just that link) |
| `owner`, `theme` | as above; a chipset inside an element that already has a theme class inherits it |
| `isolate` (default `true`) | stops `pointerdown`, `mousedown` and `click` from leaving the chipset, so a click on a chip inside a Roam block does not open the block editor |

Returns `{ ok, element, update(links), size, focusFirst(), refreshTheme(), destroy() }`. `update` diffs by `linkKey(link)`: unchanged chips keep their node and focus; duplicate keys render once.

Each chip: label `button.mgn-chip__label` ("Rename label …"), preview `button.mgn-chip__target` ("Open …", plus ", elsewhere"), `button.mgn-chip__x` ("Unlink … from …" / "Remove missing link …"). Implicit child links show a fixed "on" and no ×. All are buttons with labels and are reachable by Tab.

The preview text sits in `span.mgn-chip__text` and is cut to 80 characters; CSS cuts it further to fit, and the button's `title` holds the whole text. The list (`ul.mgn-chips`) is a size container named `mgn-chips`. At 15em and wider (of the text size around the chips) a chip is one line. Narrower, the label and the × keep the first line and the preview goes below them on up to two lines. Because of the containment the list takes its width from its host and gives none back, so put the chipset in an element that gets its width from the layout, not from its content.

`linkKey(link)`, `isImplicit(link)` are exported.

## `openLabelEditor(options)`

A small popover in `root`, placed under `anchor`; above it (class `mgn-editor--above`) when below would run past the visible part of `root` or the window, and moved left to stay inside the visible width. Placement is redone when the suggestion list changes. One editor per root: opening a second cancels the first.

| Option | |
|---|---|
| `root`, `anchor` | where it lives and what it sits under |
| `value` | current label; while the input still holds it, every other suggestion is shown |
| `suggestions` | recent labels (the host's list) |
| `checkLabel(label)` | the core's `checkLabel`, injected (the kit does not import the core). Returns `{ ok: true, label }` or `{ ok: false, reason }`. Without it, only empty is refused |
| `onCommit(label)` | called with the checked, trimmed label |
| `onCancel()` | Escape, focus leaving the popover, or another editor opening |
| `owner`, `theme`, `title` | |

Enter commits the input (or the suggestion chosen with ↑/↓); an invalid label keeps the popover open, sets `aria-invalid` and shows `LABEL_MESSAGES[reason]`. Escape cancels. Focus returns to the element focused before opening (else `anchor`). Every key event is stopped inside the popover, so Roam never sees them. Returns `{ ok, element, input, commit(), cancel(), close(), open, destroy() }`.

`filterSuggestions(suggestions, typed, { limit = 8, exclude })` and `LABEL_MESSAGES` are exported.

## `createConnectors(root, { owner, theme })`

One SVG layer per root (`div.mgn-root.mgn-layer > svg.mgn-connectors`), shared by every instance on that root and removed with the last one. Each instance draws into its own group. The layer has `pointer-events: none`.

| Method | |
|---|---|
| `show(fromRect, toRects, { key, kind })` | curves from the side of `fromRect` facing each target to the target's nearest side, each with a small end dot. Replaces this instance's lines. Returns the number drawn |
| `showPairs([{ from, to }], { key, kind })` | the same for several sources (an anchor's notes) |
| `clear(key?)` | removes the lines; with a `key`, only if the current lines were drawn with that key |
| `mark([{ rect, kind }])`, `unmark()` | outlines on anchors: `kind` `"linked"` (dashed) or `"picked"` (filled) |
| `key`, `element`, `refreshTheme()`, `destroy()` | |

`kind`: `"hover"`, `"focus"` (slightly heavier) or `"pick"` (dashed). The kit draws only on hover, focus or pick. `curvePath(from, to)` → `{ d, start, end }` is exported.

## `createPick(options)`

Pick-mode state and its bar. The host calls `offer(anchorId)` when the user clicks an anchor.

| Option | |
|---|---|
| `root`, `barParent` (default `root`) | the bar's zero-height sticky dock is inserted as the first child of `barParent`; put it inside the scroller |
| `isLinked(noteId, anchorId)` | anchors already linked are refused and announced as such |
| `describe(anchorId)` | short name for announcements |
| `onFinish(noteId, anchorIds)` | Done or Enter; `anchorIds` in pick order, may be empty |
| `onCancel(noteId)` | Escape, Cancel, or `start` for another note |
| `onChange({ active, noteId, picks })` | after every transition (draw marks here) |
| `owner`, `theme` | |

Returns `{ ok, element, active, noteId, picks, start(noteId), offer(anchorId), finish(), cancel(), stateOf(anchorId), refreshTheme(), destroy() }`.

- `start` shows the bar and focuses its Done button, so Enter finishes. It adds the kit's only global key listener: Escape on `window` (capture), removed when pick mode ends. Escape inside a label editor is left to the editor.
- `offer` → `{ ok: true, picked }` (a second offer of the same anchor removes it), or `{ ok: false, reason: "inactive" | "linked" | "no-anchor" }`. Focus goes back to Done.
- `stateOf(anchorId)` → `"picked"`, `"linked"` or `null` while active (for a chips-only host that decorates its own anchors).
- Announcements go to an `aria-live="polite"` region (`.mgn-sr`) in the dock.
- `finish` returns `{ ok, noteId, picks }`; focus returns to the element that was focused at `start` (the note's link dot).

## `createColumn(options)`

The note column for hosts with no margin. Boxes sit beside their first anchor.

```js
const column = createColumn({
  root,                       // host element; the column is appended to it and scrolls with the content
  owner: "plexus-diagram",
  side: "right",              // or "left"
  width: 240, offset: 0,      // column width; distance from the root's edge
  gap: 10,                    // space between boxes
  mode: "column",             // "column" | "strip" | "inline"
  theme,                      // explicit "light" | "dark"; else host.theme(), else resolveTheme
  scroller,                   // the scrolling element (IntersectionObserver root); default: nearest overflow:auto|scroll ancestor; null = viewport
  mountMargin: 800,           // px beyond the scroller's edges where note bodies mount
  estimate: 64,               // placeholder height before a box was measured
  defaultLabel: "about",
  geometry: {                 // all in root coordinates
    rectsOf(anchorId),        // [Rect]; [] when not rendered now
    yOf(anchorId),            // estimated top even when not rendered (virtualised PDF page), or null
    anchorAt(clientX, clientY), // anchor under a client point, for drag-to-link
    onChange(cb),             // zoom, reflow, page rendered; returns unsubscribe
    inlineSlot(anchorId),     // inline mode: the element a box goes after (e.g. the paragraph)
  },
  host: {
    mountNote(noteId, el),    // render the note body (Roam's renderBlock) into el; return a dispose function
    link(noteId, anchorId, label),
    unlink(noteId, link),
    relabel(noteId, link, label),
    open(target, link),
    createNote(anchorId),     // forwarded by column.createNote
    labels(),                 // recent labels for the label editor
    checkLabel(label),        // the core's checkLabel
    theme(),                  // explicit theme or undefined
    describe(link),           // optional chip text: { text, missing, elsewhere }
    describeAnchor(anchorId), // optional short name for pick announcements
    anchorOf(link),           // optional: which anchor a link ends on
  },
});
```

Returns `{ ok, element, mode, pick, connectors, setData(model), relayout(), flush(), setMode(mode), startPick(noteId), offer(anchorId), focusNote(noteId), hoverAnchor(anchorId | null), notesOf(anchorId), createNote(anchorId), refreshTheme(), stats(), destroy() }`.

- **`setData(model)`**: graph changes arrive as a new model. Boxes are diffed by note id: an existing box is never rebuilt, never remounted and keeps focus and caret; only its chips update. A new box is inserted in model order. A note that disappears while its box holds focus stays (class `mgn-note--stale`) until focus leaves it.
- **Layout**: `placeNotes` over the notes sorted by their first anchor's `yOf` (else `rectsOf()[0].y`). Relayout is coalesced to one animation frame, reads (geometry, cached heights) before writes, and writes `transform` only on boxes that moved. Triggers: a box's height changes (ResizeObserver), `geometry.onChange`, `setData`, `relayout()`. `flush()` runs a pending relayout now. No scroll listener anywhere. A note with no position is hidden (`mgn-note--unplaced`).
- **Mounting**: a box starts as a placeholder (fixed height, no body). After its first placement it is observed; within `mountMargin` of the scroller it calls `host.mountNote`, renders chips and is measured. Far again, it is disposed back to a placeholder, unless it holds focus or is open in a popover.
- **Box**: `div.mgn-note[data-note-id]` with a link dot (`button.mgn-dot`), the body (`.mgn-note__body`, host-owned) and chips. Click the dot: pick mode for this note. Drag from the dot: a line follows the pointer; release over an anchor (`geometry.anchorAt`) links it with `defaultLabel`. The drag uses `pointermove`/`pointerup`/`pointercancel` on `window` for the length of the drag only, and never `setPointerCapture`.
- **Pick**: `startPick(noteId)` / `offer(anchorId)` drive the column's own `createPick`; linked anchors get dashed outlines, picks filled ones, dashed lines run from the note to its picks. Finishing calls `host.link(noteId, anchorId, defaultLabel)` for each pick.
- **Hover and focus**: hovering or focusing a box draws lines to each of its anchors on screen; hovering a chip draws only that link. `hoverAnchor(anchorId)` adds `mgn-note--lit` to the anchor's notes, draws lines from them and returns their ids; `hoverAnchor(null)` clears.
- **Modes** (`setMode` returns the mode now in force):
  - `"column"`: boxes beside the text.
  - `"strip"`: a 14 px strip of markers (`button.mgn-marker`) at the notes' positions. A marker opens its note as a popover (`div.mgn-root.mgn-popover`, the same box moved in, body mounted). Escape inside it, its ×, the marker again, or a pointerdown outside closes it (pointerdowns in `.bp3-portal`, `.rm-autocomplete__results` and the label editor do not). `focusNote` opens the popover.
  - `"inline"`: each box goes after `geometry.inlineSlot(firstAnchor)` inside a `div.mgn-root.mgn-inline`; notes on one slot keep model order. A note with no slot is not shown.
- **`focusNote(noteId)`**: mounts the box, scrolls it into view (`block: "nearest"`) and focuses it. Returns `false` for an unknown id.
- **`stats()`** → `{ notes, mounted, mode }`.
- **`destroy()`**: disposes every mounted body, removes every node, listener, observer, timer and frame, unsubscribes geometry, and leaves the root as it was.

## Rules every piece keeps

- No Roam API, no imports from outside `src/kit/`, no scroll listeners, no `setPointerCapture`.
- Key events inside kit popovers and bars are stopped there. The kit listens for keys outside its own elements only for Escape while pick mode is on.
- Every control is a `button` with an `aria-label`; focus rings use `:focus-visible`; chips are reachable by Tab; pick mode announces through `aria-live`.
- Several roots on one page work independently (two columns, or a column and a chips-only host); a root shares one connector layer among its kit instances.
- `destroy()` on every piece is idempotent and leaves no nodes, listeners, observers, timers or frames.

## Exports

`KIT_REV`, `DEFAULT_LABEL`, `placeNotes`, `totalDisplacement`, `resolveTheme`, `applyTheme`, `measuredTheme`, `parseColor`, `luminance`, `DARK_MARKERS`, `OWNER_ATTR`, `markOwner`, `ownerOf`, `checkMount`, `createConnectors`, `curvePath`, `createChips`, `linkKey`, `isImplicit`, `openLabelEditor`, `filterSuggestions`, `LABEL_MESSAGES`, `createPick`, `createColumn`.

## Demo

`dev/kit-demo.html` (not shipped, not bundled). Serve the repository root over HTTP (ES modules do not load from `file://`), e.g. `python3 -m http.server 8765 --bind 127.0.0.1`, then open `http://127.0.0.1:8765/dev/kit-demo.html`. A made-up essay on tea with 40 highlights, 14 notes, buttons for light, dark, narrow (strip), inline, column and a 300-note stress run; the bar on the right reports setData plus layout time, first frame time and mounted boxes. `window.__demo` exposes the column for scripted checks.
