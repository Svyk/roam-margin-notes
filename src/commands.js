import {
  SIDE,
  OUTLINE,
  isSideView,
  getBlockViewInfo,
  setBlockViewType,
  ensureChild,
} from "./view.js";

function focusBlock(roamAlphaAPI, uid, windowId = "main-window") {
  if (!roamAlphaAPI?.ui?.setBlockFocusAndSelection) return;
  try {
    roamAlphaAPI.ui.setBlockFocusAndSelection({
      location: { "block-uid": uid, "window-id": windowId },
      selection: { start: 0 },
    });
  } catch (error) {
    console.warn("[roam-margin-notes] setBlockFocusAndSelection failed", error);
  }
}

function resolveFocus(extensionAPI, roamAlphaAPI) {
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

export async function applySideView({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId }) {
  const focused = resolveFocus(extensionAPI, roamAlphaAPI);
  const uid = contextUid || focused?.["block-uid"];
  if (!uid) {
    console.warn("[roam-margin-notes] applySideView: no focused block");
    return;
  }
  const windowId = contextWindowId || focused?.["window-id"] || "main-window";
  await setBlockViewType(roamAlphaAPI, uid, SIDE);
  const childUid = await ensureChild(roamAlphaAPI, uid);
  focusBlock(roamAlphaAPI, childUid || uid, windowId);
}

export async function toggleSideView({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId }) {
  const focused = resolveFocus(extensionAPI, roamAlphaAPI);
  const uid = contextUid || focused?.["block-uid"];
  if (!uid) {
    console.warn("[roam-margin-notes] toggleSideView: no focused block");
    return;
  }
  const windowId = contextWindowId || focused?.["window-id"] || "main-window";
  const info = getBlockViewInfo(roamAlphaAPI, uid);
  if (isSideView(info.viewType)) {
    await setBlockViewType(roamAlphaAPI, uid, OUTLINE);
    return;
  }
  await setBlockViewType(roamAlphaAPI, uid, SIDE);
  const childUid = await ensureChild(roamAlphaAPI, uid);
  focusBlock(roamAlphaAPI, childUid || uid, windowId);
}

export async function installCommands({ extensionAPI, roamAlphaAPI, lifecycle }) {
  const args = (context) => ({
    extensionAPI,
    roamAlphaAPI,
    contextUid: context?.["block-uid"],
    contextWindowId: context?.["window-id"],
  });

  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Side view",
    callback: () => { void applySideView(args()); },
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Toggle side view",
    callback: () => { void toggleSideView(args()); },
  });

  if (extensionAPI.ui.slashCommand?.addCommand) {
    const slash = extensionAPI.ui.slashCommand;
    await slash.addCommand({
      label: "sidenote",
      callback: () => { void applySideView(args()); },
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
      label: "Side view",
      callback: (context) => { void applySideView(args(context)); },
    });
    lifecycle.add(() => {
      try { menu.removeCommand?.({ label: "Side view" }); } catch (error) {
        console.warn("[roam-margin-notes] blockContextMenu remove failed", error);
      }
    });
  }
}

export { focusBlock, resolveFocus };