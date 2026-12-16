// Margin links on ordinary Roam pages: read notes and run the core's write plans. Every Roam call goes through
// `host` (roam-host.js in Roam, an in-memory store in tests). Attribute strings are parsed and built only by the core.

import {
  DEFAULT_LABEL,
  applyOps,
  normQuote,
  normText,
  parseAttr,
  passTest,
  planLink,
  planRelabel,
  planSetQuote,
  planUnlink,
  readLinks,
} from "../core/index.js";

// A child of a block is a note of that block when the block shows its children in the margin (Side view) or is a
// highlight (Roam's own rule for PDF highlight notes).
export const isNoteParent = (block) => !!block && !block.page && (block.viewType === "side" || !!block.highlight);

export function implicitLink(target) {
  return { label: "", target, quote: null, attrUid: null, valueUid: null, form: "parent", index: 0, meta: false, implicit: true };
}

// The core plans a relabel as unlink ops then link ops. Split them so the link ops can run first: the unlink part is
// exactly what planUnlink gives for the same tree and link. The link ops were planned on the tree after the unlink,
// but they touch only blocks of the new label (never the old attribute block), so they hold on the tree before it.
export function addFirstSteps(tree, link, result) {
  if (!result.ok || !result.ops.length) return result;
  const un = planUnlink(tree, link);
  const n = un.ok ? un.ops.length : 0;
  const head = result.ops.slice(0, n);
  if (!n || JSON.stringify(head) !== JSON.stringify(un.ops)) return result;
  const remove = new Set(head.map((op) => op.uid));
  const add = result.ops.slice(n);
  if (add.some((op) => remove.has(op.uid) || remove.has(op.parent))) return result;
  return { ...result, steps: { add, remove: head } };
}

const sameQuote = (a, b) => normText(normQuote(a) ?? "") === normText(normQuote(b) ?? "");

export function createData(host, { passThrough = null, onWrite } = {}) {
  let pass = Array.isArray(passThrough) ? passThrough : null;
  const passList = () => {
    if (!pass) pass = host.passThrough ? host.passThrough() : [];
    return pass;
  };
  const isPass = (name) => passTest(passList())(name);
  let queue = Promise.resolve();
  const listeners = new Set(onWrite ? [onWrite] : []);

  const noteTree = (uid) => (uid ? host.tree(uid) : null);

  // Attribute links of a note, plus its parent link when it sits under a Side view block or a highlight.
  function linksOf(noteUid, { implicit = true } = {}) {
    const tree = noteTree(noteUid);
    if (!tree) return [];
    const links = readLinks(tree, { passThrough: passList() });
    if (!implicit) return links;
    const block = host.block(noteUid);
    const parent = block?.parent;
    if (isNoteParent(parent) && !links.some((l) => l.target === parent.uid)) links.unshift(implicitLink(parent.uid));
    return links;
  }

  // The note a reference sits in: above its attribute block (tail) or above the bare attribute that holds it as a
  // child value, walking through pass-through blocks. null when the reference cannot be a link.
  function noteOfReferrer(ref) {
    const chain = ref.ancestors;
    const own = ref.string.indexOf("::") === -1 ? null : parseAttr(ref.string);
    let i;
    if (own) {
      if (isPass(own.name)) return null;
      i = 0;
    } else {
      const holder = chain[0];
      const p = holder && holder.string.indexOf("::") !== -1 ? parseAttr(holder.string) : null;
      if (!p || isPass(p.name)) return null;
      i = 1;
    }
    while (chain[i] && !chain[i].page) {
      const p = chain[i].string.indexOf("::") === -1 ? null : parseAttr(chain[i].string);
      if (!p || !isPass(p.name)) break;
      i += 1;
    }
    const note = chain[i];
    return note && !note.page && note.uid ? note.uid : null;
  }

  // [{ note, link }] for every link that ends on anchorUid. quote undefined: every link to the block; quote null: only
  // whole-block links; a string: only links with that quote. Child notes of a Side view or highlight block come first.
  function notesFor(anchorUid, quote) {
    const out = [];
    const seen = new Set();
    const wanted = (link) => {
      if (link.target !== anchorUid) return false;
      if (quote === undefined) return true;
      if (quote === null) return link.quote == null;
      return link.quote != null && sameQuote(link.quote, quote);
    };
    if (quote === undefined || quote === null) {
      const block = host.block(anchorUid);
      if (isNoteParent(block)) {
        for (const child of block.children) {
          const links = readLinks(noteTree(child.uid) || child, { passThrough: passList() });
          if (links.some((l) => l.target === anchorUid)) continue;
          seen.add(child.uid);
          out.push({ note: child.uid, link: implicitLink(anchorUid) });
        }
      }
    }
    const candidates = [];
    for (const ref of host.referrers(anchorUid)) {
      const uid = noteOfReferrer(ref);
      if (uid && uid !== anchorUid && !candidates.includes(uid)) candidates.push(uid);
    }
    for (const uid of candidates) {
      if (seen.has(uid)) continue;
      const tree = noteTree(uid);
      if (!tree) continue;
      const links = readLinks(tree, { passThrough: passList() }).filter(wanted);
      if (!links.length) continue;
      seen.add(uid);
      for (const link of links) out.push({ note: uid, link });
    }
    return out;
  }

  // Ops in order. When one throws, the error carries `done`: the ops that were written before it.
  async function run(ops) {
    let n = 0;
    try {
      for (const op of ops) {
        if (op.op === "create") await host.create({ parent: op.parent, order: op.order, uid: op.uid, string: op.string });
        else if (op.op === "update") await host.update({ uid: op.uid, string: op.string });
        else if (op.op === "delete") await host.remove(op.uid);
        n += 1;
      }
    } catch (error) {
      const e = error instanceof Error ? error : new Error(String(error));
      e.done = ops.slice(0, n);
      throw e;
    }
  }

  // A plan with `steps` ({ add, remove }) writes its new link first and removes the old one only after that
  // succeeded. A refused add leaves the old link as it was; a refused removal leaves both, and says so.
  async function addFirst(result) {
    try {
      await run(result.steps.add);
    } catch (error) {
      console.error("[roam-margin-notes] write refused", error);
      return { ok: false, reason: "write-failed", ops: result.ops, done: error.done || [] };
    }
    try {
      await run(result.steps.remove);
    } catch (error) {
      console.error("[roam-margin-notes] removing the old link failed", error);
      return { ok: false, reason: "kept-both", ops: result.ops, done: [...result.steps.add, ...(error.done || [])] };
    }
    return result;
  }

  // Plans are made from the tree as it is when the queued write starts, so two quick actions never plan on stale data.
  function write(noteUid, plan) {
    const job = queue.then(async () => {
      const tree = noteTree(noteUid);
      if (!tree) return { ok: false, reason: "no-note", ops: [] };
      const result = plan(tree);
      if (!result.ok || !result.ops.length) return result;
      const out = result.steps ? await addFirst(result) : (await run(result.ops), result);
      if (out.ok || out.done?.length) {
        for (const fn of listeners) {
          try { fn(noteUid, result.ops); } catch (error) { console.error("[roam-margin-notes] write listener failed", error); }
        }
      }
      return out;
    });
    queue = job.catch(() => {});
    return job;
  }

  const opts = () => ({ newUid: host.newUid, passThrough: passList() });

  return {
    host,
    passThrough: passList,
    refreshPassThrough() { pass = null; return passList(); },
    onWrite(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    noteTree,
    linksOf,
    notesFor,
    noteOfReferrer,
    run,
    link(noteUid, { target, label = DEFAULT_LABEL, quote = null } = {}) {
      return write(noteUid, (tree) => planLink(tree, { target, label, quote, ...opts() }));
    },
    unlink(noteUid, link) {
      if (link?.implicit) return Promise.resolve({ ok: false, reason: "implicit", ops: [] });
      return write(noteUid, (tree) => planUnlink(tree, link));
    },
    // A parent link has no attribute: giving it a label writes one.
    relabel(noteUid, link, label) {
      if (link?.implicit) return write(noteUid, (tree) => planLink(tree, { target: link.target, label, ...opts() }));
      return write(noteUid, (tree) => addFirstSteps(tree, link, planRelabel(tree, link, label, opts())));
    },
    setQuote(noteUid, link, quote) {
      if (link?.implicit) return write(noteUid, (tree) => planLink(tree, { target: link.target, label: DEFAULT_LABEL, quote, ...opts() }));
      return write(noteUid, (tree) => planSetQuote(tree, link, quote, opts()));
    },
    // Several link ops for one note in one queued step (used by pick mode and the commands). `first`: ops on other
    // blocks (pick mode's ^^ wraps) that run before the links, and only when every link was planned.
    linkMany(noteUid, items, { first = [] } = {}) {
      return write(noteUid, (tree) => {
        let ops = [];
        let current = tree;
        for (const { target, label = DEFAULT_LABEL, quote = null } of items) {
          const plan = planLink(current, { target, label, quote, ...opts() });
          if (!plan.ok) return plan;
          ops = ops.concat(plan.ops);
          current = applyOps(current, plan.ops);
        }
        return { ok: true, ops: [...first, ...ops] };
      });
    },
  };
}

