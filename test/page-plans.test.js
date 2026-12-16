import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { planLinkSelected, planNoteOnSelection, quoteInRendered, refusalText, selectionQuote, usableLabel } from "../src/page/plans.js";

const S = "Green tea is picked young, so the leaves keep their colour and a light taste.";
const at = (s, words) => [s.indexOf(words), s.indexOf(words) + words.length];
let n = 0;
const newUid = () => `u${++n}`;

test("selectionQuote: nothing or blanks selected is a whole-block note", () => {
  assert.deepEqual(selectionQuote(S, null, null), { ok: true, quote: null, string: null });
  assert.deepEqual(selectionQuote(S, 4, 4), { ok: true, quote: null, string: null });
  assert.deepEqual(selectionQuote("a   b", 1, 4), { ok: true, quote: null, string: null });
});

test("selectionQuote wraps plain words and reuses an existing highlight", () => {
  const [a, b] = at(S, "the leaves keep their colour");
  const r = selectionQuote(S, a, b);
  assert.equal(r.ok, true);
  assert.equal(r.quote, "the leaves keep their colour");
  assert.equal(r.string, "Green tea is picked young, so ^^the leaves keep their colour^^ and a light taste.");
  const back = selectionQuote(S, b, a);
  assert.equal(back.string, r.string, "a backwards selection is the same range");
  const inside = selectionQuote(r.string, r.string.indexOf("leaves"), r.string.indexOf("leaves") + 6);
  assert.deepEqual(inside, { ok: true, quote: "the leaves keep their colour", string: null });
  const whole = selectionQuote(r.string, r.string.indexOf("^^"), r.string.lastIndexOf("^^") + 2);
  assert.deepEqual(whole, { ok: true, quote: "the leaves keep their colour", string: null });
});

test("selectionQuote refuses what wrapSpan refuses, and does not wrap when wrapping is off", () => {
  const code = "Steep `tea --hot` for three minutes";
  assert.deepEqual(selectionQuote(code, code.indexOf("--hot"), code.indexOf("--hot") + 5), { ok: false, reason: "in-code" });
  const hl = "One ^^two three^^ four";
  assert.deepEqual(selectionQuote(hl, 0, hl.indexOf("three")), { ok: false, reason: "overlaps-highlight" });
  const link = "Read [[Tea Atlas]] first";
  assert.deepEqual(selectionQuote(link, link.indexOf("Atlas"), link.indexOf(" first")), { ok: false, reason: "crosses-markup" });
  const r = selectionQuote(link, link.indexOf("Tea Atlas"), link.indexOf(" first"));
  assert.equal(r.ok, true, "an edge on hidden markup grows to take it in");
  assert.equal(r.string, "Read ^^[[Tea Atlas]]^^ first");
  const off = selectionQuote(S, ...at(S, "light **taste**".replace("**taste**", "taste")), { wrap: false });
  assert.deepEqual(off, { ok: true, quote: "light taste", string: null });
});

test("planNoteOnSelection with a selection: wrap, child note, about:: link with quote::, in that order", () => {
  n = 0;
  const [a, b] = at(S, "the leaves keep their colour");
  const plan = planNoteOnSelection({ blockUid: "tea1", string: S, start: a, end: b, newUid });
  assert.equal(plan.ok, true);
  assert.equal(plan.noteUid, "u1");
  assert.deepEqual(plan.ops, [
    { op: "update", uid: "tea1", string: "Green tea is picked young, so ^^the leaves keep their colour^^ and a light taste." },
    { op: "create", uid: "u1", parent: "tea1", order: "last", string: "" },
    { op: "create", uid: "u2", parent: "u1", order: "last", string: "about:: ((tea1))" },
    { op: "create", uid: "u3", parent: "u2", order: "last", string: "quote:: the leaves keep their colour" },
  ]);
  assert.equal(plan.hasLinks, true);
});

test("planNoteOnSelection without a selection writes only the note; a refusal writes nothing", () => {
  n = 0;
  const plan = planNoteOnSelection({ blockUid: "tea1", string: S, newUid });
  assert.deepEqual(plan.ops, [{ op: "create", uid: "u1", parent: "tea1", order: "last", string: "" }]);
  assert.equal(plan.hasLinks, false);
  const code = "Steep `tea --hot` now";
  const bad = planNoteOnSelection({ blockUid: "tea1", string: code, start: 8, end: 13, newUid });
  assert.deepEqual(bad, { ok: false, reason: "in-code", ops: [] });
  assert.deepEqual(planNoteOnSelection({ blockUid: null, string: S, newUid }), { ok: false, reason: "no-block", ops: [] });
});

test("planNoteOnSelection uses the label setting, and falls back to about when it is not a label", () => {
  n = 0;
  const [a, b] = at(S, "a light taste");
  const own = planNoteOnSelection({ blockUid: "t", string: S, start: a, end: b, wrap: false, label: "contradicts", newUid });
  assert.equal(own.ops[1].string, "contradicts:: ((t))");
  assert.equal(own.ops.length, 3, "no wrap: note, link, quote");
  const bad = planNoteOnSelection({ blockUid: "t", string: S, start: a, end: b, wrap: false, label: "roam/meta", newUid });
  assert.equal(bad.ops[1].string, "about:: ((t))");
  assert.equal(usableLabel("x::y"), "about");
  assert.equal(usableLabel(" supports "), "supports");
  assert.equal(usableLabel("Meta", ["Meta"]), "about");
});

test("planLinkSelected: one note under the first block, one link per other block", () => {
  n = 0;
  const plan = planLinkSelected({ uids: ["hl1", "hl2", "hl3", "hl2"], newUid });
  assert.equal(plan.ok, true);
  assert.equal(plan.parent, "hl1");
  assert.deepEqual(plan.ops, [
    { op: "create", uid: "u1", parent: "hl1", order: "last", string: "" },
    { op: "create", uid: "u2", parent: "u1", order: "last", string: "about:: ((hl2))" },
    { op: "update", uid: "u2", string: "about:: ((hl2)) ((hl3))" },
  ]);
  assert.deepEqual(planLinkSelected({ uids: ["hl1"], newUid }), { ok: false, reason: "need-two", ops: [] });
  assert.deepEqual(planLinkSelected({ uids: [], newUid }), { ok: false, reason: "need-two", ops: [] });
});

test("quoteInRendered: a whole highlight, words inside one, plain words by occurrence, refusals", () => {
  const s = "Tea, more tea, ^^a pot of tea^^ and tea.";
  assert.deepEqual(quoteInRendered(s, "a pot of tea"), { ok: true, quote: "a pot of tea", string: null });
  assert.deepEqual(quoteInRendered(s, "pot"), { ok: true, quote: "a pot of tea", string: null });
  const first = quoteInRendered(s, "tea", 0);
  assert.equal(first.string, "Tea, more ^^tea^^, ^^a pot of tea^^ and tea.");
  assert.equal(first.quote, "tea");
  assert.deepEqual(quoteInRendered(s, "tea", 1), { ok: true, quote: "a pot of tea", string: null }, "the second tea sits inside a highlight");
  assert.equal(quoteInRendered(s, "tea", 2).string, "Tea, more tea, ^^a pot of tea^^ and ^^tea^^.");
  assert.deepEqual(quoteInRendered(s, "  "), { ok: false, reason: "empty" });
  assert.deepEqual(quoteInRendered(s, "coffee"), { ok: false, reason: "not-found" });
  assert.deepEqual(quoteInRendered(s, "more tea", 0, { wrap: false }), { ok: true, quote: "more tea", string: null });
});

test("every refusal has a short message", () => {
  for (const r of ["out-of-range", "not-found", "empty", "already-highlighted", "overlaps-highlight", "in-code", "crosses-markup", "need-two", "no-block", "sub-content", "self"]) {
    assert.ok(refusalText(r).length < 90, r);
    assert.doesNotMatch(refusalText(r), /^Not done/, r);
  }
  assert.equal(refusalText("weird"), "Not done (weird).");
});

test("label refusals are in words: empty, line break, colon, too long, reserved, pass-through, invalid", () => {
  const words = {
    "line-break": "A label must be one line.",
    "has-colons": "A label cannot contain a colon.",
    "too-long": "A label can be 60 characters at most.",
    reserved: "That label is a reserved name.",
    "pass-through": "That label is a pass-through name, like roam/meta.",
    invalid: "Roam would not read that label as an attribute name.",
  };
  for (const [reason, text] of Object.entries(words)) {
    assert.equal(refusalText(reason), text, reason);
    assert.equal(refusalText(reason, { label: true }), text, reason);
  }
  assert.equal(refusalText("empty", { label: true }), "A label cannot be empty.");
  assert.equal(refusalText("empty"), "Select some words first.", "a selection's empty keeps its own words");
});

test("settings: defaults on, a label that would not pass checkLabel falls back, panel rows use the same keys", async () => {
  const { KEYS, panelConfig, readSettings, seedDefaults } = await import("../src/page/settings.js");
  const values = new Map();
  const api = { settings: { get: (k) => values.get(k) ?? null, set: async (k, v) => { values.set(k, v); } } };
  assert.deepEqual(readSettings(api), { label: "about", wrap: true, side: true, fold: true, hover: true });
  assert.deepEqual(await seedDefaults(api), [KEYS.wrap, KEYS.side, KEYS.fold, KEYS.hover]);
  assert.deepEqual(await seedDefaults(api), [], "a stored value is never overwritten");
  values.set(KEYS.hover, false);
  values.set(KEYS.label, " contradicts ");
  assert.deepEqual(readSettings(api), { label: "contradicts", wrap: true, side: true, fold: true, hover: false });
  const ids = panelConfig().settings.map((r) => r.id);
  assert.deepEqual(ids, [KEYS.label, KEYS.wrap, KEYS.side, KEYS.fold, KEYS.hover]);
  for (const id of ids) assert.doesNotMatch(id, /[.#$[\]]/);
});

test("Link selected blocks puts the note under the first selected block, and the README says a drag gives the top block", async () => {
  let n = 0;
  const plan = planLinkSelected({ uids: ["arch", "beam", "cable"], newUid: () => `n${++n}` });
  assert.equal(plan.parent, "arch", "selection order: the first uid Roam reports, wherever it sits on the page");
  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  const row = readme.split("\n").find((l) => l.startsWith("| Margin Notes: Link selected blocks to a new note |"));
  assert.match(row, /under the first selected block/);
  // Live (LIVE-K2): a drag selection gives no uids through getSelectedUids, so the page order of the highlighted blocks
  // is used, whichever way the drag went.
  assert.match(row, /After a mouse drag that is the top block on the page/);
});
