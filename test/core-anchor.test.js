import { test } from "node:test";
import assert from "node:assert/strict";
import { describeRange, locateInParagraphs, locateQuote } from "../src/core/index.js";

const essay = "Tea cools fast in a wide cup. Tea cools slowly in a tall pot. A wide cup suits green tea.";

test("describeRange gives quote, prefix, suffix and start, clamped", () => {
  const at = essay.indexOf("wide cup");
  assert.deepEqual(describeRange(essay, at, at + 8, { context: 8 }), { quote: "wide cup", prefix: "st in a ", suffix: ". Tea co", start: at });
  assert.deepEqual(describeRange("short", 1, 3), { quote: "ho", prefix: "s", suffix: "rt", start: 1 });
  assert.deepEqual(describeRange("short", -4, 99, { context: 2 }), { quote: "short", prefix: "", suffix: "", start: 0 });
  assert.deepEqual(describeRange("short", 4, 2), { quote: "", prefix: "shor", suffix: "t", start: 4 });
  assert.deepEqual(describeRange(null, 0, 3), { quote: "", prefix: "", suffix: "", start: 0 });
});

test("exact at the stored offset wins", () => {
  const sel = describeRange(essay, essay.lastIndexOf("wide cup"), essay.lastIndexOf("wide cup") + 8);
  assert.deepEqual(locateQuote(essay, sel), { start: sel.start, end: sel.start + 8 });
});

test("exact elsewhere: best prefix and suffix agreement, then nearest to the stored offset", () => {
  const first = essay.indexOf("wide cup");
  const second = essay.lastIndexOf("wide cup");
  const moved = `Intro line. ${essay}`;
  const sel = describeRange(essay, second, second + 8);
  assert.deepEqual(locateQuote(moved, sel), { start: second + 12, end: second + 20 });
  const sel1 = describeRange(essay, first, first + 8);
  assert.deepEqual(locateQuote(moved, sel1), { start: first + 12, end: first + 20 });
  assert.deepEqual(locateQuote(moved, { quote: "wide cup", start: second }), { start: second + 12, end: second + 20 });
  assert.deepEqual(locateQuote(moved, { quote: "wide cup" }), { start: first + 12, end: first + 20 });
  assert.deepEqual(locateQuote(essay, { quote: "Tea cools", suffix: " slowly" }), { start: 30, end: 39 });
});

test("whitespace runs and curly quotes are matched loosely, mapped back to the source", () => {
  const text = "She said “steep it”   and\n\nwaited.";
  assert.deepEqual(locateQuote(text, { quote: "\"steep it\" and waited" }), { start: 9, end: 33 });
  const near = "a  b ... a b";
  assert.deepEqual(locateQuote(near, { quote: "a\tb", start: 9 }), { start: 9, end: 12 });
  assert.deepEqual(locateQuote(near, { quote: "a\tb", start: 0 }), { start: 0, end: 4 });
  assert.deepEqual(locateQuote(near, { quote: " a\tb ", start: 8 }), { start: 9, end: 12 });
});

test("no fuzzy match: a changed word gives null", () => {
  assert.equal(locateQuote(essay, { quote: "Tea cools quickly" }), null);
  assert.equal(locateQuote(essay, { quote: "" }), null);
  assert.equal(locateQuote(essay, { quote: "   " }), null);
  assert.equal(locateQuote("", { quote: "x" }), null);
  assert.equal(locateQuote(essay, null), null);
});

test("a stored offset past the text falls back to search", () => {
  assert.deepEqual(locateQuote("one two", { quote: "two", start: 50 }), { start: 4, end: 7 });
});

test("locateInParagraphs: within one paragraph, with para-relative offsets", () => {
  const paras = ["The bridge has three arches.", "Each arch is stone.", "The arches face the river."];
  assert.deepEqual(locateInParagraphs(paras, { quote: "arch", para: 1, start: 5 }), [{ para: 1, start: 5, end: 9 }]);
  assert.deepEqual(locateInParagraphs(paras, { quote: "arches", para: 2, start: 4 }), [{ para: 2, start: 4, end: 10 }]);
  assert.deepEqual(locateInParagraphs(paras, { quote: "arches" }), [{ para: 0, start: 21, end: 27 }]);
});

test("locateInParagraphs: a quote across paragraph ends is split per paragraph", () => {
  const paras = ["The bridge has three arches.", "Each arch is stone.", "The arches face the river."];
  assert.deepEqual(locateInParagraphs(paras, { quote: "three arches.\nEach arch" }), [
    { para: 0, start: 15, end: 28 },
    { para: 1, start: 0, end: 9 },
  ]);
  assert.deepEqual(locateInParagraphs(paras, { quote: "stone.\n\n  The arches" }), [
    { para: 1, start: 13, end: 19 },
    { para: 2, start: 0, end: 10 },
  ]);
  assert.deepEqual(locateInParagraphs(paras, { quote: "arches. Each arch is stone. The" }), [
    { para: 0, start: 21, end: 28 },
    { para: 1, start: 0, end: 19 },
    { para: 2, start: 0, end: 3 },
  ]);
});

test("locateInParagraphs: no match, empty input", () => {
  assert.deepEqual(locateInParagraphs(["a b"], { quote: "c" }), []);
  assert.deepEqual(locateInParagraphs([], { quote: "a" }), []);
  assert.deepEqual(locateInParagraphs(null, { quote: "a" }), []);
  assert.deepEqual(locateInParagraphs(["", "tea"], { quote: "tea", para: 1, start: 0 }), [{ para: 1, start: 0, end: 3 }]);
});
