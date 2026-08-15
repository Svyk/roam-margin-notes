# Changelog

All notable changes to this project follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Read block strings via `roamAlphaAPI.pull` then `data.pull` with DOM fallback — never `data.block.get` (which does not exist).
- Focus and `getFocusedBlock` resolve through `roamAlphaAPI.ui.setBlockFocusAndSelection` / `extensionAPI.ui.getFocusedBlock` / `roamAlphaAPI.ui.getFocusedBlock` / nearest `[data-block-uid]` from `document.activeElement`.
- Slash and block-context-menu commands use the `callback` property; block context menu uses the right-clicked block uid from context.
- `Enabled=false` stays off: one `applyEnabled` path gates `schedule`/`refresh` via a module-level flag; scroll/resize/observer no-op while disabled.
- `MutationObserver` scopes to `.roam-article`/`.rm-article-wrapper`/`.rm-sidebar-outline-wrapper`; body watched only until article roots appear.
- Wide vs ear gutter mode decided per parent, not globally.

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