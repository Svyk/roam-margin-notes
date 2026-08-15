# Roam Margin Notes

Render `#sidenote` child blocks as muted Tufte-style margin notes in Roam Research. A child block whose string starts with `#sidenote` (followed by whitespace or end-of-string) is collapsed in the main column and re-surfaced in the page gutter. Zero runtime dependencies. MIT.

## Usage

| Action | How |
| --- | --- |
| Add a sidenote | Command palette → "Margin Notes: Add sidenote", or type `/sidenote`, or use the block context menu "Add sidenote". |
| Toggle a sidenote | Command palette → "Margin Notes: Toggle sidenote" on a focused block. |
| Show/hide margin notes | Command palette → "Margin Notes: Toggle display", or flip the "Show margin notes" switch in Settings → Margin Notes. |

## Marker rules

A block is a sidenote when its string matches `/^\s*#sidenote(?:\s+|$)(.*)$/i`:

- `#sidenote` must be the first token.
- `#sidenote/foo`, `#ctx`, and `#ctx/work` are **not** sidenotes.
- The note text is everything after the marker, trimmed. An empty `#sidenote` is still a sidenote.
- The plugin never deletes blocks. Clearing the text leaves `#sidenote` in place.

This extension does not use `#ctx` as the marker and does not interact with the Better Tasks `#ctx/...` convention.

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

Roam automatically removes extension-scoped command palette commands, slash commands, the settings panel, and `extension.css`. `src/lifecycle.js` also explicitly unregisters commands and owns resources Roam does not remove: pull watches, DOM nodes, listeners, observers, timeouts, and intervals.

Reference: [Roam Depot/Extension API](https://roamdocs.fyi/developer-documentation/roam-depot-extension-api).

## License

[MIT](LICENSE)