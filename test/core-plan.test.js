import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyOps, findNode, normQuote, planLink, planRelabel, planSetQuote, planUnlink, readLinks, refTokens,
} from "../src/core/index.js";
import { b, ob, contractNote } from "./fixtures/notes.js";

const uids = (prefix = "u") => { let n = 0; return () => `${prefix}${++n}`; };
const keys = (note, opts) => readLinks(note, opts).map((l) => `${l.label}|${l.target}|${l.quote ?? ""}`);
const linkOf = (note, pred, opts) => readLinks(note, opts).find(pred);

test("planLink: no attribute with that label creates label:: ((target)) as the last child", () => {
  const note = ob("n", "Tea", [ob("a", "plain child")]);
  const r = planLink(note, { target: "t1", label: "supports", newUid: uids() });
  assert.deepEqual(r, { ok: true, ops: [{ op: "create", uid: "u1", parent: "n", order: "last", string: "supports:: ((t1))" }] });
});

test("planLink: default label is about", () => {
  const r = planLink(ob("n", "Tea"), { target: "t1", newUid: uids() });
  assert.equal(r.ops[0].string, "about:: ((t1))");
});

test("planLink: refs-only tail without quote gets the reference appended", () => {
  const note = ob("n", "x", [ob("a", "supports:: ((t1)) [[Tea]]  ")]);
  const r = planLink(note, { target: "t2", label: "supports", newUid: uids() });
  assert.deepEqual(r.ops, [{ op: "update", uid: "a", string: "supports:: ((t1)) [[Tea]] ((t2))" }]);
});

test("planLink: bare attribute with refs-only children gets a child ((target))", () => {
  const note = ob("n", "x", [ob("a", "see also::", [ob("a1", "((t1))"), ob("a2", "")])]);
  const r = planLink(note, { target: "t2", label: "see also", newUid: uids() });
  assert.deepEqual(r.ops, [{ op: "create", uid: "u1", parent: "a", order: "last", string: "((t2))" }]);
});

test("planLink: text tails, bare blocks with text children and span blocks are skipped", () => {
  const note = ob("n", "x", [
    ob("a", "about:: some words"),
    ob("b", "about::", [ob("b1", "a text value")]),
    ob("c", "about:: ((t1))", [ob("c1", "quote:: steep")]),
  ]);
  const r = planLink(note, { target: "t2", newUid: uids() });
  assert.deepEqual(r.ops, [{ op: "create", uid: "u1", parent: "n", order: "last", string: "about:: ((t2))" }]);
});

test("planLink: a block under roam/meta:: can take the reference", () => {
  const note = ob("n", "x", [ob("m", "roam/meta::", [ob("m1", "about:: ((t1))")])]);
  const r = planLink(note, { target: "t2", newUid: uids() });
  assert.deepEqual(r.ops, [{ op: "update", uid: "m1", string: "about:: ((t1)) ((t2))" }]);
});

test("planLink: a quote always makes its own block and quote:: child", () => {
  const note = ob("n", "x", [ob("a", "about:: ((t1))")]);
  const r = planLink(note, { target: "t2", quote: "  the long steep ", newUid: uids() });
  assert.deepEqual(r.ops, [
    { op: "create", uid: "u1", parent: "n", order: "last", string: "about:: ((t2))" },
    { op: "create", uid: "u2", parent: "u1", order: "last", string: "quote:: the long steep" },
  ]);
});

test("planLink: already linked (label, target and quote) gives no ops", () => {
  const note = contractNote();
  assert.deepEqual(planLink(note, { target: "hl3", label: "supports", newUid: uids() }), { ok: true, ops: [] });
  assert.deepEqual(planLink(note, { target: "blk5", label: "questions", quote: "the exact highlighted words", newUid: uids() }), { ok: true, ops: [] });
  assert.equal(planLink(note, { target: "blk5", label: "questions", newUid: uids() }).ops.length, 1);
});

test("planLink: refusals", () => {
  const note = ob("n", "x");
  assert.deepEqual(planLink(note, { target: "t1", label: "a::b", newUid: uids() }), { ok: false, reason: "has-colons", ops: [] });
  assert.deepEqual(planLink(note, { target: "t1", label: "quote", newUid: uids() }), { ok: false, reason: "reserved", ops: [] });
  assert.deepEqual(planLink(note, { target: "t1", label: "roam/meta", newUid: uids() }), { ok: false, reason: "pass-through", ops: [] });
  assert.deepEqual(planLink(note, { target: "t1", label: "hide", newUid: uids(), passThrough: ["hide"] }).reason, "pass-through");
  assert.equal(planLink(note, { target: "a b", newUid: uids() }).reason, "bad-target");
  assert.equal(planLink(note, { target: "n", newUid: uids() }).reason, "self");
  assert.equal(planLink(note, { target: "t1" }).reason, "no-uid");
  assert.equal(planLink(null, { target: "t1" }).reason, "no-note");
});

test("planUnlink: one reference out of a tail, spacing kept", () => {
  const note = ob("n", "x", [ob("a", "supports:: ((t1)) ((t2)) [[Tea]]")]);
  const link = linkOf(note, (l) => l.target === "t1");
  assert.deepEqual(planUnlink(note, link).ops, [{ op: "update", uid: "a", string: "supports:: ((t2)) [[Tea]]" }]);
});

test("planUnlink: page refs keep the block when the last link goes", () => {
  const note = ob("n", "x", [ob("a", "supports:: [[Tea]] ((t1))")]);
  assert.deepEqual(planUnlink(note, readLinks(note)[0]).ops, [{ op: "update", uid: "a", string: "supports:: [[Tea]]" }]);
});

test("planUnlink: the last value goes with its block, quote:: child included", () => {
  const note = contractNote();
  const link = linkOf(note, (l) => l.target === "blk5");
  assert.deepEqual(planUnlink(note, link).ops, [{ op: "delete", uid: "c4" }]);
});

test("planUnlink: a tail emptied with other children stays as a bare block", () => {
  const note = ob("n", "x", [ob("a", "about:: ((t1))", [ob("a1", "a comment")])]);
  assert.deepEqual(planUnlink(note, readLinks(note)[0]).ops, [{ op: "update", uid: "a", string: "about::" }]);
});

test("planUnlink: refuses when emptying a tail would promote a refs-only child to a link", () => {
  const note = ob("n", "x", [ob("a", "about:: ((t1))", [ob("a1", "((t9))")])]);
  assert.deepEqual(planUnlink(note, readLinks(note)[0]), { ok: false, reason: "sub-content", ops: [] });
});

test("planUnlink: child values", () => {
  const note = ob("n", "x", [ob("a", "see::", [ob("a1", "((t1)) ((t2))"), ob("a2", "((t3))"), ob("a3", "((t4))", [ob("a3x", "sub")])])]);
  const ls = readLinks(note);
  assert.deepEqual(planUnlink(note, ls[1]).ops, [{ op: "update", uid: "a1", string: "((t1))" }]);
  assert.deepEqual(planUnlink(note, ls[2]).ops, [{ op: "delete", uid: "a2" }]);
  assert.deepEqual(planUnlink(note, ls[3]).ops, [{ op: "update", uid: "a3", string: "" }]);
  const lone = ob("n", "x", [ob("s", "see::", [ob("s1", "((t1))"), ob("s2", "quote:: w")])]);
  assert.deepEqual(planUnlink(lone, readLinks(lone)[0]).ops, [{ op: "delete", uid: "s" }]);
  const withRole = ob("n", "x", [ob("s", "see::", [ob("s1", "((t1))"), ob("s2", "role:: lead")])]);
  assert.deepEqual(planUnlink(withRole, readLinks(withRole)[0]).ops, [{ op: "delete", uid: "s1" }]);
});

test("planUnlink: duplicate targets remove the named occurrence only", () => {
  const note = ob("n", "x", [ob("a", "about:: ((t1)) [[Tea]] ((t1))")]);
  const ls = readLinks(note);
  assert.deepEqual(planUnlink(note, ls[1]).ops, [{ op: "update", uid: "a", string: "about:: ((t1)) [[Tea]]" }]);
  assert.deepEqual(planUnlink(note, ls[0]).ops, [{ op: "update", uid: "a", string: "about:: [[Tea]] ((t1))" }]);
});

test("planUnlink: a stale or foreign link is not-found", () => {
  const note = contractNote();
  const link = readLinks(note)[0];
  assert.equal(planUnlink(note, { ...link, target: "zzz" }).reason, "not-found");
  assert.equal(planUnlink(note, { ...link, label: "other" }).reason, "not-found");
  assert.equal(planUnlink(note, { ...link, attrUid: "n1" }).reason, "not-found");
  assert.equal(planUnlink(note, null).reason, "not-found");
});

test("planUnlink, planSetQuote, planRelabel: a link that names a BT_attr, quote or roam/meta block is not-found", () => {
  const note = ob("n", "x", [ob("bt", "BT_attrProject:: ((t1))"), ob("q", "quote:: ((t2))"), ob("m", "roam/meta:: ((t3))")]);
  const forged = [
    { label: "BT_attrProject", target: "t1", quote: null, attrUid: "bt", valueUid: "bt", form: "tail", index: 0, meta: false },
    { label: "quote", target: "t2", quote: null, attrUid: "q", valueUid: "q", form: "tail", index: 0, meta: false },
    { label: "roam/meta", target: "t3", quote: null, attrUid: "m", valueUid: "m", form: "tail", index: 0, meta: false },
  ];
  for (const l of forged) {
    assert.equal(planUnlink(note, l).reason, "not-found", l.label);
    assert.equal(planSetQuote(note, l, "q", { newUid: uids() }).reason, "not-found", l.label);
    assert.equal(planRelabel(note, l, "about", { newUid: uids() }).reason, "not-found", l.label);
  }
});

test("planUnlink: never touches the note block", () => {
  const note = contractNote();
  for (const l of readLinks(note)) for (const op of planUnlink(note, l).ops) assert.notEqual(op.uid, "n1");
});

test("planRelabel: unlink plus link, quote kept", () => {
  const note = contractNote();
  const link = linkOf(note, (l) => l.target === "blk5");
  const r = planRelabel(note, link, "challenges", { newUid: uids() });
  assert.deepEqual(r.ops, [
    { op: "delete", uid: "c4" },
    { op: "create", uid: "u1", parent: "n1", order: "last", string: "challenges:: ((blk5))" },
    { op: "create", uid: "u2", parent: "u1", order: "last", string: "quote:: the exact highlighted words" },
  ]);
  const after = applyOps(note, r.ops);
  assert.ok(keys(after).includes("challenges|blk5|the exact highlighted words"));
});

test("planRelabel: into an existing label joins its block", () => {
  const note = contractNote();
  const r = planRelabel(note, linkOf(note, (l) => l.target === "hl1"), "supports", { newUid: uids() });
  assert.deepEqual(r.ops, [{ op: "delete", uid: "c1" }, { op: "update", uid: "c2", string: "supports:: ((hl2)) ((hl3)) ((hl1))" }]);
});

test("planRelabel: same label, bad label, missing uid maker", () => {
  const note = contractNote();
  const link = readLinks(note)[0];
  assert.deepEqual(planRelabel(note, link, "contradicts", { newUid: uids() }), { ok: true, ops: [] });
  assert.deepEqual(planRelabel(note, link, "", { newUid: uids() }), { ok: false, reason: "empty", ops: [] });
  assert.deepEqual(planRelabel(note, link, "BT_attrX", { newUid: uids() }).reason, "reserved");
  assert.equal(planRelabel(note, link, "other").reason, "no-uid");
  assert.equal(planRelabel(note, { ...link, index: 5 }, "other", { newUid: uids() }).reason, "not-found");
});

test("planSetQuote: add, change and clear on a block of its own", () => {
  const note = ob("n", "x", [ob("a", "about:: ((t1))")]);
  const add = planSetQuote(note, readLinks(note)[0], " the first cup ", { newUid: uids() });
  assert.deepEqual(add.ops, [{ op: "create", uid: "u1", parent: "a", order: "last", string: "quote:: the first cup" }]);
  const quoted = applyOps(note, add.ops);
  const ql = readLinks(quoted)[0];
  assert.equal(ql.quote, "the first cup");
  assert.deepEqual(planSetQuote(quoted, ql, "the second cup", { newUid: uids() }).ops, [{ op: "update", uid: "u1", string: "quote:: the second cup" }]);
  assert.deepEqual(planSetQuote(quoted, ql, null).ops, [{ op: "delete", uid: "u1" }]);
  assert.deepEqual(planSetQuote(quoted, ql, "the first cup"), { ok: true, ops: [] });
  assert.deepEqual(planSetQuote(note, readLinks(note)[0], "  "), { ok: true, ops: [] });
});

test("planSetQuote: a shared block moves the reference to its own span block", () => {
  const note = ob("n", "x", [ob("a", "about:: ((t1)) ((t2))")]);
  const r = planSetQuote(note, readLinks(note)[1], "a phrase", { newUid: uids() });
  assert.deepEqual(r.ops, [
    { op: "update", uid: "a", string: "about:: ((t1))" },
    { op: "create", uid: "u1", parent: "n", order: "last", string: "about:: ((t2))" },
    { op: "create", uid: "u2", parent: "u1", order: "last", string: "quote:: a phrase" },
  ]);
  const page = ob("n", "x", [ob("a", "about:: ((t1)) [[Tea]]")]);
  assert.equal(planSetQuote(page, readLinks(page)[0], "q", { newUid: uids() }).ops.length, 3);
});

test("planSetQuote: when the quoted link already exists, the reference just goes", () => {
  const note = ob("n", "x", [ob("a", "about:: ((t1))", [ob("aq", "quote:: q")]), ob("b", "about:: ((t1))")]);
  const r = planSetQuote(note, readLinks(note)[1], "q", { newUid: uids() });
  assert.deepEqual(r.ops, [{ op: "delete", uid: "b" }]);
});

test("planSetQuote: not-found", () => {
  assert.equal(planSetQuote(ob("n", "x"), { label: "about", attrUid: "a" }, "q").reason, "not-found");
});

test("normQuote, findNode", () => {
  assert.equal(normQuote("  a "), "a");
  assert.equal(normQuote(" "), null);
  assert.equal(normQuote(3), null);
  const note = contractNote();
  assert.equal(findNode(note, "c4q").parent.uid, "c4");
  assert.equal(findNode(note, "n1").parent, null);
  assert.equal(findNode(note, "zz"), null);
});

test("applyOps: numeric order inserts and renumbers; bad ops throw; input untouched", () => {
  const note = ob("n", "x", [ob("a", "A"), ob("c", "C")]);
  const out = applyOps(note, [{ op: "create", uid: "b", parent: "n", order: 1, string: "B" }]);
  assert.deepEqual(out.children.map((c) => [c.uid, c.order]), [["a", 0], ["b", 1], ["c", 2]]);
  assert.equal(note.children.length, 2);
  assert.throws(() => applyOps(note, [{ op: "update", uid: "zz", string: "" }]));
  assert.throws(() => applyOps(note, [{ op: "delete", uid: "n" }]));
  assert.throws(() => applyOps(note, [{ op: "create", uid: "a", parent: "n", order: "last", string: "" }]));
  assert.throws(() => applyOps(note, [{ op: "create", uid: "q", parent: "zz", order: "last", string: "" }]));
  assert.throws(() => applyOps(note, [{ op: "move", uid: "a" }]));
});

// ---- property test ----

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LABELS = ["about", "supports", "see also", "contradicts"];
const TARGETS = ["t1", "t2", "t3", "t4"];
const QUOTES = [null, null, "the first cup", "a long steep"];

function randomNote(r, mint) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  const refs = (n) => Array.from({ length: n }, () => (r() < 0.8 ? `((${pick(TARGETS)}))` : pick(["[[Tea]]", "#green"]))).join(" ");
  const block = (depth) => {
    const kind = Math.floor(r() * 10);
    const uid = mint();
    const kids = [];
    if (kind === 0) return ob(uid, "a plain line about kettles");
    if (kind === 1) {
      if (r() < 0.4) kids.push(ob(mint(), "a comment"));
      if (r() < 0.2) kids.push(ob(mint(), refs(1)));
      if (r() < 0.2) kids.push(ob(mint(), "role:: lead"));
      return ob(uid, `${pick(LABELS)}:: ${refs(1 + Math.floor(r() * 3))}`, kids);
    }
    if (kind === 2) return ob(uid, `${pick(LABELS)}:: words, ((${pick(TARGETS)}))`);
    if (kind === 3) {
      const n = Math.floor(r() * 3);
      for (let i = 0; i < n; i++) kids.push(ob(mint(), r() < 0.8 ? refs(1 + Math.floor(r() * 2)) : ""));
      if (r() < 0.2) kids.push(ob(mint(), "role:: lead"));
      return ob(uid, `${pick(LABELS)}::`, kids);
    }
    if (kind === 4) return ob(uid, `${pick(LABELS)}::`, [ob(mint(), "a text value")]);
    if (kind === 5) return ob(uid, `${pick(LABELS)}:: ((${pick(TARGETS)}))`, [ob(mint(), `quote:: ${pick(QUOTES.slice(2))}`)]);
    if (kind === 6 && depth < 2) {
      const n = 1 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) kids.push(block(depth + 1));
      return ob(uid, "roam/meta::", kids);
    }
    if (kind === 7) return ob(uid, `BT_attrProject:: ((${pick(TARGETS)}))`);
    if (kind === 8) return ob(uid, `quote:: ((${pick(TARGETS)}))`);
    return ob(uid, `${pick(LABELS)}:: ((${pick(TARGETS)}))`);
  };
  const n = Math.floor(r() * 6);
  return ob("note", "A note on tea", Array.from({ length: n }, () => block(0)));
}

function flat(note) {
  const out = new Map();
  const walk = (n, parent) => {
    out.set(n.uid, { string: n.string, parent });
    for (const c of n.children || []) walk(c, n.uid);
  };
  walk(note, null);
  return out;
}

const blockRefs = (s) => refTokens(s).filter((t) => t.kind === "block").map((t) => t.value).sort();
const otherRefs = (s) => refTokens(s).filter((t) => t.kind !== "block").map((t) => `${t.kind}:${t.value}`).sort();

function checkOps(before, after, ops) {
  const a = flat(before);
  const z = flat(after);
  const named = new Set(ops.map((o) => o.uid));
  const deleted = new Set();
  for (const o of ops) if (o.op === "delete") for (const [uid] of flat(findNode(before, o.uid).node)) deleted.add(uid);
  for (const [uid, v] of a) {
    assert.notEqual(v.string.startsWith("BT_attr") && named.has(uid), true, "a BT_attr block was named");
    if (named.has(uid) || deleted.has(uid)) continue;
    assert.deepEqual(z.get(uid), v, `unnamed block ${uid} changed`);
  }
  assert.ok(!deleted.has("note"), "note deleted");
  for (const o of ops) {
    if (o.op !== "update" || !a.has(o.uid)) continue;
    const was = a.get(o.uid).string;
    if (was.startsWith("quote::")) continue;
    assert.deepEqual(otherRefs(o.string), otherRefs(was), `page refs or tags changed in ${o.uid}`);
    const x = blockRefs(was);
    const y = blockRefs(o.string);
    assert.equal(Math.abs(x.length - y.length), 1, `update ${o.uid} changed more than one reference: ${was} -> ${o.string}`);
  }
}

const sortKeys = (list) => list.slice().sort();

test("property: random notes and link / unlink / relabel / set-quote sequences", () => {
  let runs = 0;
  let applied = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed);
    let n = 0;
    const mint = () => `b${seed}x${++n}`;
    let note = randomNote(r, mint);
    let expected = keys(note);
    for (let step = 0; step < 12; step++) {
      const pick = (list) => list[Math.floor(r() * list.length)];
      const links = readLinks(note);
      const action = Math.floor(r() * 4);
      let plan;
      let next = expected.slice();
      const drop = (k) => { const i = next.indexOf(k); assert.ok(i >= 0); next.splice(i, 1); };
      const addIfAbsent = (k) => { if (!next.includes(k)) next.push(k); };
      const keyOf = (l, label = l.label, quote = l.quote) => `${label}|${l.target}|${quote ?? ""}`;
      if (action === 0 || !links.length) {
        const label = pick(LABELS);
        const target = pick(TARGETS);
        const quote = pick(QUOTES);
        plan = planLink(note, { target, label, quote, newUid: mint });
        addIfAbsent(`${label}|${target}|${quote ?? ""}`);
      } else if (action === 1) {
        const l = pick(links);
        plan = planUnlink(note, l);
        drop(keyOf(l));
      } else if (action === 2) {
        const l = pick(links);
        const label = pick(LABELS);
        plan = planRelabel(note, l, label, { newUid: mint });
        if (label !== l.label) { drop(keyOf(l)); addIfAbsent(keyOf(l, label)); }
      } else {
        const l = pick(links);
        const quote = pick(QUOTES);
        plan = planSetQuote(note, l, quote, { newUid: mint });
        if ((quote ?? null) !== (l.quote ?? null)) { drop(keyOf(l)); addIfAbsent(keyOf(l, l.label, quote)); }
      }
      runs++;
      if (!plan.ok) {
        assert.equal(plan.reason, "sub-content", `seed ${seed} step ${step}`);
        assert.deepEqual(plan.ops, []);
        continue;
      }
      const after = applyOps(note, plan.ops);
      checkOps(note, after, plan.ops);
      assert.deepEqual(sortKeys(keys(after)), sortKeys(next), `seed ${seed} step ${step}`);
      if (plan.ops.length) applied++;
      note = after;
      expected = next;
    }
  }
  assert.ok(runs >= 4000);
  assert.ok(applied > 1500, `only ${applied} plans changed the tree`);
});
