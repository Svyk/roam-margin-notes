import assert from "node:assert/strict";
import test from "node:test";

import { placeNotes, totalDisplacement } from "../src/kit/layout.js";

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomCase(rand, n, { bounded = false } = {}) {
  const items = [];
  for (let i = 0; i < n; i += 1) {
    items.push({ id: `n${i}`, y: Math.floor(rand() * 120), height: 5 + Math.floor(rand() * 35) });
  }
  items.sort((a, b) => a.y - b.y);
  const gap = Math.floor(rand() * 8);
  const opts = { gap, top: Math.floor(rand() * 20) };
  if (bounded) opts.bottom = 150 + Math.floor(rand() * 200);
  return { items, opts };
}

function assertValid(items, placed, { top = 0, bottom = Infinity, gap = 0 }) {
  assert.equal(placed.length, items.length);
  for (let i = 0; i < items.length; i += 1) {
    assert.equal(placed[i].id, items[i].id, "order kept");
    if (i) assert.ok(placed[i].y >= placed[i - 1].y + items[i - 1].height + gap - 1e-9, "no overlap");
  }
  const total = items.reduce((s, it) => s + it.height, 0) + gap * (items.length - 1);
  if (bottom - top >= total) {
    assert.ok(placed[0].y >= top - 1e-9, "top bound");
    const last = placed.length - 1;
    assert.ok(placed[last].y + items[last].height <= bottom + 1e-9, "bottom bound");
  }
}

// Optimal L1 isotonic values lie on data points or bounds: enumerate them.
function bruteForce(items, { top = 0, bottom = Infinity, gap = 0 }) {
  const n = items.length;
  const offsets = [];
  let acc = 0;
  for (const item of items) { offsets.push(acc); acc += item.height + gap; }
  const total = acc - gap;
  const low = top;
  const high = Number.isFinite(bottom) ? bottom - total : Infinity;
  if (high < low) return null;
  const targets = items.map((item, i) => item.y - offsets[i]);
  const candidates = [...new Set([...targets, low, ...(Number.isFinite(high) ? [high] : [])])]
    .filter((v) => v >= low && v <= high)
    .sort((a, b) => a - b);
  let best = Infinity;
  const walk = (i, minIndex, cost) => {
    if (cost >= best) return;
    if (i === n) { best = cost; return; }
    for (let c = minIndex; c < candidates.length; c += 1) {
      walk(i + 1, c, cost + Math.abs(candidates[c] - targets[i]));
    }
  };
  walk(0, 0, 0);
  return best;
}

test("empty input gives empty output", () => {
  assert.deepEqual(placeNotes([]), []);
  assert.deepEqual(placeNotes(undefined), []);
});

test("notes that do not collide stay where they want to be", () => {
  const placed = placeNotes([
    { id: "a", y: 10, height: 20 },
    { id: "b", y: 100, height: 20 },
  ], { gap: 4 });
  assert.deepEqual(placed, [{ id: "a", y: 10 }, { id: "b", y: 100 }]);
});

test("a colliding pair is centred on its wishes, not pushed down", () => {
  const placed = placeNotes([
    { id: "a", y: 100, height: 40 },
    { id: "b", y: 100, height: 40 },
  ], { gap: 0 });
  // Push-down would give 100/140 (cost 40). Any split of the 40 px is optimal;
  // the median pick puts the cluster at 80/120.
  assert.equal(placed[1].y - placed[0].y, 40);
  assert.equal(totalDisplacement([{ y: 100 }, { y: 100 }], placed), 40);
  assert.ok(placed[0].y < 100, "cluster moved up as well");
});

test("top bound holds the first note down", () => {
  const placed = placeNotes([
    { id: "a", y: 0, height: 30 },
    { id: "b", y: 0, height: 30 },
  ], { top: 0, gap: 5 });
  assert.deepEqual(placed.map((p) => p.y), [0, 35]);
});

test("bottom bound lifts the stack, and overflow keeps the top", () => {
  const lifted = placeNotes([{ id: "a", y: 90, height: 30 }], { top: 0, bottom: 100 });
  assert.equal(lifted[0].y, 70);
  const overflow = placeNotes([
    { id: "a", y: 0, height: 80 },
    { id: "b", y: 0, height: 80 },
  ], { top: 10, bottom: 100 });
  assert.equal(overflow[0].y, 10);
  assert.equal(overflow[1].y, 90);
});

test("a note with no wanted y follows the previous one", () => {
  const placed = placeNotes([
    { id: "a", y: 50, height: 10 },
    { id: "b", y: null, height: 10 },
  ], { gap: 2 });
  assert.equal(placed[0].y, 50);
  assert.equal(placed[1].y, 62);
});

test("property: no overlap, order kept, bounds respected (random cases)", () => {
  const rand = rng(7);
  for (let round = 0; round < 400; round += 1) {
    const { items, opts } = randomCase(rand, 1 + Math.floor(rand() * 30), { bounded: round % 2 === 0 });
    assertValid(items, placeNotes(items, opts), opts);
  }
});

test("property: total displacement equals the brute-force minimum on small cases", () => {
  const rand = rng(42);
  for (let round = 0; round < 300; round += 1) {
    const { items, opts } = randomCase(rand, 1 + Math.floor(rand() * 5), { bounded: round % 3 === 0 });
    const expected = bruteForce(items, opts);
    if (expected == null) continue;
    const placed = placeNotes(items, opts);
    const got = totalDisplacement(items, placed);
    assert.ok(Math.abs(got - expected) < 1e-6, `round ${round}: got ${got}, best ${expected}`);
  }
});

test("300 notes are placed in under 2 ms", () => {
  const rand = rng(3);
  const items = [];
  for (let i = 0; i < 300; i += 1) items.push({ id: `n${i}`, y: Math.floor(rand() * 9000), height: 30 + Math.floor(rand() * 90) });
  items.sort((a, b) => a.y - b.y);
  for (let i = 0; i < 20; i += 1) placeNotes(items, { gap: 8 });
  let best = Infinity;
  for (let i = 0; i < 15; i += 1) {
    const start = performance.now();
    placeNotes(items, { gap: 8 });
    best = Math.min(best, performance.now() - start);
  }
  const budget = process.env.CI ? 4 : 2;
  assert.ok(best < budget, `best of 15 runs took ${best.toFixed(3)} ms`);
});
