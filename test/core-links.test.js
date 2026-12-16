import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLinks, sortedChildren, quoteOf, attrValues } from "../src/core/index.js";
import { b, ob, contractNote } from "./fixtures/notes.js";

const parity = JSON.parse(readFileSync(new URL("./fixtures/attr-parity.json", import.meta.url), "utf8"));
const brief = (links) => links.map((l) => [l.label, l.target, l.quote, l.attrUid, l.valueUid, l.form, l.index, l.meta]);

test("the contract example", () => {
  assert.deepEqual(brief(readLinks(contractNote())), [
    ["contradicts", "hl1", null, "c1", "c1", "tail", 0, false],
    ["supports", "hl2", null, "c2", "c2", "tail", 0, false],
    ["supports", "hl3", null, "c2", "c2", "tail", 1, false],
    ["see also", "hl4", null, "c3", "c3a", "child", 0, false],
    ["questions", "blk5", "the exact highlighted words", "c4", "c4", "tail", 0, false],
  ]);
});

test("links under roam/meta:: are meta; the meta block's own tail is inert", () => {
  const note = ob("n", "Tea cools faster in a wide cup", [
    ob("m", "roam/meta:: ((inert))", [ob("m1", "about:: ((a1))"), ob("m2", "see::", [ob("m2a", "((a2)) ((a3))")])]),
    ob("x", "about:: ((a4))"),
  ]);
  assert.deepEqual(brief(readLinks(note)), [
    ["about", "a1", null, "m1", "m1", "tail", 0, true],
    ["see", "a2", null, "m2", "m2a", "child", 0, true],
    ["see", "a3", null, "m2", "m2a", "child", 1, true],
    ["about", "a4", null, "x", "x", "tail", 0, false],
  ]);
});

test("a user pass-through list acts like roam/meta", () => {
  const note = ob("n", "x", [ob("h", "hidden::", [ob("h1", "about:: ((a1))")])]);
  assert.deepEqual(brief(readLinks(note, { passThrough: ["hidden"] })), [["about", "a1", null, "h1", "h1", "tail", 0, true]]);
  assert.deepEqual(brief(readLinks(note)), []);
});

test("pass-throughs nest four levels deep, no more", () => {
  const nest = (n, leaf) => (n === 0 ? leaf : ob(`p${n}`, "roam/meta::", [nest(n - 1, leaf)]));
  assert.equal(readLinks(ob("n", "x", [nest(4, ob("l", "about:: ((a1))"))])).length, 1);
  assert.equal(readLinks(ob("n", "x", [nest(5, ob("l", "about:: ((a1))"))])).length, 0);
});

test("a text tail is not a link; page refs and tags mixed in are ignored", () => {
  const note = ob("n", "A note on bridges", [
    ob("t1", "about:: the arch, mostly ((a0))"),
    ob("t2", "about:: ((a1)), ((a2))"),
    ob("t3", "about:: ((a3)) [[Bridges]] #span #[[Iron Works]]"),
    ob("t4", "about:: [[Bridges]]"),
  ]);
  assert.deepEqual(brief(readLinks(note)), [["about", "a3", null, "t3", "t3", "tail", 0, false]]);
});

test("a quote:: child is read as the quote, trimmed; blank quote is null", () => {
  const note = ob("n", "x", [
    ob("q1", "about:: ((a1))", [ob("q1q", "quote::   steep for three minutes  ")]),
    ob("q2", "about:: ((a2))", [ob("q2q", "quote::   ")]),
  ]);
  assert.deepEqual(readLinks(note).map((l) => l.quote), ["steep for three minutes", null]);
});

test("a quote:: child on a block with several refs narrows none of them", () => {
  const note = ob("n", "x", [ob("q", "about:: ((a1)) ((a2))", [ob("qq", "quote:: words")])]);
  assert.deepEqual(readLinks(note).map((l) => l.quote), [null, null]);
});

test("quote and BT_attr blocks on the note are not links", () => {
  const note = ob("n", "x", [ob("r1", "quote:: ((a1))"), ob("r2", "BT_attrProject:: ((a2))"), ob("r3", "[[about]]:: ((a3))")]);
  assert.deepEqual(brief(readLinks(note)), [["about", "a3", null, "r3", "r3", "tail", 0, false]]);
});

test("duplicate targets are reported once per occurrence with their index", () => {
  const note = ob("n", "x", [ob("d1", "about:: ((a1)) ((a1))"), ob("d2", "about:: ((a1))")]);
  assert.deepEqual(brief(readLinks(note)), [
    ["about", "a1", null, "d1", "d1", "tail", 0, false],
    ["about", "a1", null, "d1", "d1", "tail", 1, false],
    ["about", "a1", null, "d2", "d2", "tail", 0, false],
  ]);
});

test("children out of order are read by order", () => {
  const note = b("n", "x", [
    b("z", "about:: ((a3))", [], 2),
    b("x", "about:: ((a1))", [], 0),
    b("y", "see::", [b("y2", "((a2b))", [], 1), b("y1", "((a2a))", [], 0)], 1),
  ]);
  assert.deepEqual(readLinks(note).map((l) => l.target), ["a1", "a2a", "a2b", "a3"]);
});

test("unordered children keep input order, after numbered ones", () => {
  const note = b("n", "x", [b("u", "about:: ((u1))"), b("o", "about:: ((o1))", [], 0)]);
  assert.deepEqual(sortedChildren(note).map((c) => c.uid), ["o", "u"]);
  assert.deepEqual(sortedChildren({}), []);
});

test("a block with a tail and children: the tail wins, children are sub-content", () => {
  const note = ob("n", "x", [ob("k", "about:: ((a1))", [ob("k1", "((a2))"), ob("k2", "role:: ((a3))")])]);
  assert.deepEqual(brief(readLinks(note)), [["about", "a1", null, "k", "k", "tail", 0, false]]);
});

test("bare attribute: refs-only children are links; text, blank and attribute children are not", () => {
  const note = ob("n", "x", [ob("s", "see::", [
    ob("s1", "((a1))"), ob("s2", "plain text"), ob("s3", "role:: lead"), ob("s4", "[[Page]] ((a2)) #.cls"), ob("s5", ""),
  ])]);
  assert.deepEqual(brief(readLinks(note)), [
    ["see", "a1", null, "s", "s1", "child", 0, false],
    ["see", "a2", null, "s", "s4", "child", 0, false],
  ]);
});

test("empty and odd inputs", () => {
  assert.deepEqual(readLinks(null), []);
  assert.deepEqual(readLinks({ uid: "n" }), []);
  assert.deepEqual(readLinks(ob("n", "x", [ob("e", "about::")])), []);
  assert.deepEqual(readLinks({ uid: "n", children: [null, { uid: "s" }, b("a", "about:: ((a1))")] }).map((l) => l.target), ["a1"]);
  assert.equal(quoteOf(ob("a", "about:: ((a1))")), null);
  assert.deepEqual(attrValues(ob("a", "plain")), []);
});

test("parity: readLinks equals the Diagram's block-ref assertion values on every tree", () => {
  for (const t of parity.trees) {
    const want = [];
    for (const a of t.assertions) {
      if (a.name === "quote" || a.name.startsWith("BT_attr")) continue;
      for (const v of a.values) if (v.kind === "block") want.push([a.name, v.key, a.uid, v.uid]);
    }
    const got = readLinks(t.note).map((l) => [l.label, l.target, l.attrUid, l.valueUid]);
    assert.deepEqual(got, want, t.name);
  }
});
