import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { buildMargin, readLinks } from "../src/core/index.js";
import { ob } from "./fixtures/notes.js";

const BUDGET_MS = process.env.CI ? 40 : 20;

// CPU time of fn in ms (user + system), so a busy machine does not fail the budget. One untimed warm-up run, then
// the best of five.
function cpuMs(fn) {
  fn();
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const t0 = process.cpuUsage();
    fn();
    const d = process.cpuUsage(t0);
    best = Math.min(best, (d.user + d.system) / 1000);
  }
  return best;
}

function makeNotes(count, kids, anchorCount) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = `hl${i % anchorCount}`;
    const b = `hl${(i * 7) % anchorCount}`;
    const children = [
      ob(`n${i}c0`, `about:: ((${a}))`),
      ob(`n${i}c1`, `supports:: ((${b})) [[Tea]] ((far${i}))`),
      ob(`n${i}c2`, "see also::", [ob(`n${i}c2a`, `((${a}))`), ob(`n${i}c2b`, "a text value")]),
      ob(`n${i}c3`, `questions:: ((${b}))`, [ob(`n${i}c3q`, "quote:: the wide cup cools fast")]),
      ob(`n${i}c4`, "a plain line about bridges and their arches"),
    ].slice(0, kids);
    out.push({ ...ob(`n${i}`, `Note ${i} on tea`, children), parent: i % 3 === 0 ? a : undefined });
  }
  return out;
}

test(`readLinks over 2,000 notes with 5 children each stays under ${BUDGET_MS} ms CPU`, () => {
  const notes = makeNotes(2000, 5, 300);
  let total = 0;
  const ms = cpuMs(() => { total = 0; for (const n of notes) total += readLinks(n).length; });
  assert.equal(total, 2000 * 5);
  if (process.env.CORE_SPEED_LOG) process.stdout.write(`# readLinks ${ms.toFixed(1)} ms\n`);
  assert.ok(ms < BUDGET_MS, `readLinks took ${ms.toFixed(1)} ms`);
});

test(`buildMargin for 300 anchors and 600 notes stays under ${BUDGET_MS} ms CPU`, () => {
  const anchors = Array.from({ length: 300 }, (_, i) => (i % 5 === 0 ? { uid: `hl${i}`, quote: "the wide cup cools fast" } : { uid: `hl${i}` }));
  const notes = makeNotes(600, 5, 300);
  let m;
  const ms = cpuMs(() => { m = buildMargin({ anchors, notes }); });
  assert.equal(m.notes.length, 600);
  if (process.env.CORE_SPEED_LOG) process.stdout.write(`# buildMargin ${ms.toFixed(1)} ms\n`);
  assert.ok(ms < BUDGET_MS, `buildMargin took ${ms.toFixed(1)} ms`);
});

test("src/core is pure: relative imports inside the folder only, no DOM, window or Roam API", () => {
  const dir = new URL("../src/core/", import.meta.url);
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".js")) continue;
    const src = readFileSync(new URL(file, dir), "utf8").replace(/^\s*\/\/.*$/gm, "");
    for (const m of src.matchAll(/\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']/g)) {
      const spec = m[1] ?? m[2];
      assert.match(spec, /^\.\/[\w-]+\.js$/, `${file} imports ${spec}`);
    }
    assert.doesNotMatch(src, /\b(?:window|document|roamAlphaAPI|globalThis|localStorage|setTimeout|setInterval|require)\b/, file);
  }
});
