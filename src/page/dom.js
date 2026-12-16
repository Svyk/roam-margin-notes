// Reading Roam's rendered blocks. No writes to Roam's own nodes beyond the chip hosts the decorator appends.

import { normText } from "../core/index.js";

export const BLOCK_SEL = ".roam-block-container";
export const UID_ATTR = "data-block-uid";
const INPUT_PREFIX = "block-input-";

export const hasClass = (el, name) => !!el && el.nodeType === 1 && el.classList.contains(name);

// Every match under <body> (Roam renders everything there; the kit's fake document has no querySelectorAll).
export function all(doc, selector) {
  const scope = doc?.body || doc;
  return scope?.querySelectorAll ? [...scope.querySelectorAll(selector)] : [];
}

export function blockOf(el) {
  return el?.closest?.(BLOCK_SEL) || null;
}

export const uidOf = (container) => container?.getAttribute?.(UID_ATTR) || null;

// The row of a block container (bullet + text), not its children.
export function rowOf(container) {
  for (const c of container?.children || []) if (hasClass(c, "rm-block-main")) return c;
  return null;
}

// The rendered text (view mode) or the textarea (edit mode) of a block container. While editing, Roam puts the
// textarea inside div.rm-autocomplete__wrapper.
export function inputOf(container) {
  const row = rowOf(container);
  if (!row) return null;
  for (const c of row.children) {
    if (hasClass(c, "rm-block__input")) return c;
    if (hasClass(c, "rm-autocomplete__wrapper")) {
      for (const k of c.children) if (hasClass(k, "rm-block__input")) return k;
    }
  }
  return null;
}

export const isView = (input) => hasClass(input, "rm-block__input--view") || (!!input && input.localName !== "textarea" && hasClass(input, "rm-block__input"));

// Roam's window id from the input's id "block-input-<window-id>-<uid>".
export function windowIdOf(input, uid) {
  const id = input?.id || "";
  if (!id.startsWith(INPUT_PREFIX) || !uid || !id.endsWith(`-${uid}`)) return null;
  return id.slice(INPUT_PREFIX.length, id.length - uid.length - 1) || null;
}

export function containersOf(doc, uid) {
  if (!uid || !/^[\w-]+$/.test(uid)) return [];
  return all(doc, `${BLOCK_SEL}[${UID_ATTR}="${uid}"]`);
}

// The textarea Roam shows while uid is being edited, or null.
export function editorOf(doc, uid) {
  for (const c of containersOf(doc, uid)) {
    const input = inputOf(c);
    if (input && input.localName === "textarea") return input;
  }
  return null;
}

// Highlight spans in a rendered block whose words are the quote.
export function highlightsIn(input, quote) {
  if (!input || quote == null) return [];
  const q = normText(quote);
  return [...input.querySelectorAll(".rm-highlight")].filter((el) => normText(el.textContent) === q);
}

export function toRect(r) {
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export function visibleRect(el, view) {
  if (!el?.getBoundingClientRect) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  if (view && (r.bottom < 0 || r.top > view.h || r.right < 0 || r.left > view.w)) return null;
  return toRect(r);
}

// One rect per line box of an inline element (a highlight that wraps has two), visible ones only.
export function lineRects(el, view) {
  if (!el?.getClientRects) {
    const one = visibleRect(el, view);
    return one ? [one] : [];
  }
  const out = [];
  for (const r of el.getClientRects()) {
    if (!r.width && !r.height) continue;
    if (view && (r.bottom < 0 || r.top > view.h || r.right < 0 || r.left > view.w)) continue;
    out.push(toRect(r));
  }
  if (!out.length) {
    const one = visibleRect(el, view);
    if (one) out.push(one);
  }
  return out;
}

export function viewport(doc) {
  const win = doc.defaultView;
  return { w: win?.innerWidth || doc.documentElement?.clientWidth || 0, h: win?.innerHeight || doc.documentElement?.clientHeight || 0 };
}

// What the user means by "this block": the block being edited, else Roam's selected blocks, else the focused element's.
export function currentBlock(roam, doc) {
  const focused = roam?.ui?.getFocusedBlock?.();
  if (focused?.["block-uid"]) return { uid: focused["block-uid"], windowId: focused["window-id"] || null };
  const selected = selectedUids(roam, doc);
  if (selected.length) return { uid: selected[0], windowId: null };
  const c = blockOf(doc.activeElement);
  return c ? { uid: uidOf(c), windowId: windowIdOf(inputOf(c), uidOf(c)) } : null;
}

export function selectedUids(roam, doc) {
  let uids = [];
  try { uids = roam?.ui?.individualMultiselect?.getSelectedUids?.() || []; } catch { uids = []; }
  if (uids.length) return uids;
  const out = [];
  for (const c of all(doc, ".block-highlight-blue")) {
    const b = hasClass(c, "roam-block-container") ? c : blockOf(c);
    const uid = uidOf(b);
    if (uid && !out.includes(uid)) out.push(uid);
  }
  return out;
}
