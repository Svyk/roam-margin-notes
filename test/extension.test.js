import assert from "node:assert/strict";
import test from "node:test";

import extension from "../src/extension.js";
import { getCurrentString } from "../src/commands.js";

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

test("extension exports the Roam lifecycle contract and survives repeated unload", async () => {
  assert.equal(typeof extension.onload, "function");
  assert.equal(typeof extension.onunload, "function");

  const api = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = {
    util: { generateUID: () => "uid1" },
    data: {
      pull: () => ({ ":block/string": "" }),
      block: {
        create: async () => null,
        update: async () => null,
      },
    },
  };

  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "test" } });
  assert.equal(typeof cleanup, "function");
  await cleanup();
  await extension.onunload();
  await extension.onunload();

  assert.equal(api.calls.filter(([name]) => name === "command:add").length, 3);
  assert.equal(api.calls.filter(([name]) => name === "command:remove").length, 3);
  assert.equal(api.slashCommands.size, 0);
  assert.equal(api.blockContextMenuCommands.size, 0);
  assert.deepEqual(api.calls.slice(0, 4), [
    ["setting:set", "show-margin-notes", true],
    ["panel:create", "Margin Notes"],
    ["command:add", "Margin Notes: Add sidenote"],
    ["command:add", "Margin Notes: Toggle sidenote"],
  ]);
});

test("a second load disposes the previous runtime before registering again", async () => {
  const firstApi = fakeExtensionApi();
  const secondApi = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = {
    util: { generateUID: () => "uid2" },
    data: { pull: () => ({ ":block/string": "" }), block: { create: async () => null, update: async () => null } },
  };

  await extension.onload({ extensionAPI: firstApi, extension: { version: "one" } });
  const cleanup = await extension.onload({ extensionAPI: secondApi, extension: { version: "two" } });

  assert.equal(firstApi.calls.filter(([name]) => name === "command:remove").length, 3);
  assert.equal(secondApi.calls.filter(([name]) => name === "command:add").length, 3);
  await cleanup();
});

test("slash and block-context-menu commands register through extensionAPI even when window.roamAlphaAPI.ui.slashCommand throws", async () => {
  const api = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = {
    util: { generateUID: () => "uid3" },
    data: { pull: () => ({ ":block/string": "" }), block: { create: async () => null, update: async () => null } },
    ui: { slashCommand: { addCommand: async () => { throw new Error("simulated roamAlphaAPI.ui failure"); } } },
  };

  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "throw-test" } });

  assert.ok(api.calls.filter(([name]) => name === "command:add").length >= 3, "palette commands register via extensionAPI");
  assert.ok(api.calls.some(([name, label]) => name === "slash:add" && label === "sidenote"), "slash command registered via extensionAPI.ui.slashCommand");
  assert.ok(api.calls.some(([name, label]) => name === "menu:add" && label === "Add sidenote"), "block context menu registered via extensionAPI.ui.blockContextMenu");
  await cleanup();
});

test("getCurrentString reads via roamAlphaAPI.pull then data.pull, never data.block.get", async () => {
  const pullCalls = [];
  const dataPullCalls = [];
  const roamAlphaAPI = {
    pull: (selector, eid) => { pullCalls.push(["pull", selector, eid]); return { ":block/string": "via-pull" }; },
    data: {
      pull: (selector, eid) => { dataPullCalls.push(["data.pull", selector, eid]); return { ":block/string": "via-data-pull" }; },
    },
  };
  assert.equal(getCurrentString("abc123", roamAlphaAPI), "via-pull");
  assert.equal(pullCalls.length, 1);
  assert.equal(dataPullCalls.length, 0);

  const roamAlphaAPI2 = {
    data: {
      pull: (selector, eid) => { dataPullCalls.push(["data.pull", selector, eid]); return { ":block/string": "via-data-pull" }; },
    },
  };
  assert.equal(getCurrentString("abc123", roamAlphaAPI2), "via-data-pull");
  assert.equal(dataPullCalls.length, 1);

  assert.equal(getCurrentString("nope", {}), "");
  assert.equal(getCurrentString("", {}), "");
});

test("block context-menu callback uses context block-uid, not focus", async () => {
  const api = fakeExtensionApi();
  const createCalls = [];
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = {
    util: { generateUID: () => "child-uid" },
    pull: () => ({ ":block/string": "" }),
    data: {
      pull: () => ({ ":block/string": "" }),
      block: {
        create: async (args) => { createCalls.push(args); return null; },
        update: async () => null,
      },
    },
    ui: { setBlockFocusAndSelection: async () => null },
  };
  api.ui.getFocusedBlock = () => ({ "block-uid": "focused-uid", "window-id": "main-window" });

  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "ctx-test" } });
  const menuCb = api.blockContextMenuCommands.get("Add sidenote");
  assert.equal(typeof menuCb, "function");
  await menuCb({ "block-uid": "right-clicked-uid", "window-id": "main-window", "block-string": "hello" });
  assert.ok(createCalls.some((c) => c.location["parent-uid"] === "right-clicked-uid"), "context-menu add uses the right-clicked block uid, not focus");
  await cleanup();
});

test("slash command is registered with callback (not handler) property", async () => {
  const api = fakeExtensionApi();
  globalThis.window = globalThis.window || {};
  globalThis.window.roamAlphaAPI = {
    util: { generateUID: () => "uid-slash" },
    pull: () => ({ ":block/string": "" }),
    data: { pull: () => ({ ":block/string": "" }), block: { create: async () => null, update: async () => null } },
  };
  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "slash-prop" } });
  assert.equal(typeof api.slashCommands.get("sidenote"), "function", "slash command stored a callback function");
  await cleanup();
});