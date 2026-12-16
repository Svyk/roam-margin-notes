import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event } from "./fake-dom.js";
import { createStore, teaStore } from "./fixtures/page-store.js";
import { renderBlock, renderStore } from "./fixtures/roam-dom.js";
import { createData } from "../src/page/data.js";
import { createOverlay, OWNER } from "../src/page/overlay.js";
import { HOST_CLASS, containersIn, createDecorator, firstWords, mayHoldLinks } from "../src/page/decorate.js";
import { highlightColor, pdfColorOf, PDF_COLORS } from "../src/page/colors.js";
import { linkKids, toProbes } from "../src/page/roam-host.js";

function setup() {
  const win = createFakeWindow();
  const doc = win.document;
  const store = teaStore();
  const rendered = renderStore(doc, store, "pg");
  const data = createData(store.host);
  const overlay = createOverlay(doc);
  const toasts = [];
  const opened = [];
  const roam = {
    ui: {
      rightSidebar: { addWindow: (a) => { opened.push(["sidebar", a]); } },
      mainWindow: { openBlock: (a) => { opened.push(["main", a]); } },
    },
  };
  const deco = createDecorator({ doc, data, overlay, owner: OWNER, roam, toast: (m) => toasts.push(m), observe: false });
  data.onWrite((uid) => deco.refresh([uid]));
  return { win, doc, store, rendered, data, overlay, toasts, opened, deco };
}

const chipsIn = (input) => {
  const host = input.children.find((c) => c.classList.contains(HOST_CLASS));
  return host ? host.querySelectorAll(".mgn-chip") : null;
};
const texts = (lis) => lis.map((li) => li.querySelectorAll("button, span").filter((b) => !b.classList.contains("mgn-chip__where") && !b.classList.contains("mgn-chip__text")).map((b) => b.textContent).join("|"));
const settle = () => new Promise((r) => setImmediate(r));

test("scan: chips on notes only; one probe for every rendered block", () => {
  const t = setup();
  t.deco.start();
  assert.deepEqual(t.store.calls.filter((c) => c[0] === "probe"), [["probe", t.rendered.size]]);
  const bridge = chipsIn(t.rendered.get("bridge").input);
  assert.deepEqual(texts(bridge), [
    "contradicts|Green tea is picked young, so…|×",
    "supports|Black tea is left to oxidise.…|×",
    "supports|Steep for three minutes, no more.|×",
    "see also|Black tea is left to oxidise.…|×",
    "questions|the leaves keep their colour|×",
    "about|Steep for three minutes, no more.|×",
  ]);
  assert.deepEqual(texts(chipsIn(t.rendered.get("under").input)), ["on|Black tea is left to oxidise.…"]);
  for (const uid of ["tea1", "tea2", "hl1", "prose", "b1", "b6", "b7"]) assert.equal(chipsIn(t.rendered.get(uid).input), null, uid);
  const host = t.rendered.get("bridge").input.children.find((c) => c.classList.contains(HOST_CLASS));
  assert.equal(host.getAttribute("data-mgn-owner"), OWNER);
  assert.equal(host.getAttribute("contenteditable"), "false");
});

test("chips take the colour of the highlight they end on", () => {
  const t = setup();
  t.deco.start();
  const pdf = chipsIn(t.rendered.get("pdfnote").input)[0];
  assert.ok(pdf.classList.contains("rmn-chip--hl"));
  assert.equal(pdf.style.getPropertyValue("--mgn-chip-hl"), PDF_COLORS.yellow);
  const bridge = chipsIn(t.rendered.get("bridge").input);
  assert.equal(bridge[2].style.getPropertyValue("--mgn-chip-hl"), PDF_COLORS.yellow);
  assert.equal(bridge[0].classList.contains("rmn-chip--hl"), false, "a whole plain block has no colour");
  assert.equal(pdfColorOf("x #[[h/blue]]"), PDF_COLORS.blue);
  const icon = t.doc.createElement("span");
  icon.className = "rm-pdf-highlight-color-icon";
  icon.style.setProperty("--rm-highlight-color", "#abcdef");
  t.rendered.get("hl1").input.prepend(icon);
  t.deco.refresh(["pdfnote"]);
  assert.equal(chipsIn(t.rendered.get("pdfnote").input)[0].style.getPropertyValue("--mgn-chip-hl"), "#abcdef", "Roam's own colour when the highlight is on screen");
  assert.equal(highlightColor("a #c:green^^tea leaves^^ b", "tea leaves"), "green");
  assert.equal(highlightColor("a ^^tea leaves^^ b", "tea leaves"), null);
});

test("an added container is decorated in the same call; added text and spans cost no probe", () => {
  const t = setup();
  t.deco.start();
  t.store.calls.length = 0;
  const span = t.doc.createElement("span");
  t.doc.body.append(span);
  t.deco.handle([{ type: "childList", addedNodes: [span, t.doc.createTextNode("x")] }]);
  assert.equal(t.store.calls.length, 0);
  t.store.add("tea1", { uid: "n1", string: "Colour holds because heat stops the enzymes", children: [{ uid: "n1a", string: "about:: ((tea2))" }] });
  const kids = t.rendered.get("tea1").kids;
  const { container, input } = renderBlock(t.doc, kids, "n1", t.store.stringOf("n1"));
  renderBlock(t.doc, container.children[1], "n1a", "about:: ((tea2))");
  t.deco.handle([{ type: "childList", addedNodes: [container] }]);
  assert.deepEqual(t.store.calls, [["probe", 2]]);
  assert.deepEqual(texts(chipsIn(input)), ["about|Black tea is left to oxidise.…|×"]);
});

test("chips come back when Roam puts the view div back after an edit, and on every view of the note", () => {
  const t = setup();
  t.deco.start();
  const { row, input } = t.rendered.get("bridge");
  input.remove();
  const view = t.doc.createElement("div");
  view.className = "rm-block__input rm-block__input--view roam-block";
  view.append("Arch bridges push outward, like the second argument");
  row.append(view);
  t.deco.handle([{ type: "childList", addedNodes: [view] }]);
  assert.equal(chipsIn(view).length, 6);
  assert.equal(t.deco.hosts().filter((h) => h.uid === "bridge").length, 1, "the detached host was pruned");
  const sidebar = t.doc.createElement("div");
  t.doc.body.append(sidebar);
  const again = renderBlock(t.doc, sidebar, "bridge", t.store.stringOf("bridge"), { windowId: "sidebar-1" });
  t.deco.handle([{ type: "childList", addedNodes: [sidebar] }]);
  assert.equal(chipsIn(again.input).length, 6);
  assert.equal(chipsIn(view).length, 6);
});

test("an edited child under a note refreshes the note's chips", async () => {
  const t = setup();
  t.deco.start();
  await t.store.host.update({ uid: "b1", string: "contradicts:: ((tea2))" });
  const b1 = t.rendered.get("b1");
  const view = b1.input;
  view.remove();
  b1.row.append(view);
  t.deco.handle([{ type: "childList", addedNodes: [view] }]);
  assert.match(texts(chipsIn(t.rendered.get("bridge").input))[0], /^contradicts\|Black tea/);
});

test("rename: the label editor opens in the overlay with page labels first; commit relabels and redraws", async () => {
  const t = setup();
  t.deco.start();
  const label = chipsIn(t.rendered.get("bridge").input)[0].querySelector(".mgn-chip__label");
  label.click();
  const ed = t.overlay.root.querySelector(".mgn-editor");
  assert.ok(ed, "editor open in the overlay");
  const options = ed.querySelectorAll(".mgn-editor__option").map((o) => o.textContent);
  assert.deepEqual(options.slice(0, 3), ["supports", "see also", "questions"]);
  const input = ed.querySelector("input");
  input.value = "refutes";
  input.dispatchEvent(event("keydown", { key: "Enter" }));
  await settle();
  assert.equal(t.store.blocks.has("b1"), false, "the core relabels by moving the reference to a block of the new name");
  assert.ok(t.store.childrenOf("bridge").some((u) => t.store.stringOf(u) === "refutes:: ((tea1))"));
  assert.ok(texts(chipsIn(t.rendered.get("bridge").input)).includes("refutes|Green tea is picked young, so…|×"));
  assert.equal(t.deco.suggestions().includes("refutes"), true);
});

test("the parent link's fixed label takes a label: it writes the attribute under the note", async () => {
  const t = setup();
  t.deco.start();
  const fixed = chipsIn(t.rendered.get("under").input)[0].querySelector(".mgn-chip__label--fixed");
  assert.equal(fixed.getAttribute("role"), "button");
  assert.equal(fixed.getAttribute("tabindex"), "0");
  fixed.click();
  const input = t.overlay.root.querySelector(".mgn-editor input");
  assert.equal(input.value, "");
  input.value = "contradicts";
  input.dispatchEvent(event("keydown", { key: "Enter" }));
  await settle();
  assert.deepEqual(t.store.childrenOf("under").map((u) => t.store.stringOf(u)), ["contradicts:: ((tea2))"]);
  assert.deepEqual(texts(chipsIn(t.rendered.get("under").input)), ["contradicts|Black tea is left to oxidise.…|×"]);
});

test("unlink removes the link, never the note; a missing target shows as missing and can be removed", async () => {
  const t = setup();
  t.deco.start();
  chipsIn(t.rendered.get("bridge").input)[0].querySelector(".mgn-chip__x").click();
  await settle();
  assert.equal(t.store.blocks.has("b1"), false);
  assert.equal(t.store.blocks.has("bridge"), true);
  assert.equal(chipsIn(t.rendered.get("bridge").input).length, 5);

  t.store.add("pg", { uid: "lost", string: "A note on a deleted paragraph", children: [{ uid: "lost1", string: "about:: ((gone12345))" }] });
  const r = renderBlock(t.doc, t.doc.body, "lost", t.store.stringOf("lost"));
  t.deco.handle([{ type: "childList", addedNodes: [r.container] }]);
  const chip = chipsIn(r.input)[0];
  assert.ok(chip.classList.contains("mgn-chip--missing"));
  chip.querySelector(".mgn-chip__x").click();
  await settle();
  assert.deepEqual(t.store.childrenOf("lost"), []);
  assert.equal(chipsIn(r.input), null, "no links, no chips");
  assert.equal(t.store.blocks.has("lost"), true);
});

test("open: a shown target scrolls into view; Shift opens it in the sidebar; an unseen one opens in the main window", () => {
  const t = setup();
  t.deco.start();
  const chips = chipsIn(t.rendered.get("bridge").input);
  chips[0].querySelector(".mgn-chip__target").click();
  assert.equal(t.rendered.get("tea1").container._scrolledIntoView, 1);
  chips[1].querySelector(".mgn-chip__target").dispatchEvent(event("click", { shiftKey: true }));
  assert.deepEqual(t.opened, [["sidebar", { window: { type: "block", "block-uid": "tea2" } }]]);
  t.rendered.get("tea2").container.remove();
  chips[1].querySelector(".mgn-chip__target").click();
  assert.deepEqual(t.opened[1], ["main", { block: { uid: "tea2" } }]);
});

test("chips never mount inside another extension's surface; destroy removes every host", () => {
  const t = setup();
  const other = t.doc.createElement("div");
  other.setAttribute("data-mgn-owner", "plexus-diagram");
  t.doc.body.append(other);
  const r = renderBlock(t.doc, other, "bridge", t.store.stringOf("bridge"), { windowId: "diagram" });
  t.deco.start();
  assert.equal(chipsIn(r.input), null);
  assert.ok(chipsIn(t.rendered.get("bridge").input));
  t.deco.destroy();
  assert.equal(t.doc.body.querySelectorAll(`.${HOST_CLASS}`).length, 0);
});

test("helpers: first words, probe rule, containers in an added node", () => {
  assert.equal(firstWords("One [[two]] three four five six seven"), "One two three four five six…");
  assert.equal(firstWords("Steep well. #h/red"), "Steep well.");
  assert.equal(mayHoldLinks({ attrKids: true, parent: null }), true);
  assert.equal(mayHoldLinks({ attrKids: false, parent: { viewType: "side", page: false } }), true);
  assert.equal(mayHoldLinks({ attrKids: false, parent: { viewType: "", page: true } }), false);
  assert.equal(mayHoldLinks(null), false);
  const win = createFakeWindow();
  const doc = win.document;
  const wrap = doc.createElement("div");
  const a = renderBlock(doc, wrap, "a", "x");
  renderBlock(doc, a.kids, "b", "y");
  const out = new Set();
  containersIn(wrap, out);
  assert.equal(out.size, 2);
  const host = doc.createElement("div");
  host.className = HOST_CLASS;
  host.append(doc.createElement("div"));
  const none = new Set();
  containersIn(host, none);
  assert.equal(none.size, 0);
});

test("task rows with Better Tasks attributes cost no note read on render; every link shape in the contract is still found", () => {
  const win = createFakeWindow();
  const doc = win.document;
  const store = createStore();
  const rows = [];
  for (let i = 0; i < 200; i += 1) {
    rows.push({ uid: `task${i}`, string: `{{[[TODO]]}} Sweep the bridge deck, section ${i}`, children: [
      { uid: `task${i}d`, string: "BT_attrDue:: [[December 20th, 2026]]" },
      { uid: `task${i}p`, string: "BT_attrProject:: [[Bridge Upkeep]]" },
      { uid: `task${i}r`, string: "BT_attrBlocked:: ((tea1))" },
    ] });
  }
  const shapes = [
    { uid: "tail", string: "Tail", children: [{ uid: "tail1", string: "supports:: ((tea1))" }] },
    { uid: "bare", string: "Bare", children: [{ uid: "bare1", string: "see also::", children: [{ uid: "bare2", string: "((tea1))" }] }] },
    { uid: "meta", string: "Meta", children: [{ uid: "meta1", string: "roam/meta::", children: [{ uid: "meta2", string: "about:: ((tea1))" }] }] },
    { uid: "metabare", string: "Meta bare", children: [{ uid: "mb1", string: "roam/meta::", children: [{ uid: "mb2", string: "see also::", children: [{ uid: "mb3", string: "((tea1))" }] }] }] },
    { uid: "span", string: "Span", children: [{ uid: "span1", string: "questions:: ((tea1))", children: [{ uid: "span2", string: "quote:: green leaves" }] }] },
    { uid: "words", string: "Words only", children: [{ uid: "words1", string: "kind:: [[Tea]] and steeping" }] },
  ];
  store.page("pg", [{ uid: "tea1", string: "Green tea keeps ^^green leaves^^." }, ...rows, ...shapes]);
  const rendered = renderStore(doc, store, "pg");
  const data = createData(store.host);
  const deco = createDecorator({ doc, data, overlay: createOverlay(doc), owner: OWNER, observe: false });
  deco.start();
  assert.equal(store.reads.probe, 1);
  const notes = deco.notes();
  for (const uid of ["tail", "bare", "meta", "metabare", "span"]) assert.ok(notes.includes(uid), uid);
  assert.ok(!notes.some((u) => u.startsWith("task") || u === "words"));
  // The roam/meta:: blocks are read too (their own children hold a link); no task row is.
  assert.equal(store.reads.tree, 7, "one note read per candidate, none for the 200 task rows");
  assert.equal(store.reads.block, 7);
  for (const uid of ["tail", "bare", "meta", "metabare", "span"]) assert.ok(chipsIn(rendered.get(uid).input), uid);
  assert.equal(chipsIn(rendered.get("task0").input), null);
  assert.equal(linkKids([{ string: "BT_attrDue:: ((tea1))" }]), false);
  assert.equal(linkKids([{ string: "quote:: ((tea1))" }]), false);
  assert.equal(linkKids([{ string: "note:: tea", children: [{ string: "more", children: [{ string: "((tea1))" }] }] }]), true);
  // The Roam pull shape for the same rule.
  const raw = (string, kids = []) => ({ ":block/string": string, ":block/children": kids });
  const [task, meta] = toProbes([
    { ":block/uid": "t", ":block/string": "x", ":block/children": [raw("BT_attrDue:: [[December 20th, 2026]]"), raw("BT_attrProject:: [[Bridge Upkeep]]")] },
    { ":block/uid": "m", ":block/string": "x", ":block/children": [raw("roam/meta::", [raw("see also::", [raw("((tea1))")])])] },
  ]);
  assert.equal(task.attrKids, false);
  assert.equal(meta.attrKids, true);
});

test("PDF highlight colours are Roam's own six, by tag name", () => {
  const roam = { yellow: "#ffea85", red: "#f8b6a8", green: "#a7e8c8", blue: "#c3effc", purple: "#eadbf6", orange: "#facd9a" };
  assert.deepEqual(PDF_COLORS, roam);
  for (const [name, value] of Object.entries(roam)) assert.equal(pdfColorOf(`steeped leaves #h/${name}`), value, name);
});
