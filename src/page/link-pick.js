// "Link note to…": the kit's pick mode driven by clicks on Roam blocks. While it is on, clicks inside blocks are kept
// from Roam (no edit starts); a click on a highlight picks those words, a click elsewhere in a block picks the block,
// a text selection followed by Enter picks (and later wraps) the selected words. Enter or Done links, Escape cancels.
// Every listener here lives only while pick mode is on.

import { anchorId, normText, spansOf, matchSpan } from "../core/index.js";
import { createConnectors, createPick, ownerOf } from "../kit/index.js";
import { blockOf, containersOf, editorOf, highlightsIn, inputOf, isView, lineRects, uidOf, visibleRect, viewport } from "./dom.js";
import { quoteInRendered, refusalText, usableLabel } from "./plans.js";

const MOUSE = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"];

// The words a DOM selection covers in a rendered block, with how many times they show earlier in that block's text.
export function selectionIn(doc) {
  const sel = doc.defaultView?.getSelection?.();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const startBlock = blockOf(range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentNode);
  const endBlock = blockOf(range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentNode);
  if (!startBlock || startBlock !== endBlock) return null;
  const input = inputOf(startBlock);
  if (!input || !isView(input) || !input.contains(range.startContainer)) return null;
  const text = sel.toString();
  if (!text.trim()) return null;
  const before = doc.createRange();
  before.setStart(input, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const head = before.toString();
  const full = input.textContent;
  let occurrence = 0;
  for (let at = full.indexOf(text); at >= 0 && at < head.length; at = full.indexOf(text, at + 1)) occurrence += 1;
  return { uid: uidOf(startBlock), text, occurrence, container: startBlock, rects: [...range.getClientRects()].map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })) };
}

// Every quote and every ^^ wrap of the picks, worked out before anything is written. Two picks in one block wrap one
// after the other. -> { ok: true, quotes (one per item), wraps: [update op + words] } or { ok: false, reason }.
export function planPicks(items, { blockString, wrap = true }) {
  const strings = new Map();
  const words = new Map();
  const quotes = [];
  for (const item of items) {
    if (!item.rendered) { quotes.push(item.quote ?? null); continue; }
    const before = strings.has(item.target) ? strings.get(item.target) : blockString(item.target);
    const r = quoteInRendered(before, item.rendered.text, item.rendered.occurrence, { wrap });
    if (!r.ok) return { ok: false, reason: r.reason };
    quotes.push(r.quote);
    if (r.string != null && r.string !== before) {
      strings.set(item.target, r.string);
      words.set(item.target, [...(words.get(item.target) || []), r.quote]);
    }
  }
  const wraps = [...strings].map(([uid, string]) => ({ op: "update", uid, string, words: words.get(uid) }));
  return { ok: true, quotes, wraps };
}

// What a write that stopped part way left behind, in words.
export function partialText(done, wraps) {
  const wrapped = wraps.filter((w) => done.some((op) => op.op === "update" && op.uid === w.uid && op.string === w.string));
  const linked = done.length - wrapped.length;
  if (!done.length) return "Linking failed. Nothing was written.";
  const words = wrapped.flatMap((w) => w.words || []).map((q) => `"${q}"`).join(", ");
  if (!linked) return `Linking failed after ${words} ${wrapped.length > 1 || (wrapped[0]?.words?.length || 0) > 1 ? "were" : "was"} highlighted. No link was made.`;
  if (!wrapped.length) return "Linking failed part way. Some links were made, not all.";
  return `Linking failed part way. ${words} highlighted; some links were made, not all.`;
}

export function createLinkPick({ doc, overlay, data, owner, settings, toast, blockString, onLinked }) {
  const win = doc.defaultView;
  let session = null;

  const end = () => {
    if (!session) return;
    const s = session;
    session = null;
    for (const off of s.offs.splice(0)) off();
    s.connectors.destroy();
    s.pick.destroy();
    // Back to the editor the user was typing in, so Escape or more typing works as before.
    if (s.returnTo?.isConnected && s.returnTo.focus) s.returnTo.focus({ preventScroll: true });
  };

  function anchorFromClick(target, s) {
    const container = blockOf(target);
    const uid = uidOf(container);
    if (!uid) return null;
    if (uid === s.noteUid || containersOf(doc, s.noteUid).some((n) => n.contains(container))) return { refused: "self" };
    const hl = target.closest?.(".rm-highlight");
    const input = inputOf(container);
    if (hl && input && input.contains(hl)) {
      const string = blockString(uid);
      const spans = spansOf(string);
      const i = matchSpan(spans, hl.textContent);
      const quote = i >= 0 ? spans[i].text : normText(hl.textContent);
      return { id: anchorId(uid, quote), target: uid, quote, name: `"${quote}"`, el: hl };
    }
    return { id: anchorId(uid, null), target: uid, quote: null, name: "the block", el: input || container };
  }

  function draw() {
    const s = session;
    if (!s) return;
    const view = viewport(doc);
    const marks = [];
    for (const link of s.links) {
      for (const c of containersOf(doc, link.target)) {
        const input = inputOf(c);
        const els = link.quote ? highlightsIn(input, link.quote) : [input];
        for (const el of els) for (const rect of lineRects(el, view)) marks.push({ rect, kind: "linked" });
      }
    }
    const pairs = [];
    const noteRect = containersOf(doc, s.noteUid).map((c) => visibleRect(inputOf(c) || c, view)).find(Boolean);
    for (const id of s.pick.picks) {
      const p = s.anchors.get(id);
      const rects = p?.rects || (p?.el ? lineRects(p.el, view) : []);
      for (const rect of rects) marks.push({ rect, kind: "picked" });
      if (noteRect && rects[0]) pairs.push({ from: noteRect, to: rects[0] });
    }
    s.connectors.mark(marks);
    s.connectors.showPairs(pairs, { key: "pick", kind: "pick" });
  }

  async function finish(noteUid, ids, s) {
    const items = ids.map((id) => s.anchors.get(id)).filter(Boolean);
    if (!items.length) return;
    const label = usableLabel(settings().label, data.passThrough());
    const plan = planPicks(items, { blockString, wrap: settings().wrap });
    if (!plan.ok) { toast(refusalText(plan.reason)); return; }
    const wraps = plan.wraps.map(({ op, uid, string }) => ({ op, uid, string }));
    let result;
    try {
      // The wraps run inside the same queued write as the links, after every link was planned.
      result = await data.linkMany(noteUid, items.map((i, k) => ({ target: i.target, quote: plan.quotes[k], label })), { first: wraps });
    } catch (error) {
      console.error("[roam-margin-notes] pick mode write failed", error);
      toast(partialText(error?.done || [], plan.wraps));
      return;
    }
    if (!result.ok) toast(refusalText(result.reason));
    else onLinked?.(noteUid, result);
  }

  function start(noteUid) {
    end();
    if (!noteUid) { toast(refusalText("no-block")); return { ok: false, reason: "no-block" }; }
    const offs = [];
    const s = { noteUid, offs, anchors: new Map(), links: data.linksOf(noteUid) };
    const linked = new Set(s.links.map((l) => anchorId(l.target, l.quote)));
    const pick = createPick({
      root: overlay.root,
      owner,
      isLinked: (_note, id) => linked.has(id),
      describe: (id) => s.anchors.get(id)?.name || "highlight",
      onChange: () => draw(),
      onFinish: (note, ids) => { const snapshot = s; end(); void finish(note, ids, snapshot).catch((e) => { console.error(e); toast("Linking failed."); }); },
      onCancel: () => end(),
    });
    if (!pick.ok) { toast("Another extension owns this view."); return pick; }
    s.pick = pick;
    s.connectors = createConnectors(overlay.root, { owner });
    session = s;

    const inOverlay = (t) => overlay.root.contains(t);
    const onMouse = (e) => {
      const t = e.target;
      if (!session || inOverlay(t)) return;
      const container = blockOf(t);
      if (!container) return;
      const other = ownerOf(container);
      if (other && other !== owner) return;
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (e.type === "dblclick") e.preventDefault();
      if (e.type !== "click") return;
      if (selectionIn(doc)) return; // words selected: Enter picks them
      const a = anchorFromClick(t, s);
      if (!a) return;
      if (a.refused) { toast(refusalText(a.refused)); return; }
      s.anchors.set(a.id, a);
      pick.offer(a.id);
    };
    for (const type of MOUSE) {
      win.addEventListener(type, onMouse, true);
      offs.push(() => win.removeEventListener(type, onMouse, true));
    }
    const onKey = (e) => {
      if (!session || e.key !== "Enter" || e.target?.closest?.(".mgn-editor")) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      const sel = selectionIn(doc);
      if (sel && sel.uid !== s.noteUid) {
        const id = `${sel.uid}~sel${sel.occurrence}:${normText(sel.text)}`;
        s.anchors.set(id, { id, target: sel.uid, quote: null, name: `"${normText(sel.text)}"`, rendered: { text: sel.text, occurrence: sel.occurrence }, rects: sel.rects });
        if (!pick.picks.includes(id)) pick.offer(id);
        doc.defaultView.getSelection?.()?.removeAllRanges?.();
      }
      pick.finish();
    };
    win.addEventListener("keydown", onKey, true);
    offs.push(() => win.removeEventListener("keydown", onKey, true));
    let frame = null;
    const onScroll = () => {
      if (frame != null) return;
      frame = win.requestAnimationFrame(() => { frame = null; draw(); });
    };
    doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
    offs.push(() => { doc.removeEventListener("scroll", onScroll, { capture: true, passive: true }); if (frame != null) win.cancelAnimationFrame(frame); });
    const active = doc.activeElement;
    // The palette may still hold focus when the command runs: then the note's own editor, if it is open.
    s.returnTo = (active && active.localName === "textarea" && !overlay.root.contains(active) ? active : null) || editorOf(doc, noteUid);
    active?.blur?.();
    pick.start(noteUid);
    draw();
    return { ok: true };
  }

  return {
    start,
    cancel: () => session?.pick.cancel(),
    get active() { return !!session; },
    get state() { return session ? { noteUid: session.noteUid, picks: session.pick.picks } : null; },
    offerElement(el) { // tests and the API: act as a click on el
      if (!session) return { ok: false, reason: "inactive" };
      const a = anchorFromClick(el, session);
      if (!a || a.refused) return { ok: false, reason: a?.refused || "no-anchor" };
      session.anchors.set(a.id, a);
      return session.pick.offer(a.id);
    },
    destroy: end,
  };
}
