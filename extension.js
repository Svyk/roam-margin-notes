/* Roam Margin Notes v0.1.0 | MIT | generated; edit src/ */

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

// src/settings.js
var SETTING_IDS = Object.freeze({
  enabled: "show-margin-notes"
});
async function initializeSettings(extensionAPI) {
  if (extensionAPI.settings.canSet !== false && extensionAPI.settings.get(SETTING_IDS.enabled) == null) {
    await extensionAPI.settings.set(SETTING_IDS.enabled, true);
  }
}
function createSettingsPanel(onEnabledChange) {
  return {
    tabTitle: "Margin Notes",
    settings: [
      {
        id: SETTING_IDS.enabled,
        name: "Show margin notes",
        description: "Display #sidenote child blocks as muted notes in the page margin.",
        action: {
          type: "switch",
          onChange: (event) => {
            const enabled = event.target.checked;
            if (typeof onEnabledChange === "function") {
              try {
                const result = onEnabledChange(enabled);
                if (result && typeof result.then === "function") void result.catch((error) => {
                  console.warn("[roam-margin-notes] onEnabledChange failed", error);
                });
              } catch (error) {
                console.warn("[roam-margin-notes] onEnabledChange failed", error);
              }
            }
          }
        }
      }
    ]
  };
}

// src/marker.js
var MARKER = "#sidenote";
var SIDENOTE_RE = /^\s*#sidenote(?:\s+|$)(.*)$/i;
function isSidenote(string) {
  if (typeof string !== "string") return false;
  return SIDENOTE_RE.test(string);
}
function noteText(string) {
  if (typeof string !== "string") return "";
  const match = string.match(SIDENOTE_RE);
  if (!match) return "";
  return match[1].trim();
}
function withMarker(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed.length === 0) return MARKER;
  return `${MARKER} ${trimmed}`;
}
function stripMarker(string) {
  if (typeof string !== "string") return string;
  const match = string.match(SIDENOTE_RE);
  if (!match) return string;
  return match[1].trim();
}

// src/commands.js
var SELECTION_OFFSET = MARKER.length + 1;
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
  const container = typeof document !== "undefined" ? document.querySelector(`.roam-block-container[data-block-uid="${CSS.escape(focused["block-uid"])}"]`) : null;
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
      selection: { start: SELECTION_OFFSET }
    });
    return;
  }
  const parentUid = focused["block-uid"];
  const uid = roamAlphaAPI.util.generateUID();
  try {
    await roamAlphaAPI.data.block.create({
      location: { "parent-uid": parentUid, order: "last" },
      block: { uid, string: `${MARKER} ` }
    });
  } catch (error) {
    console.warn("[roam-margin-notes] addSidenote: block.create failed", error);
    return;
  }
  await extensionAPI.ui.setBlockFocusAndSelection({
    location: { "block-uid": uid, "window-id": focused["window-id"] || "main-window" },
    selection: { start: SELECTION_OFFSET }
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
async function installCommands({ extensionAPI, roamAlphaAPI, lifecycle, onEnabledChange }) {
  const args = () => ({ extensionAPI, roamAlphaAPI });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Add sidenote",
    callback: () => {
      void addSidenote(args());
    }
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Toggle sidenote",
    callback: () => {
      void toggleSidenote(args());
    }
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Toggle display",
    callback: () => {
      void toggleDisplay({ extensionAPI, onEnabledChange });
    }
  });
  if (extensionAPI.ui.slashCommand?.addCommand) {
    const slash = extensionAPI.ui.slashCommand;
    await slash.addCommand({
      label: "sidenote",
      callback: () => {
        void addSidenote(args());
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
      label: "Add sidenote",
      callback: () => {
        void addSidenote(args());
      }
    });
    lifecycle.add(() => {
      try {
        menu.removeCommand?.({ label: "Add sidenote" });
      } catch (error) {
        console.warn("[roam-margin-notes] blockContextMenu remove failed", error);
      }
    });
  }
}

// src/mute.js
var MUTE_STYLE_ID = "rmn-mute";
function buildMuteCss(notes) {
  const escaped = (uid) => typeof CSS !== "undefined" && CSS.escape ? CSS.escape(uid) : uid;
  const withText = [];
  const empty = [];
  for (const note of notes) {
    if (note.text.length > 0) withText.push(escaped(note.uid));
    else empty.push(escaped(note.uid));
  }
  const parts = [];
  if (withText.length) {
    parts.push(
      withText.map((uid) => `.roam-block-container[data-block-uid="${uid}"]`).join(","),
      "{ height: 0 !important; min-height: 0 !important; padding-top: 0 !important; padding-bottom: 0 !important; margin-top: 0 !important; margin-bottom: 0 !important; overflow: hidden !important; }"
    );
    parts.push(
      withText.map((uid) => `.roam-block-container[data-block-uid="${uid}"]:focus-within`).join(","),
      "{ height: auto !important; min-height: 0 !important; padding-top: revert !important; padding-bottom: revert !important; margin-top: revert !important; margin-bottom: revert !important; overflow: visible !important; opacity: .55; font-style: italic; }"
    );
  }
  if (empty.length) {
    parts.push(
      empty.map((uid) => `.roam-block-container[data-block-uid="${uid}"]`).join(","),
      "{ opacity: .55; font-style: italic; }"
    );
  }
  return parts.join("\n");
}
function collectNotes(rootSelector = ".roam-article, .rm-article-wrapper, .rm-sidebar-outline-wrapper") {
  if (typeof document === "undefined") return [];
  const notes = [];
  const seen = /* @__PURE__ */ new Set();
  for (const root of document.querySelectorAll(rootSelector)) {
    for (const container of root.querySelectorAll(".roam-block-container[data-block-uid]")) {
      const uid = container.dataset.blockUid;
      if (!uid || seen.has(uid)) continue;
      const input = container.querySelector(".rm-block__input, textarea, input");
      const string = input?.value ?? input?.textContent ?? "";
      if (!isSidenote(string)) continue;
      seen.add(uid);
      const parent = container.parentElement?.closest?.(".roam-block-container[data-block-uid]");
      notes.push({ uid, parentUid: parent?.dataset.blockUid || null, text: noteText(string) });
    }
  }
  return notes;
}
function ensureMuteStyle(lifecycle) {
  let style = document.getElementById(MUTE_STYLE_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = MUTE_STYLE_ID;
    document.head.append(style);
    if (lifecycle) lifecycle.node(style, document.head);
  }
  return style;
}
function applyMuteCss(notes, lifecycle) {
  const style = ensureMuteStyle(lifecycle);
  style.textContent = notes.length ? buildMuteCss(notes) : "";
  return style;
}
function removeMuteStyle() {
  const existing = document.getElementById(MUTE_STYLE_ID);
  if (existing) existing.remove();
}

// src/gutter.js
var WIDE_THRESHOLD = 190;
function gutterMode(gutterWidth) {
  return gutterWidth >= WIDE_THRESHOLD ? "side" : "ear";
}
function computeGutterWidth(parentRect, articleRect) {
  if (!parentRect || !articleRect) return 0;
  return Math.max(0, articleRect.right - parentRect.right);
}

// src/overlay.js
var OVERLAY_VERSION = "0.1.0";
function ensureOverlayRoot(lifecycle) {
  let root = document.querySelector("div.rmn-root");
  if (!root) {
    root = document.createElement("div");
    root.className = "rmn-root";
    root.dataset.rmnVersion = OVERLAY_VERSION;
    document.body.append(root);
    if (lifecycle) lifecycle.node(root, document.body);
  }
  return root;
}
function removeOverlayRoot() {
  const root = document.querySelector("div.rmn-root");
  if (root) root.remove();
}
function findArticleRect() {
  const article = document.querySelector(".rm-article-wrapper") || document.querySelector(".roam-article");
  return article ? article.getBoundingClientRect() : null;
}
function focusUid(extensionAPI, uid, windowId = "main-window") {
  try {
    extensionAPI.ui.setBlockFocusAndSelection({
      location: { "block-uid": uid, "window-id": windowId }
    });
  } catch (error) {
    console.warn("[roam-margin-notes] focusUid failed", error);
  }
}
function renderWide(root, notes, extensionAPI) {
  const articleRect = findArticleRect();
  const placed = [];
  for (const note of notes) {
    if (!note.parentUid) continue;
    const parentEl = document.querySelector(`.roam-block-container[data-block-uid="${CSS.escape(note.parentUid)}"]`);
    if (!parentEl) continue;
    const parentRect = parentEl.getBoundingClientRect();
    const gutter = computeGutterWidth(parentRect, articleRect);
    if (gutterMode(gutter) !== "side") continue;
    let top = parentRect.top;
    for (const prev of placed) {
      if (prev.right !== parentRect.right) continue;
      if (top < prev.bottom + 8) top = prev.bottom + 8;
    }
    const el = document.createElement("div");
    el.className = "rmn-note";
    el.textContent = note.text || " ";
    el.style.position = "absolute";
    el.style.left = `${parentRect.right + 8}px`;
    el.style.top = `${top}px`;
    el.style.maxWidth = `${Math.max(0, articleRect.right - parentRect.right - 16)}px`;
    el.addEventListener("click", () => focusUid(extensionAPI, note.uid));
    root.append(el);
    placed.push({ right: parentRect.right, bottom: top + el.getBoundingClientRect().height });
  }
}
function renderNarrow(root, notes, extensionAPI) {
  const grouped = /* @__PURE__ */ new Map();
  for (const note of notes) {
    if (!note.parentUid) continue;
    if (!grouped.has(note.parentUid)) grouped.set(note.parentUid, []);
    grouped.get(note.parentUid).push(note);
  }
  for (const [parentUid, group] of grouped) {
    const parentEl = document.querySelector(`.roam-block-container[data-block-uid="${CSS.escape(parentUid)}"]`);
    if (!parentEl) continue;
    const parentRect = parentEl.getBoundingClientRect();
    const ear = document.createElement("div");
    ear.className = "rmn-ear";
    ear.style.position = "absolute";
    ear.style.left = `${parentRect.right - 16}px`;
    ear.style.top = `${parentRect.top}px`;
    ear.addEventListener("click", (event) => {
      event.stopPropagation();
      openPop(root, parentRect, group, extensionAPI);
    });
    root.append(ear);
  }
}
var openPopEl = null;
function openPop(root, parentRect, notes, extensionAPI) {
  closePop();
  const pop = document.createElement("div");
  pop.className = "rmn-pop";
  pop.style.position = "absolute";
  pop.style.left = `${parentRect.right - 200}px`;
  pop.style.top = `${parentRect.bottom + 4}px`;
  for (const note of notes) {
    const row = document.createElement("div");
    row.className = "rmn-pop__row";
    row.textContent = note.text || "(empty)";
    row.addEventListener("click", () => {
      focusUid(extensionAPI, note.uid);
      closePop();
    });
    pop.append(row);
  }
  pop.style.position = "fixed";
  root.append(pop);
  openPopEl = pop;
}
function closePop() {
  if (openPopEl) {
    openPopEl.remove();
    openPopEl = null;
  }
}
function renderOverlay(notes, extensionAPI, lifecycle) {
  const root = ensureOverlayRoot(lifecycle);
  root.replaceChildren();
  closePop();
  if (!notes.length) return;
  const articleRect = findArticleRect();
  if (!articleRect) return;
  let anyWide = false;
  for (const note of notes) {
    if (!note.parentUid) continue;
    const parentEl = document.querySelector(`.roam-block-container[data-block-uid="${CSS.escape(note.parentUid)}"]`);
    if (!parentEl) continue;
    const gutter = computeGutterWidth(parentEl.getBoundingClientRect(), articleRect);
    if (gutterMode(gutter) === "side") {
      anyWide = true;
      break;
    }
  }
  if (anyWide) renderWide(root, notes, extensionAPI);
  else renderNarrow(root, notes, extensionAPI);
}
function refresh(extensionAPI, lifecycle) {
  if (extensionAPI?.settings?.get?.(SETTING_IDS.enabled) === false) {
    teardownDisplay();
    return;
  }
  const notes = collectNotes();
  applyMuteCss(notes, lifecycle);
  renderOverlay(notes, extensionAPI, lifecycle);
}
var displayInstalled = false;
function installDisplay({ extensionAPI, lifecycle }) {
  if (displayInstalled) {
    refresh(extensionAPI, lifecycle);
    return;
  }
  displayInstalled = true;
  lifecycle.add(() => {
    displayInstalled = false;
  });
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      refresh(extensionAPI, lifecycle);
    });
  };
  lifecycle.event(window, "scroll", schedule, { capture: true, passive: true });
  lifecycle.event(window, "resize", schedule, { passive: true });
  const articleRoots = () => document.querySelectorAll(".roam-article, .rm-article-wrapper, .rm-sidebar-outline-wrapper");
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type !== "childList") continue;
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches?.("[data-block-uid]") || node.querySelector?.("[data-block-uid]")) {
          schedule();
          return;
        }
      }
    }
  });
  const attach = () => {
    for (const root of articleRoots()) observer.observe(root, { childList: true, subtree: true });
  };
  attach();
  lifecycle.observer(observer, document.body, { childList: true, subtree: true });
  lifecycle.add(() => observer.disconnect());
  schedule();
  return schedule;
}
function teardownDisplay() {
  removeMuteStyle();
  removeOverlayRoot();
  closePop();
}

// src/extension.js
var activeLifecycle = null;
var onEnabledChangeRegistered = null;
async function onload({ extensionAPI, extension }) {
  if (!extensionAPI) throw new TypeError("Roam did not provide extensionAPI");
  if (activeLifecycle) await activeLifecycle.dispose();
  const lifecycle = createLifecycle();
  activeLifecycle = lifecycle;
  const roamAlphaAPI = typeof window !== "undefined" ? window.roamAlphaAPI : void 0;
  try {
    await initializeSettings(extensionAPI);
    onEnabledChangeRegistered = async (enabled2) => {
      if (enabled2) {
        if (typeof document !== "undefined") installDisplay({ extensionAPI, lifecycle });
        else refresh(extensionAPI, lifecycle);
      } else {
        teardownDisplay();
      }
    };
    await lifecycle.settingsPanel(extensionAPI, createSettingsPanel(onEnabledChangeRegistered));
    await installCommands({
      extensionAPI,
      roamAlphaAPI,
      lifecycle,
      onEnabledChange: onEnabledChangeRegistered
    });
    const enabled = extensionAPI.settings.get(SETTING_IDS.enabled);
    if (enabled !== false && typeof document !== "undefined") installDisplay({ extensionAPI, lifecycle });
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
  onEnabledChangeRegistered = null;
  if (lifecycle) await lifecycle.dispose();
  console.info("[roam-margin-notes] Unloaded");
}
var extension_default = { onload, onunload };
export {
  extension_default as default,
  onload,
  onunload
};
