import assert from "node:assert/strict";
import test from "node:test";

import { addFirstSteps, createData, implicitLink, isNoteParent } from "../src/page/data.js";
import { planRelabel } from "../src/core/index.js";
import { refusalText } from "../src/page/plans.js";
import { BLOCK_PATTERN, REFS_PATTERN, TREE_PATTERN, childrenPattern, roamHost, toBlock, toNode, toReferrers } from "../src/page/roam-host.js";
import { createStore, teaStore } from "./fixtures/page-store.js";

const short = (links) => links.map((l) => [l.label, l.target, l.quote ?? null, l.form].join("|"));

test("linksOf reads every link shape of a note and ignores text tails, BT_attr and prose", () => {
  const { host } = teaStore();
  const data = createData(host);
  assert.deepEqual(short(data.linksOf("bridge")), [
    "contradicts|tea1||tail",
    "supports|tea2||tail",
    "supports|hl1||tail",
    "see also|tea2||child",
    "questions|tea1|the leaves keep their colour|tail",
    "about|hl1||tail",
  ]);
  assert.equal(data.linksOf("bridge")[5].meta, true);
  assert.deepEqual(data.linksOf("prose"), []);
  assert.deepEqual(data.linksOf("missing"), []);
});

test("linksOf adds the parent link of a note under a Side view block or a highlight, not under a plain block", () => {
  const { host, add } = teaStore();
  const data = createData(host);
  assert.deepEqual(short(data.linksOf("under")), ["|tea2||parent"]);
  assert.equal(data.linksOf("under")[0].implicit, true);
  assert.deepEqual(short(data.linksOf("pdfnote")), ["|hl1||parent"]);
  assert.deepEqual(data.linksOf("b1"), [], "a child of a plain block has no parent link");
  add("tea2", { uid: "under2", string: "Also about it", children: [{ uid: "u2a", string: "about:: ((tea2))" }] });
  assert.deepEqual(short(data.linksOf("under2")), ["about|tea2||tail"], "an attribute link to the parent replaces the implicit one");
  assert.deepEqual(short(data.linksOf("under", { implicit: false })), []);
});

test("isNoteParent: Side view or highlight, never a page", () => {
  assert.equal(isNoteParent({ viewType: "side" }), true);
  assert.equal(isNoteParent({ highlight: true }), true);
  assert.equal(isNoteParent({ viewType: "outline" }), false);
  assert.equal(isNoteParent({ page: true, viewType: "side" }), false);
  assert.equal(isNoteParent(null), false);
});

test("notesFor finds notes through tail, child, roam/meta and implicit links; quote narrows", () => {
  const { host } = teaStore();
  const data = createData(host);
  const ids = (list) => list.map((e) => `${e.note}:${e.link.label}:${e.link.quote ?? ""}`);
  assert.deepEqual(ids(data.notesFor("tea1")), ["bridge:contradicts:", "bridge:questions:the leaves keep their colour"]);
  assert.deepEqual(ids(data.notesFor("tea1", null)), ["bridge:contradicts:"]);
  assert.deepEqual(ids(data.notesFor("tea1", "the  leaves keep their colour")), ["bridge:questions:the leaves keep their colour"], "quote compared after whitespace normalising");
  assert.deepEqual(ids(data.notesFor("tea1", "other words")), []);
  assert.deepEqual(ids(data.notesFor("tea2")), ["under::", "bridge:supports:", "bridge:see also:"]);
  assert.deepEqual(ids(data.notesFor("hl1")), ["pdfnote::", "bridge:supports:", "bridge:about:"]);
  assert.deepEqual(ids(data.notesFor("hl1", "some words")), [], "implicit links are whole-block links");
});

test("noteOfReferrer walks tail, child value and pass-through blocks and refuses the rest", () => {
  const data = createData(createStore({ passThrough: ["Meta"] }).host);
  const a = (string, page = false) => ({ uid: string.slice(0, 3) || "pg", string, page });
  assert.equal(data.noteOfReferrer({ string: "x:: ((t))", ancestors: [{ uid: "n", string: "note" }] }), "n");
  assert.equal(data.noteOfReferrer({ string: "((t))", ancestors: [{ uid: "h", string: "see::" }, { uid: "n", string: "note" }] }), "n");
  assert.equal(data.noteOfReferrer({ string: "x:: ((t))", ancestors: [{ uid: "m", string: "roam/meta::" }, { uid: "m2", string: "Meta:: aside" }, { uid: "n", string: "note" }] }), "n");
  assert.equal(data.noteOfReferrer({ string: "plain ((t))", ancestors: [{ uid: "n", string: "note" }] }), null, "prose in a block");
  assert.equal(data.noteOfReferrer({ string: "x:: ((t))", ancestors: [a("", true)] }), null, "attribute right under a page");
  assert.equal(data.noteOfReferrer({ string: "roam/meta:: ((t))", ancestors: [{ uid: "n", string: "note" }] }), null);
  assert.equal(data.noteOfReferrer({ string: "((t))", ancestors: [{ uid: "Meta", string: "Meta::" }, { uid: "n", string: "note" }] }), null, "a pass-through holder is not a label");
});

test("link writes the contract shape for a block and a span, and a second identical link writes nothing", async () => {
  const s = teaStore();
  const data = createData(s.host);
  s.add("pg", { uid: "n1", string: "A new note" });
  let r = await data.link("n1", { target: "tea1" });
  assert.equal(r.ok, true);
  r = await data.link("n1", { target: "tea2", label: "contradicts", quote: "Oxidation turns the leaf dark" });
  assert.equal(r.ok, true);
  r = await data.link("n1", { target: "hl1" });
  assert.deepEqual(s.childrenOf("n1").map((u) => s.stringOf(u)), ["about:: ((tea1)) ((hl1))", "contradicts:: ((tea2))"]);
  const quoteUid = s.childrenOf(s.childrenOf("n1")[1])[0];
  assert.equal(s.stringOf(quoteUid), "quote:: Oxidation turns the leaf dark");
  const before = s.calls.length;
  r = await data.link("n1", { target: "tea1" });
  assert.deepEqual(r, { ok: true, ops: [] });
  assert.equal(s.calls.length, before);
});

test("link refusals come back with no writes", async () => {
  const s = teaStore();
  const data = createData(s.host);
  const before = s.calls.length;
  for (const [args, reason] of [
    [{ target: "tea1", label: "a:b" }, "has-colons"],
    [{ target: "tea1", label: "quote" }, "reserved"],
    [{ target: "tea1", label: "BT_attrDue" }, "reserved"],
    [{ target: "tea1", label: "roam/meta" }, "pass-through"],
    [{ target: "tea1", label: "x".repeat(61) }, "too-long"],
    [{ target: "tea1", label: " " }, "empty"],
    [{ target: "tea1", label: "a\nb" }, "line-break"],
    [{ target: "bridge" }, "self"],
    [{ target: "[[Page]]" }, "bad-target"],
  ]) {
    const r = await data.link("bridge", args);
    assert.equal(r.ok, false, reason);
    assert.equal(r.reason, reason);
  }
  assert.deepEqual(await data.link("nope", { target: "tea1" }), { ok: false, reason: "no-note", ops: [] });
  assert.equal(s.calls.length, before);
});

test("unlink removes one reference; the attribute block goes only with its last value", async () => {
  const s = teaStore();
  const data = createData(s.host);
  const links = data.linksOf("bridge");
  const supportsHl = links.find((l) => l.label === "supports" && l.target === "hl1");
  await data.unlink("bridge", supportsHl);
  assert.equal(s.stringOf("b2"), "supports:: ((tea2))");
  await data.unlink("bridge", data.linksOf("bridge").find((l) => l.label === "supports"));
  assert.equal(s.blocks.has("b2"), false);
  await data.unlink("bridge", data.linksOf("bridge").find((l) => l.label === "questions"));
  assert.equal(s.blocks.has("b4"), false);
  assert.equal(s.blocks.has("b4q"), false, "quote child goes with its link block");
  await data.unlink("bridge", data.linksOf("bridge").find((l) => l.label === "see also"));
  assert.equal(s.blocks.has("b3"), false);
  assert.equal(s.blocks.has("bridge"), true, "the note itself is never deleted");
  assert.equal(s.stringOf("b7"), "BT_attrDue:: ((tea1))");
});

test("unlink of a stale or implicit link writes nothing", async () => {
  const s = teaStore();
  const data = createData(s.host);
  const link = data.linksOf("bridge")[0];
  await s.host.update({ uid: "b1", string: "contradicts:: ((tea2))" });
  const before = s.calls.length;
  assert.equal((await data.unlink("bridge", link)).reason, "not-found");
  assert.equal((await data.unlink("under", implicitLink("tea2"))).reason, "implicit");
  assert.equal(s.calls.length, before);
});

test("relabel writes the new link before it removes the old one; a refused create leaves the original link intact", async () => {
  const s = teaStore();
  const data = createData(s.host);
  const err = console.error;
  console.error = () => {};
  try {
    s.host.create = async () => { throw new Error("refused"); };
    const r = await data.relabel("bridge", data.linksOf("bridge")[0], "refines");
    assert.equal(r.ok, false);
    assert.equal(r.reason, "write-failed");
    assert.equal(refusalText(r.reason), "Roam refused the change. The link is as it was.");
    assert.equal(s.stringOf("b1"), "contradicts:: ((tea1))");
    assert.ok(data.linksOf("bridge").some((l) => l.label === "contradicts" && l.target === "tea1"), "the original link is intact");
    assert.deepEqual(s.calls.filter((c) => c[0] === "delete"), [], "nothing removed");
  } finally { console.error = err; }
});

test("relabel: a refused removal leaves both links and a message that says so; the normal order is create, then delete", async () => {
  const s = teaStore();
  const data = createData(s.host);
  const err = console.error;
  console.error = () => {};
  try {
    s.host.remove = async () => { throw new Error("refused"); };
    const r = await data.relabel("bridge", data.linksOf("bridge")[0], "refines");
    assert.equal(r.reason, "kept-both");
    assert.match(refusalText(r.reason), /now has both/);
    const tea1 = data.linksOf("bridge").filter((l) => l.target === "tea1" && l.quote == null).map((l) => l.label);
    assert.deepEqual(tea1, ["contradicts", "refines"]);
  } finally { console.error = err; }
  const t = teaStore();
  const d = createData(t.host);
  assert.equal((await d.relabel("bridge", d.linksOf("bridge")[0], "refines")).ok, true);
  assert.deepEqual(t.calls.filter((c) => c[0] !== "probe").map((c) => c[0]), ["create", "delete"]);
  // The split: unlink ops are the plan's head; a plan the split does not recognise runs as the core gave it.
  const tree = t.host.tree("bridge");
  const link = d.linksOf("bridge").find((l) => l.label === "questions");
  const plan = planRelabel(tree, link, "doubts", { newUid: t.host.newUid });
  const split = addFirstSteps(tree, link, plan);
  assert.deepEqual([...split.steps.add, ...split.steps.remove].length, plan.ops.length);
  assert.equal(split.steps.remove[0].op, "delete");
  assert.deepEqual(addFirstSteps(tree, link, { ok: true, ops: [{ op: "update", uid: "x", string: "y" }] }).steps, undefined);
});

test("relabel moves a reference; on the parent link it writes the attribute", async () => {
  const s = teaStore();
  const data = createData(s.host);
  const contra = data.linksOf("bridge")[0];
  let r = await data.relabel("bridge", contra, "refines");
  assert.equal(r.ok, true);
  assert.ok(data.linksOf("bridge").some((l) => l.label === "refines" && l.target === "tea1"));
  assert.ok(!data.linksOf("bridge").some((l) => l.label === "contradicts"));
  r = await data.relabel("bridge", data.linksOf("bridge").find((l) => l.label === "questions"), "doubts");
  const doubts = data.linksOf("bridge").find((l) => l.label === "doubts");
  assert.equal(doubts.quote, "the leaves keep their colour", "relabel keeps the quote");
  r = await data.relabel("under", implicitLink("tea2"), "contradicts");
  assert.equal(r.ok, true);
  assert.deepEqual(s.childrenOf("under").map((u) => s.stringOf(u)), ["contradicts:: ((tea2))"]);
  assert.deepEqual(short(data.linksOf("under")), ["contradicts|tea2||tail"]);
  r = await data.relabel("bridge", data.linksOf("bridge")[0], "a::b");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "has-colons");
});

test("setQuote narrows and widens a link", async () => {
  const s = teaStore();
  const data = createData(s.host);
  await data.setQuote("bridge", data.linksOf("bridge")[0], "the leaves keep their colour");
  assert.equal(data.linksOf("bridge").find((l) => l.label === "contradicts").quote, "the leaves keep their colour");
  await data.setQuote("bridge", data.linksOf("bridge").find((l) => l.label === "contradicts"), null);
  assert.equal(data.linksOf("bridge").find((l) => l.label === "contradicts").quote, null);
});

test("linkMany links several targets as one queued plan", async () => {
  const s = teaStore();
  const data = createData(s.host);
  s.add("pg", { uid: "n2", string: "Note on bridges" });
  const r = await data.linkMany("n2", [{ target: "tea1" }, { target: "tea2", quote: "Oxidation turns the leaf dark" }, { target: "hl1", label: "supports" }]);
  assert.equal(r.ok, true);
  assert.deepEqual(short(data.linksOf("n2")), ["about|tea1||tail", "about|tea2|Oxidation turns the leaf dark|tail", "supports|hl1||tail"]);
  const bad = await data.linkMany("n2", [{ target: "tea1", label: "ok" }, { target: "tea1", label: "a:b" }]);
  assert.equal(bad.ok, false);
  assert.equal(data.linksOf("n2").some((l) => l.label === "ok"), false, "a refused item stops the whole plan before any write");
});

test("writes run one at a time and plan on the tree as it is then", async () => {
  const s = teaStore();
  const data = createData(s.host);
  s.add("pg", { uid: "n3", string: "Two quick links" });
  await Promise.all([data.link("n3", { target: "tea1" }), data.link("n3", { target: "tea2" })]);
  assert.deepEqual(s.childrenOf("n3").map((u) => s.stringOf(u)), ["about:: ((tea1)) ((tea2))"]);
});

test("write listeners hear each write with its ops; a refusal is silent", async () => {
  const s = teaStore();
  const heard = [];
  const data = createData(s.host, { onWrite: (uid, ops) => heard.push([uid, ops.length]) });
  await data.link("bridge", { target: "tea2", label: "frames" });
  await data.link("bridge", { target: "tea2", label: "a:b" });
  assert.deepEqual(heard, [["bridge", 1]]);
});

test("pass-through names come from the host once and can be refreshed", () => {
  let asked = 0;
  const s = createStore();
  s.host.passThrough = () => { asked += 1; return ["Meta"]; };
  const data = createData(s.host);
  assert.deepEqual(data.passThrough(), ["Meta"]);
  data.passThrough();
  assert.equal(asked, 1);
  data.refreshPassThrough();
  assert.equal(asked, 2);
});

test("roam-host converts Roam pull output", () => {
  const raw = {
    ":block/uid": "n", ":block/string": "note", ":block/order": 2, ":block/open": false, ":block/view-type": ":side",
    ":annotation/origin": { ":block/uid": "pdfpage" },
    ":block/_children": [{ ":block/uid": "p", ":block/string": "parent", ":block/view-type": ":side" }],
    ":block/children": [{ ":block/uid": "b", ":block/string": "y:: ((x))", ":block/order": 1 }, { ":block/uid": "a", ":block/string": "x:: ((x))", ":block/order": 0 }],
  };
  const node = toNode(raw);
  assert.deepEqual(node.children.map((c) => c.uid), ["a", "b"]);
  assert.equal(node.open, false);
  assert.equal(node.viewType, "side");
  const block = toBlock(raw);
  assert.equal(block.highlight, true);
  assert.deepEqual(block.parent, { uid: "p", string: "parent", viewType: "side", page: false, highlight: false });
  assert.equal(toNode(null), null);
  const refs = toReferrers({ ":block/_refs": [{ ":block/uid": "r", ":block/string": "x:: ((t))", ":block/_children": [{ ":block/uid": "n", ":block/string": "note", ":block/_children": [{ ":block/uid": "pg", ":node/title": "Page" }] }] }] });
  assert.deepEqual(refs, [{ uid: "r", string: "x:: ((t))", ancestors: [{ uid: "n", string: "note", viewType: "", page: false, highlight: false }, { uid: "pg", string: "", viewType: "", page: true, highlight: false }] }]);
  assert.deepEqual(toReferrers(null), []);
});

test("roam-host patterns: limit form for reverse refs, bounded depth, no :harc or :entity/attrs", () => {
  assert.match(REFS_PATTERN, /\(limit :block\/_refs nil\)/);
  for (const p of [TREE_PATTERN, BLOCK_PATTERN, REFS_PATTERN]) {
    assert.doesNotMatch(p, /harc|entity\/attrs|\.\.\./);
    assert.equal((p.match(/\[/g) || []).length, (p.match(/\]/g) || []).length, "balanced brackets");
  }
  assert.equal((childrenPattern(3).match(/:block\/children/g) || []).length, 3);
});

test("roam-host calls the write API in Roam's argument shapes", async () => {
  const seen = [];
  const roam = {
    util: { generateUID: () => "U1" },
    data: {
      pull: (pattern, eid) => { seen.push(["pull", eid]); return null; },
      q: () => [["Meta"], [7]],
      block: {
        create: async (a) => seen.push(["create", a]),
        update: async (a) => seen.push(["update", a]),
        delete: async (a) => seen.push(["delete", a]),
      },
    },
  };
  const host = roamHost(roam);
  assert.equal(host.tree("x"), null);
  assert.deepEqual(host.passThrough(), ["Meta"]);
  assert.equal(host.newUid(), "U1");
  await host.create({ parent: "p", order: "last", uid: "c", string: "s" });
  await host.update({ uid: "c", string: "t" });
  await host.remove("c");
  await host.setOpen("c", false);
  await host.setViewType("c", "side");
  assert.deepEqual(seen.slice(1), [
    ["create", { location: { "parent-uid": "p", order: "last" }, block: { uid: "c", string: "s" } }],
    ["update", { block: { uid: "c", string: "t" } }],
    ["delete", { block: { uid: "c" } }],
    ["update", { block: { uid: "c", open: false } }],
    ["update", { block: { uid: "c", "block-view-type": "side" } }],
  ]);
  roam.data.pull = () => { throw new Error("boom"); };
  assert.equal(host.block("x"), null, "a throwing pull reads as missing");
});
