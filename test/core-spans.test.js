import { test } from "node:test";
import assert from "node:assert/strict";
import { matchSpan, normText, spansOf, unwrapSpan, visibleText, wrapSpan } from "../src/core/index.js";

const vis = (s) => visibleText(s).text;

test("visibleText strips formatting and shows what Roam renders", () => {
  assert.equal(vis("a **bold** and __it__ and ~~gone~~ and ^^hl^^ z"), "a bold and it and gone and hl z");
  assert.equal(vis("see [tea notes](https://example.com/tea) now"), "see tea notes now");
  assert.equal(vis("see [the arch]([[Bridges]]) and [that](((abc123def)))"), "see the arch and that");
  assert.equal(vis("[[Green Tea]] and [[a [[b]] c]]"), "Green Tea and a b c");
  assert.equal(vis("#tea and #[[green tea]] and #.hidden and #[[.hidden too]] end"), "#tea and #green tea and  and  end");
  assert.equal(vis("run `x **y**` and ```\ncode ((a1))\n```"), "run x **y** and \ncode ((a1))\n");
  assert.equal(vis("ref ((abc123def)) and {{[[TODO]]}} and {{embed: ((a1))}}"), "ref ((abc123def)) and {{[[TODO]]}} and {{embed: ((a1))}}");
  assert.equal(vis("an image ![a cup](https://example.com/cup.png) here"), "an image  here");
  assert.equal(vis("lonely ** star"), "lonely ** star");
  assert.equal(vis("Steep time:: **three** minutes"), "Steep time: three minutes");
  assert.equal(vis("[[Steep]]:: three"), "Steep: three");
  assert.equal(vis(""), "");
  assert.equal(vis(null), "");
});

test("visibleText.toSource maps start and end offsets back", () => {
  const s = "a **bold** [[Page]] word";
  const v = visibleText(s);
  assert.equal(v.text, "a bold Page word");
  const at = v.text.indexOf("bold");
  assert.equal(v.toSource(at), 4);
  assert.equal(v.toSource(at + 4, "end"), 8);
  const p = v.text.indexOf("Page");
  assert.equal(s.slice(v.toSource(p), v.toSource(p + 4, "end")), "Page");
  assert.equal(v.toSource(v.text.length), s.length);
  assert.equal(v.toSource(0, "end"), 0);
  assert.equal(v.toSource(-5), 0);
  assert.equal(v.toSource(999, "end"), s.length);
  assert.equal(visibleText("").toSource(0, "end"), 0);
});

test("spansOf finds ^^ spans outside code, skipping empty ones", () => {
  const s = "a ^^first **one**^^ b `^^no^^` ^^ ^^ c ^^second^^ d ^^open";
  const sp = spansOf(s);
  assert.deepEqual(sp.map((x) => [x.start, x.end, x.text, x.inner]), [
    [2, 19, "first one", "first **one**"],
    [39, 49, "second", "second"],
  ]);
  assert.deepEqual(spansOf("plain"), []);
  assert.deepEqual(spansOf(undefined), []);
});

test("spansOf reads Color Highlighter tags", () => {
  const s = "x #c:Blue ^^sky^^ and #[[c:red]] ^^brick^^";
  const sp = spansOf(s);
  assert.deepEqual(sp.map((x) => [x.color, x.tagStart, x.text]), [["blue", 2, "sky"], ["red", 22, "brick"]]);
});

test("wrapSpan by source range; round trip with spansOf and unwrapSpan", () => {
  const s = "The bridge spans the river in three arches.";
  const r = wrapSpan(s, { start: 4, end: 17 });
  assert.deepEqual(r, { ok: true, string: "The ^^bridge spans^^ the river in three arches.", start: 4, end: 20 });
  const [span] = spansOf(r.string);
  assert.deepEqual([span.start, span.end, span.text], [4, 20, "bridge spans"]);
  assert.equal(unwrapSpan(r.string, span), s);
});

test("wrapSpan by quote and occurrence, mapped through markup", () => {
  const s = "Tea, **hot** tea, and [[Green Tea]] tea.";
  const r0 = wrapSpan(s, { quote: "tea" });
  assert.equal(r0.string, "Tea, **hot** ^^tea^^, and [[Green Tea]] tea.");
  const r1 = wrapSpan(s, { quote: "tea", occurrence: 1 });
  assert.equal(r1.string, "Tea, **hot** tea, and [[Green Tea]] ^^tea^^.");
  assert.equal(wrapSpan(s, { quote: "hot" }).string, "Tea, **^^hot^^** tea, and [[Green Tea]] tea.");
  assert.equal(wrapSpan(s, { quote: "hot tea" }).string, "Tea, ^^**hot** tea^^, and [[Green Tea]] tea.");
  assert.equal(wrapSpan(s, { quote: "Green Tea tea" }).string, "Tea, **hot** tea, and ^^[[Green Tea]] tea^^.");
  assert.equal(wrapSpan("a  “quoted”   words", { quote: "\"quoted\" words" }).string, "a  ^^“quoted”   words^^");
  assert.deepEqual(wrapSpan(s, { quote: "coffee" }), { ok: false, reason: "not-found" });
  assert.deepEqual(wrapSpan(s, { quote: "tea", occurrence: 5 }), { ok: false, reason: "not-found" });
  assert.deepEqual(wrapSpan(s, { quote: "  " }), { ok: false, reason: "empty" });
  for (const q of ["Tea", "tea", "hot", "Green Tea tea"]) {
    const r = wrapSpan(s, { quote: q });
    const i = matchSpan(spansOf(r.string), q);
    assert.ok(i >= 0, q);
    assert.equal(unwrapSpan(r.string, spansOf(r.string)[i]), s, q);
  }
});

test("wrapSpan trims edge whitespace and refuses what it would break", () => {
  const s = "see [[Green Tea]] and `code here` and **bold text** and ((abc123def)) and ^^old^^ ok https://example.com/x y";
  assert.equal(wrapSpan(s, { start: 3, end: 18 }).string.slice(0, 25), "see ^^[[Green Tea]]^^ and");
  assert.deepEqual(wrapSpan(s, { start: 4, end: 10 }), { ok: false, reason: "crosses-markup" });
  assert.deepEqual(wrapSpan(s, { start: 24, end: 28 }), { ok: false, reason: "in-code" });
  const bold = s.indexOf("**bold");
  assert.deepEqual(wrapSpan(s, { start: bold, end: bold + 6 }), { ok: false, reason: "crosses-markup" });
  assert.deepEqual(wrapSpan(s, { start: bold + 1, end: bold + 6 }), { ok: false, reason: "crosses-markup" });
  assert.equal(wrapSpan(s, { start: bold + 2, end: bold + 6 }).ok, true);
  assert.equal(wrapSpan(s, { start: bold, end: bold + 13 }).ok, true);
  const ref = s.indexOf("((abc");
  assert.deepEqual(wrapSpan(s, { start: ref + 2, end: ref + 6 }), { ok: false, reason: "crosses-markup" });
  const old = s.indexOf("^^old");
  assert.deepEqual(wrapSpan(s, { start: old + 2, end: old + 5 }), { ok: false, reason: "already-highlighted" });
  assert.deepEqual(wrapSpan(s, { start: old - 4, end: old + 3 }), { ok: false, reason: "overlaps-highlight" });
  const url = s.indexOf("https");
  assert.deepEqual(wrapSpan(s, { start: url + 8, end: url + 15 }), { ok: false, reason: "crosses-markup" });
  assert.deepEqual(wrapSpan(s, { start: 3, end: 4 }), { ok: false, reason: "empty" });
  assert.deepEqual(wrapSpan(s, { start: 5, end: 2 }), { ok: false, reason: "out-of-range" });
  assert.deepEqual(wrapSpan(s, { start: 0, end: 9999 }), { ok: false, reason: "out-of-range" });
  assert.deepEqual(wrapSpan(s, null), { ok: false, reason: "out-of-range" });
  assert.deepEqual(wrapSpan("lone ^^ marker", { start: 0, end: 10 }), { ok: false, reason: "overlaps-highlight" });
  assert.deepEqual(wrapSpan("about:: three arches", { start: 2, end: 12 }), { ok: false, reason: "crosses-markup" });
  assert.equal(wrapSpan("about:: three arches", { quote: "three" }).string, "about:: ^^three^^ arches");
  assert.deepEqual(wrapSpan("a [alias text](https://x.y) b", { quote: "alias" }), { ok: false, reason: "crosses-markup" });
});

test("unwrapSpan removes a Color Highlighter tag; leaves a moved span alone", () => {
  const s = "x #c:blue ^^sky^^ y";
  assert.equal(unwrapSpan(s, spansOf(s)[0]), "x sky y");
  assert.equal(unwrapSpan("no span", { start: 0, end: 7 }), "no span");
  assert.equal(unwrapSpan("abc", null), "abc");
});

test("round trip: wrap then unwrap restores every string byte for byte", () => {
  const strings = [
    "The tea cooled while we talked about bridges.",
    "**Bold** start, [[Page]] middle, `code` and an end.",
    "Line one\nline two with ((abc123def)) inside.",
    "  padded  text  ",
  ];
  for (const s of strings) {
    for (let a = 0; a < s.length; a++) {
      for (let b = a + 1; b <= s.length; b++) {
        const r = wrapSpan(s, { start: a, end: b });
        if (!r.ok) continue;
        const sp = spansOf(r.string);
        const i = sp.findIndex((x) => x.start === r.start && x.end === r.end);
        assert.ok(i >= 0, `${JSON.stringify(s)} ${a}-${b}`);
        assert.equal(unwrapSpan(r.string, sp[i]), s);
      }
    }
  }
});

test("matchSpan and normText", () => {
  const sp = spansOf("^^one  two^^ and ^^“three”^^");
  assert.equal(matchSpan(sp, "one  two"), 0);
  assert.equal(matchSpan(sp, "one two"), 0);
  assert.equal(matchSpan(sp, "\"three\""), 1);
  assert.equal(matchSpan(sp, "four"), -1);
  assert.equal(matchSpan(sp, " "), -1);
  assert.equal(matchSpan(null, "x"), -1);
  assert.equal(normText("  a\n\t‘b’  "), "a 'b'");
});
