import assert from "node:assert/strict";
import test from "node:test";

import { gutterMode, computeGutterWidth, WIDE_THRESHOLD } from "../src/gutter.js";

test("WIDE_THRESHOLD is 190", () => {
  assert.equal(WIDE_THRESHOLD, 190);
});

test("gutterMode returns 'side' at and above 190", () => {
  assert.equal(gutterMode(190), "side");
  assert.equal(gutterMode(250), "side");
  assert.equal(gutterMode(1000), "side");
});

test("gutterMode returns 'ear' below 190", () => {
  assert.equal(gutterMode(189), "ear");
  assert.equal(gutterMode(0), "ear");
  assert.equal(gutterMode(100), "ear");
});

test("computeGutterWidth is articleRight - parentRight, clamped at 0", () => {
  assert.equal(computeGutterWidth({ right: 400 }, { right: 600 }), 200);
  assert.equal(computeGutterWidth({ right: 600 }, { right: 400 }), 0);
  assert.equal(computeGutterWidth(null, { right: 600 }), 0);
  assert.equal(computeGutterWidth({ right: 400 }, null), 0);
});