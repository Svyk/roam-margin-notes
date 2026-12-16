// The four margin commands. Plans come from plans.js; this module reads the editor, runs the ops and moves the caret.

import { currentBlock, editorOf, selectedUids, windowIdOf, inputOf, containersOf } from "./dom.js";
import { planLinkSelected, planNoteOnSelection, refusalText } from "./plans.js";

const sleep = (_win, ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms));

export function createActions({ roam, doc, data, settings, toast, linkPick, onWrote }) {
  const win = doc.defaultView;
  const host = data.host;

  const windowFor = (uid, hint) => {
    if (hint) return hint;
    for (const c of containersOf(doc, uid)) {
      const w = windowIdOf(inputOf(c), uid);
      if (w) return w;
    }
    return null;
  };

  async function focus(uid, windowId, at = 0) {
    const wid = windowFor(uid, windowId);
    if (!wid || !roam?.ui?.setBlockFocusAndSelection) return false;
    try {
      await roam.ui.setBlockFocusAndSelection({ location: { "block-uid": uid, "window-id": wid }, selection: { start: at } });
      return true;
    } catch (error) {
      console.warn("[roam-margin-notes] focus failed", error);
      return false;
    }
  }

  // Leave the editor so Roam saves what was typed and does not write the old text back over ours.
  async function leaveEditor(textarea) {
    if (!textarea) return;
    textarea.blur();
    await sleep(win, 60);
  }

  async function noteOnSelection(context = {}) {
    const here = context.uid ? { uid: context.uid, windowId: context.windowId || null } : currentBlock(roam, doc);
    if (!here?.uid) { toast(refusalText("no-block")); return { ok: false, reason: "no-block" }; }
    const s = settings();
    const textarea = editorOf(doc, here.uid);
    const block = host.block(here.uid);
    if (!block) { toast(refusalText("no-block")); return { ok: false, reason: "no-block" }; }
    const string = textarea ? textarea.value : block.string;
    const start = context.start ?? (textarea ? textarea.selectionStart : null);
    const end = context.end ?? (textarea ? textarea.selectionEnd : null);
    const plan = planNoteOnSelection({ blockUid: here.uid, string, start, end, wrap: s.wrap, label: s.label, newUid: host.newUid, passThrough: data.passThrough() });
    if (!plan.ok) { toast(refusalText(plan.reason)); return plan; }
    await leaveEditor(textarea);
    await data.run(plan.ops);
    if (plan.hasLinks && s.fold) await host.setOpen(plan.noteUid, false);
    if (s.side && block.viewType !== "side") await host.setViewType(here.uid, "side");
    if (block.open === false) await host.setOpen(here.uid, true);
    onWrote?.([here.uid, plan.noteUid]);
    await sleep(win, 30);
    await focus(plan.noteUid, here.windowId);
    return plan;
  }

  async function linkSelected(context = {}) {
    const uids = context.uids || selectedUids(roam, doc);
    const s = settings();
    const plan = planLinkSelected({ uids, label: s.label, newUid: host.newUid, passThrough: data.passThrough() });
    if (!plan.ok) { toast(refusalText(plan.reason)); return plan; }
    await data.run(plan.ops);
    if (s.fold) await host.setOpen(plan.noteUid, false);
    const parent = host.block(plan.parent);
    if (s.side && parent && parent.viewType !== "side") await host.setViewType(plan.parent, "side");
    if (parent && parent.open === false) await host.setOpen(plan.parent, true);
    onWrote?.([plan.parent, plan.noteUid]);
    await sleep(win, 30);
    await focus(plan.noteUid, null);
    return plan;
  }

  function startLink(context = {}) {
    const here = context.uid ? { uid: context.uid } : currentBlock(roam, doc);
    return linkPick.start(here?.uid || null);
  }

  return { noteOnSelection, linkSelected, startLink, focus };
}
