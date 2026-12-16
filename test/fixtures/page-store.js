import { linkKids } from "../../src/page/roam-host.js";

// In-memory stand-in for roam-host.js: a page tree with the same host methods, plus a call log (probes and writes)
// and a count of every read, by kind (`reads`; `pulls()` is their sum).

export function createStore({ passThrough = [] } = {}) {
  const blocks = new Map();
  const calls = [];
  const reads = { tree: 0, block: 0, referrers: 0, exists: 0, text: 0, probe: 0, passThrough: 0 };
  const pulls = () => Object.values(reads).reduce((a, b) => a + b, 0);
  const resetReads = () => { for (const k of Object.keys(reads)) reads[k] = 0; };
  let seq = 0;

  const add = (parent, spec, order) => {
    const node = {
      uid: spec.uid,
      string: spec.string ?? "",
      open: spec.open !== false,
      viewType: spec.viewType || "",
      highlight: !!spec.highlight,
      page: !!spec.page,
      parent,
      children: [],
    };
    if (blocks.has(node.uid)) throw new Error(`duplicate uid ${node.uid}`);
    blocks.set(node.uid, node);
    if (parent) {
      const list = blocks.get(parent).children;
      list.splice(order === undefined || order === "last" ? list.length : order, 0, node.uid);
    }
    for (const child of spec.children || []) add(node.uid, child);
    return node.uid;
  };

  const page = (uid, children = []) => add(null, { uid, page: true, string: "", children });

  const node = (uid, depth) => {
    const b = blocks.get(uid);
    if (!b) return null;
    return {
      uid: b.uid,
      string: b.string,
      order: b.parent ? blocks.get(b.parent).children.indexOf(uid) : 0,
      open: b.open,
      viewType: b.viewType,
      children: depth > 0 ? b.children.map((c) => node(c, depth - 1)) : [],
    };
  };
  const brief = (uid) => {
    const b = blocks.get(uid);
    return b ? { uid: b.uid, string: b.string, viewType: b.viewType, page: b.page, highlight: b.highlight } : null;
  };

  const host = {
    calls,
    blocks,
    tree: (uid) => { reads.tree += 1; return blocks.get(uid)?.page ? null : node(uid, 6); },
    block(uid) {
      reads.block += 1;
      const b = blocks.get(uid);
      if (!b || b.page) return null;
      return { ...node(uid, 2), highlight: b.highlight, parent: b.parent ? brief(b.parent) : null };
    },
    referrers(uid) {
      reads.referrers += 1;
      const out = [];
      for (const b of blocks.values()) {
        if (b.page || !b.string.includes(`((${uid}))`)) continue;
        const ancestors = [];
        for (let p = b.parent; p; p = blocks.get(p).parent) ancestors.push(brief(p));
        out.push({ uid: b.uid, string: b.string, ancestors });
      }
      return out;
    },
    exists: (uid) => { reads.exists += 1; return blocks.has(uid); },
    text: (uid) => { reads.text += 1; return blocks.has(uid) ? blocks.get(uid).string : null; },
    probe(uids) {
      reads.probe += 1;
      calls.push(["probe", uids.length]);
      const chain = (uid) => (uid ? { ...brief(uid), parent: chain(blocks.get(uid).parent) } : null);
      return uids.map((uid) => {
        const b = blocks.get(uid);
        if (!b || b.page) return null;
        return { uid, string: b.string, attrKids: linkKids(node(uid, 3).children), parent: chain(b.parent) };
      });
    },
    passThrough: () => { reads.passThrough += 1; return passThrough.slice(); },
    newUid: () => `new${++seq}`,
    async create({ parent, order, uid, string }) {
      calls.push(["create", parent, order, uid, string]);
      add(parent, { uid, string }, order);
    },
    async update({ uid, string }) {
      calls.push(["update", uid, string]);
      blocks.get(uid).string = string;
    },
    async remove(uid) {
      calls.push(["delete", uid]);
      const drop = (u) => { for (const c of blocks.get(u).children) drop(c); blocks.delete(u); };
      const b = blocks.get(uid);
      const list = blocks.get(b.parent).children;
      list.splice(list.indexOf(uid), 1);
      drop(uid);
    },
    async setOpen(uid, open) { calls.push(["open", uid, open]); blocks.get(uid).open = open; },
    async setViewType(uid, viewType) { calls.push(["view", uid, viewType]); blocks.get(uid).viewType = viewType; },
  };
  return { host, add, page, blocks, calls, reads, pulls, resetReads, stringOf: (uid) => blocks.get(uid)?.string, childrenOf: (uid) => blocks.get(uid)?.children.slice() };
}

// The tea essay used by the page tests. Two blocks with highlights, one Side view block with a child note, a PDF-style
// highlight block with a note under it, and a note on bridges whose links use every shape the contract allows.
export function teaStore(options) {
  const s = createStore(options);
  s.page("pg", [
    { uid: "tea1", string: "Green tea is picked young, so ^^the leaves keep their colour^^ and a light taste." },
    { uid: "tea2", string: "Black tea is left to oxidise. ^^Oxidation turns the leaf dark^^ and the cup malty.", viewType: "side", children: [
      { uid: "under", string: "A plain note beside the second paragraph" },
    ] },
    { uid: "hl1", string: "Steep for three minutes, no more. #h/yellow", highlight: true, children: [
      { uid: "pdfnote", string: "Three minutes seems short for a black tea" },
    ] },
    { uid: "bridge", string: "Arch bridges push outward, like the second argument", children: [
      { uid: "b1", string: "contradicts:: ((tea1))" },
      { uid: "b2", string: "supports:: ((tea2)) ((hl1))" },
      { uid: "b3", string: "see also::", children: [{ uid: "b3a", string: "((tea2))" }] },
      { uid: "b4", string: "questions:: ((tea1))", children: [{ uid: "b4q", string: "quote:: the leaves keep their colour" }] },
      { uid: "b5", string: "roam/meta::", children: [{ uid: "b5a", string: "about:: ((hl1))" }] },
      { uid: "b6", string: "note:: compare ((tea1)), later" },
      { uid: "b7", string: "BT_attrDue:: ((tea1))" },
    ] },
    { uid: "prose", string: "A sentence that mentions ((tea1)) in passing" },
  ]);
  return s;
}
