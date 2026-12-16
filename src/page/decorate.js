// Chips under every rendered note: one MutationObserver that looks only at added block containers (and the view
// div Roam puts back when an edit ends), one batched pull for the blocks it found, and the kit's chips appended to
// the block's rendered text. The observer callback runs in the same task as Roam's render, so chips are there
// before first paint. No pull watches: notes are read again after our own writes and when blocks are added.

import { checkLabel, visibleText } from "../core/index.js";
import { createChips, linkKey, markOwner, ownerOf, openLabelEditor } from "../kit/index.js";
import { BLOCK_SEL, blockOf, containersOf, hasClass, inputOf, isView, uidOf, all } from "./dom.js";
import { isNoteParent } from "./data.js";
import { highlightColor, pdfColorOf, renderedPdfColor, stripPdfTag } from "./colors.js";
import { refusalText } from "./plans.js";

export const HOST_CLASS = "rmn-chiphost";
const ANCESTORS = 4;
const PREVIEW_WORDS = 6;
const RECENT_MAX = 12;

// The first words of a block, as it reads.
export function firstWords(string, n = PREVIEW_WORDS) {
  const words = visibleText(stripPdfTag(string || "")).text.replace(/\s+/g, " ").trim().split(" ");
  return words.length > n ? `${words.slice(0, n).join(" ")}…` : words.join(" ");
}

// A block found by the probe holds chips when it has attribute children or sits under a Side view or highlight.
export const mayHoldLinks = (probe) => !!probe && (probe.attrKids || isNoteParent(probe.parent));

const byClass = (node, name) => (node.getElementsByClassName ? node.getElementsByClassName(name) : node.querySelectorAll ? node.querySelectorAll(`.${name}`) : []);

// Containers in an added node: the node itself, the ones inside it, or the container whose view div came back.
export function containersIn(node, out) {
  if (!node || node.nodeType !== 1) return;
  if (hasClass(node, HOST_CLASS)) return;
  if (hasClass(node, "roam-block-container")) {
    out.add(node);
    for (const c of byClass(node, "roam-block-container")) out.add(c);
    return;
  }
  if (hasClass(node, "rm-block__input")) {
    const c = blockOf(node);
    if (c) out.add(c);
    return;
  }
  for (const c of byClass(node, "roam-block-container")) out.add(c);
}

export function createDecorator({
  doc,
  data,
  overlay,
  owner,
  roam = null,
  toast = () => {},
  onHover = null,
  observe = true,
} = {}) {
  const host = data.host;
  const hosts = new Map(); // host element -> { uid, input, chips, links }
  const known = new Map(); // note uid -> links (last read)
  const recent = [];
  let observer = null;
  let editor = null;
  let shift = false;
  let destroyed = false;

  const ours = (el) => {
    const o = ownerOf(el);
    return o == null || o === owner;
  };

  const describeOf = (cache) => (link) => {
    if (link.target == null) return {};
    let text = cache.get(link.target);
    if (text === undefined) {
      text = host.text ? host.text(link.target) : (host.block(link.target)?.string ?? null);
      cache.set(link.target, text);
    }
    if (text == null) return { missing: true };
    return { text: link.quote != null ? link.quote : firstWords(text) };
  };

  // Labels for the rename list: the ones used on this page, then the ones chosen lately.
  function suggestions() {
    const out = [];
    const add = (l) => { if (l && !out.includes(l)) out.push(l); };
    for (const links of known.values()) for (const l of links) add(l.label);
    for (const l of recent) add(l);
    return out;
  }

  function remember(label) {
    const i = recent.indexOf(label);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift(label);
    recent.length = Math.min(recent.length, RECENT_MAX);
  }

  function rename(noteUid, link, anchor) {
    editor?.cancel?.();
    const passThrough = data.passThrough();
    editor = openLabelEditor({
      root: overlay.root,
      anchor,
      value: link.implicit ? "" : link.label,
      suggestions: suggestions(),
      checkLabel: (t) => checkLabel(t, { passThrough }),
      owner,
      title: link.implicit ? "Label for this link" : "Link label",
      onCommit: async (label) => {
        editor = null;
        if (!link.implicit && label === link.label) return;
        remember(label);
        const r = await data.relabel(noteUid, link, label);
        if (!r.ok) toast(refusalText(r.reason, { label: true }));
      },
      onCancel: () => { editor = null; },
    });
    if (editor && editor.ok === false) editor = null;
  }

  async function unlink(noteUid, link) {
    const r = await data.unlink(noteUid, link);
    if (!r.ok) toast(refusalText(r.reason));
  }

  function open(link, inSidebar) {
    const uid = link.target;
    if (!uid) return;
    if (inSidebar) {
      void roam?.ui?.rightSidebar?.addWindow?.({ window: { type: "block", "block-uid": uid } });
      return;
    }
    const shown = containersOf(doc, uid).find((c) => c.isConnected);
    if (shown?.scrollIntoView) shown.scrollIntoView({ block: "center", behavior: "smooth" });
    else void roam?.ui?.mainWindow?.openBlock?.({ block: { uid } });
  }

  // The chip element the kit made for a link (chips are in link order, one per link key).
  function chipOf(rec, link) {
    const list = rec.chips?.element?.firstChild;
    const want = linkKey(link);
    const seen = new Set();
    let i = 0;
    for (const l of rec.links) {
      const key = linkKey(l);
      if (seen.has(key)) continue;
      seen.add(key);
      if (key === want) return list?.children?.[i] || null;
      i += 1;
    }
    return null;
  }

  // Paint the chips' highlight colours: one CSS variable on each chip, set on the chip the kit made for that link.
  function paint(rec, cache) {
    const list = rec.chips.element.firstChild;
    const seen = new Set();
    let i = 0;
    for (const link of rec.links) {
      const key = linkKey(link);
      if (seen.has(key)) continue;
      seen.add(key);
      const li = list?.children?.[i];
      i += 1;
      if (!li) continue;
      let color = null;
      if (link.target != null) {
        const text = cache.get(link.target);
        if (typeof text === "string") color = highlightColor(text, link.quote);
        if (color && pdfColorOf(text)) {
          const shown = containersOf(doc, link.target).map(inputOf).find(Boolean);
          color = renderedPdfColor(shown) || color;
        }
      }
      li.classList.toggle("rmn-chip--hl", !!color);
      if (color) li.style.setProperty("--mgn-chip-hl", color);
      else li.style.removeProperty("--mgn-chip-hl");
      const fixed = li.querySelector(".mgn-chip__label--fixed");
      if (fixed && !fixed.hasAttribute("tabindex")) {
        fixed.setAttribute("tabindex", "0");
        fixed.setAttribute("role", "button");
        fixed.setAttribute("aria-label", "Add a label to this link");
        fixed.setAttribute("title", "Note under this block. Click to add a label");
        fixed.classList.add("rmn-chip__fixed");
      }
    }
  }

  // The parent link's fixed "on" is ours to make clickable: the kit gives it no button.
  function hostEvents(el, rec) {
    const fixedOf = (e) => {
      const f = e.target?.closest?.(".mgn-chip__label--fixed");
      return f && el.contains(f) ? f : null;
    };
    const linkOfChip = (chip) => {
      const list = chip?.parentNode;
      if (!list) return null;
      const idx = [...list.children].indexOf(chip);
      const seen = new Set();
      let i = 0;
      for (const link of rec.links) {
        const key = linkKey(link);
        if (seen.has(key)) continue;
        seen.add(key);
        if (i === idx) return link;
        i += 1;
      }
      return null;
    };
    el.addEventListener("click", (e) => {
      shift = !!e.shiftKey;
      const f = fixedOf(e);
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      const link = linkOfChip(f.closest(".mgn-chip"));
      if (link) rename(rec.uid, link, f);
    }, true);
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      shift = !!e.shiftKey;
      const f = fixedOf(e);
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      const link = linkOfChip(f.closest(".mgn-chip"));
      if (link) rename(rec.uid, link, f);
    }, true);
    for (const type of ["pointerdown", "mousedown"]) el.addEventListener(type, (e) => e.stopPropagation());
  }

  function mount(input, uid) {
    const el = doc.createElement("div");
    el.className = HOST_CLASS;
    el.setAttribute("contenteditable", "false");
    markOwner(el, owner);
    const rec = { uid, input, links: [], chips: null, el };
    const chips = createChips(el, {
      owner,
      describe: (link) => rec.describe?.(link) || {},
      onRename: (link, btn) => rename(rec.uid, link, btn),
      onUnlink: (link) => { void unlink(rec.uid, link); },
      onOpen: (link) => { const s = shift; shift = false; open(link, s); },
      onHover: (link) => onHover?.(rec.uid, link, link ? chipOf(rec, link) : null),
    });
    if (!chips.ok) return null;
    rec.chips = chips;
    hostEvents(el, rec);
    input.append(el);
    hosts.set(el, rec);
    return rec;
  }

  function unmount(rec) {
    rec.chips?.destroy();
    rec.el.remove();
    hosts.delete(rec.el);
  }

  function prune() {
    for (const rec of [...hosts.values()]) if (!rec.el.isConnected || !rec.input.contains(rec.el)) unmount(rec);
  }

  // Show links on every rendered view of uid (or remove the chips when it has none).
  function render(uid, links, cache) {
    known.set(uid, links);
    if (!links.length) known.delete(uid);
    for (const c of containersOf(doc, uid)) {
      if (!ours(c)) continue;
      const input = inputOf(c);
      if (!input || !isView(input)) continue;
      let rec = null;
      for (const k of input.children) if (hasClass(k, HOST_CLASS)) rec = hosts.get(k) || null;
      if (!links.length) {
        if (rec) unmount(rec);
        continue;
      }
      if (!rec) rec = mount(input, uid);
      if (!rec) continue;
      rec.links = links;
      rec.describe = describeOf(cache);
      rec.chips.update(links);
      paint(rec, cache);
    }
  }

  // Read and render the given uids. probe: true when they are new blocks and may not be notes at all.
  function decorate(uids, { probe = true } = {}) {
    if (destroyed || !uids.length) return;
    const cache = new Map();
    let notes = uids;
    if (probe && host.probe) {
      const found = host.probe(uids);
      notes = uids.filter((u, i) => mayHoldLinks(found[i]) || known.has(u));
    }
    for (const uid of notes) render(uid, data.linksOf(uid), cache);
  }

  // Notes above a changed block: a child added or edited under a note may be one of its links.
  function notesAbove(container, out) {
    let c = container;
    for (let i = 0; i < ANCESTORS; i += 1) {
      c = blockOf(c?.parentElement);
      if (!c) return;
      const uid = uidOf(c);
      if (uid && known.has(uid)) out.add(uid);
    }
  }

  function handle(records) {
    let found = null;
    for (const r of records) {
      if (r.type !== "childList" || !r.addedNodes.length) continue;
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (!found) found = new Set();
        containersIn(n, found);
      }
    }
    if (!found || !found.size) return;
    const uids = [];
    const above = new Set();
    for (const c of found) {
      if (!c.isConnected || !ours(c)) continue;
      const uid = uidOf(c);
      if (uid && !uids.includes(uid)) uids.push(uid);
      notesAbove(c, above);
    }
    prune();
    decorate(uids);
    const rest = [...above].filter((u) => !uids.includes(u));
    if (rest.length) decorate(rest, { probe: false });
  }

  function scan() {
    const found = new Set();
    for (const c of all(doc, BLOCK_SEL)) found.add(c);
    const uids = [];
    for (const c of found) {
      if (!ours(c)) continue;
      const uid = uidOf(c);
      if (uid && !uids.includes(uid)) uids.push(uid);
    }
    decorate(uids);
  }

  const api = {
    start() {
      if (observe && !observer && doc.defaultView?.MutationObserver) {
        observer = new doc.defaultView.MutationObserver(handle);
        observer.observe(doc.body, { childList: true, subtree: true });
      }
      scan();
      return api;
    },
    handle,
    scan,
    // After our own writes: the notes written to, plus the blocks they link to (their notes lists changed).
    refresh(uids) {
      const list = (uids || []).filter(Boolean);
      prune();
      decorate(list, { probe: false });
    },
    linksShown: (uid) => known.get(uid) || null,
    notes: () => [...known.keys()],
    hosts: () => [...hosts.values()],
    suggestions,
    remember,
    destroy() {
      destroyed = true;
      observer?.disconnect();
      observer = null;
      editor?.cancel?.();
      editor = null;
      for (const rec of [...hosts.values()]) unmount(rec);
      known.clear();
    },
  };
  return api;
}
