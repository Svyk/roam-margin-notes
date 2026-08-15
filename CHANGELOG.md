# Changelog

All notable changes to this project follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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