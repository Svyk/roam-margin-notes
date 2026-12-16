import assert from "node:assert/strict";
import test from "node:test";

import extension from "../src/extension.js";

function fakeExtensionApi() {
  const values = new Map();
  const calls = [];
  const commandPalette = {
    addCommand: async ({ label }) => { calls.push(["command:add", label]); return null; },
    removeCommand: async ({ label }) => { calls.push(["command:remove", label]); return null; },
  };
  const slashCommands = new Map();
  const slashCommand = {
    addCommand: async ({ label, callback }) => { slashCommands.set(label, callback); calls.push(["slash:add", label]); return null; },
    removeCommand: async ({ label }) => { slashCommands.delete(label); calls.push(["slash:remove", label]); return null; },
  };
  const blockContextMenuCommands = new Map();
  const blockContextMenu = {
    addCommand: async ({ label, callback }) => { blockContextMenuCommands.set(label, callback); calls.push(["menu:add", label]); return null; },
    removeCommand: async ({ label }) => { blockContextMenuCommands.delete(label); calls.push(["menu:remove", label]); return null; },
  };
  return {
    calls,
    slashCommands,
    blockContextMenuCommands,
    settings: {
      canSet: true,
      get: (key) => values.get(key) ?? null,
      set: async (key, value) => { values.set(key, value); calls.push(["setting:set", key, value]); return null; },
      panel: {
        create: async (config) => { calls.push(["panel:create", config.tabTitle]); return null; },
      },
    },
    ui: {
      commandPalette,
      slashCommand,
      blockContextMenu,
      getFocusedBlock: () => null,
      setBlockFocusAndSelection: async () => null,
    },
  };
}

function fakeRoamAlphaAPI(overrides = {}) {
  return {
    util: { generateUID: () => "uid1" },
    data: {
      pull: () => ({ ":block/view-type": "outline" }),
      block: {
        create: async () => null,
        update: async () => null,
      },
    },
    ui: { setBlockFocusAndSelection: async () => null },
    ...overrides,
  };
}

test("extension exports the Roam lifecycle contract and survives repeated unload", async () => {
  assert.equal(typeof extension.onload, "function");
  assert.equal(typeof extension.onunload, "function");

  const api = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = fakeRoamAlphaAPI();

  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "test" } });
  assert.equal(typeof cleanup, "function");
  await cleanup();
  await extension.onunload();
  await extension.onunload();

  assert.equal(api.calls.filter(([name]) => name === "command:add").length, 2);
  assert.equal(api.calls.filter(([name]) => name === "command:remove").length, 2);
  assert.equal(api.slashCommands.size, 0);
  assert.equal(api.blockContextMenuCommands.size, 0);
  assert.ok(!api.calls.some(([name]) => name === "panel:create"), "no settings panel created");
  assert.ok(!api.calls.some(([name]) => name === "setting:set"), "no settings written");
  assert.deepEqual(api.calls.slice(0, 3), [
    ["command:add", "Margin Notes: Side view"],
    ["command:add", "Margin Notes: Toggle side view"],
    ["slash:add", "sidenote"],
  ]);
});

test("a second load disposes the previous runtime before registering again", async () => {
  const firstApi = fakeExtensionApi();
  const secondApi = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = fakeRoamAlphaAPI();

  await extension.onload({ extensionAPI: firstApi, extension: { version: "one" } });
  const cleanup = await extension.onload({ extensionAPI: secondApi, extension: { version: "two" } });

  assert.equal(firstApi.calls.filter(([name]) => name === "command:remove").length, 2);
  assert.equal(secondApi.calls.filter(([name]) => name === "command:add").length, 2);
  await cleanup();
});

test("slash and block-context-menu commands register through extensionAPI", async () => {
  const api = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = fakeRoamAlphaAPI({
    ui: { slashCommand: { addCommand: async () => { throw new Error("simulated roamAlphaAPI.ui failure"); } } },
  });

  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "throw-test" } });

  assert.ok(api.calls.filter(([name]) => name === "command:add").length >= 2, "palette commands register via extensionAPI");
  assert.ok(api.calls.some(([name, label]) => name === "slash:add" && label === "sidenote"), "slash command registered via extensionAPI.ui.slashCommand");
  assert.ok(api.calls.some(([name, label]) => name === "menu:add" && label === "Side view"), "block context menu registered via extensionAPI.ui.blockContextMenu");
  await cleanup();
});

test("block context-menu callback uses context block-uid, not focus", async () => {
  const api = fakeExtensionApi();
  const updates = [];
  const creates = [];
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = fakeRoamAlphaAPI({
    data: {
      pull: () => ({ ":block/view-type": "outline" }),
      block: {
        update: async (args) => { updates.push(args); return null; },
        create: async (args) => { creates.push(args); return null; },
      },
    },
  });
  api.ui.getFocusedBlock = () => ({ "block-uid": "focused-uid", "window-id": "main-window" });

  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "ctx-test" } });
  const menuCb = api.blockContextMenuCommands.get("Side view");
  assert.equal(typeof menuCb, "function");
  menuCb({ "block-uid": "right-clicked-uid", "window-id": "main-window", "block-string": "hello" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(updates.some((u) => u.block.uid === "right-clicked-uid" && u.block["block-view-type"] === "side"), "context-menu sets side view on right-clicked block uid");
  assert.ok(creates.some((c) => c.location["parent-uid"] === "right-clicked-uid"), "context-menu creates child under right-clicked block uid");
  await cleanup();
});

test("slash command is registered with callback (not handler) property", async () => {
  const api = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = fakeRoamAlphaAPI();
  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "slash-prop" } });
  assert.equal(typeof api.slashCommands.get("sidenote"), "function", "slash command stored a callback function");
  await cleanup();
});

test("Side view on a block with no children: update + create + focus child", async () => {
  const api = fakeExtensionApi();
  const updates = [];
  const creates = [];
  const focusCalls = [];
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = {
    util: { generateUID: () => "new-child-uid" },
    data: {
      pull: () => ({ ":block/view-type": "outline" }),
      block: {
        update: async (args) => { updates.push(args); return null; },
        create: async (args) => { creates.push(args); return null; },
      },
    },
    ui: {
      setBlockFocusAndSelection: async (args) => { focusCalls.push(args); return null; },
    },
  };

  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "side-create" } });
  const { applySideView } = await import("../src/commands.js");
  await applySideView({ extensionAPI: api, roamAlphaAPI: globalThis.window.roamAlphaAPI, contextUid: "parent-uid" });
  assert.ok(updates.some((u) => u.block.uid === "parent-uid" && u.block["block-view-type"] === "side"), "set block-view-type side on parent");
  assert.ok(creates.some((c) => c.location["parent-uid"] === "parent-uid" && c.block.string === ""), "created empty child");
  assert.ok(focusCalls.some((f) => f.location["block-uid"] === "new-child-uid"), "focus the new child");
  await cleanup();
});
test("with a document, the margin commands register after the three Side view entries and unload removes everything", async () => {
  const { createFakeWindow } = await import("./fake-dom.js");
  const win = createFakeWindow();
  const api = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = fakeRoamAlphaAPI();
  globalThis.document = win.document;
  try {
    const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "page" } });
    const adds = api.calls.filter(([name]) => name === "command:add").map(([, label]) => label);
    assert.deepEqual(adds, [
      "Margin Notes: Side view",
      "Margin Notes: Toggle side view",
      "Margin Notes: Note on selection",
      "Margin Notes: Link note to…",
      "Margin Notes: Link selected blocks to a new note",
      "Margin Notes: Show links on this page",
    ]);
    assert.deepEqual([...api.blockContextMenuCommands.keys()], ["Side view", "Margin note", "Link note to…", "Link selected blocks to a new note", "Show links on this page"]);
    assert.ok(api.calls.some(([name, title]) => name === "panel:create" && title === "Margin Notes"), "settings panel");
    assert.deepEqual(api.calls.filter(([name]) => name === "setting:set").map(([, k, v]) => `${k}=${v}`), ["wrap-selection=true", "side-view-on-note=true", "fold-link-lines=true", "lines-on-hover=true"]);
    assert.equal(win.RoamMarginNotes.apiVersion, 1);
    assert.equal(win.RoamMarginNotes.version, "page");
    assert.deepEqual(Object.keys(win.RoamMarginNotes).sort(), ["apiVersion", "coreRev", "link", "linksOf", "noteOnSelection", "notesFor", "relabel", "startLink", "unlink", "version"]);
    assert.equal(win.document.body.querySelectorAll(".rmn-overlay").length, 1);
    assert.equal(win.document.body.querySelector(".rmn-overlay").getAttribute("data-mgn-owner"), "roam-margin-notes");
    await cleanup();
    assert.equal(win.document.body.querySelectorAll(".rmn-overlay").length, 0);
    assert.equal(win.RoamMarginNotes, undefined, "API removed on unload");
    assert.equal(api.blockContextMenuCommands.size, 0);
    assert.equal(api.calls.filter(([name]) => name === "command:remove").length, adds.length);
  } finally {
    delete globalThis.document;
  }
});
