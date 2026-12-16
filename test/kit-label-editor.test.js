import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event, snapshot } from "./fake-dom.js";
import { filterSuggestions, openLabelEditor } from "../src/kit/label-editor.js";
import { markOwner } from "../src/kit/dom.js";

// Stand-in for the core's checkLabel (the kit never imports the core).
function checkLabel(label, { passThrough = [] } = {}) {
  const s = String(label ?? "").trim();
  if (!s) return { ok: false, reason: "empty" };
  if (s.length > 60) return { ok: false, reason: "too-long" };
  if (s.includes("::")) return { ok: false, reason: "has-colons" };
  if (/[\r\n]/.test(s)) return { ok: false, reason: "line-break" };
  if (/^BT_attr/.test(s) || s === "quote") return { ok: false, reason: "reserved" };
  if (["roam/meta", ...passThrough].includes(s)) return { ok: false, reason: "pass-through" };
  return { ok: true, label: s };
}

function setup() {
  const win = createFakeWindow();
  const doc = win.document;
  const root = doc.createElement("div");
  root._rect = { left: 10, top: 20, width: 800, height: 600 };
  const chip = doc.createElement("button");
  chip._rect = { left: 110, top: 70, width: 60, height: 16 };
  root.append(chip);
  doc.body.append(root);
  return { win, doc, root, chip };
}

const key = (el, k) => el.dispatchEvent(event("keydown", { key: k }));
const type = (input, value) => { input.value = value; input.dispatchEvent(event("input")); };

test("filterSuggestions: unique, case-insensitive substring, excludes the exact value, limit", () => {
  assert.deepEqual(filterSuggestions(["about", "About", "supports", "contradicts"], ""), ["about", "supports", "contradicts"]);
  assert.deepEqual(filterSuggestions(["about", "supports", "contradicts"], "ts"), ["supports", "contradicts"]);
  assert.deepEqual(filterSuggestions(["about"], "about"), []);
  assert.equal(filterSuggestions(Array.from({ length: 20 }, (_, i) => `l${i}`), "", { limit: 5 }).length, 5);
  assert.deepEqual(filterSuggestions(["about", "supports"], "", { exclude: "About" }), ["supports"]);
});

test("opens under the anchor, focuses the input, Enter commits a valid label and restores focus", () => {
  const { doc, root, chip } = setup();
  chip.focus();
  const commits = [];
  const ed = openLabelEditor({ root, anchor: chip, value: "about", checkLabel, onCommit: (l) => commits.push(l) });
  assert.equal(ed.ok, true);
  assert.equal(doc.activeElement, ed.input);
  assert.equal(ed.element.style.left, "100px");
  assert.equal(ed.element.style.top, "70px");
  type(ed.input, "  contradicts ");
  key(ed.input, "Enter");
  assert.deepEqual(commits, ["contradicts"]);
  assert.equal(ed.open, false);
  assert.equal(root.querySelectorAll(".mgn-editor").length, 0);
  assert.equal(doc.activeElement, chip);
});

test("invalid labels stay open with a message and aria-invalid", () => {
  const { root, chip } = setup();
  const commits = [];
  const ed = openLabelEditor({ root, anchor: chip, checkLabel, onCommit: (l) => commits.push(l) });
  const cases = [["", /Type a label/], ["a::b", /colon/], ["quote", /reserved/], ["BT_attrDue", /reserved/], ["roam/meta", /pass-through/], ["x".repeat(61), /60/]];
  for (const [value, message] of cases) {
    type(ed.input, value);
    key(ed.input, "Enter");
    assert.equal(ed.open, true, value);
    assert.equal(ed.input.getAttribute("aria-invalid"), "true");
    assert.match(ed.element.querySelector(".mgn-editor__msg").textContent, message);
  }
  type(ed.input, "fine");
  assert.equal(ed.input.getAttribute("aria-invalid"), "false", "message clears while typing a valid label");
  assert.deepEqual(commits, []);
  ed.destroy();
});

test("Escape cancels and returns focus; keys never reach the host", () => {
  const { doc, root, chip } = setup();
  let hostKeys = 0;
  doc.addEventListener("keydown", () => { hostKeys += 1; });
  chip.focus();
  let cancelled = 0;
  const ed = openLabelEditor({ root, anchor: chip, checkLabel, onCancel: () => { cancelled += 1; } });
  key(ed.input, "a");
  key(ed.input, "Escape");
  assert.equal(cancelled, 1);
  assert.equal(hostKeys, 0);
  assert.equal(doc.activeElement, chip);
});

test("suggestions: arrows choose, Enter commits the chosen one, click commits too", () => {
  const { root, chip } = setup();
  const commits = [];
  let ed = openLabelEditor({ root, anchor: chip, checkLabel, suggestions: ["about", "supports", "contradicts"], onCommit: (l) => commits.push(l) });
  assert.equal(ed.element.querySelectorAll(".mgn-editor__option").length, 3);
  key(ed.input, "ArrowDown");
  key(ed.input, "ArrowDown");
  assert.ok(ed.element.querySelectorAll(".mgn-editor__option")[1].classList.contains("mgn-editor__option--active"));
  key(ed.input, "ArrowUp");
  key(ed.input, "ArrowUp");
  key(ed.input, "ArrowUp");
  assert.ok(ed.element.querySelectorAll(".mgn-editor__option")[2].classList.contains("mgn-editor__option--active"), "wraps");
  key(ed.input, "Enter");
  assert.deepEqual(commits, ["contradicts"]);
  ed = openLabelEditor({ root, anchor: chip, checkLabel, suggestions: ["about", "supports"], onCommit: (l) => commits.push(l) });
  type(ed.input, "sup");
  ed.element.querySelector(".mgn-editor__option").click();
  assert.deepEqual(commits, ["contradicts", "supports"]);
});

test("focus leaving the popover cancels; one editor per root", () => {
  const { win, doc, root, chip } = setup();
  const log = [];
  const first = openLabelEditor({ root, anchor: chip, checkLabel, onCancel: () => log.push("first") });
  const second = openLabelEditor({ root, anchor: chip, checkLabel, onCancel: () => log.push("second") });
  assert.deepEqual(log, ["first"]);
  assert.equal(first.open, false);
  const outside = doc.createElement("button");
  doc.body.append(outside);
  outside.focus();
  win.flushTimers();
  assert.deepEqual(log, ["first", "second"]);
  assert.equal(second.open, false);
});

test("destroy leaves no nodes, listeners or timers; owner marker refuses", () => {
  const { win, root, chip } = setup();
  const before = snapshot(root);
  const listeners = win.listenerCount();
  const ed = openLabelEditor({ root, anchor: chip, checkLabel, suggestions: ["about"] });
  ed.input.blur();
  ed.destroy();
  assert.deepEqual(snapshot(root), before);
  assert.equal(win.listenerCount(), listeners);
  assert.equal(win.pendingTimers(), 0);
  markOwner(root, "plexus-diagram");
  assert.equal(openLabelEditor({ root, anchor: chip, owner: "roam-margin-notes" }).reason, "owned");
});

test("near the bottom of the root the editor opens above its anchor; near the right edge it stays inside", () => {
  const { root, chip } = setup();
  const ed = openLabelEditor({ root, anchor: chip, value: "about", suggestions: ["supports"], checkLabel });
  ed.element._rect = { left: 0, top: 0, width: 200, height: 80 };
  type(ed.input, "a");
  assert.equal(ed.element.style.top, "70px", "room below: under the anchor");
  assert.equal(ed.element.classList.contains("mgn-editor--above"), false);
  ed.cancel();
  chip._rect = { left: 780, top: 590, width: 60, height: 16 };
  const low = openLabelEditor({ root, anchor: chip, value: "about", suggestions: ["supports"], checkLabel });
  low.element._rect = { left: 0, top: 0, width: 200, height: 80 };
  type(low.input, "s");
  assert.equal(low.element.style.top, "486px", "570 - 4 - 80: above the anchor");
  assert.ok(low.element.classList.contains("mgn-editor--above"));
  assert.equal(low.element.style.left, "596px", "800 - 200 - 4");
  low.cancel();
});
