import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event } from "./fake-dom.js";
import { anchorId, buildMargin, checkLabel } from "../src/core/index.js";
import { createColumn, openLabelEditor, LABEL_MESSAGES } from "../src/kit/index.js";
import { ob } from "./fixtures/notes.js";

// Anchors: an essay on tea (three blocks, one with a span) and a note on bridges.
const SPAN = anchorId("tea2", "steep for three minutes");
const ANCHORS = [{ uid: "tea1" }, { uid: "tea2", quote: "steep for three minutes" }, { uid: "tea2" }, { uid: "tea3" }];
const NOTES = [
  { ...ob("bridge", "Arch bridges push outward", [ob("b1", "supports:: ((tea3))")]) },
  ob("kettle", "Kettles differ", [ob("k1", "about:: ((tea1))"), ob("k2", "supports:: ((tea1))")]),
  ob("timing", "Timing matters", [ob("t1", "about:: ((tea2))", [ob("t1q", "quote:: steep for three minutes")]), ob("t2", "about:: ((tea2))")]),
  { ...ob("under", "A comment under the second paragraph"), parent: "tea2" },
  ob("far", "Points off page", [ob("f1", "about:: ((tea3))"), ob("f2", "about:: ((nowhere))")]),
];

function setup() {
  const win = createFakeWindow();
  const doc = win.document;
  const root = doc.createElement("div");
  root._rect = { left: 0, top: 0, width: 1000, height: 800 };
  doc.body.append(root);
  const ys = { tea1: 0, [SPAN]: 100, tea2: 100, tea3: 300 };
  const geometry = {
    rectsOf: (id) => (id in ys ? [{ x: 40, y: ys[id], w: 300, h: 18 }] : []),
    yOf: (id) => ys[id] ?? null,
    anchorAt: () => null,
    onChange: () => () => {},
    inlineSlot: () => null,
  };
  const host = {
    mountNote: (id, el) => { el.append(doc.createElement("textarea")); return () => {}; },
    link() {}, unlink() {}, relabel() {}, open() {},
    labels: () => ["about", "supports"],
    checkLabel,
  };
  const column = createColumn({ root, geometry, host, scroller: null });
  const model = buildMargin({ anchors: ANCHORS, notes: NOTES });
  column.setData(model);
  win.flushFrames();
  win.intersectAll(true);
  return { win, doc, root, column, model };
}

const boxOf = (root, id) => root.querySelectorAll(".mgn-note").find((b) => b.getAttribute("data-note-id") === id);

test("notesOf returns note uids from the core's byAnchor, once each, for block and span anchors", () => {
  const { column, model } = setup();
  assert.deepEqual(model.byAnchor.get("tea1").map((e) => e.note), ["kettle", "kettle"], "the core lists a double link twice");
  assert.deepEqual(column.notesOf("tea1"), ["kettle"]);
  assert.deepEqual(column.notesOf(SPAN), ["timing"]);
  assert.deepEqual(column.notesOf("tea2"), ["timing", "under"]);
  assert.deepEqual(column.notesOf("tea3"), ["bridge", "far"]);
  assert.deepEqual(column.notesOf("none"), []);
  column.destroy();
});

test("hoverAnchor returns those ids and lights the boxes", () => {
  const { root, column } = setup();
  assert.deepEqual(column.hoverAnchor("tea2"), ["timing", "under"]);
  assert.ok(boxOf(root, "timing").classList.contains("mgn-note--lit"));
  assert.ok(boxOf(root, "under").classList.contains("mgn-note--lit"));
  assert.ok(!boxOf(root, "kettle").classList.contains("mgn-note--lit"));
  column.hoverAnchor(null);
  assert.ok(!boxOf(root, "timing").classList.contains("mgn-note--lit"));
  column.destroy();
});

test("column order equals the core's notes order", () => {
  const { root, column, model } = setup();
  const order = root.querySelectorAll(".mgn-note").map((b) => b.getAttribute("data-note-id"));
  assert.deepEqual(order, model.notes.map((n) => n.uid));
  assert.deepEqual(order, ["kettle", "timing", "under", "bridge", "far"]);
  column.destroy();
});

test("a note with two links to one anchor shows both chips but sits on the anchor once", () => {
  const { root, column } = setup();
  assert.equal(boxOf(root, "kettle").querySelectorAll(".mgn-chip").length, 2);
  assert.deepEqual(column.notesOf("tea1"), ["kettle"]);
  column.destroy();
});

test("implicit child link shows the fixed on chip, explicit links a label button and a x", () => {
  const { root, column } = setup();
  const [chip] = boxOf(root, "under").querySelectorAll(".mgn-chip");
  assert.ok(chip.classList.contains("mgn-chip--implicit"));
  assert.equal(chip.querySelector(".mgn-chip__label--fixed").textContent, "on");
  assert.equal(chip.querySelectorAll("button.mgn-chip__label").length, 0);
  assert.equal(chip.querySelectorAll(".mgn-chip__x").length, 0);
  const [explicit] = boxOf(root, "bridge").querySelectorAll(".mgn-chip");
  assert.equal(explicit.querySelectorAll("button.mgn-chip__label").length, 1);
  assert.equal(explicit.querySelectorAll(".mgn-chip__x").length, 1);
  column.destroy();
});

test("a link to a block that is not an anchor shows the elsewhere chip and gives the note no anchor", () => {
  const { root, column, model } = setup();
  const far = model.notes.find((n) => n.uid === "far");
  assert.equal(far.links[1].elsewhere, true);
  assert.equal(far.links[1].anchorId, null);
  assert.deepEqual(far.anchors, ["tea3"]);
  const [placed, chip] = boxOf(root, "far").querySelectorAll(".mgn-chip");
  assert.ok(!placed.classList.contains("mgn-chip--elsewhere"));
  assert.ok(chip.classList.contains("mgn-chip--elsewhere"));
  assert.equal(chip.querySelectorAll(".mgn-chip__where").length, 1);
  assert.deepEqual(column.notesOf("nowhere"), []);
  column.destroy();
});

test("every reason the core's checkLabel returns has a kit message", () => {
  const reasons = {
    empty: checkLabel("  "),
    "line-break": checkLabel("a\nb"),
    "has-colons": checkLabel("a:b"),
    "too-long": checkLabel("x".repeat(61)),
    reserved: checkLabel("quote"),
    "pass-through": checkLabel("roam/meta"),
    invalid: checkLabel("[[open"),
  };
  for (const [reason, result] of Object.entries(reasons)) {
    assert.equal(result.ok, false, reason);
    assert.equal(result.reason, reason);
    assert.equal(typeof LABEL_MESSAGES[reason], "string", `message for ${reason}`);
  }
  assert.equal(LABEL_MESSAGES["has-colons"], "A label cannot contain a colon.");
  assert.equal(LABEL_MESSAGES.invalid, "Roam would not read that as an attribute name.");
});

test("label editor with the core's checkLabel stays open on a colon and commits supports", () => {
  const win = createFakeWindow();
  const doc = win.document;
  const root = doc.createElement("div");
  root._rect = { left: 0, top: 0, width: 800, height: 600 };
  const chip = doc.createElement("button");
  chip._rect = { left: 10, top: 10, width: 60, height: 16 };
  root.append(chip);
  doc.body.append(root);
  const commits = [];
  const ed = openLabelEditor({ root, anchor: chip, checkLabel, onCommit: (l) => commits.push(l) });
  const enter = (value) => { ed.input.value = value; ed.input.dispatchEvent(event("input")); ed.input.dispatchEvent(event("keydown", { key: "Enter" })); };
  enter("a:b");
  assert.equal(ed.open, true);
  assert.equal(ed.input.getAttribute("aria-invalid"), "true");
  assert.equal(ed.element.querySelector(".mgn-editor__msg").textContent, "A label cannot contain a colon.");
  enter("supports");
  assert.deepEqual(commits, ["supports"]);
  assert.equal(ed.open, false);
});
