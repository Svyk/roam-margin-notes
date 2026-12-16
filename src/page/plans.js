// What the commands would write, as pure functions of a block string, a selection and settings. The actions module
// runs these ops; tests check them without Roam.

import { DEFAULT_LABEL, applyOps, checkLabel, matchSpan, normText, planLink, spansOf, visibleText, wrapSpan } from "../core/index.js";

export const REFUSALS = {
  "out-of-range": "That selection is outside the block.",
  "not-found": "Could not find the selected words in the block.",
  empty: "Select some words first.",
  "already-highlighted": "Those words are already highlighted.",
  "overlaps-highlight": "The selection overlaps a highlight. Select inside it or outside it.",
  "in-code": "Code cannot be highlighted.",
  "crosses-markup": "The selection cuts through a link or formatting. Select a little more or less.",
  "need-two": "Select at least two blocks.",
  "no-block": "Put the caret in a block or select one first.",
  "no-note": "That note no longer exists.",
  "sub-content": "That link holds other blocks under it; remove them first.",
  "not-found-link": "That link has changed. Try again.",
  self: "A note cannot link to itself.",
  implicit: "The link to the block a note sits under cannot be removed here.",
  "bad-target": "That is not a block.",
  "write-failed": "Roam refused the change. The link is as it was.",
  "kept-both": "The new label was added, but the old link could not be removed: the note now has both. Remove the old one.",
};

// Why a label was refused (checkLabel's reasons). "empty" means a selection elsewhere, so a label's own "empty" needs
// { label: true }.
export const LABEL_REFUSALS = {
  empty: "A label cannot be empty.",
  "line-break": "A label must be one line.",
  "has-colons": "A label cannot contain a colon.",
  "too-long": "A label can be 60 characters at most.",
  reserved: "That label is a reserved name.",
  "pass-through": "That label is a pass-through name, like roam/meta.",
  invalid: "Roam would not read that label as an attribute name.",
};

export function refusalText(reason, { label = false } = {}) {
  if (label && LABEL_REFUSALS[reason]) return LABEL_REFUSALS[reason];
  return REFUSALS[reason] || LABEL_REFUSALS[reason] || `Not done (${reason}).`;
}

// A label from the settings, or the default when it would not pass checkLabel.
export function usableLabel(label, passThrough = []) {
  const c = checkLabel(typeof label === "string" ? label : "", { passThrough });
  return c.ok ? c.label : DEFAULT_LABEL;
}

// The words of a source selection [start, end) in a block string.
// -> { ok: true, quote: null } (nothing selected), { ok: true, quote, string } (string: the new block string, or null
// when it stays: inside an existing highlight, or wrapping is off), or { ok: false, reason } from wrapSpan.
export function selectionQuote(string, start, end, { wrap = true } = {}) {
  const s = typeof string === "string" ? string : "";
  if (!Number.isInteger(start) || !Number.isInteger(end) || start === end) return { ok: true, quote: null, string: null };
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  if (!s.slice(a, b).trim()) return { ok: true, quote: null, string: null };
  for (const sp of spansOf(s)) {
    if (a >= sp.start && b <= sp.end) return { ok: true, quote: sp.text, string: null };
  }
  if (!wrap) {
    const quote = normText(visibleText(s.slice(a, b)).text);
    return quote ? { ok: true, quote, string: null } : { ok: true, quote: null, string: null };
  }
  const w = wrapSpan(s, { start: a, end: b });
  if (!w.ok) return { ok: false, reason: w.reason };
  const sp = spansOf(w.string).find((x) => x.start === w.start);
  return { ok: true, quote: sp ? sp.text : normText(visibleText(w.string.slice(w.start + 2, w.end - 2)).text), string: w.string };
}

// The same for words picked in the rendered block: the occurrence-th place the quote shows in the visible text.
// A whole highlight, or words inside one, link to that highlight's words.
export function quoteInRendered(string, quote, occurrence = 0, { wrap = true } = {}) {
  const q = normText(quote);
  if (!q) return { ok: false, reason: "empty" };
  const spans = spansOf(string);
  const whole = matchSpan(spans, q);
  if (whole >= 0) return { ok: true, quote: spans[whole].text, string: null };
  if (!wrap) return { ok: true, quote: q, string: null };
  const w = wrapSpan(string, { quote, occurrence });
  if (!w.ok) {
    const inside = w.reason === "already-highlighted" ? spans.find((sp) => normText(sp.text).includes(q)) : null;
    return inside ? { ok: true, quote: inside.text, string: null } : { ok: false, reason: w.reason };
  }
  const sp = spansOf(w.string).find((x) => x.start === w.start);
  return { ok: true, quote: sp ? sp.text : q, string: w.string };
}

// Note on selection: wrap the words (when asked), add an empty child note, and link it to the words.
export function planNoteOnSelection({ blockUid, string, start = null, end = null, wrap = true, label = DEFAULT_LABEL, newUid, passThrough = [] }) {
  if (!blockUid) return { ok: false, reason: "no-block", ops: [] };
  const sel = selectionQuote(string, start, end, { wrap });
  if (!sel.ok) return { ok: false, reason: sel.reason, ops: [] };
  const noteUid = newUid();
  const ops = [];
  if (sel.string != null) ops.push({ op: "update", uid: blockUid, string: sel.string });
  ops.push({ op: "create", uid: noteUid, parent: blockUid, order: "last", string: "" });
  if (sel.quote) {
    const plan = planLink({ uid: noteUid, string: "", children: [] }, { target: blockUid, label: usableLabel(label, passThrough), quote: sel.quote, newUid, passThrough });
    if (!plan.ok) return { ok: false, reason: plan.reason, ops: [] };
    ops.push(...plan.ops);
  }
  return { ok: true, noteUid, quote: sel.quote, blockString: sel.string, ops, hasLinks: !!sel.quote };
}

// Several selected blocks: one note under the first, linked to each of the others.
export function planLinkSelected({ uids, label = DEFAULT_LABEL, newUid, passThrough = [] }) {
  const list = [...new Set((uids || []).filter((u) => typeof u === "string" && u))];
  if (list.length < 2) return { ok: false, reason: "need-two", ops: [] };
  const [first, ...rest] = list;
  const noteUid = newUid();
  const ops = [{ op: "create", uid: noteUid, parent: first, order: "last", string: "" }];
  let tree = { uid: noteUid, string: "", children: [] };
  const name = usableLabel(label, passThrough);
  for (const target of rest) {
    const plan = planLink(tree, { target, label: name, newUid, passThrough });
    if (!plan.ok) return { ok: false, reason: plan.reason, ops: [] };
    ops.push(...plan.ops);
    tree = applyOps(tree, plan.ops);
  }
  return { ok: true, noteUid, parent: first, ops };
}
