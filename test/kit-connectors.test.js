import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, snapshot } from "./fake-dom.js";
import { createConnectors, curvePath } from "../src/kit/connectors.js";
import { markOwner } from "../src/kit/dom.js";

function setup() {
  const win = createFakeWindow();
  const root = win.document.createElement("div");
  win.document.body.append(root);
  return { win, doc: win.document, root };
}

test("curvePath leaves the side of the note that faces the target", () => {
  const note = { x: 800, y: 100, w: 200, h: 60 };
  const left = curvePath(note, { x: 100, y: 300, w: 300, h: 20 });
  assert.equal(left.start.x, 800);
  assert.equal(left.end.x, 400, "ends on the right edge of a target on the left");
  assert.equal(left.end.y, 310);
  const right = curvePath({ x: 0, y: 0, w: 100, h: 40 }, { x: 300, y: 0, w: 50, h: 10 });
  assert.equal(right.start.x, 100);
  assert.equal(right.end.x, 300);
  assert.match(right.d, /^M100 14 C/);
});

test("one SVG layer per root, shared by instances, removed with the last one", () => {
  const { doc, root } = setup();
  const before = snapshot(root);
  const a = createConnectors(root);
  const b = createConnectors(root);
  assert.equal(root.querySelectorAll("svg").length, 1);
  assert.equal(a.element, b.element);
  assert.equal(a.element.getAttribute("pointer-events"), "none");
  a.destroy();
  assert.equal(root.querySelectorAll("svg").length, 1);
  b.destroy();
  b.destroy();
  assert.deepEqual(snapshot(root), before);
  const other = doc.createElement("div");
  doc.body.append(other);
  const c = createConnectors(root);
  const d = createConnectors(other);
  assert.notEqual(c.element, d.element, "two roots, two layers");
  c.destroy();
  d.destroy();
});

test("show draws one curve and one end mark per target; clear respects keys", () => {
  const { root } = setup();
  const c = createConnectors(root);
  const from = { x: 600, y: 10, w: 200, h: 50 };
  assert.equal(c.show(from, [{ x: 10, y: 10, w: 50, h: 10 }, null, { x: 10, y: 90, w: 50, h: 10 }], { key: "n1" }), 2);
  assert.equal(root.querySelectorAll("path").length, 2);
  assert.equal(root.querySelectorAll("circle").length, 2);
  c.clear("n2");
  assert.equal(root.querySelectorAll("path").length, 2, "other key leaves the lines");
  c.clear("n1");
  assert.equal(root.querySelectorAll("path").length, 0);
  c.show(from, [{ x: 10, y: 10, w: 50, h: 10 }], { kind: "pick" });
  assert.ok(root.querySelector("path").classList.contains("mgn-line--pick"));
  c.clear();
  assert.equal(c.showPairs([{ from, to: { x: 1, y: 1, w: 5, h: 5 } }, { from: { x: 600, y: 90, w: 200, h: 40 }, to: { x: 1, y: 1, w: 5, h: 5 } }], { key: "a1" }), 2);
  assert.equal(c.key, "a1");
  c.clear();
  c.mark([{ rect: { x: 1, y: 2, w: 3, h: 4 }, kind: "picked" }]);
  assert.equal(root.querySelectorAll("rect").length, 1);
  c.unmark();
  assert.equal(root.querySelectorAll("rect").length, 0);
  c.destroy();
});

test("refuses a root inside another owner's marker", () => {
  const { root } = setup();
  markOwner(root, "plexus-diagram");
  const refused = createConnectors(root, { owner: "roam-margin-notes" });
  assert.deepEqual(refused, { ok: false, reason: "owned", owner: "plexus-diagram" });
  assert.equal(root.querySelectorAll("svg").length, 0);
  const ok = createConnectors(root, { owner: "plexus-diagram" });
  assert.equal(ok.ok, true);
  ok.destroy();
});

test("layer takes the theme of the root", () => {
  const { doc, root } = setup();
  doc.body.classList.add("rm-dark-theme");
  const c = createConnectors(root);
  assert.ok(c.element.parentNode.classList.contains("mgn-dark"));
  doc.body.classList.remove("rm-dark-theme");
  c.refreshTheme();
  assert.ok(c.element.parentNode.classList.contains("mgn-light"));
  c.destroy();
});
