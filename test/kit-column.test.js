import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event, snapshot } from "./fake-dom.js";
import { createColumn } from "../src/kit/column.js";
import { createChips } from "../src/kit/chips.js";
import { markOwner } from "../src/kit/dom.js";

function setup({ count = 6, mode = "column", ioMissing = false } = {}) {
  const win = createFakeWindow();
  if (ioMissing) { win.IntersectionObserver = undefined; win.ResizeObserver = undefined; }
  const doc = win.document;
  const root = doc.createElement("div");
  root._rect = { left: 0, top: 0, width: 1000, height: 800 };
  const article = doc.createElement("article");
  root.append(article);
  doc.body.append(root);
  const anchors = new Map();
  const slots = new Map();
  for (let i = 0; i < count; i += 1) {
    anchors.set(`a${i}`, { x: 40, y: i * 100, w: 300, h: 18 });
    const p = doc.createElement("p");
    article.append(p);
    slots.set(`a${i}`, p);
  }
  const log = [];
  const listeners = new Set();
  const geometry = {
    rectsOf: (id) => (anchors.has(id) ? [anchors.get(id)] : []),
    yOf: (id) => anchors.get(id)?.y ?? null,
    anchorAt: (x, y) => {
      for (const [id, r] of anchors) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return id;
      return null;
    },
    onChange: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    inlineSlot: (id) => slots.get(id) || null,
  };
  const host = {
    mountNote: (id, el) => {
      log.push(["mount", id]);
      const input = doc.createElement("textarea");
      input.setAttribute("data-body", id);
      el.append(input);
      return () => log.push(["dispose", id]);
    },
    link: (noteId, anchorId, label) => log.push(["link", noteId, anchorId, label]),
    unlink: (noteId, link) => log.push(["unlink", noteId, link.target]),
    relabel: (noteId, link, label) => log.push(["relabel", noteId, link.label, label]),
    open: (target) => log.push(["open", target]),
    labels: () => ["about", "supports", "contradicts"],
    checkLabel: (l) => (String(l).trim() ? { ok: true, label: String(l).trim() } : { ok: false, reason: "empty" }),
  };
  const column = createColumn({ root, mode, geometry, host, scroller: null });
  return { win, doc, root, article, anchors, slots, log, listeners, geometry, host, column };
}

const note = (uid, anchorId, more = []) => ({
  uid,
  links: [{ label: "about", target: anchorId.replace("a", "hl"), anchorId, quote: null, attrUid: `${uid}-attr`, valueUid: null, form: "tail", index: 0, meta: false }, ...more],
});

const boxOf = (root, id) => root.querySelectorAll(".mgn-note").find((b) => b.getAttribute("data-note-id") === id);

test("setData creates placeholder boxes, layout places them beside their anchors, near boxes mount", () => {
  const { win, root, column, log } = setup();
  column.setData({ notes: [note("n1", "a1"), note("n2", "a1"), note("n3", "a4")] });
  const boxes = root.querySelectorAll(".mgn-note");
  assert.equal(boxes.length, 3);
  assert.ok(boxes.every((b) => b.classList.contains("mgn-note--placeholder")));
  assert.equal(log.length, 0, "nothing mounted before layout");
  win.flushFrames();
  assert.equal(boxOf(root, "n3").style.transform, "translateY(400px)");
  const y1 = Number(boxOf(root, "n1").style.transform.match(/-?\d+/)[0]);
  const y2 = Number(boxOf(root, "n2").style.transform.match(/-?\d+/)[0]);
  assert.ok(y2 >= y1 + 64 + 10, "no overlap");
  assert.ok(y1 < 100, "cluster centred, not pushed down");
  win.intersect(boxOf(root, "n1"), true);
  assert.deepEqual(log, [["mount", "n1"]]);
  assert.ok(!boxOf(root, "n1").classList.contains("mgn-note--placeholder"));
  assert.equal(boxOf(root, "n1").querySelectorAll(".mgn-chip").length, 1);
  assert.deepEqual(column.stats(), { notes: 3, mounted: 1, mode: "column" });
  column.destroy();
});

test("setData diffs by note id: an edited box is not rebuilt, keeps focus, never unmounts", () => {
  const { win, doc, root, column, log } = setup();
  column.setData({ notes: [note("n1", "a1"), note("n2", "a2")] });
  win.flushFrames();
  win.intersectAll(true);
  const box = boxOf(root, "n1");
  const input = box.querySelector("textarea");
  input.focus();
  log.length = 0;
  const extra = { label: "supports", target: "hl3", anchorId: "a3", quote: null, attrUid: "n1-s", valueUid: null, form: "tail", index: 0, meta: false };
  column.setData({ notes: [note("n0", "a0"), note("n1", "a1", [extra]), note("n2", "a2")] });
  win.flushFrames();
  assert.equal(boxOf(root, "n1"), box, "same node");
  assert.equal(doc.activeElement, input, "focus kept");
  assert.equal(box.querySelectorAll(".mgn-chip").length, 2, "chips updated in place");
  assert.ok(!log.some((e) => e[1] === "n1"), "no remount, no dispose");
  win.intersect(box, false);
  assert.ok(!log.some((e) => e[0] === "dispose" && e[1] === "n1"), "focused box stays mounted when far");
  const order = root.querySelectorAll(".mgn-note").map((b) => b.getAttribute("data-note-id"));
  assert.deepEqual(order, ["n0", "n1", "n2"], "new box inserted in model order");
  column.destroy();
});

test("a note removed while being edited stays until focus leaves it", () => {
  const { win, doc, root, column, log } = setup();
  column.setData({ notes: [note("n1", "a1"), note("n2", "a2")] });
  win.flushFrames();
  win.intersectAll(true);
  const box = boxOf(root, "n1");
  box.querySelector("textarea").focus();
  column.setData({ notes: [note("n2", "a2")] });
  assert.equal(boxOf(root, "n1"), box);
  assert.ok(box.classList.contains("mgn-note--stale"));
  boxOf(root, "n2").querySelector("textarea").focus();
  assert.equal(boxOf(root, "n1"), undefined);
  assert.ok(log.some((e) => e[0] === "dispose" && e[1] === "n1"));
  assert.equal(doc.activeElement.getAttribute("data-body"), "n2");
  column.destroy();
});

test("height change and geometry change relayout in one frame and write only moved boxes", () => {
  const { win, root, column, listeners, anchors } = setup();
  column.setData({ notes: [note("n1", "a1"), note("n2", "a1"), note("n3", "a5")] });
  win.flushFrames();
  win.intersectAll(true);
  const writes = new Map();
  for (const b of root.querySelectorAll(".mgn-note")) {
    let value = b.style.transform;
    Object.defineProperty(b.style, "transform", {
      get: () => value,
      set: (v) => { value = v; writes.set(b.getAttribute("data-note-id"), (writes.get(b.getAttribute("data-note-id")) || 0) + 1); },
    });
  }
  win.resize(boxOf(root, "n1"), 140);
  win.resize(boxOf(root, "n1"), 150);
  assert.equal(win.pendingFrames(), 1, "coalesced to one frame");
  win.flushFrames();
  assert.ok(writes.get("n1") || writes.get("n2"), "cluster moved");
  assert.equal(writes.get("n3"), undefined, "far box untouched");
  writes.clear();
  anchors.get("a5").y = 900;
  for (const cb of listeners) cb();
  win.flushFrames();
  assert.deepEqual([...writes.keys()], ["n3"]);
  assert.equal(boxOf(root, "n3").style.transform, "translateY(900px)");
  column.destroy();
  assert.equal(listeners.size, 0, "geometry unsubscribed");
});

test("link dot click starts pick mode; picks become links with the default label", () => {
  const { win, root, column, log } = setup();
  column.setData({ notes: [note("n1", "a1")] });
  win.flushFrames();
  win.intersectAll(true);
  boxOf(root, "n1").querySelector(".mgn-dot").click();
  assert.equal(column.pick.active, true);
  assert.ok(boxOf(root, "n1").classList.contains("mgn-note--picking"));
  assert.ok(root.querySelectorAll("rect").length >= 1, "linked anchor marked");
  assert.deepEqual(column.offer("a1"), { ok: false, reason: "linked" });
  column.offer("a2");
  column.offer("a3");
  assert.equal(root.querySelectorAll(".mgn-mark--picked").length, 2);
  root.querySelector(".mgn-pick-bar__done").click();
  assert.deepEqual(log.filter((e) => e[0] === "link"), [["link", "n1", "a2", "about"], ["link", "n1", "a3", "about"]]);
  assert.equal(root.querySelectorAll("rect").length, 0, "marks cleared");
  column.destroy();
});

test("drag from the link dot links the anchor under the pointer; listeners only during the drag", () => {
  const { win, root, column, log } = setup();
  column.setData({ notes: [note("n1", "a1")] });
  win.flushFrames();
  win.intersectAll(true);
  const dot = boxOf(root, "n1").querySelector(".mgn-dot");
  boxOf(root, "n1")._rect = { left: 750, top: 90, width: 240, height: 80 };
  const base = win.listenerCount();
  dot.dispatchEvent(event("pointerdown", { button: 0, clientX: 700, clientY: 110 }));
  assert.equal(win.listenerCount(), base + 3);
  win.dispatchEvent(event("pointermove", { clientX: 702, clientY: 111 }));
  assert.equal(root.querySelectorAll("path").length, 0, "below threshold");
  win.dispatchEvent(event("pointermove", { clientX: 200, clientY: 305 }));
  assert.equal(root.querySelectorAll("path").length, 1, "line follows the pointer");
  win.dispatchEvent(event("pointerup", { clientX: 200, clientY: 305 }));
  dot.click();
  assert.deepEqual(log.filter((e) => e[0] === "link"), [["link", "n1", "a3", "about"]]);
  assert.equal(column.pick.active, false, "click after a drag does not start pick");
  assert.equal(win.listenerCount(), base);
  assert.equal(root.querySelectorAll("path").length, 0);
  column.destroy();
});

test("chips inside a box: rename through the label editor, unlink, open", () => {
  const { win, doc, root, column, log } = setup();
  column.setData({ notes: [note("n1", "a1")] });
  win.flushFrames();
  win.intersectAll(true);
  const box = boxOf(root, "n1");
  box.querySelector(".mgn-chip__label").click();
  const input = root.querySelector(".mgn-editor__input");
  assert.ok(input);
  assert.equal(root.querySelectorAll(".mgn-editor__option").length, 2, "suggestions minus the current label");
  input.value = "contradicts";
  input.dispatchEvent(event("keydown", { key: "Enter" }));
  assert.deepEqual(log.at(-1), ["relabel", "n1", "about", "contradicts"]);
  box.querySelector(".mgn-chip__x").click();
  assert.deepEqual(log.at(-1), ["unlink", "n1", "hl1"]);
  box.querySelector(".mgn-chip__target").click();
  assert.deepEqual(log.at(-1), ["open", "hl1"]);
  assert.equal(doc.activeElement.classList.contains("mgn-chip__target"), false);
  column.destroy();
});

test("hovering a note draws lines to its anchors; hoverAnchor lights its notes", () => {
  const { win, root, column } = setup();
  column.setData({ notes: [note("n1", "a1", [{ label: "supports", target: "hl3", anchorId: "a3" }]), note("n2", "a1")] });
  win.flushFrames();
  win.intersectAll(true);
  const box = boxOf(root, "n1");
  box._rect = { left: 750, top: 90, width: 240, height: 80 };
  box.querySelector(".mgn-note__body").dispatchEvent(event("pointerover"));
  assert.equal(root.querySelectorAll("path").length, 2);
  box.dispatchEvent(event("pointerout", { relatedTarget: root }));
  assert.equal(root.querySelectorAll("path").length, 0);
  boxOf(root, "n2")._rect = { left: 750, top: 180, width: 240, height: 80 };
  assert.deepEqual(column.hoverAnchor("a1"), ["n1", "n2"]);
  assert.ok(box.classList.contains("mgn-note--lit"));
  assert.equal(root.querySelectorAll("path").length, 2);
  column.hoverAnchor(null);
  assert.ok(!box.classList.contains("mgn-note--lit"));
  assert.equal(root.querySelectorAll("path").length, 0);
  column.destroy();
});

test("strip mode: markers, a note opens as a popover and Escape closes it back", () => {
  const { win, doc, root, column, log } = setup();
  column.setData({ notes: [note("n1", "a1"), note("n2", "a2")] });
  win.flushFrames();
  column.setMode("strip");
  win.flushFrames();
  const markers = root.querySelectorAll(".mgn-marker");
  assert.equal(markers.length, 2);
  assert.ok(markers.every((m) => m.getAttribute("aria-label")));
  markers[0].click();
  const pop = root.querySelector(".mgn-popover");
  assert.ok(pop);
  assert.ok(pop.contains(boxOf(root, "n1")));
  assert.ok(log.some((e) => e[0] === "mount" && e[1] === "n1"));
  boxOf(root, "n1").querySelector("textarea").dispatchEvent(event("keydown", { key: "Escape" }));
  assert.equal(root.querySelector(".mgn-popover"), null);
  assert.equal(doc.activeElement, markers[0]);
  assert.ok(column.element.contains(boxOf(root, "n1")), "box back in the column");
  assert.equal(column.focusNote("n2"), true);
  assert.ok(root.querySelector(".mgn-popover").contains(boxOf(root, "n2")));
  win.dispatchEvent(event("pointerdown"));
  doc.body.dispatchEvent(event("pointerdown"));
  assert.equal(root.querySelector(".mgn-popover"), null, "pointerdown outside closes");
  column.setMode("column");
  win.flushFrames();
  assert.equal(root.querySelectorAll(".mgn-marker").length, 0);
  column.destroy();
});

test("inline mode puts each box after the host's slot and back", () => {
  const { win, root, slots, column } = setup({ mode: "inline" });
  column.setData({ notes: [note("n1", "a1"), note("n2", "a4"), note("n3", "a9")] });
  win.flushFrames();
  assert.ok(slots.get("a1").nextSibling.classList.contains("mgn-inline"));
  assert.equal(slots.get("a1").nextSibling.firstChild, boxOf(root, "n1"));
  assert.equal(slots.get("a4").nextSibling.firstChild.getAttribute("data-note-id"), "n2");
  assert.equal(root.querySelectorAll(".mgn-inline").length, 2, "no slot, no box");
  column.setData({ notes: [note("n1", "a1"), note("n4", "a1"), note("n5", "a1"), note("n2", "a4")] });
  win.flushFrames();
  const after = [];
  for (let n = slots.get("a1").nextSibling; n && n.classList.contains("mgn-inline"); n = n.nextSibling) after.push(n.firstChild.getAttribute("data-note-id"));
  assert.deepEqual(after, ["n1", "n4", "n5"], "notes on one slot keep model order");
  column.setMode("column");
  win.flushFrames();
  assert.equal(root.querySelectorAll(".mgn-inline").length, 0);
  assert.equal(column.element.querySelectorAll(".mgn-note").length, 4);
  column.destroy();
});

test("without observers every box mounts and heights are read in the frame", () => {
  const { win, column, log } = setup({ ioMissing: true });
  column.setData({ notes: [note("n1", "a1"), note("n2", "a2")] });
  win.flushFrames();
  assert.deepEqual(log.filter((e) => e[0] === "mount").length, 2);
  column.destroy();
});

test("300 notes: placeholders only, nothing mounts until near", () => {
  const { win, root, column, log } = setup({ count: 300 });
  const notes = Array.from({ length: 300 }, (_, i) => note(`n${i}`, `a${i}`));
  const start = performance.now();
  column.setData({ notes });
  win.flushFrames();
  const ms = performance.now() - start;
  assert.equal(root.querySelectorAll(".mgn-note").length, 300);
  assert.equal(log.length, 0);
  for (let i = 0; i < 5; i += 1) win.intersect(boxOf(root, `n${i}`), true);
  assert.equal(column.stats().mounted, 5);
  assert.ok(ms < 200, `fake DOM build took ${ms.toFixed(1)} ms`);
  column.destroy();
});

test("destroy restores the page: no nodes, listeners, timers, frames or observers", () => {
  const win = createFakeWindow();
  const root = win.document.createElement("div");
  win.document.body.append(root);
  const before = snapshot(root);
  const listeners = win.listenerCount();
  const disposed = [];
  const column = createColumn({
    root,
    scroller: null,
    geometry: { yOf: () => 10, rectsOf: () => [{ x: 0, y: 10, w: 10, h: 10 }], onChange: () => () => disposed.push("geo") },
    host: { mountNote: (id) => () => disposed.push(id) },
  });
  column.setData({ notes: [note("n1", "a1"), note("n2", "a2")] });
  win.flushFrames();
  win.intersectAll(true);
  column.startPick("n1");
  root.querySelector(".mgn-chip__label").click();
  column.relayout();
  column.destroy();
  column.destroy();
  assert.deepEqual(snapshot(root), before);
  assert.equal(win.listenerCount(), listeners);
  assert.equal(win.pendingTimers(), 0);
  assert.equal(win.pendingFrames(), 0);
  assert.equal(win.resizeObservers.size, 0);
  assert.equal(win.intersectionObservers.size, 0);
  assert.deepEqual(disposed.sort(), ["geo", "n1", "n2"]);
});

test("owner marker: the column refuses inside another owner's element", () => {
  const win = createFakeWindow();
  const root = win.document.createElement("div");
  win.document.body.append(root);
  markOwner(win.document.body, "plexus-diagram");
  assert.deepEqual(createColumn({ root, owner: "roam-margin-notes" }), { ok: false, reason: "owned", owner: "plexus-diagram" });
  assert.equal(root.childNodes.length, 0);
  const own = createColumn({ root, owner: "plexus-diagram", scroller: null });
  assert.equal(own.ok, true);
  own.destroy();
});

test("two roots on one page, and a column plus a chips-only host sharing one root", () => {
  const a = setup();
  const otherRoot = a.doc.createElement("div");
  a.doc.body.append(otherRoot);
  const b = createColumn({ root: otherRoot, scroller: null, geometry: a.geometry, host: a.host });
  a.column.setData({ notes: [note("n1", "a1")] });
  b.setData({ notes: [note("m1", "a2")] });
  a.win.flushFrames();
  assert.equal(a.root.querySelectorAll(".mgn-note").length, 1);
  assert.equal(otherRoot.querySelectorAll(".mgn-note").length, 1);
  const chips = createChips(a.article, { links: [{ label: "about", target: "x" }] });
  assert.equal(a.root.querySelectorAll("svg").length, 1, "one layer per root");
  a.column.destroy();
  assert.equal(otherRoot.querySelectorAll(".mgn-note").length, 1, "other root untouched");
  assert.ok(chips.element.isConnected);
  chips.destroy();
  b.destroy();
});

function ownedSetup(owner) {
  const win = createFakeWindow();
  const doc = win.document;
  const pane = doc.createElement("div");
  const root = doc.createElement("div");
  root._rect = { left: 0, top: 0, width: 1000, height: 800 };
  pane.append(root);
  doc.body.append(pane);
  markOwner(pane, "plexus-diagram");
  const anchors = new Map([["a1", { x: 40, y: 100, w: 300, h: 18 }]]);
  const log = [];
  const geometry = {
    rectsOf: (id) => (anchors.has(id) ? [anchors.get(id)] : []),
    yOf: (id) => anchors.get(id)?.y ?? null,
    anchorAt: () => null,
    onChange: () => () => {},
  };
  const host = {
    mountNote: () => null,
    relabel: (noteId, link, label) => log.push(["relabel", noteId, link.label, label]),
    labels: () => ["about", "supports", "contradicts"],
    checkLabel: (l) => (String(l).trim() ? { ok: true, label: String(l).trim() } : { ok: false, reason: "empty" }),
  };
  const column = createColumn({ root, owner, geometry, host, scroller: null });
  return { win, root, column, log };
}

test("owner marker: a column whose host marked its pane still gets link chips, the label editor and pick", () => {
  const { win, root, column, log } = ownedSetup("plexus-diagram");
  assert.equal(column.ok, true);
  column.setData({ notes: [note("n1", "a1")] });
  win.flushFrames();
  win.intersectAll(true);
  const box = boxOf(root, "n1");
  assert.equal(box.querySelectorAll(".mgn-chip").length, 1, "chip drawn for the note's link");
  box.querySelector(".mgn-chip__label").click();
  const input = root.querySelector(".mgn-editor__input");
  assert.ok(input, "label editor opens inside the owned pane");
  input.value = "contradicts";
  input.dispatchEvent(event("keydown", { key: "Enter" }));
  assert.deepEqual(log.at(-1), ["relabel", "n1", "about", "contradicts"]);
  assert.equal(column.pick.ok, true);
  column.destroy();
});

test("owner marker: a column created with the wrong owner inside a marked pane is refused", () => {
  const { column } = ownedSetup("roam-margin-notes");
  assert.deepEqual(column, { ok: false, reason: "owned", owner: "plexus-diagram" });
});
