import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event, snapshot } from "./fake-dom.js";
import { createPick } from "../src/kit/pick.js";
import { markOwner } from "../src/kit/dom.js";

function setup(extra = {}) {
  const win = createFakeWindow();
  const doc = win.document;
  const root = doc.createElement("div");
  root.append(doc.createElement("p"));
  doc.body.append(root);
  const log = [];
  const linked = new Set(["hlA"]);
  const pick = createPick({
    root,
    isLinked: (noteId, anchorId) => linked.has(anchorId),
    describe: (id) => `highlight ${id}`,
    onFinish: (noteId, picks) => log.push(["finish", noteId, picks]),
    onCancel: (noteId) => log.push(["cancel", noteId]),
    onChange: (s) => log.push(["change", s.active, s.picks.length]),
    ...extra,
  });
  return { win, doc, root, pick, log };
}

const live = (root) => root.querySelector(".mgn-sr").textContent;

test("transitions: start, offer, toggle, linked, finish", () => {
  const { doc, root, pick, log } = setup();
  assert.equal(pick.active, false);
  assert.deepEqual(pick.offer("hlB"), { ok: false, reason: "inactive" });
  assert.deepEqual(pick.start("n1"), { ok: true });
  assert.equal(pick.active, true);
  assert.equal(root.querySelector(".mgn-pick-bar").hidden, false);
  assert.equal(doc.activeElement, root.querySelector(".mgn-pick-bar__done"), "Enter on the focused Done finishes");
  assert.match(live(root), /Pick mode/);
  assert.deepEqual(pick.offer("hlB"), { ok: true, picked: true });
  assert.deepEqual(pick.offer("hlC"), { ok: true, picked: true });
  assert.match(live(root), /Picked highlight hlC\. 2 picked/);
  assert.deepEqual(pick.offer("hlC"), { ok: true, picked: false });
  assert.deepEqual(pick.offer("hlC"), { ok: true, picked: true });
  assert.deepEqual(pick.offer("hlA"), { ok: false, reason: "linked" });
  assert.match(live(root), /Already linked/);
  assert.equal(pick.stateOf("hlA"), "linked");
  assert.equal(pick.stateOf("hlB"), "picked");
  assert.equal(pick.stateOf("hlZ"), null);
  assert.equal(root.querySelector(".mgn-pick-bar__count").textContent, "2 picked");
  const result = pick.finish();
  assert.deepEqual(result, { ok: true, noteId: "n1", picks: ["hlB", "hlC"] });
  assert.deepEqual(log.filter((e) => e[0] === "finish"), [["finish", "n1", ["hlB", "hlC"]]]);
  assert.equal(pick.active, false);
  assert.equal(pick.stateOf("hlB"), null);
  assert.equal(root.querySelector(".mgn-pick-bar").hidden, true);
  assert.deepEqual(pick.finish(), { ok: false, reason: "inactive" });
});

test("Done and Cancel buttons; Escape cancels only while active and never reaches the host", () => {
  const { win, doc, root, pick, log } = setup();
  let hostEscapes = 0;
  doc.body.addEventListener("keydown", (e) => { if (e.key === "Escape") hostEscapes += 1; });
  const before = win.listenerCount();
  doc.body.dispatchEvent(event("keydown", { key: "Escape" }));
  assert.equal(hostEscapes, 1, "no kit key listener while inactive");
  pick.start("n1");
  assert.equal(win.listenerCount(), before + 1, "one Escape listener while active");
  doc.body.dispatchEvent(event("keydown", { key: "a" }));
  doc.body.dispatchEvent(event("keydown", { key: "Escape" }));
  assert.equal(hostEscapes, 1);
  assert.deepEqual(log.at(-1), ["cancel", "n1"]);
  assert.equal(win.listenerCount(), before, "listener gone after cancel");
  pick.start("n2");
  pick.offer("hlB");
  root.querySelector(".mgn-pick-bar__done").click();
  assert.deepEqual(log.at(-1), ["finish", "n2", ["hlB"]]);
  pick.start("n3");
  root.querySelector(".mgn-pick-bar__cancel").click();
  assert.deepEqual(log.at(-1), ["cancel", "n3"]);
});

test("starting for another note cancels the first; Escape inside the label editor is left to it", () => {
  const { doc, root, pick, log } = setup();
  pick.start("n1");
  pick.start("n2");
  assert.deepEqual(log.filter((e) => e[0] === "cancel"), [["cancel", "n1"]]);
  assert.equal(pick.noteId, "n2");
  const editor = doc.createElement("div");
  editor.className = "mgn-root mgn-editor";
  const input = doc.createElement("input");
  editor.append(input);
  root.append(editor);
  input.dispatchEvent(event("keydown", { key: "Escape" }));
  assert.equal(pick.active, true);
});

test("focus returns to the element that started pick mode", () => {
  const { doc, root, pick } = setup();
  const dot = doc.createElement("button");
  root.append(dot);
  dot.focus();
  pick.start("n1");
  pick.cancel();
  assert.equal(doc.activeElement, dot);
});

test("two roots on one page have independent pick modes", () => {
  const a = setup();
  const otherRoot = a.doc.createElement("div");
  a.doc.body.append(otherRoot);
  const b = createPick({ root: otherRoot });
  a.pick.start("n1");
  b.start("m1");
  assert.equal(a.pick.active, true);
  a.doc.body.dispatchEvent(event("keydown", { key: "Escape" }));
  assert.equal(a.pick.active, false);
  assert.equal(b.active, false, "Escape ends every active pick");
  b.destroy();
});

test("destroy while active leaves no nodes or listeners; owner marker refuses", () => {
  const win = createFakeWindow();
  const root = win.document.createElement("div");
  win.document.body.append(root);
  const before = snapshot(root);
  const listeners = win.listenerCount();
  const pick = createPick({ root });
  pick.start("n1");
  pick.destroy();
  assert.deepEqual(snapshot(root), before);
  assert.equal(win.listenerCount(), listeners);
  markOwner(root, "plexus-diagram");
  assert.equal(createPick({ root, owner: "roam-margin-notes" }).reason, "owned");
});
