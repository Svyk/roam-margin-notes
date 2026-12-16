# Roam Margin Notes

Margin Notes puts your notes in the margin through Roam's own Side view. One note can be linked to several highlights, and each link has a label.

## Link one note to several highlights

Take two blocks on a page about tea:

- Green tea is picked young and dried quickly, so the leaves keep their grassy colour and a light taste.
- Black tea is left to oxidise for hours. Oxidation turns the leaf dark and the cup malty.

1. Highlight some words. In the black tea block, put `^^` before and after "Oxidation turns the leaf dark and the cup malty."
2. In the green tea block, select "the leaves keep their grassy colour" and run **Margin Notes: Note on selection**. The words are highlighted, the block gets Side view, and an empty note opens beside it. Type your note: "Their second argument assumes what it sets out to prove".
3. With the caret still in the note, run **Margin Notes: Link note to…**. Click the black tea highlight, then press Enter.
4. Click outside the note. It now shows two links, both labelled `about`. Click the label of the second one, type `contradicts` and press Enter.

In step 3 you can pick more than one place. Click a highlight to pick its words, or click elsewhere in a block to pick the whole block. You can also select words and press Enter. Escape cancels.

## Commands in Roam

| Name | Where | What it does |
| --- | --- | --- |
| Margin Notes: Side view | command palette | Gives the block Side view. Adds an empty child if the block has none and puts the caret in it. |
| Side view | block context menu | The same. |
| sidenote | slash command | The same. |
| Margin Notes: Toggle side view | command palette | Switches the block between Side view and outline. |
| Margin Notes: Note on selection | command palette | Adds a note under the block and links it to the selected words. With no selection it adds the note only. |
| Margin note | block context menu | The same. |
| Margin Notes: Link note to… | command palette | Starts pick mode. The block you are in is the note. |
| Link note to… | block context menu | The same. |
| Margin Notes: Link selected blocks to a new note | command palette | With two or more blocks selected, adds a note under the first selected block and links it to the others. After a mouse drag that is the top block on the page, whichever way you dragged. |
| Link selected blocks to a new note | block context menu | The same. |
| Margin Notes: Show links on this page | command palette | Draws a line for every link of the notes on screen. Run it again to hide them. |
| Show links on this page | block context menu | The same. |

Every child of a Side view block goes to the side column, so each child can be a note.

## How it is stored

A link is an attribute block under the note. The `quote::` line under it names the words.

```
- Their second argument assumes what it sets out to prove
    - about:: ((uid of the first highlight's block))
        - quote:: the leaves keep their grassy colour
    - contradicts:: ((uid of the second highlight's block))
        - quote:: Oxidation turns the leaf dark and the cup malty.
```

These are ordinary Roam attributes, so queries and other extensions can read them. Any attribute under a block whose value is a block reference counts as a link, including ones you wrote yourself.
A note made as a child of a highlight block or of a Side view block needs no attribute for that first link.
Nothing is kept in hidden block properties, and removing a link never deletes the note.

## Chips, lines and the popover

Each note shows its links as chips under its text. A chip has the label, the start of what it points at, and a × that removes the link.

- Click the label to rename it. The list offers labels already in use.
- Click the text to go to the block. Shift-click opens it in the right sidebar.
- A link that comes from the note's parent shows `on` and has no ×. Click `on` to give it a label.
- A link to a deleted block says "missing block" until you remove it.
- In a narrow column, such as Side view, the text moves under the label and takes up to two lines.

Hover a chip to draw a line to what it points at. Hover a highlight that has notes to draw lines to them. After a moment a popover lists those notes. Click one to scroll to it, or Shift-click to open it in the right sidebar. A note that is not shown on the page opens in the sidebar. Lines from hovering are not drawn while you type.

## Roam's PDF highlights

A highlight block made by Roam's PDF viewer works as a highlight here. A child of it is a note on it, Note on selection adds one, and a chip that points at it takes its colour.

## Settings

The settings are in the **Margin Notes** tab of Roam's settings.

| Setting | Default | What it does |
| --- | --- | --- |
| Default label | `about` | The label of a new link. No colons. |
| Wrap the selection as a highlight | on | Note on selection and pick mode put `^^` around the selected words. When off, the words are saved as a quote but not highlighted. |
| Side view when a note is made | on | The block gets Side view so the note sits beside it. |
| Fold link lines under a note | on | A new note is folded so its link lines stay out of the way. |
| Lines on hover | on | Hovering a chip or a highlight with notes draws lines. The popover opens either way. |

## For other extensions

`window.RoamMarginNotes` (apiVersion 1) is there while the extension is loaded.

| Member | What it does |
| --- | --- |
| `version` | The extension version Roam reports, or `"development"`. |
| `apiVersion` | `1`. |
| `coreRev` | Revision of the shared core. |
| `linksOf(noteUid, { implicit })` | The links of a note, with the parent link unless `implicit` is `false`. |
| `notesFor(anchorUid, quote)` | `[{ note, link }]` for links that end on a block. Leave `quote` out for all of them, pass `null` for whole-block links, or a string for one quote. |
| `link(noteUid, { target, label, quote })` | Adds a link. The label is `about` when you leave it out. Returns a promise of `{ ok, reason, ops }`. |
| `unlink(noteUid, link)` | Removes a link. `link` comes from `linksOf`, or is `{ target, label, quote }`. The parent link cannot be removed. Returns a promise. |
| `relabel(noteUid, link, label)` | Changes a link's label. Returns a promise. |
| `noteOnSelection({ uid, windowId, start, end })` | Runs Note on selection. With no argument it uses the current block. Returns a promise. |
| `startLink({ uid })` | Starts pick mode for a note. With no argument it uses the current block. Returns `{ ok, reason }`. |

## Limits

- One command can take more than one undo press, because Roam has no way to group writes.
- If you edit linked words later, the line goes to the whole block. The chip still shows the old words, and hovering the new highlight does not list the note.

## Install

First run `npm ci --ignore-scripts --no-audit --no-fund`, then `npm run build`. In the target Roam graph, open **Settings → Roam Depot**, enable **Developer mode**, then use **Developer Extensions → Load extension**.

For a hosted build:

1. Enable GitHub Pages with **GitHub Actions** as the repository's Pages source.
2. Choose **URL** in Roam and enter `https://svyk.github.io/roam-margin-notes`. Include `https://`, and do not append `/extension.js`.
3. Confirm that `https://svyk.github.io/roam-margin-notes/README.md` and `/extension.js` open publicly.

## Development

```bash
npm run dev    # initial build, then rebuild src/ changes
npm run build  # generate root and deploy artifacts
npm test       # node:test suite
npm run scan:secrets     # fail on common committed credentials
npm run verify:generated # compare source with root/Pages artifacts
npm run check  # build, syntax check, and tests
```

There are no runtime dependencies. The sole build-time dependency is exactly pinned `esbuild`. It bundles `src/extension.js` and legitimate relative modules into one browser ESM file while preserving the default Roam lifecycle export.

## Roam lifecycle

`src/extension.js` exports `{ onload, onunload }` as the default export, as required by Roam. `onload` also returns a cleanup callback. Both paths share one idempotent lifecycle instance, so reloads cannot leave a second active runtime.

Roam automatically removes extension-scoped command palette commands, slash commands, and `extension.css`. `src/lifecycle.js` also explicitly unregisters commands and owns resources Roam does not remove: pull watches, DOM nodes, listeners, observers, timeouts, and intervals.

Reference: [Roam Depot/Extension API](https://roamdocs.fyi/developer-documentation/roam-depot-extension-api).

## License

[MIT](LICENSE)
