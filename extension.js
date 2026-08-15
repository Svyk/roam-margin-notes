/* Roam Margin Notes v0.2.0 | MIT | generated; edit src/ */

// src/lifecycle.js
function isPromiseLike(value) {
  return value != null && typeof value.then === "function";
}
async function callSafely(disposer) {
  const result = disposer();
  if (isPromiseLike(result)) await result;
}
function createLifecycle() {
  let disposed = false;
  const disposers = [];
  const add = (disposer) => {
    if (typeof disposer !== "function") throw new TypeError("A disposer must be a function");
    if (disposed) {
      void callSafely(disposer).catch((error) => console.error("[roam-margin-notes] Late cleanup failed", error));
      return disposer;
    }
    disposers.push(disposer);
    return disposer;
  };
  return {
    get disposed() {
      return disposed;
    },
    add,
    async command(commandApi, config) {
      if (!commandApi?.addCommand || !commandApi?.removeCommand) {
        throw new TypeError("A command API with addCommand/removeCommand is required");
      }
      await commandApi.addCommand(config);
      add(() => commandApi.removeCommand({ label: config.label }));
    },
    event(target, type, listener, options) {
      target.addEventListener(type, listener, options);
      add(() => target.removeEventListener(type, listener, options));
      return listener;
    },
    interval(callback, delay, ...args) {
      const id = globalThis.setInterval(callback, delay, ...args);
      add(() => globalThis.clearInterval(id));
      return id;
    },
    timeout(callback, delay, ...args) {
      const id = globalThis.setTimeout(callback, delay, ...args);
      add(() => globalThis.clearTimeout(id));
      return id;
    },
    observer(observer, target, options) {
      observer.observe(target, options);
      add(() => observer.disconnect());
      return observer;
    },
    node(node, parent = globalThis.document?.body) {
      if (!parent) throw new Error("A parent node is required outside the browser");
      parent.append(node);
      add(() => node.remove());
      return node;
    },
    pullWatch(dataApi, pattern, entity, callback) {
      if (!dataApi?.addPullWatch || !dataApi?.removePullWatch) {
        throw new TypeError("A Roam data API with addPullWatch/removePullWatch is required");
      }
      dataApi.addPullWatch(pattern, entity, callback);
      add(() => dataApi.removePullWatch(pattern, entity, callback));
      return callback;
    },
    async settingsPanel(extensionAPI, config) {
      await extensionAPI.settings.panel.create(config);
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      const errors = [];
      for (const disposer of disposers.splice(0).reverse()) {
        try {
          await callSafely(disposer);
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, "One or more extension cleanups failed");
    }
  };
}

// src/view.js
var SIDE = "side";
var OUTLINE = "outline";
function normalizeViewType(value) {
  if (value == null) return "";
  if (typeof value !== "string") return "";
  if (value.startsWith(":")) return value.slice(1);
  return value;
}
function isSideView(value) {
  return normalizeViewType(value) === SIDE;
}
function getBlockViewInfo(roamAlphaAPI, uid) {
  if (!roamAlphaAPI || !uid) return { viewType: "", childCount: 0 };
  const selector = "[:block/view-type :block/children]";
  const eid = `[:block/uid "${uid}"]`;
  let pulled = null;
  try {
    if (typeof roamAlphaAPI.data?.pull === "function") {
      pulled = roamAlphaAPI.data.pull(selector, eid);
    }
  } catch {
  }
  if (pulled == null) {
    try {
      if (typeof roamAlphaAPI.pull === "function") {
        pulled = roamAlphaAPI.pull(selector, eid);
      }
    } catch {
    }
  }
  if (!pulled) return { viewType: "", childCount: 0 };
  const viewType = normalizeViewType(pulled[":block/view-type"]);
  const childCount = Array.isArray(pulled[":block/children"]) ? pulled[":block/children"].length : 0;
  return { viewType, childCount };
}
async function setBlockViewType(roamAlphaAPI, uid, viewType) {
  await roamAlphaAPI.data.block.update({
    block: { uid, "block-view-type": viewType }
  });
}
async function ensureChild(roamAlphaAPI, parentUid) {
  if (!roamAlphaAPI || !parentUid) return null;
  const info = getBlockViewInfo(roamAlphaAPI, parentUid);
  if (info.childCount > 0) return null;
  const childUid = roamAlphaAPI.util.generateUID();
  await roamAlphaAPI.data.block.create({
    location: { "parent-uid": parentUid, order: "last" },
    block: { uid: childUid, string: "" }
  });
  return childUid;
}

// src/commands.js
function focusBlock(roamAlphaAPI, uid, windowId = "main-window") {
  if (!roamAlphaAPI?.ui?.setBlockFocusAndSelection) return;
  try {
    roamAlphaAPI.ui.setBlockFocusAndSelection({
      location: { "block-uid": uid, "window-id": windowId },
      selection: { start: 0 }
    });
  } catch (error) {
    console.warn("[roam-margin-notes] setBlockFocusAndSelection failed", error);
  }
}
function resolveFocus(extensionAPI, roamAlphaAPI) {
  const focused = extensionAPI?.ui?.getFocusedBlock?.() ?? roamAlphaAPI?.ui?.getFocusedBlock?.();
  if (focused && focused["block-uid"]) return focused;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (!active) return null;
  const container = active.closest?.("[data-block-uid]");
  if (container && container.dataset.blockUid) {
    return { "block-uid": container.dataset.blockUid, "window-id": "main-window" };
  }
  return null;
}
async function applySideView({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId }) {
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
async function toggleSideView({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId }) {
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
async function installCommands({ extensionAPI, roamAlphaAPI, lifecycle }) {
  const args = (context) => ({
    extensionAPI,
    roamAlphaAPI,
    contextUid: context?.["block-uid"],
    contextWindowId: context?.["window-id"]
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Side view",
    callback: () => {
      void applySideView(args());
    }
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Toggle side view",
    callback: () => {
      void toggleSideView(args());
    }
  });
  if (extensionAPI.ui.slashCommand?.addCommand) {
    const slash = extensionAPI.ui.slashCommand;
    await slash.addCommand({
      label: "sidenote",
      callback: () => {
        void applySideView(args());
      }
    });
    lifecycle.add(() => {
      try {
        slash.removeCommand?.({ label: "sidenote" });
      } catch (error) {
        console.warn("[roam-margin-notes] slashCommand remove failed", error);
      }
    });
  }
  if (extensionAPI.ui.blockContextMenu?.addCommand) {
    const menu = extensionAPI.ui.blockContextMenu;
    await menu.addCommand({
      label: "Side view",
      callback: (context) => {
        void applySideView(args(context));
      }
    });
    lifecycle.add(() => {
      try {
        menu.removeCommand?.({ label: "Side view" });
      } catch (error) {
        console.warn("[roam-margin-notes] blockContextMenu remove failed", error);
      }
    });
  }
}

// src/extension.js
var activeLifecycle = null;
async function onload({ extensionAPI, extension }) {
  if (!extensionAPI) throw new TypeError("Roam did not provide extensionAPI");
  if (activeLifecycle) await activeLifecycle.dispose();
  const lifecycle = createLifecycle();
  activeLifecycle = lifecycle;
  const roamAlphaAPI = typeof window !== "undefined" ? window.roamAlphaAPI : void 0;
  try {
    await installCommands({ extensionAPI, roamAlphaAPI, lifecycle });
    console.info(`[roam-margin-notes] Loaded v${extension?.version || "development"}`);
  } catch (error) {
    if (activeLifecycle === lifecycle) activeLifecycle = null;
    await lifecycle.dispose().catch((cleanupError) => console.error(cleanupError));
    throw error;
  }
  return async () => {
    if (activeLifecycle === lifecycle) activeLifecycle = null;
    await lifecycle.dispose();
  };
}
async function onunload() {
  const lifecycle = activeLifecycle;
  activeLifecycle = null;
  if (lifecycle) await lifecycle.dispose();
  console.info("[roam-margin-notes] Unloaded");
}
var extension_default = { onload, onunload };
export {
  extension_default as default,
  onload,
  onunload
};
