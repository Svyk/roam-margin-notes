import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event } from "./fake-dom.js";
import { teaStore } from "./fixtures/page-store.js";
import { renderStore } from "./fixtures/roam-dom.js";
import { createData } from "../src/page/data.js";
import { createOverlay, OWNER } from "../src/page/overlay.js";
import { createDecorator, HOST_CLASS } from "../src/page/decorate.js";
import { anchorGroups, anchorRects, createHover, pdfHighlightView, POPOVER_MS, typing } from "../src/page/hover.js";

function setup({ hover = true } = {}) {
  const win = createFakeWindow();
  const doc = win.document;
  win.innerWidth = 1200;
  win.innerHeight = 900;
  const store = teaStore();
  const rendered = renderStore(doc, store, "pg");
  // Give every rendered block its own place on screen.
  let y = 10;
  for (const [, r] of rendered) {
    r.input._rect = { left: 40, top: y, width: 400, height: 20 };
    for (const hl of r.input.querySelectorAll(".rm-highlight")) hl._rect = { left: 80, top: y, width: 60, height: 16 };
    y += 30;
  }
  const data = createData(store.host);
  const overlay = createOverlay(doc);
  const opened = [];
  const roam = { ui: { rightSidebar: { addWindow: (a) => opened.push(a) } } };
  let deco = null;
  const hov = createHover({ doc, data, overlay, owner: OWNER, roam, settings: () => ({ hover }), linksShown: (u) => deco.linksShown(u) });
  deco = createDecorator({ doc, data, overlay, owner: OWNER, roam, observe: false, onHover: (n, l, c) => hov.chip(n, l, c) });
  deco.start();
  return { win, doc, store, rendered, data, overlay, hov, deco, opened };
}

const lines = (t) => t.overlay.root.querySelectorAll("path.mgn-line");
const marks = (t) => t.overlay.root.querySelectorAll("rect.mgn-mark");
const chips = (t, uid) => t.rendered.get(uid).input.children.find((c) => c.classList.contains(HOST_CLASS)).querySelectorAll(".mgn-chip");

test("hovering a chip draws its line and outlines the quoted words; leaving clears", () => {
  const t = setup();
  const quoted = chips(t, "bridge")[4]; // questions -> tea1 "the leaves keep their colour"
  quoted.dispatchEvent(event("pointerover"));
  assert.equal(lines(t).length, 1);
  assert.equal(marks(t).length, 1);
  chips(t, "bridge")[0].dispatchEvent(event("pointerover")); // whole block: a line, no outline
  assert.equal(lines(t).length, 1);
  assert.equal(marks(t).length, 0);
  t.rendered.get("bridge").input.children.find((c) => c.classList.contains(HOST_CLASS)).querySelector(".mgn-chips").dispatchEvent(event("pointerleave", { bubbles: false }));
  assert.equal(lines(t).length, 0);
});

test("nothing is drawn while the user types, or when lines on hover is off", () => {
  const t = setup();
  const ta = t.doc.createElement("textarea");
  t.doc.body.append(ta);
  ta.focus();
  assert.equal(typing(t.doc, t.overlay.root), true);
  chips(t, "bridge")[4].dispatchEvent(event("pointerover"));
  assert.equal(lines(t).length, 0);
  ta.blur();
  const off = setup({ hover: false });
  chips(off, "bridge")[4].dispatchEvent(event("pointerover"));
  assert.equal(lines(off).length, 0);
});

test("hovering a highlight with notes draws lines to them, then opens a popover; choosing scrolls or opens in the sidebar", () => {
  const t = setup();
  const hl = t.rendered.get("tea1").input.querySelector(".rm-highlight");
  hl.dispatchEvent(event("pointerover"));
  assert.equal(lines(t).length, 1, "one note quotes these words");
  assert.equal(marks(t).length, 1);
  const timers = [...t.win._timers.values()].filter((x) => x.ms === POPOVER_MS);
  assert.equal(timers.length, 1);
  timers[0].cb();
  const pop = t.hov.popover;
  assert.ok(pop);
  assert.equal(pop.getAttribute("data-mgn-owner"), null, "lives in our overlay, which carries the owner");
  const items = pop.querySelectorAll(".rmn-pop__note");
  assert.deepEqual(items.map((b) => b.textContent), ["questions Arch bridges push outward, like the second argument"]);
  items[0].click();
  assert.equal(t.rendered.get("bridge").container._scrolledIntoView, 1);
  assert.equal(t.hov.popover, null);
  t.hov.openPop({ uid: "tea1", quote: "the leaves keep their colour", el: hl });
  t.hov.popover.querySelector(".rmn-pop__note").dispatchEvent(event("click", { shiftKey: true }));
  assert.deepEqual(t.opened, [{ window: { type: "block", "block-uid": "bridge" } }]);
});

test("a PDF highlight block with notes under it counts as a highlight; plain text and highlights without notes draw nothing", () => {
  const t = setup();
  t.hov.hoverAt(t.rendered.get("hl1").input);
  assert.ok(lines(t).length >= 2, "the note under it and the notes linking to it");
  t.hov.hoverAt(t.doc.body);
  assert.equal(lines(t).length, 0);
  const hl2 = t.rendered.get("tea2").input.querySelector(".rm-highlight");
  t.hov.hoverAt(hl2);
  assert.equal(lines(t).length, 0, "nobody quotes those words");
  t.hov.hoverAt(t.rendered.get("prose").input);
  assert.equal(lines(t).length, 0);
});

test("moving the pointer over ordinary blocks reads nothing from Roam; a PDF highlight block is still found", () => {
  const t = setup();
  t.store.resetReads();
  const plain = ["prose", "tea1", "bridge", "b1", "under"].map((u) => t.rendered.get(u).input);
  for (let i = 0; i < 100; i += 1) plain[i % plain.length].dispatchEvent(event("pointerover"));
  assert.equal(t.store.pulls(), 0, `100 pointerovers made ${JSON.stringify(t.store.reads)}`);
  assert.equal(lines(t).length, 0);
  t.rendered.get("hl1").input.querySelector(".rm-pdf-highlight-color-icon").dispatchEvent(event("pointerover"));
  assert.ok(lines(t).length >= 2, "the PDF highlight block's notes");
  assert.equal(pdfHighlightView(t.rendered.get("hl1").input), true);
  assert.equal(pdfHighlightView(t.rendered.get("prose").input), false);
  // A reference to a PDF highlight shows its dot inside another block: that block is not a PDF highlight.
  const ref = t.doc.createElement("span");
  ref.className = "rm-block-ref";
  const dot = t.doc.createElement("span");
  dot.className = "rm-pdf-highlight-color-icon";
  ref.append(dot);
  t.rendered.get("prose").input.append(ref);
  assert.equal(pdfHighlightView(t.rendered.get("prose").input), false);
});

test("Show links on this page draws every rendered note's lines, listens to scroll only while on", () => {
  const t = setup();
  const scrolls = () => t.doc._listeners.filter((l) => l.type === "scroll").length;
  assert.equal(scrolls(), 0);
  assert.equal(t.hov.toggleAll(), true);
  assert.ok(lines(t).length >= 8);
  assert.equal(scrolls(), 1);
  assert.equal(t.hov.toggleAll(), false);
  assert.equal(lines(t).length, 0);
  assert.equal(scrolls(), 0);
  t.hov.destroy();
  assert.equal(t.doc._listeners.filter((l) => l.type === "pointerover").length, 0);
});

test("Show links on this page: scroll frames read nothing from Roam; a new link is drawn after the decorator's next pass", async () => {
  const t = setup();
  t.hov.toggleAll(true);
  const before = lines(t).length;
  t.store.resetReads();
  for (let i = 0; i < 30; i += 1) {
    t.doc.dispatchEvent(event("scroll"));
    t.win.flushFrames();
  }
  assert.equal(t.store.pulls(), 0, `30 scroll frames made ${JSON.stringify(t.store.reads)}`);
  assert.equal(lines(t).length, before);
  // A link written in between: the decorator reads the note again, the next frame draws it.
  await t.data.link("under", { target: "tea1" });
  t.deco.refresh(["under"]);
  t.doc.dispatchEvent(event("scroll"));
  t.win.flushFrames();
  assert.equal(lines(t).length, before + 1);
});

test("anchorRects: quoted words, else the whole block; nothing for a block not on screen", () => {
  const t = setup();
  assert.equal(anchorRects(t.doc, "tea1", "the leaves keep their colour").length, 1);
  assert.equal(anchorRects(t.doc, "tea1", "words nobody highlighted")[0].w, 400);
  assert.deepEqual(anchorRects(t.doc, "nothere", null), []);
  const hl = t.rendered.get("tea1").input.querySelector(".rm-highlight");
  hl.getClientRects = () => [{ left: 80, top: 10, width: 60, height: 16 }, { left: 40, top: 30, width: 90, height: 16 }];
  assert.deepEqual(anchorGroups(t.doc, "tea1", "the leaves keep their colour").map((g) => g.length), [2], "a wrapped highlight is one group of two line boxes");
  chips(t, "bridge")[4].dispatchEvent(event("pointerover"));
  assert.equal(lines(t).length, 1, "one line to the highlight");
  assert.equal(marks(t).length, 2, "both line boxes outlined");
});
