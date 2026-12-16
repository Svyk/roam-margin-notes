// The only place that calls roamAlphaAPI for data. The data layer talks to this small host, so tests pass a fake.

import { QUOTE_ATTR, parseAttr } from "../core/index.js";

export const NOTE_DEPTH = 6;
export const ANCESTOR_DEPTH = 7;

const BLOCK_KEYS = ":block/uid :block/string :block/order :block/open :block/view-type";
const HL_KEYS = "{:annotation/origin [:block/uid]}";

export function childrenPattern(depth) {
  let p = `[${BLOCK_KEYS}]`;
  for (let i = 0; i < depth; i += 1) p = `[${BLOCK_KEYS} {:block/children ${p}}]`;
  return p;
}

function ancestorPattern(depth) {
  let p = "[:block/uid :block/string :node/title]";
  for (let i = 1; i < depth; i += 1) p = `[:block/uid :block/string :node/title {:block/_children ${p}}]`;
  return p;
}

export const TREE_PATTERN = `[${BLOCK_KEYS} {:block/children ${childrenPattern(NOTE_DEPTH - 1)}}]`;
export const BLOCK_PATTERN = `[${BLOCK_KEYS} ${HL_KEYS} {:block/_children [${BLOCK_KEYS} :node/title ${HL_KEYS}]} {:block/children [${BLOCK_KEYS} {:block/children [:block/uid :block/string]}]}]`;
export const REFS_PATTERN = `[:block/uid {(limit :block/_refs nil) [:block/uid :block/string {:block/_children ${ancestorPattern(ANCESTOR_DEPTH)}}]}]`;
// One pull_many for every block a render added: enough to tell which of them can hold links.
export const PROBE_PATTERN = "[:block/uid :block/string {:block/children [:block/string {:block/children [:block/string {:block/children [:block/string]}]}]} {:block/_children [:block/uid :block/string :block/view-type :node/title {:annotation/origin [:db/id]} {:block/_children [:block/uid :block/string :node/title {:block/_children [:block/uid :node/title]}]}]}]";
export const PASS_THROUGH_QUERY = "[:find ?t :where [?p :attr/proxy true] [?p :node/title ?t]]";

const viewOf = (v) => (typeof v === "string" ? v.replace(/^:/, "") : "");
const first = (v) => (Array.isArray(v) ? v[0] : v) || null;

// Roam pull output -> { uid, string, order, open, viewType, children } (children sorted by order).
export function toNode(raw) {
  if (!raw || typeof raw !== "object" || typeof raw[":block/uid"] !== "string") return null;
  const kids = Array.isArray(raw[":block/children"]) ? raw[":block/children"].map(toNode).filter(Boolean) : [];
  kids.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return {
    uid: raw[":block/uid"],
    string: typeof raw[":block/string"] === "string" ? raw[":block/string"] : "",
    order: typeof raw[":block/order"] === "number" ? raw[":block/order"] : 0,
    open: raw[":block/open"] !== false,
    viewType: viewOf(raw[":block/view-type"]),
    children: kids,
  };
}

function toBrief(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    uid: raw[":block/uid"] ?? null,
    string: typeof raw[":block/string"] === "string" ? raw[":block/string"] : "",
    viewType: viewOf(raw[":block/view-type"]),
    page: typeof raw[":node/title"] === "string",
    highlight: !!raw[":annotation/origin"],
  };
}

export function toBlock(raw) {
  const node = toNode(raw);
  if (!node) return null;
  const parent = toBrief(first(raw[":block/_children"]));
  return { ...node, highlight: !!raw[":annotation/origin"], parent };
}

// Referrers with their ancestors (nearest first, up to the page).
export function toReferrers(raw) {
  const list = Array.isArray(raw?.[":block/_refs"]) ? raw[":block/_refs"] : [];
  return list.map((r) => {
    const ancestors = [];
    for (let n = first(r[":block/_children"]); n; n = first(n[":block/_children"])) ancestors.push(toBrief(n));
    return { uid: r[":block/uid"], string: typeof r[":block/string"] === "string" ? r[":block/string"] : "", ancestors };
  }).filter((r) => typeof r.uid === "string");
}

const hasRef = (n) => typeof n?.string === "string" && n.string.indexOf("((") !== -1;
const kidsOf = (n) => (Array.isArray(n?.children) ? n.children : []);

// Can these children hold a link? Only when an attribute child holds a block reference: in its own text (a tail), in a
// child (a bare attribute's values, or a roam/meta:: child's link) or a grandchild (roam/meta:: > bare > values).
// BT_attr* and quote:: children never count, so task rows with Better Tasks attributes cost no read.
// kids = [{ string, children: [{ string, children: [{ string }] }] }]
export function linkKids(kids) {
  for (const k of kids) {
    if (typeof k?.string !== "string" || k.string.indexOf("::") === -1) continue;
    const p = parseAttr(k.string);
    if (!p || p.name.startsWith("BT_attr") || p.name === QUOTE_ATTR) continue;
    if (hasRef(k)) return true;
    for (const c of kidsOf(k)) if (hasRef(c) || kidsOf(c).some(hasRef)) return true;
  }
  return false;
}

const rawKids = (raw) => (Array.isArray(raw?.[":block/children"]) ? raw[":block/children"] : []).map((k) => ({
  string: typeof k?.[":block/string"] === "string" ? k[":block/string"] : "",
  children: rawKids(k),
}));

// pull_many output -> [{ uid, string, attrKids, parent: brief + { parent: brief + { parent } } }] (null for a missing uid).
// attrKids: linkKids of its children.
export function toProbes(list) {
  return (Array.isArray(list) ? list : []).map((raw) => {
    if (!raw || typeof raw[":block/uid"] !== "string") return null;
    const chain = (n) => {
      if (!n) return null;
      const b = toBrief(n);
      return { ...b, parent: chain(first(n[":block/_children"])) };
    };
    return {
      uid: raw[":block/uid"],
      string: typeof raw[":block/string"] === "string" ? raw[":block/string"] : "",
      attrKids: linkKids(rawKids(raw)),
      parent: chain(first(raw[":block/_children"])),
    };
  });
}

export function roamHost(roam) {
  const data = roam.data;
  const pull = (pattern, uid) => {
    try { return data.pull(pattern, [":block/uid", uid]); } catch { return null; }
  };
  return {
    tree: (uid) => toNode(pull(TREE_PATTERN, uid)),
    block: (uid) => toBlock(pull(BLOCK_PATTERN, uid)),
    referrers: (uid) => toReferrers(pull(REFS_PATTERN, uid)),
    exists: (uid) => !!pull("[:block/uid]", uid),
    text(uid) {
      const r = pull("[:block/string :node/title]", uid);
      if (!r) return null;
      return typeof r[":block/string"] === "string" ? r[":block/string"] : (r[":node/title"] ?? "");
    },
    probe(uids) {
      if (!uids.length) return [];
      try {
        if (typeof data.pull_many === "function") return toProbes(data.pull_many(PROBE_PATTERN, uids.map((u) => [":block/uid", u])));
      } catch { /* fall through to single pulls */ }
      return toProbes(uids.map((u) => pull(PROBE_PATTERN, u)));
    },
    passThrough() {
      try { return (data.q(PASS_THROUGH_QUERY) || []).map((r) => r[0]).filter((t) => typeof t === "string"); } catch { return []; }
    },
    newUid: () => roam.util.generateUID(),
    create: ({ parent, order, uid, string }) => data.block.create({ location: { "parent-uid": parent, order }, block: { uid, string } }),
    update: ({ uid, string }) => data.block.update({ block: { uid, string } }),
    remove: (uid) => data.block.delete({ block: { uid } }),
    setOpen: (uid, open) => data.block.update({ block: { uid, open } }),
    setViewType: (uid, viewType) => data.block.update({ block: { uid, "block-view-type": viewType } }),
  };
}
