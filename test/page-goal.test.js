// The paper case, end to end through the installed page layer: highlights on a page, Note on selection on the first,
// Link note to… the second, label one link "contradicts", and the graph holds the contract's shape.

import assert from "node:assert/strict";
import test from "node:test";

import { createFakeWindow, event } from "./fake-dom.js";
import { createStore } from "./fixtures/page-store.js";
import { renderBlock, renderStore, WIN_ID } from "./fixtures/roam-dom.js";
import { createLifecycle } from "../src/lifecycle.js";
import { COMMANDS, installMargin } from "../src/page/app.js";
import { HOST_CLASS } from "../src/page/decorate.js";

const A = "Green tea is picked young, so ^^the leaves keep their colour^^ and a light taste.";
const B = "Black tea is left to oxidise. ^^Oxidation turns the leaf dark^^ and the cup malty.";

function fakeApi() {
  const values = new Map();
  const palette = new Map();
  const reg = (map) => ({ addCommand: async ({ label, callback }) => { map.set(label, callback); }, removeCommand: async ({ label }) => { map.delete(label); } });
  return {
    palette,
    settings: { get: (k) => values.get(k) ?? null, set: async (k, v) => { values.set(k, v); }, panel: { create: async () => null } },
    ui: { commandPalette: reg(palette), blockContextMenu: reg(new Map()) },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle(n = 6) { for (let i = 0; i < n; i += 1) await tick(); }
async function until(ok, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
}

// The tree under a block as Roam would pull it: strings only, no props.
function shape(store, uid) {
  return store.childrenOf(uid).map((c) => {
    const kids = shape(store, c);
    return kids.length ? { [store.stringOf(c)]: kids } : store.stringOf(c);
  });
}

test("goal: note on selection, link the second highlight, label it contradicts, contract storage", async () => {
  const win = createFakeWindow();
  win.innerWidth = 1200;
  win.innerHeight = 900;
  const doc = win.document;
  const s = createStore();
  s.page("pg", [{ uid: "A", string: A }, { uid: "B", string: B }]);
  const rendered = renderStore(doc, s, "pg");
  let focused = null;
  const focusCalls = [];
  const roam = { ui: {
    getFocusedBlock: () => focused,
    setBlockFocusAndSelection: async (a) => { focusCalls.push(a); },
    individualMultiselect: { getSelectedUids: () => [] },
  } };
  const api = fakeApi();
  const lifecycle = createLifecycle();
  const margin = await installMargin({ extensionAPI: api, roam, lifecycle, doc, host: s.host, version: "test" });

  // 1. Highlights exist on the page.
  assert.equal(doc.body.querySelectorAll(".rm-highlight").length, 2);

  // 2. Select words of the first highlight in the editor and run Note on selection.
  const ta = doc.createElement("textarea");
  ta.className = "rm-block-input rm-block__input";
  ta.value = A;
  ta.selectionStart = A.indexOf("the leaves");
  ta.selectionEnd = A.indexOf("colour") + "colour".length;
  const wrap = doc.createElement("div");
  wrap.className = "rm-autocomplete__wrapper";
  wrap.append(ta);
  rendered.get("A").input.remove();
  rendered.get("A").row.append(wrap);
  focused = { "block-uid": "A", "window-id": WIN_ID };
  api.palette.get(COMMANDS.note)();
  await until(() => focusCalls.length > 0);
  const note = s.childrenOf("A")[0];
  assert.ok(note, "a note under the block");
  assert.equal(s.blocks.get("A").viewType, "side", "the block shows the note in Side view");
  assert.equal(s.blocks.get(note).open, false, "link lines folded");
  assert.deepEqual(focusCalls.at(-1), { location: { "block-uid": note, "window-id": WIN_ID }, selection: { start: 0 } }, "caret in the note");
  assert.equal(s.stringOf("A"), A, "already a highlight: the block text is unchanged");

  // Roam renders the block again (view mode) with the note beside it.
  wrap.remove();
  rendered.get("A").container.remove();
  const a2 = renderBlock(doc, doc.body, "A", A);
  const n = renderBlock(doc, a2.kids, note, "");
  margin.decorator.handle([{ type: "childList", addedNodes: [a2.container] }]);
  assert.equal(n.input.children.find((c) => c.classList.contains(HOST_CLASS)).querySelectorAll(".mgn-chip").length, 1);

  // 3. Link note to… and click the second highlight; Enter links it. Each link is a chip; one is labelled contradicts.
  s.host.update({ uid: note, string: "Their second argument assumes what it sets out to prove" });
  focused = { "block-uid": note, "window-id": WIN_ID };
  api.palette.get(COMMANDS.link)();
  await settle();
  assert.equal(margin.linkPick.active, true);
  rendered.get("B").input.querySelector(".rm-highlight").dispatchEvent(event("click"));
  win.dispatchEvent(event("keydown", { key: "Enter" }));
  await until(() => margin.data.linksOf(note).length === 2);
  assert.equal(margin.linkPick.active, false);
  const chips = () => n.input.children.find((c) => c.classList.contains(HOST_CLASS)).querySelectorAll(".mgn-chip");
  assert.equal(chips().length, 2);
  chips()[1].querySelector(".mgn-chip__label").click();
  const input = margin.overlay.root.querySelector(".mgn-editor input");
  input.value = "contradicts";
  input.dispatchEvent(event("keydown", { key: "Enter" }));
  await until(() => margin.data.linksOf(note).some((l) => l.label === "contradicts"));
  await settle();
  assert.deepEqual(chips().map((li) => li.querySelector(".mgn-chip__label").textContent), ["about", "contradicts"]);

  // 4. The graph holds exactly the contract's shape.
  assert.deepEqual(shape(s, "A"), [{
    "Their second argument assumes what it sets out to prove": [
      { "about:: ((A))": ["quote:: the leaves keep their colour"] },
      { "contradicts:: ((B))": ["quote:: Oxidation turns the leaf dark"] },
    ],
  }]);
  assert.equal(s.stringOf("B"), B);
  assert.deepEqual(margin.api.linksOf(note).map((l) => [l.label, l.target, l.quote]), [["about", "A", "the leaves keep their colour"], ["contradicts", "B", "Oxidation turns the leaf dark"]]);

  await lifecycle.dispose();
  assert.equal(doc.body.querySelectorAll(`.${HOST_CLASS}`).length, 0);
  assert.equal(doc.body.querySelectorAll(".rmn-overlay").length, 0);
});
