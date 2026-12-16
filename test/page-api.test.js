import assert from "node:assert/strict";
import test from "node:test";

import { teaStore } from "./fixtures/page-store.js";
import { createData } from "../src/page/data.js";
import { API_NAME, createApi, installApi } from "../src/page/api.js";
import { CORE_REV } from "../src/core/index.js";

function setup() {
  const store = teaStore();
  const data = createData(store.host);
  const refreshed = [];
  const calls = [];
  const actions = { noteOnSelection: async (c) => { calls.push(["note", c]); return { ok: true }; }, startLink: (c) => { calls.push(["link", c]); return { ok: true }; } };
  const api = createApi({ version: "0.3.0", data, actions, decorator: { refresh: (u) => refreshed.push(...u) }, hover: { invalidate() {} } });
  return { store, data, api, refreshed, calls };
}

test("API: reads, writes in the contract's shape, refreshes the chips of the note written to", async () => {
  const t = setup();
  assert.equal(t.api.apiVersion, 1);
  assert.equal(t.api.coreRev, CORE_REV);
  assert.ok(Object.isFrozen(t.api));
  assert.equal(t.api.linksOf("bridge").length, 6);
  assert.deepEqual(t.api.notesFor("tea1", "the leaves keep their colour").map((x) => x.note), ["bridge"]);
  const r = await t.api.link("under", { target: "tea1", label: "contradicts", quote: "the leaves keep their colour" });
  assert.equal(r.ok, true);
  assert.deepEqual(t.store.childrenOf("under").map((u) => t.store.stringOf(u)), ["contradicts:: ((tea1))"]);
  assert.deepEqual(t.refreshed, ["under"]);
  const rel = await t.api.relabel("bridge", { target: "tea1", label: "contradicts" }, "refutes");
  assert.equal(rel.ok, true);
  assert.ok(t.api.linksOf("bridge").some((l) => l.label === "refutes" && l.target === "tea1"));
  const un = await t.api.unlink("bridge", { target: "hl1", label: "supports" });
  assert.equal(un.ok, true);
  assert.equal(t.store.stringOf("b2"), "supports:: ((tea2))");
  assert.deepEqual(await t.api.unlink("bridge", { target: "nothing" }), { ok: false, reason: "not-found-link", ops: [] });
  assert.equal((await t.api.unlink("under", t.api.linksOf("pdfnote")[0])).ok, false, "a parent link from another note is not this note's");
  await t.api.noteOnSelection({ uid: "tea1" });
  t.api.startLink();
  assert.deepEqual(t.calls, [["note", { uid: "tea1" }], ["link", {}]]);
});

test("installApi puts the API on window and takes it off again (only its own)", () => {
  const win = {};
  const t = setup();
  const off = installApi(win, t.api);
  assert.equal(win[API_NAME], t.api);
  off();
  assert.equal(win[API_NAME], undefined);
  const off2 = installApi(win, t.api);
  win[API_NAME] = { other: true };
  off2();
  assert.deepEqual(win[API_NAME], { other: true });
});
