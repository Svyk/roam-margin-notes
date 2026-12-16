import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event, snapshot } from "./fake-dom.js";
import { createChips, linkKey } from "../src/kit/chips.js";
import { markOwner } from "../src/kit/dom.js";

function setup() {
  const win = createFakeWindow();
  const host = win.document.createElement("div");
  win.document.body.append(host);
  return { win, doc: win.document, host };
}

const L = (label, target, extra = {}) => ({ label, target, quote: null, attrUid: `a-${label}`, valueUid: null, form: "tail", index: 0, meta: false, ...extra });

test("renders label, preview and x for each link; every control is a labelled button", () => {
  const { host } = setup();
  const chips = createChips(host, {
    links: [L("contradicts", "hl1", { preview: "Steeping time changes the taste of green tea far more than the water temperature ever does" }), L("supports", "hl2")],
  });
  const items = host.querySelectorAll("li");
  assert.equal(items.length, 2);
  const buttons = host.querySelectorAll("button");
  assert.equal(buttons.length, 6);
  for (const b of buttons) {
    assert.equal(b.getAttribute("type"), "button");
    assert.ok(b.getAttribute("aria-label"));
  }
  assert.equal(items[0].querySelector(".mgn-chip__label").textContent, "contradicts");
  assert.ok(items[0].querySelector(".mgn-chip__target").textContent.endsWith("…"), "preview is short");
  assert.equal(items[1].querySelector(".mgn-chip__target").textContent, "((hl2))");
  chips.destroy();
});

test("click events: rename, unlink, open", () => {
  const { host } = setup();
  const calls = [];
  const link = L("about", "hl1");
  const chips = createChips(host, {
    links: [link],
    onRename: (l, el) => calls.push(["rename", l.label, el.className]),
    onUnlink: (l) => calls.push(["unlink", l.target]),
    onOpen: (l) => calls.push(["open", l.target]),
  });
  host.querySelector(".mgn-chip__label").click();
  host.querySelector(".mgn-chip__x").click();
  host.querySelector(".mgn-chip__target").click();
  assert.deepEqual(calls, [["rename", "about", "mgn-chip__label"], ["unlink", "hl1"], ["open", "hl1"]]);
  chips.destroy();
});

test("missing target shows as missing with a remove action and no open", () => {
  const { host } = setup();
  const calls = [];
  const chips = createChips(host, {
    links: [L("about", "gone")],
    describe: () => ({ missing: true }),
    onUnlink: (l) => calls.push(l.target),
  });
  const li = host.querySelector("li");
  assert.ok(li.classList.contains("mgn-chip--missing"));
  assert.equal(host.querySelector(".mgn-chip__target").localName, "span");
  assert.match(host.querySelector(".mgn-chip__x").getAttribute("aria-label"), /Remove missing link/);
  host.querySelector(".mgn-chip__x").click();
  assert.deepEqual(calls, ["gone"]);
  chips.destroy();
});

test("elsewhere target has a mark and still opens", () => {
  const { host } = setup();
  const opened = [];
  const chips = createChips(host, {
    links: [L("see also", "far", { elsewhere: true, preview: "A note on bridges" })],
    onOpen: (l) => opened.push(l.target),
  });
  assert.ok(host.querySelector("li").classList.contains("mgn-chip--elsewhere"));
  assert.ok(host.querySelector(".mgn-chip__where"));
  assert.match(host.querySelector(".mgn-chip__target").getAttribute("aria-label"), /elsewhere/);
  host.querySelector(".mgn-chip__target").click();
  assert.deepEqual(opened, ["far"]);
  chips.destroy();
});

test("implicit child link has no rename and no unlink", () => {
  const { host } = setup();
  const chips = createChips(host, { links: [{ label: "", target: "hl9", implicit: true, form: "child" }] });
  assert.equal(host.querySelectorAll(".mgn-chip__x").length, 0);
  assert.equal(host.querySelector(".mgn-chip__label").localName, "span");
  chips.destroy();
});

test("update keeps unchanged chip nodes (and their focus), adds, removes and reorders", () => {
  const { doc, host } = setup();
  const a = L("about", "hl1");
  const b = L("supports", "hl2");
  const chips = createChips(host, { links: [a, b] });
  const firstLi = host.querySelectorAll("li")[0];
  const firstTarget = firstLi.querySelector(".mgn-chip__target");
  firstTarget.focus();
  chips.update([{ ...b }, { ...a }, L("questions", "hl3")]);
  const items = host.querySelectorAll("li");
  assert.equal(items.length, 3);
  assert.equal(items[1], firstLi, "same node reused");
  assert.equal(doc.activeElement, firstTarget, "focus kept");
  chips.update([a]);
  assert.equal(host.querySelectorAll("li").length, 1);
  chips.update([]);
  assert.ok(chips.element.classList.contains("mgn-chipset--empty"));
  chips.destroy();
});

test("duplicate keys render once; linkKey separates index", () => {
  const { host } = setup();
  const chips = createChips(host, { links: [L("about", "x"), L("about", "x"), L("about", "x", { index: 1 })] });
  assert.equal(host.querySelectorAll("li").length, 2);
  assert.notEqual(linkKey(L("a", "x")), linkKey(L("a", "x", { index: 1 })));
  chips.destroy();
});

test("hover and focus report the link; isolation stops pointer events reaching the host", () => {
  const { host } = setup();
  const hovers = [];
  let hostDowns = 0;
  host.addEventListener("pointerdown", () => { hostDowns += 1; });
  const link = L("about", "hl1");
  const chips = createChips(host, { links: [link], onHover: (l) => hovers.push(l && l.target) });
  const target = host.querySelector(".mgn-chip__target");
  target.dispatchEvent(event("pointerover"));
  host.querySelector("ul").dispatchEvent(event("pointerleave", { bubbles: false }));
  target.dispatchEvent(event("pointerdown"));
  assert.deepEqual(hovers, ["hl1", null]);
  assert.equal(hostDowns, 0);
  chips.destroy();
});

test("theme: own class outside a themed root, inherits inside one", () => {
  const { doc, host } = setup();
  doc.body.classList.add("bt-theme-dark");
  const alone = createChips(host, { links: [] });
  assert.ok(alone.element.classList.contains("mgn-dark"));
  alone.destroy();
  const themedRoot = doc.createElement("div");
  themedRoot.className = "mgn-root mgn-light";
  host.append(themedRoot);
  const inner = createChips(themedRoot, { links: [] });
  assert.ok(!inner.element.classList.contains("mgn-dark") && !inner.element.classList.contains("mgn-light"));
  inner.destroy();
});

test("destroy removes nodes and listeners; owner marker refuses", () => {
  const { win, host } = setup();
  const before = snapshot(host);
  const listeners = win.listenerCount();
  const chips = createChips(host, { links: [L("about", "a")] });
  chips.destroy();
  assert.deepEqual(snapshot(host), before);
  assert.equal(win.listenerCount(), listeners);
  markOwner(host, "plexus-diagram");
  assert.equal(createChips(host, { owner: "roam-margin-notes" }).reason, "owned");
});

test("a preview keeps up to 80 characters for CSS to cut; the button title holds all of it", () => {
  const { host } = setup();
  const whole = "Oxidation turns the leaf dark and the cup malty, and a rest in a tin mellows it";
  const long = `${whole}, though not by much and never past the first year in a cupboard`;
  const chips = createChips(host, { links: [L("about", "a", { preview: whole }), L("supports", "b", { preview: long })] });
  const [first, second] = host.querySelectorAll("button").filter((b) => b.classList.contains("mgn-chip__target"));
  assert.ok(whole.length > 40 && whole.length <= 80);
  assert.equal(first.textContent, whole);
  assert.equal(second.textContent.length, 80);
  assert.ok(second.textContent.endsWith("…"));
  assert.equal(first.getAttribute("title"), whole);
  assert.equal(second.getAttribute("title"), long);
  chips.destroy();
});

test("the preview text has its own span, so the elsewhere mark is not cut off with it", () => {
  const { host } = setup();
  const chips = createChips(host, { links: [L("see also", "far", { elsewhere: true, preview: "A note on bridges" }), L("about", "gone", { missing: true })] });
  const [elsewhere, missing] = host.querySelectorAll("li");
  const target = elsewhere.querySelector(".mgn-chip__target");
  assert.equal(target.querySelector(".mgn-chip__text").textContent, "A note on bridges");
  assert.equal(target.querySelector(".mgn-chip__where").parentNode, target);
  assert.equal(missing.querySelector(".mgn-chip__text").textContent, "missing block");
  chips.destroy();
});
