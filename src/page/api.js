// window.RoamMarginNotes: what other extensions may call. Reads are synchronous; writes return the core's plan
// result ({ ok, reason?, ops }) after the ops ran. Removed on unload.

import { CORE_REV, DEFAULT_LABEL } from "../core/index.js";

export const API_NAME = "RoamMarginNotes";
export const API_VERSION = 1;

export function createApi({ version, data, actions, decorator, hover }) {
  const after = (uid) => (result) => {
    if (result?.ok && result.ops?.length) { decorator?.refresh([uid]); hover?.invalidate(); }
    return result;
  };
  const find = (noteUid, link) => {
    if (!link) return null;
    const list = data.linksOf(noteUid);
    if (link.attrUid !== undefined || link.implicit) {
      return list.find((l) => l.attrUid === link.attrUid && l.valueUid === link.valueUid && (l.index ?? 0) === (link.index ?? 0) && !!l.implicit === !!link.implicit) || null;
    }
    return list.find((l) => l.target === link.target && (link.label == null || l.label === link.label) && (link.quote === undefined || (l.quote ?? null) === (link.quote ?? null))) || null;
  };
  const missing = { ok: false, reason: "not-found-link", ops: [] };

  return Object.freeze({
    version: version || "development",
    apiVersion: API_VERSION,
    coreRev: CORE_REV,
    // [{ label, target, quote, attrUid, valueUid, form, index, meta, implicit? }]
    linksOf: (noteUid, options) => data.linksOf(noteUid, options),
    // [{ note, link }]; quote undefined: every link to the block, null: whole-block links only, string: that quote.
    notesFor: (anchorUid, quote) => data.notesFor(anchorUid, quote),
    link: (noteUid, { target, label = DEFAULT_LABEL, quote = null } = {}) => data.link(noteUid, { target, label, quote }).then(after(noteUid)),
    // link: a link from linksOf, or { target, label?, quote? } naming one.
    unlink: (noteUid, link) => {
      const l = find(noteUid, link);
      return l ? data.unlink(noteUid, l).then(after(noteUid)) : Promise.resolve(missing);
    },
    relabel: (noteUid, link, label) => {
      const l = find(noteUid, link);
      return l ? data.relabel(noteUid, l, label).then(after(noteUid)) : Promise.resolve(missing);
    },
    // { uid, windowId?, start?, end? } or nothing for the block being edited.
    noteOnSelection: (context) => actions.noteOnSelection(context || {}),
    startLink: (context) => actions.startLink(context || {}),
  });
}

export function installApi(win, api) {
  if (!win) return () => {};
  win[API_NAME] = api;
  return () => { if (win[API_NAME] === api) delete win[API_NAME]; };
}
