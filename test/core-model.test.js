import { test } from "node:test";
import assert from "node:assert/strict";
import { anchorId, buildMargin } from "../src/core/index.js";
import { ob } from "./fixtures/notes.js";

test("anchorId: block uid alone, or uid plus a stable hash of the normalised quote", () => {
  assert.equal(anchorId("hl1"), "hl1");
  assert.equal(anchorId("hl1", null), "hl1");
  assert.equal(anchorId("hl1", "   "), "hl1");
  const a = anchorId("hl1", "the wide cup");
  assert.match(a, /^hl1~[0-9a-z]+$/);
  assert.equal(anchorId("hl1", "  the  wide\ncup "), a);
  assert.equal(anchorId("hl1", "the “wide” cup"), anchorId("hl1", "the \"wide\" cup"));
  assert.notEqual(anchorId("hl1", "the tall pot"), a);
  assert.notEqual(anchorId("hl2", "the wide cup"), a);
});

test("buildMargin: notes in order of their first anchor, then uid; links mark anchor or elsewhere", () => {
  const anchors = [{ uid: "hl1" }, { uid: "hl2" }, { uid: "hl3" }];
  const notes = [
    ob("nB", "about the third", [ob("b1", "about:: ((hl3))")]),
    ob("nC", "about the first and elsewhere", [ob("c1", "supports:: ((hl1)) ((far))")]),
    ob("nA", "also the first", [ob("a1", "about:: ((hl1))")]),
    ob("nZ", "nothing here", [ob("z1", "about:: ((far))")]),
    ob("nP", "plain note"),
  ];
  const m = buildMargin({ anchors, notes });
  assert.deepEqual(m.notes.map((n) => [n.uid, n.first, n.anchors]), [
    ["nA", 0, ["hl1"]], ["nC", 0, ["hl1"]], ["nB", 2, ["hl3"]], ["nP", null, []], ["nZ", null, []],
  ]);
  const nC = m.notes[1];
  assert.deepEqual(nC.links.map((l) => [l.target, l.anchorId, l.elsewhere, l.implicit]), [["hl1", "hl1", false, false], ["far", null, true, false]]);
  assert.deepEqual([...m.byAnchor.keys()], ["hl1", "hl2", "hl3"]);
  assert.deepEqual(m.byAnchor.get("hl1").map((e) => e.note), ["nA", "nC"]);
  assert.deepEqual(m.byAnchor.get("hl2"), []);
  assert.equal(m.notes[0].node, notes[2]);
});

test("buildMargin: quoted links land on their span anchor, else the block anchor", () => {
  const anchors = [{ uid: "blk", quote: "first words" }, { uid: "blk" }, { uid: "solo", quote: "only span" }];
  const notes = [
    ob("n1", "x", [ob("a", "about:: ((blk))", [ob("aq", "quote:: first  words")])]),
    ob("n2", "x", [ob("b", "about:: ((blk))", [ob("bq", "quote:: other words")])]),
    ob("n3", "x", [ob("c", "about:: ((blk))")]),
    ob("n4", "x", [ob("d", "about:: ((solo))")]),
    ob("n5", "x", [ob("e", "about:: ((solo))", [ob("eq", "quote:: missing span")])]),
  ];
  const m = buildMargin({ anchors, notes });
  const span = anchorId("blk", "first words");
  const at = Object.fromEntries(m.notes.map((n) => [n.uid, n.links.map((l) => l.anchorId)]));
  assert.deepEqual(at, { n1: [span], n2: ["blk"], n3: ["blk"], n4: [anchorId("solo", "only span")], n5: [null] });
  assert.deepEqual(m.notes.map((n) => n.uid), ["n1", "n2", "n3", "n4", "n5"]);
});

test("buildMargin: a child of an anchor gets one implicit link unless it already links there", () => {
  const anchors = [{ uid: "hl1" }, { uid: "hl2" }];
  const notes = [
    { ...ob("k1", "a comment under the highlight"), parent: "hl2" },
    { ...ob("k2", "linked too", [ob("x", "contradicts:: ((hl2))")]), parent: "hl2" },
    { ...ob("k3", "links elsewhere", [ob("y", "about:: ((hl1))")]), parent: "hl2" },
    { ...ob("k4", "under a non-anchor"), parent: "other" },
  ];
  const m = buildMargin({ anchors, notes });
  const k = Object.fromEntries(m.notes.map((n) => [n.uid, n.links.map((l) => [l.label, l.target, l.form, l.implicit, l.anchorId])]));
  assert.deepEqual(k.k1, [["", "hl2", "parent", true, "hl2"]]);
  assert.deepEqual(k.k2, [["contradicts", "hl2", "tail", false, "hl2"]]);
  assert.deepEqual(k.k3, [["", "hl2", "parent", true, "hl2"], ["about", "hl1", "tail", false, "hl1"]]);
  assert.deepEqual(k.k4, []);
  assert.deepEqual(m.notes.map((n) => n.uid), ["k3", "k1", "k2", "k4"]);
  assert.deepEqual(m.byAnchor.get("hl2").map((e) => e.note), ["k3", "k1", "k2"]);
});

test("buildMargin: implicit link to a block that only has span anchors uses the first span", () => {
  const anchors = [{ uid: "hl1", quote: "a" }, { uid: "hl1", quote: "b" }];
  const m = buildMargin({ anchors, notes: [{ ...ob("k", "x"), parent: "hl1" }] });
  assert.equal(m.notes[0].links[0].anchorId, anchorId("hl1", "a"));
});

test("buildMargin: pass-through names, duplicate anchors and notes, empty input", () => {
  const anchors = [{ uid: "hl1" }, { uid: "hl1" }, null, { quote: "x" }];
  const note = ob("n", "x", [ob("h", "hidden::", [ob("h1", "about:: ((hl1))")])]);
  const m = buildMargin({ anchors, notes: [note, note], passThrough: ["hidden"] });
  assert.equal(m.notes.length, 1);
  assert.equal(m.notes[0].links[0].meta, true);
  assert.deepEqual([...m.byAnchor.keys()], ["hl1"]);
  assert.deepEqual(buildMargin(), { notes: [], byAnchor: new Map() });
});
