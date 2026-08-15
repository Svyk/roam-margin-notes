import assert from "node:assert/strict";
import test from "node:test";

import {
  SIDE,
  OUTLINE,
  normalizeViewType,
  isSideView,
  getBlockViewInfo,
  setBlockViewType,
  ensureChild,
} from "../src/view.js";

test("normalizeViewType strips a leading colon from side", () => {
  assert.equal(normalizeViewType("side"), "side");
  assert.equal(normalizeViewType(":side"), "side");
  assert.equal(normalizeViewType("outline"), "outline");
});

test("normalizeViewType returns empty string for null/undefined", () => {
  assert.equal(normalizeViewType(null), "");
  assert.equal(normalizeViewType(undefined), "");
});

test("isSideView is true for side and :side, false for outline and null", () => {
  assert.equal(isSideView("side"), true);
  assert.equal(isSideView(":side"), true);
  assert.equal(isSideView("outline"), false);
  assert.equal(isSideView(null), false);
});

test("setBlockViewType calls data.block.update with block-view-type", async () => {
  const updates = [];
  const roamAlphaAPI = {
    data: {
      block: {
        update: async (args) => { updates.push(args); return null; },
      },
    },
  };
  await setBlockViewType(roamAlphaAPI, "uid1", SIDE);
  assert.deepEqual(updates[0], { block: { uid: "uid1", "block-view-type": "side" } });
});

test("getBlockViewInfo prefers data.pull over roamAlphaAPI.pull", () => {
  const dataPullCalls = [];
  const pullCalls = [];
  const roamAlphaAPI = {
    pull: (selector, eid) => { pullCalls.push([selector, eid]); return { ":block/view-type": ":side", ":block/children": [{}] }; },
    data: {
      pull: (selector, eid) => { dataPullCalls.push([selector, eid]); return { ":block/view-type": ":side", ":block/children": [{}] }; },
    },
  };
  const info = getBlockViewInfo(roamAlphaAPI, "abc");
  assert.equal(info.viewType, "side");
  assert.equal(info.childCount, 1);
  assert.equal(dataPullCalls.length, 1);
  assert.equal(pullCalls.length, 0);
});

test("getBlockViewInfo falls back to roamAlphaAPI.pull when data.pull missing", () => {
  const pullCalls = [];
  const roamAlphaAPI = {
    pull: (selector, eid) => { pullCalls.push([selector, eid]); return { ":block/view-type": "outline" }; },
  };
  const info = getBlockViewInfo(roamAlphaAPI, "abc");
  assert.equal(info.viewType, "outline");
  assert.equal(info.childCount, 0);
  assert.equal(pullCalls.length, 1);
});

test("getBlockViewInfo returns empty info when both pulls missing/throw", () => {
  const roamAlphaAPI = {};
  const info = getBlockViewInfo(roamAlphaAPI, "abc");
  assert.equal(info.viewType, "");
  assert.equal(info.childCount, 0);

  const throwing = {
    data: { pull: () => { throw new Error("boom"); } },
    pull: () => { throw new Error("boom2"); },
  };
  const info2 = getBlockViewInfo(throwing, "abc");
  assert.equal(info2.viewType, "");
  assert.equal(info2.childCount, 0);
});

test("ensureChild creates empty child when children missing or empty", async () => {
  const creates = [];
  let uidCounter = 0;
  const roamAlphaAPI = {
    util: { generateUID: () => `child-${++uidCounter}` },
    data: {
      pull: () => null,
      block: {
        create: async (args) => { creates.push(args); return null; },
      },
    },
  };
  const childUid = await ensureChild(roamAlphaAPI, "parent1");
  assert.equal(childUid, "child-1");
  assert.equal(creates.length, 1);
  assert.equal(creates[0].location["parent-uid"], "parent1");
  assert.equal(creates[0].block.string, "");

  const roamAlphaAPI2 = {
    util: { generateUID: () => "child-empty-arr" },
    data: {
      pull: () => ({ ":block/children": [] }),
      block: {
        create: async (args) => { creates.push(args); return null; },
      },
    },
  };
  const childUid2 = await ensureChild(roamAlphaAPI2, "parent2");
  assert.equal(childUid2, "child-empty-arr");
  assert.equal(creates.length, 2);
});

test("ensureChild returns null and does not create when children exist", async () => {
  const creates = [];
  const roamAlphaAPI = {
    util: { generateUID: () => "should-not-be-used" },
    data: {
      pull: () => ({ ":block/children": [{}, {}] }),
      block: {
        create: async (args) => { creates.push(args); return null; },
      },
    },
  };
  const childUid = await ensureChild(roamAlphaAPI, "parent3");
  assert.equal(childUid, null);
  assert.equal(creates.length, 0);
});

test("toggle side→outline updates to outline and does NOT create", async () => {
  const updates = [];
  const creates = [];
  const roamAlphaAPI = {
    util: { generateUID: () => "nope" },
    pull: () => ({ ":block/view-type": ":side", ":block/children": [{}] }),
    data: {
      pull: () => ({ ":block/view-type": ":side", ":block/children": [{}] }),
      block: {
        update: async (args) => { updates.push(args); return null; },
        create: async (args) => { creates.push(args); return null; },
      },
    },
  };
  const { toggleSideView } = await import("../src/commands.js");
  await toggleSideView({ extensionAPI: { ui: {} }, roamAlphaAPI, contextUid: "block1" });
  assert.equal(updates.length, 1);
  assert.equal(updates[0].block["block-view-type"], "outline");
  assert.equal(creates.length, 0);
});

test("toggle outline→side sets side and creates child when no children", async () => {
  const updates = [];
  const creates = [];
  const roamAlphaAPI = {
    util: { generateUID: () => "new-child" },
    data: {
      pull: () => ({ ":block/view-type": "outline" }),
      block: {
        update: async (args) => { updates.push(args); return null; },
        create: async (args) => { creates.push(args); return null; },
      },
    },
  };
  const { toggleSideView } = await import("../src/commands.js");
  await toggleSideView({ extensionAPI: { ui: {} }, roamAlphaAPI, contextUid: "block2" });
  assert.equal(updates.length, 1);
  assert.equal(updates[0].block["block-view-type"], "side");
  assert.equal(creates.length, 1);
});