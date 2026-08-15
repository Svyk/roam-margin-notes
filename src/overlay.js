import { applyMuteCss, collectNotes, removeMuteStyle } from "./mute.js";
import { computeGutterWidth, gutterMode } from "./gutter.js";
import { SETTING_IDS } from "./settings.js";

const OVERLAY_VERSION = "0.1.0";
const ARTICLE_ROOT_SELECTOR = ".roam-article, .rm-article-wrapper, .rm-sidebar-outline-wrapper";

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

function focusUid(roamAlphaAPI, uid, windowId = "main-window") {
  if (!roamAlphaAPI?.ui?.setBlockFocusAndSelection) return;
  try {
    roamAlphaAPI.ui.setBlockFocusAndSelection({
      location: { "block-uid": uid, "window-id": windowId },
    });
  } catch (error) {
    console.warn("[roam-margin-notes] focusUid failed", error);
  }
}

function renderWideForParent(root, notes, parentEl, parentRect, articleRect, roamAlphaAPI) {
  const placed = [];
  for (const note of notes) {
    if (note.parentUid !== parentEl.dataset.blockUid) continue;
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
    el.addEventListener("click", () => focusUid(roamAlphaAPI, note.uid));
    root.append(el);
    placed.push({ right: parentRect.right, bottom: top + el.getBoundingClientRect().height });
  }
}

function renderEarForParent(root, notes, parentEl, parentRect, roamAlphaAPI) {
  const ear = document.createElement("div");
  ear.className = "rmn-ear";
  ear.style.position = "absolute";
  ear.style.left = `${parentRect.right - 16}px`;
  ear.style.top = `${parentRect.top}px`;
  ear.addEventListener("click", (event) => {
    event.stopPropagation();
    openPop(root, parentRect, notes, roamAlphaAPI);
  });
  root.append(ear);
}

let openPopEl = null;
function openPop(root, parentRect, notes, roamAlphaAPI) {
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
      focusUid(roamAlphaAPI, note.uid);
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

function renderOverlay(notes, extensionAPI, roamAlphaAPI, lifecycle) {
  const root = ensureOverlayRoot(lifecycle);
  root.replaceChildren();
  closePop();
  if (!notes.length) return;
  const articleRect = findArticleRect();
  if (!articleRect) return;
  const byParent = new Map();
  for (const note of notes) {
    if (!note.parentUid) continue;
    if (!byParent.has(note.parentUid)) byParent.set(note.parentUid, []);
    byParent.get(note.parentUid).push(note);
  }
  for (const [parentUid, group] of byParent) {
    const parentEl = document.querySelector(`.roam-block-container[data-block-uid="${CSS.escape(parentUid)}"]`);
    if (!parentEl) continue;
    const parentRect = parentEl.getBoundingClientRect();
    const gutter = computeGutterWidth(parentRect, articleRect);
    if (gutterMode(gutter) === "side") renderWideForParent(root, group, parentEl, parentRect, articleRect, roamAlphaAPI);
    else renderEarForParent(root, group, parentEl, parentRect, roamAlphaAPI);
  }
}

export function refresh(extensionAPI, roamAlphaAPI, lifecycle, enabledFlag) {
  const enabled = enabledFlag != null
    ? enabledFlag
    : extensionAPI?.settings?.get?.(SETTING_IDS.enabled);
  if (enabled === false) return;
  const notes = collectNotes();
  applyMuteCss(notes, lifecycle);
  renderOverlay(notes, extensionAPI, roamAlphaAPI, lifecycle);
}

let displayInstalled = false;
let enabledState = true;

export function installDisplay({ extensionAPI, roamAlphaAPI, lifecycle, enabledFlag }) {
  if (displayInstalled) {
    refresh(extensionAPI, roamAlphaAPI, lifecycle, enabledFlag);
    return;
  }
  displayInstalled = true;
  enabledState = enabledFlag != null
    ? enabledFlag
    : extensionAPI?.settings?.get?.(SETTING_IDS.enabled);
  lifecycle.add(() => { displayInstalled = false; });
  let scheduled = false;
  const schedule = () => {
    if (enabledState === false) return;
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      refresh(extensionAPI, roamAlphaAPI, lifecycle, enabledState);
    });
  };

  lifecycle.event(window, "scroll", schedule, { capture: true, passive: true });
  lifecycle.event(window, "resize", schedule, { passive: true });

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

  const articleRoots = () => document.querySelectorAll(ARTICLE_ROOT_SELECTOR);
  const attachArticleRoots = () => {
    const roots = articleRoots();
    if (!roots.length) return false;
    for (const root of roots) observer.observe(root, { childList: true, subtree: true });
    return true;
  };
  if (!attachArticleRoots()) {
    const bodyObserver = new MutationObserver(() => {
      if (attachArticleRoots()) bodyObserver.disconnect();
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });
    lifecycle.add(() => bodyObserver.disconnect());
  }
  lifecycle.add(() => observer.disconnect());

  schedule();
  return schedule;
}

export function teardownDisplay() {
  removeMuteStyle();
  removeOverlayRoot();
  closePop();
}

export function applyEnabled(enabled, { extensionAPI, roamAlphaAPI, lifecycle }) {
  enabledState = enabled;
  if (enabled) {
    if (displayInstalled) refresh(extensionAPI, roamAlphaAPI, lifecycle, true);
    else if (typeof document !== "undefined") installDisplay({ extensionAPI, roamAlphaAPI, lifecycle, enabledFlag: true });
  } else {
    teardownDisplay();
  }
}

export function markDisplayUninstalled() {
  displayInstalled = false;
}