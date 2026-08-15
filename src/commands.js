import { isSidenote, stripMarker, withMarker, MARKER } from "./marker.js";
import { SETTING_IDS } from "./settings.js";

const SELECTION_OFFSET = MARKER.length + 1;

function getFocusedBlockInfo(extensionAPI) {
  const focused = extensionAPI.ui.getFocusedBlock?.();
  if (focused && focused["block-uid"]) return focused;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (!active) return null;
  const container = active.closest?.(".roam-block-container[data-block-uid]");
  if (container && container.dataset.blockUid) {
    return { "block-uid": container.dataset.blockUid, "window-id": "main-window" };
  }
  return null;
}

function resolveParentUid(focused, roamAlphaAPI) {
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

function getCurrentString(uid, roamAlphaAPI) {
  if (!uid) return "";
  try {
    const pulled = roamAlphaAPI.data.pull("[:block/string]", [":block/uid", uid]);
    return pulled?.[":block/string"] ?? "";
  } catch {
    return "";
  }
}

async function addSidenote({ extensionAPI, roamAlphaAPI }) {
  const focused = getFocusedBlockInfo(extensionAPI);
  if (!focused || !focused["block-uid"]) {
    console.warn("[roam-margin-notes] addSidenote: no focused block");
    return;
  }
  const current = getCurrentString(focused["block-uid"], roamAlphaAPI);
  if (isSidenote(current)) {
    await extensionAPI.ui.setBlockFocusAndSelection({
      location: { "block-uid": focused["block-uid"], "window-id": focused["window-id"] || "main-window" },
      selection: { start: SELECTION_OFFSET },
    });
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
  await extensionAPI.ui.setBlockFocusAndSelection({
    location: { "block-uid": uid, "window-id": focused["window-id"] || "main-window" },
    selection: { start: SELECTION_OFFSET },
  });
}

async function toggleSidenote({ extensionAPI, roamAlphaAPI }) {
  const focused = getFocusedBlockInfo(extensionAPI);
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
  const parentUid = resolveParentUid(focused, roamAlphaAPI);
  if (!parentUid) {
    await addSidenote({ extensionAPI, roamAlphaAPI });
    return;
  }
  const updated = withMarker(current);
  try {
    await roamAlphaAPI.data.block.update({ block: { uid, string: updated } });
  } catch (error) {
    console.warn("[roam-margin-notes] toggleSidenote: block.update failed", error);
  }
}

async function toggleDisplay({ extensionAPI, onEnabledChange }) {
  const current = extensionAPI.settings.get(SETTING_IDS.enabled);
  const next = current == null ? false : !current;
  await extensionAPI.settings.set(SETTING_IDS.enabled, next);
  if (typeof onEnabledChange === "function") await onEnabledChange(next);
}

export async function installCommands({ extensionAPI, roamAlphaAPI, lifecycle, onEnabledChange }) {
  const args = () => ({ extensionAPI, roamAlphaAPI });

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
    callback: () => { void toggleDisplay({ extensionAPI, onEnabledChange }); },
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
      callback: () => { void addSidenote(args()); },
    });
    lifecycle.add(() => {
      try { menu.removeCommand?.({ label: "Add sidenote" }); } catch (error) {
        console.warn("[roam-margin-notes] blockContextMenu remove failed", error);
      }
    });
  }
}

export { addSidenote, toggleSidenote, toggleDisplay };