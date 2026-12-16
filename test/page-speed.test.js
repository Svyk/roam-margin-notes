import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

import { createFakeWindow } from "./fake-dom.js";
import { teaStore } from "./fixtures/page-store.js";
import { renderStore } from "./fixtures/roam-dom.js";
import { createData } from "../src/page/data.js";
import { createOverlay, OWNER } from "../src/page/overlay.js";
import { createDecorator } from "../src/page/decorate.js";

const pageDir = new URL("../src/page/", import.meta.url);

test("no keydown/input/selectionchange listener on window or document outside pick mode; no pull watches", async () => {
  const files = (await readdir(pageDir)).filter((f) => f.endsWith(".js"));
  const found = [];
  for (const f of files) {
    const src = await readFile(new URL(f, pageDir), "utf8");
    for (const m of src.matchAll(/(\w+)\.addEventListener\("(keydown|keyup|keypress|input|beforeinput|selectionchange)"/g)) found.push(`${f}:${m[1]}:${m[2]}`);
    assert.doesNotMatch(src, /addPullWatch|pullWatch\(/, `${f} adds a pull watch`);
  }
  // link-pick: only while pick mode is on. decorate/hover: on our own chip host and popover elements.
  assert.deepEqual(found.sort(), ["decorate.js:el:keydown", "hover.js:el:keydown", "link-pick.js:win:keydown"]);
});

test("one MutationObserver; a keystroke's mutations cost it well under 0.1 ms and no pull", () => {
  const win = createFakeWindow();
  const doc = win.document;
  const observers = [];
  win.MutationObserver = class { constructor(cb) { this.cb = cb; observers.push(this); } observe(t, o) { this.target = t; this.opts = o; } disconnect() { this.off = true; } };
  const store = teaStore();
  const rendered = renderStore(doc, store, "pg");
  const data = createData(store.host);
  const overlay = createOverlay(doc);
  const deco = createDecorator({ doc, data, overlay, owner: OWNER }).start();
  assert.equal(observers.length, 1);
  assert.deepEqual(observers[0].opts, { childList: true, subtree: true });
  // What Roam adds while a block is being typed in: text and spans of the autocomplete wrapper, no block containers.
  const wrap = doc.createElement("div");
  wrap.className = "rm-autocomplete__wrapper";
  rendered.get("tea1").row.append(wrap);
  const span = doc.createElement("span");
  const records = [{ type: "childList", addedNodes: [doc.createTextNode("a")] }, { type: "childList", addedNodes: [span] }, { type: "characterData", addedNodes: [] }];
  store.calls.length = 0;
  store.resetReads();
  const n = 2000;
  const t0 = performance.now();
  for (let i = 0; i < n; i += 1) observers[0].cb(records);
  const per = (performance.now() - t0) / n;
  assert.equal(store.calls.length, 0, "no write for a keystroke");
  assert.deepEqual(store.reads, { tree: 0, block: 0, referrers: 0, exists: 0, text: 0, probe: 0, passThrough: 0 }, "no pull of any kind for a keystroke");
  assert.ok(per < 0.1, `${per.toFixed(4)} ms per keystroke`);
  deco.destroy();
  assert.equal(observers[0].off, true);
});

test("the fake host counts every read kind, so the speed checks can fail", () => {
  const store = teaStore();
  const h = store.host;
  h.tree("bridge"); h.block("tea1"); h.referrers("tea1"); h.exists("tea1"); h.text("tea1"); h.probe(["tea1"]); h.passThrough();
  assert.deepEqual(store.reads, { tree: 1, block: 1, referrers: 1, exists: 1, text: 1, probe: 1, passThrough: 1 });
  assert.equal(store.pulls(), 7);
  store.resetReads();
  assert.equal(store.pulls(), 0);
});
