// Lines between notes and their anchors. Hovering a chip draws its link; hovering a highlight that has notes draws
// lines to them and, after a moment, opens a popover that lists them. "Show links on this page" keeps every line of
// the rendered notes drawn until it is turned off. The main window and the right sidebar are one screen: the overlay
// uses client coordinates. Nothing is drawn while the user types.

import { anchorId, normText } from "../core/index.js";
import { applyTheme, createConnectors, ownerOf, resolveTheme } from "../kit/index.js";
import { blockOf, containersOf, highlightsIn, inputOf, isView, lineRects, uidOf, viewport, visibleRect } from "./dom.js";
import { firstWords } from "./decorate.js";
import { pdfColorOf } from "./colors.js";

export const POPOVER_MS = 450;
const CLOSE_MS = 250;
const POP_W = 320;

// The user is typing when focus sits in a text field that is not ours.
export function typing(doc, root) {
  const a = doc.activeElement;
  if (!a || a === doc.body || (root && root.contains(a))) return false;
  const tag = a.localName;
  return tag === "textarea" || tag === "input" || a.isContentEditable === true;
}

// The on-screen rects of an anchor, one group per rendered place: the quoted words (one rect per line) or the whole
// rendered block. A line goes to the first rect of each group; every rect is outlined.
export function anchorGroups(doc, target, quote, view = viewport(doc)) {
  const out = [];
  for (const c of containersOf(doc, target)) {
    const input = inputOf(c);
    if (!input || !isView(input)) continue;
    if (quote != null) {
      const els = highlightsIn(input, quote);
      if (els.length) {
        for (const el of els) { const g = lineRects(el, view); if (g.length) out.push(g); }
        continue;
      }
    }
    const r = visibleRect(input, view);
    if (r) out.push([r]);
  }
  return out;
}

// Roam draws a PDF highlight block with span.rm-block-highlight-view holding a colour dot,
// span.rm-pdf-highlight-color-icon (checked live in K3-5). One inside a block reference belongs to another block.
export function pdfHighlightView(input) {
  if (!input?.querySelectorAll) return false;
  for (const el of input.querySelectorAll(".rm-block-highlight-view, .rm-pdf-highlight-color-icon")) {
    if (!el.closest(".rm-block-ref")) return true;
  }
  return false;
}

export const anchorRects = (doc, target, quote, view) => anchorGroups(doc, target, quote, view).flat();

export function noteRects(doc, noteUid, view = viewport(doc)) {
  const out = [];
  for (const c of containersOf(doc, noteUid)) {
    const r = visibleRect(inputOf(c) || c, view);
    if (r) out.push(r);
  }
  return out;
}

// linksShown(noteUid): the links the decorator last read for a note (null when it shows none). "Show links on this
// page" draws from these, so a scroll frame reads nothing from Roam; the decorator reads again when a note changes.
export function createHover({ doc, data, overlay, owner, roam = null, settings = () => ({ hover: true }), linksShown = () => null }) {
  const win = doc.defaultView;
  const root = overlay.root;
  const hover = createConnectors(root, { owner });
  const all = createConnectors(root, { owner });
  const cache = new Map(); // anchor id -> [{ note, link }]
  let showing = false;
  let current = null; // { kind: "chip" | "anchor", ... }
  let pop = null;
  let popTimer = null;
  let closeTimer = null;
  let frame = null;
  let scrollOn = false;
  let destroyed = false;

  const linesOn = () => settings().hover !== false;

  const notesAt = (uid, quote) => {
    const id = anchorId(uid, quote);
    if (!cache.has(id)) cache.set(id, data.notesFor(uid, quote === null ? undefined : quote));
    return cache.get(id);
  };

  // ---- drawing -----------------------------------------------------------------------------------------------
  function drawChip({ noteUid, link, chip }) {
    const view = viewport(doc);
    const groups = anchorGroups(doc, link.target, link.quote, view);
    const from = (chip && visibleRect(chip, view)) || noteRects(doc, noteUid, view)[0];
    hover.mark(link.quote != null ? groups.flat().map((rect) => ({ rect, kind: "linked" })) : []);
    if (from) hover.showPairs(groups.map((g) => ({ from, to: g[0] })), { key: "chip" });
  }

  function drawAnchor({ uid, quote, el }) {
    const view = viewport(doc);
    const from = (el && lineRects(el, view)) || [];
    if (!from.length) return;
    const pairs = [];
    for (const { note } of notesAt(uid, quote)) for (const r of noteRects(doc, note, view)) pairs.push({ from: r, to: from[0] });
    hover.mark(quote != null ? from.map((rect) => ({ rect, kind: "linked" })) : []);
    hover.showPairs(pairs, { key: "anchor" });
  }

  function drawAll() {
    if (!showing) return;
    const view = viewport(doc);
    const pairs = [];
    const marks = [];
    const done = new Set();
    for (const host of doc.body.querySelectorAll(".rmn-chiphost")) {
      const c = blockOf(host);
      const noteUid = uidOf(c);
      if (!noteUid || done.has(noteUid)) continue;
      done.add(noteUid);
      const from = noteRects(doc, noteUid, view);
      if (!from.length) continue;
      for (const link of linksShown(noteUid) || []) {
        const groups = anchorGroups(doc, link.target, link.quote, view);
        if (link.quote != null) for (const rect of groups.flat()) marks.push({ rect, kind: "linked" });
        for (const g of groups) pairs.push({ from: from[0], to: g[0] });
      }
    }
    all.mark(marks);
    all.showPairs(pairs, { key: "all", kind: "hover" });
  }

  function redraw() {
    if (destroyed) return;
    if (current && !typing(doc, root) && linesOn()) {
      if (current.kind === "chip") drawChip(current);
      else drawAnchor(current);
    }
    drawAll();
  }

  const onScroll = () => {
    if (frame != null) return;
    frame = win.requestAnimationFrame(() => { frame = null; redraw(); });
  };
  function scrollListen(on) {
    if (on === scrollOn) return;
    scrollOn = on;
    if (on) doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
    else {
      doc.removeEventListener("scroll", onScroll, { capture: true, passive: true });
      if (frame != null) win.cancelAnimationFrame(frame);
      frame = null;
    }
  }
  const syncScroll = () => scrollListen(showing || !!current);

  function clearHover() {
    current = null;
    cache.clear();
    hover.clear();
    hover.unmark();
    syncScroll();
  }

  // ---- popover -----------------------------------------------------------------------------------------------
  function closePop() {
    if (popTimer != null) win.clearTimeout(popTimer);
    if (closeTimer != null) win.clearTimeout(closeTimer);
    popTimer = null;
    closeTimer = null;
    pop?.remove();
    pop = null;
  }

  function openNote(noteUid, inSidebar) {
    closePop();
    const shown = containersOf(doc, noteUid)[0];
    if (!inSidebar && shown?.scrollIntoView) { shown.scrollIntoView({ block: "center", behavior: "smooth" }); return "scrolled"; }
    void roam?.ui?.rightSidebar?.addWindow?.({ window: { type: "block", "block-uid": noteUid } });
    return "sidebar";
  }

  function openPop(a) {
    closePop();
    const list = notesAt(a.uid, a.quote);
    if (!list.length) return null;
    const el = doc.createElement("div");
    el.className = "mgn-root rmn-pop";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Notes on this highlight");
    applyTheme(el, resolveTheme(a.el || doc.body));
    const ul = doc.createElement("ul");
    ul.className = "rmn-pop__list";
    const seen = new Set();
    for (const { note, link } of list) {
      if (seen.has(note)) continue;
      seen.add(note);
      const li = doc.createElement("li");
      li.className = "rmn-pop__item";
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "rmn-pop__note";
      b.setAttribute("data-note", note);
      const text = firstWords(data.host.text ? data.host.text(note) : (data.host.block(note)?.string ?? ""), 10) || "(empty note)";
      const shown = containersOf(doc, note).length > 0;
      b.setAttribute("title", shown ? "Scroll to this note (Shift: open in the sidebar)" : "Open this note in the sidebar");
      if (link.label) {
        const lab = doc.createElement("span");
        lab.className = "rmn-pop__label";
        lab.textContent = link.label;
        b.append(lab, " ");
      }
      b.append(text);
      li.append(b);
      ul.append(li);
    }
    el.append(ul);
    el.addEventListener("click", (e) => {
      const b = e.target?.closest?.(".rmn-pop__note");
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      openNote(b.getAttribute("data-note"), !!e.shiftKey);
    });
    for (const type of ["pointerdown", "mousedown"]) el.addEventListener(type, (e) => e.stopPropagation());
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closePop(); } });
    el.addEventListener("pointerenter", () => { if (closeTimer != null) win.clearTimeout(closeTimer); closeTimer = null; });
    el.addEventListener("pointerleave", () => scheduleClose());
    const rects = a.el ? lineRects(a.el) : [];
    if (rects.length) {
      const view = viewport(doc);
      const last = rects[rects.length - 1];
      const x = Math.min(...rects.map((r) => r.x));
      const left = view.w ? Math.min(x, view.w - POP_W - 8) : x;
      el.style.left = `${Math.round(Math.max(4, left))}px`;
      el.style.top = `${Math.round(last.y + last.h + 4)}px`;
    }
    root.append(el);
    pop = el;
    return el;
  }

  function scheduleClose() {
    if (closeTimer != null) win.clearTimeout(closeTimer);
    closeTimer = win.setTimeout(() => { closeTimer = null; closePop(); }, CLOSE_MS);
  }

  // ---- what is under the pointer ---------------------------------------------------------------------------------
  // A highlight in a rendered block, or a rendered PDF highlight block (its text carries #h/<color>). The block's
  // text is pulled only when Roam drew it as a PDF highlight, so moving over ordinary blocks reads nothing.
  function anchorAt(target) {
    if (!target?.closest || root.contains(target)) return null;
    if (target.closest(".rmn-chiphost")) return null;
    const hl = target.closest(".rm-highlight");
    const container = blockOf(target);
    if (!container) return null;
    const other = ownerOf(container);
    if (other && other !== owner) return null;
    const input = inputOf(container);
    if (!input || !isView(input) || !input.contains(target)) return null;
    const uid = uidOf(container);
    if (hl) return { uid, quote: normText(hl.textContent), el: hl };
    if (!pdfHighlightView(input)) return null;
    const text = data.host.text ? data.host.text(uid) : null;
    if (text && pdfColorOf(text)) return { uid, quote: null, el: input };
    return null;
  }

  const onOver = (e) => {
    if (destroyed || current?.kind === "chip") return;
    const a = anchorAt(e.target);
    if (current?.kind === "anchor" && a && a.el === current.el) return;
    if (!a) {
      if (current?.kind === "anchor") { clearHover(); if (pop) scheduleClose(); else closePop(); }
      return;
    }
    if (typing(doc, root)) return;
    if (!notesAt(a.uid, a.quote).length) { if (current) clearHover(); return; }
    current = { kind: "anchor", ...a };
    syncScroll();
    if (linesOn()) drawAnchor(current);
    if (popTimer != null) win.clearTimeout(popTimer);
    if (closeTimer != null) { win.clearTimeout(closeTimer); closeTimer = null; }
    popTimer = win.setTimeout(() => { popTimer = null; if (current?.el === a.el) openPop(a); }, POPOVER_MS);
  };
  doc.addEventListener("pointerover", onOver, { passive: true });

  return {
    // From the decorator: a chip was hovered (link) or left (null).
    chip(noteUid, link, chipEl) {
      if (!link) { if (current?.kind === "chip") clearHover(); return; }
      if (typing(doc, root) || !linesOn()) return;
      current = { kind: "chip", noteUid, link, chip: chipEl };
      syncScroll();
      drawChip(current);
    },
    get showing() { return showing; },
    toggleAll(on = !showing) {
      showing = !!on;
      if (showing) drawAll();
      else { all.clear(); all.unmark(); }
      syncScroll();
      return showing;
    },
    invalidate() { cache.clear(); if (showing) drawAll(); },
    hoverAt: (el) => onOver({ target: el }),
    openPop,
    openNote,
    get popover() { return pop; },
    destroy() {
      destroyed = true;
      doc.removeEventListener("pointerover", onOver, { passive: true });
      scrollListen(false);
      closePop();
      hover.destroy();
      all.destroy();
      cache.clear();
    },
  };
}
