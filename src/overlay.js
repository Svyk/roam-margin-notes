import { applyMuteCss, collectNotes, removeMuteStyle } from "./mute.js";
import { computeGutterWidth, gutterMode } from "./gutter.js";
import { SETTING_IDS } from "./settings.js";

const OVERLAY_VERSION = "0.1.0";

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
      location: { "block-uid": uid, "window-id": windowId },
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
  const grouped = new Map();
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

let openPopEl = null;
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
    if (gutterMode(gutter) === "side") { anyWide = true; break; }
  }
  if (anyWide) renderWide(root, notes, extensionAPI);
  else renderNarrow(root, notes, extensionAPI);
}

export function refresh(extensionAPI, lifecycle) {
  if (extensionAPI?.settings?.get?.(SETTING_IDS.enabled) === false) {
    teardownDisplay();
    return;
  }
  const notes = collectNotes();
  applyMuteCss(notes, lifecycle);
  renderOverlay(notes, extensionAPI, lifecycle);
}

let displayInstalled = false;

export function installDisplay({ extensionAPI, lifecycle }) {
  if (displayInstalled) {
    refresh(extensionAPI, lifecycle);
    return;
  }
  displayInstalled = true;
  lifecycle.add(() => { displayInstalled = false; });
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

export function teardownDisplay() {
  removeMuteStyle();
  removeOverlayRoot();
  closePop();
}

export function markDisplayUninstalled() {
  displayInstalled = false;
}