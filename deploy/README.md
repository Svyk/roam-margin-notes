# Roam Margin Notes

One-gesture native Side view for Roam Research — Tufte sidenotes via svy-theme. Sets the native `block-view-type: "side"` on the focused or right-clicked block, creating an empty child when needed. Zero runtime dependencies. MIT.

## Usage

| Action | How |
| --- | --- |
| Side view | Command palette → "Margin Notes: Side view", or type `/sidenote`, or use the block context menu "Side view". |
| Toggle side ↔ outline | Command palette → "Margin Notes: Toggle side view" on a focused block. |

Every child of a Side-view block goes to the side column. Add as many child blocks as you need — they all render in the margin. The visual look comes from svy-theme `.rm-block--side`.

## Install

First run `npm ci --ignore-scripts --no-audit --no-fund`, then `npm run build`. In the target Roam graph, open **Settings → Roam Depot**, enable **Developer mode**, then use **Developer Extensions → Load extension**.

For a hosted build:

1. Enable GitHub Pages with **GitHub Actions** as the repository's Pages source.
2. Choose **URL** in Roam and enter `https://svyk.github.io/roam-margin-notes` — include `https://`, and do not append `/extension.js`.
3. Confirm that `https://svyk.github.io/roam-margin-notes/README.md` and `/extension.js` open publicly.

## Commands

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