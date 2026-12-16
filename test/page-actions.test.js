import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event } from "./fake-dom.js";
import { teaStore } from "./fixtures/page-store.js";
import { renderStore, selectionStub, WIN_ID } from "./fixtures/roam-dom.js";
import { createData } from "../src/page/data.js";
import { createActions } from "../src/page/actions.js";
import { createLinkPick, partialText, planPicks, selectionIn } from "../src/page/link-pick.js";
import { createOverlay, OWNER } from "../src/page/overlay.js";

function setup({ settings = {}, extra = [] } = {}) {
  const win = createFakeWindow();
  const doc = win.document;
  const sel = selectionStub(win);
  const store = teaStore();
  store.add("pg", { uid: "plain", string: "Water just off the boil suits black tea." });
  for (const b of extra) store.add("pg", b);
  const rendered = renderStore(doc, store, "pg");
  const data = createData(store.host);
  const overlay = createOverlay(doc);
  const toasts = [];
  const toast = (m) => { toasts.push(m); overlay.toast(m); };
  const conf = () => ({ label: "about", wrap: true, side: true, fold: true, hover: true, ...settings });
  const focusCalls = [];
  const roam = {
    ui: {
      getFocusedBlock: () => null,
      setBlockFocusAndSelection: async (a) => { focusCalls.push(a); },
      individualMultiselect: { getSelectedUids: () => [] },
    },
  };
  const blockString = (uid) => store.stringOf(uid) ?? "";
  const linkPick = createLinkPick({ doc, overlay, data, owner: OWNER, settings: conf, toast, blockString });
  const actions = createActions({ roam, doc, data, settings: conf, toast, linkPick });
  return { win, doc, sel, store, rendered, data, overlay, toasts, focusCalls, roam, linkPick, actions };
}

const kids = (store, uid) => store.childrenOf(uid).map((u) => store.stringOf(u));

test("Note on selection: wraps, adds a folded child note with about::/quote::, Side view, caret in the note", async () => {
  const t = setup();
  const s = t.store.stringOf("plain");
  const ta = t.doc.createElement("textarea");
  ta.className = "rm-block-input rm-block__input";
  ta.value = s;
  ta.selectionStart = s.indexOf("black tea");
  ta.selectionEnd = s.indexOf("black tea") + "black tea".length;
  const { row, input } = t.rendered.get("plain");
  input.remove();
  const wrapper = t.doc.createElement("div");
  wrapper.className = "rm-autocomplete__wrapper";
  wrapper.append(ta);
  row.append(wrapper);
  t.roam.ui.getFocusedBlock = () => ({ "block-uid": "plain", "window-id": WIN_ID });
  const plan = await t.actions.noteOnSelection();
  assert.equal(plan.ok, true);
  assert.equal(t.store.stringOf("plain"), "Water just off the boil suits ^^black tea^^.");
  const note = plan.noteUid;
  assert.deepEqual(t.store.childrenOf("plain"), [note]);
  assert.equal(t.store.stringOf(note), "");
  assert.deepEqual(kids(t.store, note), ["about:: ((plain))"]);
  assert.deepEqual(kids(t.store, t.store.childrenOf(note)[0]), ["quote:: black tea"]);
  assert.equal(t.store.blocks.get(note).open, false, "folded so the link lines sit under it");
  assert.equal(t.store.blocks.get("plain").viewType, "side");
  assert.deepEqual(t.focusCalls.at(-1), { location: { "block-uid": note, "window-id": WIN_ID }, selection: { start: 0 } });
});

test("Note on selection with no selection: a whole-block note, no attribute, not folded", async () => {
  const t = setup();
  const plan = await t.actions.noteOnSelection({ uid: "plain" });
  assert.equal(plan.ok, true);
  assert.equal(t.store.stringOf("plain"), "Water just off the boil suits black tea.");
  assert.deepEqual(kids(t.store, plan.noteUid), []);
  assert.equal(t.store.blocks.get(plan.noteUid).open, true);
  assert.equal(t.store.blocks.get("plain").viewType, "side");
  assert.deepEqual(t.data.linksOf(plan.noteUid).map((l) => [l.label, l.target, l.implicit]), [["", "plain", true]]);
});

test("Note on selection on a folded block unfolds it so the new note shows; an open block is left alone", async () => {
  const t = setup();
  t.store.blocks.get("plain").open = false;
  const plan = await t.actions.noteOnSelection({ uid: "plain" });
  assert.equal(t.store.blocks.get("plain").open, true);
  assert.ok(t.store.calls.some((c) => c[0] === "open" && c[1] === "plain" && c[2] === true));
  const before = t.store.calls.filter((c) => c[0] === "open" && c[1] === "tea1").length;
  await t.actions.noteOnSelection({ uid: "tea1" });
  assert.equal(t.store.calls.filter((c) => c[0] === "open" && c[1] === "tea1").length, before);
  assert.ok(plan.ok);
});

test("Note on selection: settings turn off Side view and folding", async () => {
  const t = setup({ settings: { side: false, fold: false } });
  const plan = await t.actions.noteOnSelection({ uid: "plain", start: 0, end: 5 });
  assert.equal(t.store.blocks.get("plain").viewType, "");
  assert.equal(t.store.blocks.get(plan.noteUid).open, true);
  assert.equal(t.store.stringOf("plain"), "^^Water^^ just off the boil suits black tea.");
});

test("Note on selection: a wrapSpan refusal is one message and nothing is written", async () => {
  const t = setup();
  await t.store.host.update({ uid: "plain", string: "Steep `tea --hot` now" });
  const before = t.store.calls.length;
  const plan = await t.actions.noteOnSelection({ uid: "plain", start: 8, end: 13 });
  assert.equal(plan.ok, false);
  assert.equal(t.store.calls.length, before);
  assert.deepEqual(t.toasts, ["Code cannot be highlighted."]);
  assert.equal(t.overlay.message, "Code cannot be highlighted.");
  const none = await t.actions.noteOnSelection({ uid: "ghost" });
  assert.equal(none.reason, "no-block");
});

test("Link selected blocks to a new note: note under the first, linked to the others", async () => {
  const t = setup();
  const plan = await t.actions.linkSelected({ uids: ["hl1", "tea1", "tea2"] });
  assert.equal(plan.ok, true);
  assert.equal(t.store.childrenOf("hl1").at(-1), plan.noteUid);
  assert.deepEqual(kids(t.store, plan.noteUid), ["about:: ((tea1)) ((tea2))"]);
  assert.deepEqual(t.data.linksOf(plan.noteUid).map((l) => l.target), ["hl1", "tea1", "tea2"], "parent link of a highlight note first");
  const one = await t.actions.linkSelected({ uids: ["tea1"] });
  assert.equal(one.reason, "need-two");
  assert.equal(t.toasts.at(-1), "Select at least two blocks.");
});

test("Link note to…: clicks pick a highlight and a block, Enter links both, Roam never sees the clicks", async () => {
  const t = setup();
  const roamSaw = [];
  t.doc.body.addEventListener("click", () => roamSaw.push("click"));
  t.doc.body.addEventListener("mousedown", () => roamSaw.push("mousedown"));
  const baseline = t.win.listenerCount();
  assert.equal(t.actions.startLink({ uid: "plain" }).ok, true);
  assert.equal(t.linkPick.active, true);
  const hl = t.rendered.get("tea2").input.querySelector(".rm-highlight");
  hl.dispatchEvent(event("mousedown"));
  hl.dispatchEvent(event("click"));
  t.rendered.get("tea1").input.dispatchEvent(event("click"));
  assert.deepEqual(roamSaw, []);
  assert.equal(t.linkPick.state.picks.length, 2);
  t.win.dispatchEvent(event("keydown", { key: "Enter" }));
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(t.linkPick.active, false);
  assert.deepEqual(t.data.linksOf("plain").map((l) => [l.label, l.target, l.quote]), [["about", "tea2", "Oxidation turns the leaf dark"], ["about", "tea1", null]]);
  assert.equal(t.win.listenerCount(), baseline, "every pick listener removed");
  t.rendered.get("tea1").input.dispatchEvent(event("click"));
  assert.deepEqual(roamSaw, ["click"], "after pick mode clicks reach Roam again");
});

test("Link note to…: the note itself is refused, Escape cancels and writes nothing", () => {
  const t = setup();
  t.actions.startLink({ uid: "plain" });
  t.rendered.get("plain").input.dispatchEvent(event("click"));
  assert.equal(t.toasts.at(-1), "A note cannot link to itself.");
  t.rendered.get("tea1").input.dispatchEvent(event("click"));
  const before = t.store.calls.length;
  t.win.dispatchEvent(event("keydown", { key: "Escape" }));
  assert.equal(t.linkPick.active, false);
  assert.equal(t.store.calls.length, before);
});

test("Link note to…: an already linked anchor is refused by the kit; a second click removes a pick", () => {
  const t = setup();
  t.actions.startLink({ uid: "bridge" });
  t.rendered.get("tea1").input.dispatchEvent(event("click"));
  assert.equal(t.linkPick.state.picks.length, 0, "bridge already links tea1");
  t.rendered.get("plain").input.dispatchEvent(event("click"));
  t.rendered.get("plain").input.dispatchEvent(event("click"));
  assert.equal(t.linkPick.state.picks.length, 0);
  t.linkPick.cancel();
});

test("Link note to…: words selected in a block and Enter wrap and link them", async () => {
  const t = setup();
  t.actions.startLink({ uid: "bridge" });
  const input = t.rendered.get("plain").input;
  const text = input.childNodes[0];
  t.doc.createRange = () => ({ setStart() {}, setEnd() {}, toString: () => "Water just off the boil suits " });
  t.sel.set({ toString: () => "black tea", getRangeAt: () => ({ startContainer: text, startOffset: 30, endContainer: text, getClientRects: () => [] }) });
  assert.equal(selectionIn(t.doc).occurrence, 0);
  t.win.dispatchEvent(event("keydown", { key: "Enter" }));
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(t.store.stringOf("plain"), "Water just off the boil suits ^^black tea^^.");
  const link = t.data.linksOf("bridge").find((l) => l.target === "plain");
  assert.deepEqual([link.label, link.quote], ["about", "black tea"]);
});

const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0)); };

// Select words in a rendered block (the selection stub) and press Enter: pick mode picks them and finishes.
function selectAndEnter(t, uid, words) {
  const input = t.rendered.get(uid).input;
  const text = input.childNodes[0];
  const full = t.store.stringOf(uid);
  const at = full.indexOf(words);
  t.doc.createRange = () => ({ setStart() {}, setEnd() {}, toString: () => full.slice(0, at) });
  t.sel.set({ toString: () => words, getRangeAt: () => ({ startContainer: text, startOffset: at, endContainer: text, getClientRects: () => [] }) });
  t.win.dispatchEvent(event("keydown", { key: "Enter" }));
}

for (const bad of ["see: also", "quote", "roam/meta", "BT_attrX"]) {
  test(`Link note to…: a Default label of "${bad}" falls back to about, as the other commands do`, async () => {
    const t = setup({ settings: { label: bad } });
    t.actions.startLink({ uid: "bridge" });
    selectAndEnter(t, "plain", "black tea");
    await flush();
    assert.equal(t.store.stringOf("plain"), "Water just off the boil suits ^^black tea^^.");
    const link = t.data.linksOf("bridge").find((l) => l.target === "plain");
    assert.ok(link, "the link was made");
    assert.deepEqual([link.label, link.quote], ["about", "black tea"]);
    assert.deepEqual(t.toasts, []);
  });
}

test("Link note to…: a refusal on the second of two picks leaves both target blocks byte for byte unchanged", async () => {
  // A uid the core refuses as a link target ("bad-target"): the refusal comes from the link plan, after the quotes.
  const t = setup({ extra: [{ uid: "odd.1", string: "Oolong sits between green and black tea." }] });
  const before = { plain: t.store.stringOf("plain"), odd: t.store.stringOf("odd.1"), note: t.store.childrenOf("bridge") };
  t.actions.startLink({ uid: "bridge" });
  t.rendered.get("plain").input.dispatchEvent(event("click"));
  selectAndEnter(t, "odd.1", "black tea");
  await flush();
  assert.equal(t.toasts.at(-1), "That is not a block.");
  assert.equal(t.store.stringOf("plain"), before.plain);
  assert.equal(t.store.stringOf("odd.1"), before.odd);
  assert.deepEqual(t.store.childrenOf("bridge"), before.note);
  assert.deepEqual(t.store.calls.filter((c) => c[0] !== "probe"), [], "nothing written");
});

test("Link note to…: a write that fails after the wrap says what was written", async () => {
  const t = setup();
  t.store.host.create = async () => { throw new Error("refused"); };
  const err = console.error;
  console.error = () => {};
  try {
    t.actions.startLink({ uid: "plain" });
    t.rendered.get("tea1").input.dispatchEvent(event("click"));
    t.linkPick.cancel();
    t.actions.startLink({ uid: "pdfnote" });
    selectAndEnter(t, "plain", "black tea");
    await flush();
  } finally { console.error = err; }
  assert.equal(t.toasts.at(-1), 'Linking failed after "black tea" was highlighted. No link was made.');
});

test("planPicks: every quote and wrap first; a refusal on any pick means no wraps at all; two picks in one block chain", () => {
  const strings = { a: "Steep green tea briefly and black tea longer.", b: "Bridges sway in wind." };
  const blockString = (u) => strings[u];
  const two = planPicks([
    { target: "a", rendered: { text: "green tea", occurrence: 0 } },
    { target: "b", rendered: { text: "not in the block", occurrence: 0 } },
  ], { blockString });
  assert.deepEqual(two, { ok: false, reason: "not-found" });
  const same = planPicks([
    { target: "a", rendered: { text: "green tea", occurrence: 0 } },
    { target: "b", quote: null },
    { target: "a", rendered: { text: "black tea", occurrence: 0 } },
  ], { blockString });
  assert.equal(same.ok, true);
  assert.deepEqual(same.quotes, ["green tea", null, "black tea"]);
  assert.deepEqual(same.wraps, [{ op: "update", uid: "a", string: "Steep ^^green tea^^ briefly and ^^black tea^^ longer.", words: ["green tea", "black tea"] }]);
  assert.deepEqual(planPicks([{ target: "a", rendered: { text: "green tea", occurrence: 0 } }], { blockString, wrap: false }).wraps, []);
  assert.equal(partialText([], same.wraps), "Linking failed. Nothing was written.");
  assert.equal(partialText([same.wraps[0], { op: "create" }], same.wraps), 'Linking failed part way. "green tea", "black tea" highlighted; some links were made, not all.');
});

test("Link note to…: started from the note's editor, focus goes back to it when pick mode ends", () => {
  const t = setup();
  const ta = t.doc.createElement("textarea");
  t.doc.body.append(ta);
  ta.focus();
  t.actions.startLink({ uid: "plain" });
  assert.notEqual(t.doc.activeElement, ta, "pick mode takes focus");
  t.win.dispatchEvent(event("keydown", { key: "Escape" }));
  assert.equal(t.doc.activeElement, ta);
  // From the palette: focus is elsewhere, the note's own editor is open.
  const { row, input } = t.rendered.get("plain");
  input.remove();
  const wrap = t.doc.createElement("div");
  wrap.className = "rm-autocomplete__wrapper";
  const noteTa = t.doc.createElement("textarea");
  noteTa.className = "rm-block-input rm-block__input";
  wrap.append(noteTa);
  row.append(wrap);
  t.doc.body.focus?.();
  ta.blur();
  t.actions.startLink({ uid: "plain" });
  t.win.dispatchEvent(event("keydown", { key: "Escape" }));
  assert.equal(t.doc.activeElement, noteTa);
});

test("Link note to…: nothing focused is a message, not a pick mode", () => {
  const t = setup();
  const r = t.actions.startLink();
  assert.equal(r.ok, false);
  assert.equal(t.linkPick.active, false);
  assert.equal(t.toasts.at(-1), "Put the caret in a block or select one first.");
});

test("overlay destroy leaves the page as it was", () => {
  const t = setup();
  t.overlay.toast("hello");
  t.overlay.destroy();
  assert.equal(t.doc.body.querySelectorAll(".rmn-overlay").length, 0);
  assert.equal(t.win.pendingTimers(), 0);
});
