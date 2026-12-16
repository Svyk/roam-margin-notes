// Roam's rendered block structure, built in the kit's fake DOM: container > row > input (view) with highlight spans,
// then a children container.

import { spansOf } from "../../src/core/index.js";

export const WIN_ID = "user-body-outline-pg";

export function renderBlock(doc, parent, uid, string, { windowId = WIN_ID, rect = null, pdf = false } = {}) {
  const container = doc.createElement("div");
  container.className = "roam-block-container rm-block";
  container.setAttribute("data-block-uid", uid);
  const row = doc.createElement("div");
  row.className = "rm-block-main rm-block__self";
  const input = doc.createElement("div");
  input.className = "rm-block__input rm-block__input--view roam-block";
  input.id = `block-input-${windowId}-${uid}`;
  if (pdf) {
    // What Roam draws at the start of a PDF highlight block: a colour dot and the page number.
    const view = doc.createElement("span");
    view.className = "rm-block-highlight-view rm-block-highlight-view--text";
    const icon = doc.createElement("span");
    icon.className = "rm-pdf-highlight-color-icon";
    view.append(icon);
    input.append(view);
  }
  let at = 0;
  for (const sp of spansOf(string)) {
    if (sp.start > at) input.append(string.slice(at, sp.start));
    const hl = doc.createElement("span");
    hl.className = "rm-highlight";
    hl.append(sp.text);
    hl._rect = rect ? { ...rect, width: 60 } : { left: 50, top: 10, width: 60, height: 16 };
    input.append(hl);
    at = sp.end;
  }
  if (at < string.length) input.append(string.slice(at));
  input._rect = rect || { left: 40, top: 10, width: 400, height: 20 };
  row.append(input);
  const kids = doc.createElement("div");
  kids.className = "rm-block-children";
  container.append(row, kids);
  parent.append(container);
  return { container, row, input, kids };
}

export function renderStore(doc, store, pageUid, parent = doc.body) {
  const out = new Map();
  const walk = (uid, into) => {
    for (const child of store.childrenOf(uid)) {
      const r = renderBlock(doc, into, child, store.stringOf(child), { pdf: !!store.blocks?.get(child)?.highlight });
      out.set(child, r);
      walk(child, r.kids);
    }
  };
  walk(pageUid, parent);
  return out;
}

// getSelection stub: collapsed unless a selection is set.
export function selectionStub(win) {
  let current = null;
  win.getSelection = () => current || { isCollapsed: true, rangeCount: 0, toString: () => "", removeAllRanges() {} };
  return {
    set(sel) { current = sel ? { isCollapsed: false, rangeCount: 1, removeAllRanges() { current = null; }, ...sel } : null; },
  };
}
