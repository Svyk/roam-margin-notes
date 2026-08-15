import { isSidenote, noteText } from "./marker.js";

export const MUTE_STYLE_ID = "rmn-mute";

export function buildMuteCss(notes) {
  const escaped = (uid) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(uid) : uid);
  const withText = [];
  const empty = [];
  for (const note of notes) {
    if (note.text.length > 0) withText.push(escaped(note.uid));
    else empty.push(escaped(note.uid));
  }
  const parts = [];
  if (withText.length) {
    parts.push(
      withText.map((uid) => `.roam-block-container[data-block-uid="${uid}"]`).join(","),
      "{ height: 0 !important; min-height: 0 !important; padding-top: 0 !important; padding-bottom: 0 !important; margin-top: 0 !important; margin-bottom: 0 !important; overflow: hidden !important; }",
    );
    parts.push(
      withText.map((uid) => `.roam-block-container[data-block-uid="${uid}"]:focus-within`).join(","),
      "{ height: auto !important; min-height: 0 !important; padding-top: revert !important; padding-bottom: revert !important; margin-top: revert !important; margin-bottom: revert !important; overflow: visible !important; opacity: .55; font-style: italic; }",
    );
  }
  if (empty.length) {
    parts.push(
      empty.map((uid) => `.roam-block-container[data-block-uid="${uid}"]`).join(","),
      "{ opacity: .55; font-style: italic; }",
    );
  }
  return parts.join("\n");
}

export function collectNotes(rootSelector = ".roam-article, .rm-article-wrapper, .rm-sidebar-outline-wrapper") {
  if (typeof document === "undefined") return [];
  const notes = [];
  const seen = new Set();
  for (const root of document.querySelectorAll(rootSelector)) {
    for (const container of root.querySelectorAll(".roam-block-container[data-block-uid]")) {
      const uid = container.dataset.blockUid;
      if (!uid || seen.has(uid)) continue;
      const input = container.querySelector(".rm-block__input, textarea, input");
      const string = input?.value ?? input?.textContent ?? "";
      if (!isSidenote(string)) continue;
      seen.add(uid);
      const parent = container.parentElement?.closest?.(".roam-block-container[data-block-uid]");
      notes.push({ uid, parentUid: parent?.dataset.blockUid || null, text: noteText(string) });
    }
  }
  return notes;
}

export function ensureMuteStyle(lifecycle) {
  let style = document.getElementById(MUTE_STYLE_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = MUTE_STYLE_ID;
    document.head.append(style);
    if (lifecycle) lifecycle.node(style, document.head);
  }
  return style;
}

export function applyMuteCss(notes, lifecycle) {
  const style = ensureMuteStyle(lifecycle);
  style.textContent = notes.length ? buildMuteCss(notes) : "";
  return style;
}

export function removeMuteStyle() {
  const existing = document.getElementById(MUTE_STYLE_ID);
  if (existing) existing.remove();
}