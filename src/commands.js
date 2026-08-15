import { isSidenote, stripMarker, withMarker, MARKER } from "./marker.js";
import { SETTING_IDS } from "./settings.js";

const SELECTION_OFFSET = MARKER.length + 1;

function focusBlock(roamAlphaAPI, uid, windowId = "main-window") {
  if (!roamAlphaAPI?.ui?.setBlockFocusAndSelection) return;
  try {
    roamAlphaAPI.ui.setBlockFocusAndSelection({
      location: { "block-uid": uid, "window-id": windowId },
      selection: { start: SELECTION_OFFSET },
    });
  } catch (error) {
    console.warn("[roam-margin-notes] setBlockFocusAndSelection failed", error);
  }
}

function getFocusedBlockInfo(extensionAPI, roamAlphaAPI) {
  const focused = extensionAPI?.ui?.getFocusedBlock?.()
    ?? roamAlphaAPI?.ui?.getFocusedBlock?.();
  if (focused && focused["block-uid"]) return focused;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (!active) return null;
  const container = active.closest?.("[data-block-uid]");
  if (container && container.dataset.blockUid) {
    return { "block-uid": container.dataset.blockUid, "window-id": "main-window" };
  }
  return null;
}

function resolveParentUid(focused) {
  if (!focused || !focused["block-uid"]) return null;
  const container = typeof document !== "undefined"
    ? document.querySelector(`.roam-block-container[data-block-uid="${CSS.escape(focused["block-uid"])}"]`)
    : null;
  if (container) {
    const parent = container.parentElement?.closest?.(".roam-block-container[data-block-uid]");
    if (parent && parent !== container) return parent.dataset.blockUid || null;
  }
  return null;
}

function readStringFromDom(uid) {
  if (typeof document === "undefined") return "";
  const container = document.querySelector(`.roam-block-container[data-block-uid="${CSS.escape(uid)}"]`);
  if (!container) return "";
  const input = container.querySelector(".rm-block__input, textarea, input");
  return input?.value ?? input?.textContent ?? "";
}

function getCurrentString(uid, roamAlphaAPI) {
  if (!uid) return "";
  const selector = "[:block/string]";
  const eid = `[:block/uid "${uid}"]`;
  try {
    if (typeof roamAlphaAPI?.pull === "function") {
      const pulled = roamAlphaAPI.pull(selector, eid);
      if (pulled != null) return pulled[":block/string"] ?? "";
    }
  } catch { /* fall through */ }
  try {
    if (typeof roamAlphaAPI?.data?.pull === "function") {
      const pulled = roamAlphaAPI.data.pull(selector, eid);
      if (pulled != null) return pulled[":block/string"] ?? "";
    }
  } catch { /* fall through */ }
  return readStringFromDom(uid);
}

async function addSidenote({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId }) {
  const focused = contextUid
    ? { "block-uid": contextUid, "window-id": contextWindowId || "main-window" }
    : getFocusedBlockInfo(extensionAPI, roamAlphaAPI);
  if (!focused || !focused["block-uid"]) {
    console.warn("[roam-margin-notes] addSidenote: no focused block");
    return;
  }
  const current = getCurrentString(focused["block-uid"], roamAlphaAPI);
  if (isSidenote(current)) {
    focusBlock(roamAlphaAPI, focused["block-uid"], focused["window-id"] || "main-window");
    return;
  }
  const parentUid = focused["block-uid"];
  const uid = roamAlphaAPI.util.generateUID();
  try {
    await roamAlphaAPI.data.block.create({
      location: { "parent-uid": parentUid, order: "last" },
      block: { uid, string: `${MARKER} ` },
    });
  } catch (error) {
    console.warn("[roam-margin-notes] addSidenote: block.create failed", error);
    return;
  }
  focusBlock(roamAlphaAPI, uid, focused["window-id"] || "main-window");
}

async function toggleSidenote({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId }) {
  const focused = contextUid
    ? { "block-uid": contextUid, "window-id": contextWindowId || "main-window" }
    : getFocusedBlockInfo(extensionAPI, roamAlphaAPI);
  if (!focused || !focused["block-uid"]) {
    console.warn("[roam-margin-notes] toggleSidenote: no focused block");
    return;
  }
  const uid = focused["block-uid"];
  const current = getCurrentString(uid, roamAlphaAPI);
  if (isSidenote(current)) {
    const stripped = stripMarker(current);
    try {
      await roamAlphaAPI.data.block.update({ block: { uid, string: stripped } });
    } catch (error) {
      console.warn("[roam-margin-notes] toggleSidenote: block.update failed", error);
    }
    return;
  }
  const parentUid = resolveParentUid(focused);
  if (!parentUid) {
    await addSidenote({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId });
    return;
  }
  const updated = withMarker(current);
  try {
    await roamAlphaAPI.data.block.update({ block: { uid, string: updated } });
  } catch (error) {
    console.warn("[roam-margin-notes] toggleSidenote: block.update failed", error);
  }
}

async function toggleDisplay({ extensionAPI, applyEnabled }) {
  const current = extensionAPI.settings.get(SETTING_IDS.enabled);
  const next = current == null ? false : !current;
  await extensionAPI.settings.set(SETTING_IDS.enabled, next);
  if (typeof applyEnabled === "function") await applyEnabled(next);
}

export async function installCommands({ extensionAPI, roamAlphaAPI, lifecycle, applyEnabled }) {
  const args = (context) => ({
    extensionAPI,
    roamAlphaAPI,
    contextUid: context?.["block-uid"],
    contextWindowId: context?.["window-id"],
  });

  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Add sidenote",
    callback: () => { void addSidenote(args()); },
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Toggle sidenote",
    callback: () => { void toggleSidenote(args()); },
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Toggle display",
    callback: () => { void toggleDisplay({ extensionAPI, applyEnabled }); },
  });

  if (extensionAPI.ui.slashCommand?.addCommand) {
    const slash = extensionAPI.ui.slashCommand;
    await slash.addCommand({
      label: "sidenote",
      callback: () => { void addSidenote(args()); },
    });
    lifecycle.add(() => {
      try { slash.removeCommand?.({ label: "sidenote" }); } catch (error) {
        console.warn("[roam-margin-notes] slashCommand remove failed", error);
      }
    });
  }

  if (extensionAPI.ui.blockContextMenu?.addCommand) {
    const menu = extensionAPI.ui.blockContextMenu;
    await menu.addCommand({
      label: "Add sidenote",
      callback: (context) => { void addSidenote(args(context)); },
    });
    lifecycle.add(() => {
      try { menu.removeCommand?.({ label: "Add sidenote" }); } catch (error) {
        console.warn("[roam-margin-notes] blockContextMenu remove failed", error);
      }
    });
  }
}

export { addSidenote, toggleSidenote, toggleDisplay, getCurrentString, getFocusedBlockInfo };