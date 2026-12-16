// One fixed, click-through layer over the whole window. Its coordinates are client coordinates, so the main window and
// the right sidebar are one screen for lines, marks, the pick bar, the label editor and popovers.

import { applyTheme, markOwner, resolveTheme } from "../kit/index.js";

export const OWNER = "roam-margin-notes";
const TOAST_MS = 3200;

export function createOverlay(doc, { owner = OWNER } = {}) {
  const win = doc.defaultView;
  const root = doc.createElement("div");
  root.className = "rmn-overlay";
  root.setAttribute("aria-hidden", "false");
  const unmark = markOwner(root, owner);
  const toast = doc.createElement("div");
  toast.className = "mgn-root rmn-toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  root.append(toast);
  doc.body.append(root);
  let timer = null;

  return {
    root,
    owner,
    toast(message) {
      if (message) applyTheme(toast, resolveTheme(doc.body));
      toast.textContent = "";
      toast.textContent = String(message || "");
      toast.classList.toggle("rmn-toast--on", !!message);
      if (timer != null) win.clearTimeout(timer);
      timer = message ? win.setTimeout(() => { timer = null; toast.classList.remove("rmn-toast--on"); toast.textContent = ""; }, TOAST_MS) : null;
    },
    get message() { return toast.textContent; },
    destroy() {
      if (timer != null) win.clearTimeout(timer);
      timer = null;
      unmark();
      root.remove();
    },
  };
}
