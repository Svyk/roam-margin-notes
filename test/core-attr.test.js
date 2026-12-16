import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CORE_REV, DEFAULT_LABEL, QUOTE_ATTR, PASS_THROUGH_FIXED, checkLabel, isBlank, parseAttr, refTokens, refsOnly,
  refsOnlyTokens, stripClassTags,
} from "../src/core/index.js";

const parity = JSON.parse(readFileSync(new URL("./fixtures/attr-parity.json", import.meta.url), "utf8"));
const tok = (t) => ({ type: t.kind, key: t.value, at: t.start, raw: null, end: t.end });
const diagramTok = (t) => ({ type: t.type, key: t.key, at: t.at, raw: null, end: t.at + t.raw.length });

test("constants", () => {
  assert.equal(CORE_REV, 1);
  assert.equal(DEFAULT_LABEL, "about");
  assert.equal(QUOTE_ATTR, "quote");
  assert.equal(PASS_THROUGH_FIXED, "roam/meta");
});

test("parity fixture names the Diagram commit and holds at least 40 strings", () => {
  assert.match(parity.diagramCommit, /^[0-9a-f]{40}$/);
  assert.ok(parity.strings.length >= 40);
});

test("parseAttr agrees with the Diagram on every parity string", () => {
  for (const row of parity.strings) {
    const p = parseAttr(row.input);
    const want = row.parseAttr;
    if (!want) { assert.equal(p, null, row.input); continue; }
    assert.ok(p, row.input);
    assert.equal(p.name, want.name, row.input);
    assert.equal(p.tailAt, want.tailAt, row.input);
    assert.equal(p.tail, row.input.slice(want.tailAt), row.input);
    const kind = refsOnly(p.tail) ? "refs" : isBlank(p.tail) ? "blank" : "text";
    assert.equal(kind, want.kind, row.input);
    if (kind === "refs") {
      assert.deepEqual(refTokens(p.tail).map((t) => tok({ ...t, start: t.start + p.tailAt, end: t.end + p.tailAt })), want.tokens.map(diagramTok), row.input);
    }
    if (kind === "text") assert.equal(stripClassTags(p.tail).trim(), want.text, row.input);
  }
});

test("refsOnly and refTokens agree with the Diagram's refTokens on every parity string", () => {
  for (const row of parity.strings) {
    if (!row.refTokens) { assert.equal(refsOnly(row.input), false, row.input); continue; }
    assert.equal(refsOnly(row.input), true, row.input);
    assert.deepEqual(refTokens(row.input).map(tok), row.refTokens.map(diagramTok), row.input);
  }
});

test("refTokens finds refs inside text, skipping code and class tags", () => {
  const s = "see [[Tea]] and ((a1)) or #green, `((no))` #.cls #[[Black Tea]] x#no";
  assert.deepEqual(refTokens(s).map((t) => [t.kind, t.value, s.slice(t.start, t.end)]), [
    ["page", "Tea", "[[Tea]]"],
    ["block", "a1", "((a1))"],
    ["tag", "green", "#green"],
    ["tag", "Black Tea", "#[[Black Tea]]"],
  ]);
  assert.deepEqual(refTokens("```\n((no))\n``` ((yes))").map((t) => t.value), ["yes"]);
  assert.deepEqual(refTokens("[[a [[b]] c]] tail").map((t) => t.value), ["a [[b]] c"]);
  assert.deepEqual(refTokens("https://example.com/#frag"), []);
  assert.deepEqual(refTokens(""), []);
  assert.deepEqual(refTokens(null), []);
  assert.deepEqual(refTokens("open ` ((a1))").map((t) => t.value), ["a1"]);
});

test("refsOnly: needs one ref; class tags and whitespace allowed; a comma is text", () => {
  assert.equal(refsOnly("((a1)) ((a2))"), true);
  assert.equal(refsOnly(" ((a1)) #.c "), true);
  assert.equal(refsOnly("((a1)), ((a2))"), false);
  assert.equal(refsOnly("#.c"), false);
  assert.equal(refsOnly(""), false);
  assert.equal(refsOnly(undefined), false);
  assert.deepEqual(refsOnlyTokens(" ((a1)) [[P]]").map((t) => t.value), ["a1", "P"]);
  assert.equal(refsOnlyTokens("((a1)) x"), null);
  assert.equal(refsOnlyTokens("#.c"), null);
});

test("isBlank and stripClassTags", () => {
  assert.equal(isBlank("  #.x #[[.y z]] "), true);
  assert.equal(isBlank(" a "), false);
  assert.equal(stripClassTags("a #.x b"), "a b");
});

test("parseAttr: non-strings and edge shapes", () => {
  assert.equal(parseAttr(null), null);
  assert.equal(parseAttr(42), null);
  assert.equal(parseAttr("no colons"), null);
  assert.deepEqual(parseAttr("about:: ((a1))"), { name: "about", tail: " ((a1))", tailAt: 7 });
  assert.deepEqual(parseAttr("[[about]]::"), { name: "about", tail: "", tailAt: 11 });
});

test("checkLabel: every reason", () => {
  assert.deepEqual(checkLabel("  contradicts "), { ok: true, label: "contradicts" });
  assert.deepEqual(checkLabel("see also"), { ok: true, label: "see also" });
  assert.deepEqual(checkLabel(""), { ok: false, reason: "empty" });
  assert.deepEqual(checkLabel("   "), { ok: false, reason: "empty" });
  assert.deepEqual(checkLabel(null), { ok: false, reason: "empty" });
  assert.deepEqual(checkLabel("a".repeat(60)), { ok: true, label: "a".repeat(60) });
  assert.deepEqual(checkLabel("a".repeat(61)), { ok: false, reason: "too-long" });
  assert.deepEqual(checkLabel("a::b"), { ok: false, reason: "has-colons" });
  assert.deepEqual(checkLabel("a:b"), { ok: false, reason: "has-colons" });
  assert.deepEqual(checkLabel("a\nb"), { ok: false, reason: "line-break" });
  assert.deepEqual(checkLabel("a\rb"), { ok: false, reason: "line-break" });
  assert.deepEqual(checkLabel("BT_attrDue"), { ok: false, reason: "reserved" });
  assert.deepEqual(checkLabel("quote"), { ok: false, reason: "reserved" });
  assert.deepEqual(checkLabel("Quote"), { ok: true, label: "Quote" });
  assert.deepEqual(checkLabel("roam/meta"), { ok: false, reason: "pass-through" });
  assert.deepEqual(checkLabel("hidden", { passThrough: ["hidden"] }), { ok: false, reason: "pass-through" });
  assert.deepEqual(checkLabel("hidden", { passThrough: new Set(["hidden"]) }), { ok: false, reason: "pass-through" });
  assert.deepEqual(checkLabel("hidden", { passThrough: (n) => n === "hidden" }), { ok: false, reason: "pass-through" });
  assert.deepEqual(checkLabel("[[about]]"), { ok: false, reason: "invalid" });
  assert.deepEqual(checkLabel("a [[b"), { ok: false, reason: "invalid" });
  assert.deepEqual(checkLabel("#.cls"), { ok: false, reason: "invalid" });
  assert.deepEqual(checkLabel("a [[b]] c"), { ok: true, label: "a [[b]] c" });
});
