# Changelog

All notable changes to this project follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-16

### Added

- Link one note to several highlights, each link with a label. New commands: "Note on selection", "Link note to…" and "Link selected blocks to a new note".
- Links are ordinary attributes under the note (`label:: ((block))`, with `quote::` for the words). Removing a link never deletes the note.
- Link chips under each note: rename the label, go to the block, or remove the link. A deleted block shows as missing. In a narrow column the chip text takes up to two lines. Renaming writes the new link before it removes the old one, so a refused write never loses the link.
- Lines on hover, a popover that lists the notes of a highlight, and "Show links on this page".
- Highlights made by Roam's PDF viewer work as highlights, and their chips take the same colour.
- A "Margin Notes" settings tab: default label, wrap the selection, Side view on a new note, fold link lines, lines on hover.
- A default label that cannot be a link label falls back to `about` in every command. "Link note to…" highlights the picked words only when every link can be made, and says what was written if Roam stops part way.
- `window.RoamMarginNotes` (apiVersion 1) for other extensions.
- Shared core in `src/core/`: reads and plans links, with no Roam or page access.
- Shared kit in `src/kit/` (`KIT_REV` 2): note column, chips, lines, label editor and pick mode, for other extensions to copy.

### Changed

- The stylesheet now holds the extension's rules and the kit's rules.
- The Side view commands work as before.

## [0.2.0] - 2026-08-15

### Added

- Native Side view initiator: set Roam `block-view-type: "side"` on the focused or right-clicked block via `/sidenote`, command palette, or block context menu. Creates an empty child when the block has none. Look comes from svy-theme `.rm-block--side`.

### Removed

- Overlay rendering layer (`src/overlay.js`), `#sidenote` marker helpers (`src/marker.js`), mute CSS (`src/mute.js`), gutter width logic (`src/gutter.js`), and settings panel (`src/settings.js`).
- "Margin Notes: Add sidenote", "Margin Notes: Toggle sidenote", and "Margin Notes: Toggle display" palette commands.
- "Show margin notes" settings switch.

## [0.1.0] - 2026-08-14

### Added

- Margin Notes extension: render `#sidenote` child blocks as muted Tufte-style notes in the page margin.
- Pure marker helpers (`src/marker.js`): `isSidenote`, `noteText`, `withMarker`, `stripMarker`.
- Commands via `extensionAPI.ui`: palette Add/Toggle sidenote, palette Toggle display, slash `/sidenote`, block context menu "Add sidenote".
- Settings panel "Margin Notes" with a "Show margin notes" switch wired to an `onEnabledChange` callback.
- Display layer: mute CSS collapses sidenote blocks (never `display:none`), overlay renders wide gutter notes or narrow dog-ears with a pop list.
- `MutationObserver` on article/sidebar for added nodes; reposition on scroll/resize.
- Survive-reload lifecycle tests, marker tests, mute tests, gutter tests.

### Fixed

- Read block strings via `data.pull`, not the non-existent `data.block.get`.
- Slash and block-context commands use `callback` (Roam Extension API).
- Palette display toggle actually remounts or tears down the overlay.
- Modular source and deterministic browser-ESM build with exactly pinned esbuild.
- Root Depot artifacts and matching GitHub Pages output.
- Idempotent lifecycle helpers for commands, watches, DOM, events, observers, and timers.
- Node test suite, CI, and GitHub Pages deployment workflow.
- Build-time rejection of unresolved packages, Node built-ins, and remote imports.
- Generated-artifact drift enforcement and an automated secret scanner.