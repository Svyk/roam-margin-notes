import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow } from "./fake-dom.js";
import { applyTheme, luminance, parseColor, resolveTheme } from "../src/kit/theme.js";
import { checkMount, listenerBag, markOwner, ownerOf, rectIn, truncate } from "../src/kit/dom.js";

function setup() {
  const win = createFakeWindow();
  const doc = win.document;
  const page = doc.createElement("div");
  const el = doc.createElement("div");
  page.append(el);
  doc.body.append(page);
  return { win, doc, page, el };
}

test("parseColor reads rgb, rgba, hex and transparent", () => {
  assert.deepEqual(parseColor("rgb(10, 20, 30)"), { r: 10, g: 20, b: 30, a: 1 });
  assert.deepEqual(parseColor("rgba(10, 20, 30, 0.5)"), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(parseColor("rgb(10 20 30 / 40%)"), { r: 10, g: 20, b: 30, a: 0.4 });
  assert.deepEqual(parseColor("#fff"), { r: 255, g: 255, b: 255, a: 1 });
  assert.equal(parseColor("transparent").a, 0);
  assert.equal(parseColor("hsl(1 2 3)"), null);
  assert.ok(luminance({ r: 255, g: 255, b: 255 }) > 0.99);
  assert.ok(luminance({ r: 0, g: 0, b: 0 }) < 0.01);
});

test("explicit host option wins over everything", () => {
  const { doc, el } = setup();
  doc.documentElement.classList.add("bp3-dark");
  assert.equal(resolveTheme(el, "light"), "light");
  assert.equal(resolveTheme(el, "dark"), "dark");
});

test("each Roam dark marker gives dark", () => {
  const markers = [
    (d) => d.documentElement.classList.add("bp3-dark"),
    (d) => d.body.classList.add("rm-dark-theme"),
    (d) => d.body.classList.add("roam-body", "dark"),
    (d) => d.body.classList.add("bt-theme-dark"),
  ];
  for (const add of markers) {
    const { doc, el } = setup();
    assert.equal(resolveTheme(el), "light");
    add(doc);
    assert.equal(resolveTheme(el), "dark");
  }
  const { doc, el } = setup();
  doc.body.classList.add("dark");
  assert.equal(resolveTheme(el), "light", "body.dark alone is not a Roam marker");
});

test("luminance walks up to the first painted ancestor (Roam paints only body)", () => {
  const { win, doc, el } = setup();
  win.prefersDark = true;
  doc.body._bg = "rgb(32, 34, 37)";
  assert.equal(resolveTheme(el), "dark");
  doc.body._bg = "rgb(250, 250, 248)";
  assert.equal(resolveTheme(el), "light", "OS hint ignored while mounted");
  el.parentNode._bg = "rgba(0, 0, 0, 0.1)";
  assert.equal(resolveTheme(el), "light", "faint tints are skipped");
});

test("OS hint only when the element is not mounted", () => {
  const { win, doc } = setup();
  const loose = doc.createElement("div");
  win.prefersDark = true;
  assert.equal(resolveTheme(loose), "dark");
  win.prefersDark = false;
  assert.equal(resolveTheme(loose), "light");
});

test("applyTheme toggles mgn-light and mgn-dark", () => {
  const { el } = setup();
  applyTheme(el, "dark");
  assert.ok(el.classList.contains("mgn-dark"));
  assert.ok(!el.classList.contains("mgn-light"));
  applyTheme(el, "light");
  assert.ok(el.classList.contains("mgn-light"));
  assert.ok(!el.classList.contains("mgn-dark"));
});

test("owner marker: refuse inside another owner, allow the same owner, unmark restores", () => {
  const { page, el } = setup();
  assert.deepEqual(checkMount(el, "a"), { ok: true });
  const unmark = markOwner(page, "plexus-diagram");
  assert.equal(ownerOf(el), "plexus-diagram");
  assert.deepEqual(checkMount(el, "roam-margin-notes"), { ok: false, reason: "owned", owner: "plexus-diagram" });
  assert.deepEqual(checkMount(el), { ok: false, reason: "owned", owner: "plexus-diagram" });
  assert.deepEqual(checkMount(el, "plexus-diagram"), { ok: true });
  unmark();
  assert.equal(page.hasAttribute("data-mgn-owner"), false);
  assert.deepEqual(checkMount(null), { ok: false, reason: "no-root" });
});

test("rectIn converts to root coordinates with scroll", () => {
  const { page, el } = setup();
  page._rect = { left: 100, top: 50, width: 800, height: 600 };
  page.scrollTop = 200;
  el._rect = { left: 130, top: 70, width: 40, height: 10 };
  assert.deepEqual(rectIn(page, el), { x: 30, y: 220, w: 40, h: 10 });
});

test("listenerBag removes every listener it added", () => {
  const { win, el } = setup();
  const before = win.listenerCount();
  const bag = listenerBag();
  bag.on(el, "click", () => {});
  const off = bag.on(win, "keydown", () => {}, true);
  assert.equal(win.listenerCount(), before + 2);
  off();
  assert.equal(win.listenerCount(), before + 1);
  bag.clear();
  assert.equal(win.listenerCount(), before);
});

test("truncate collapses whitespace and adds an ellipsis", () => {
  assert.equal(truncate("  a\n b  "), "a b");
  assert.equal(truncate("abcdefghij", 5), "abcd…");
});
