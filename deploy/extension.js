/* Roam Margin Notes v0.3.0 | MIT | generated; edit src/ */

// src/lifecycle.js
function isPromiseLike(value) {
  return value != null && typeof value.then === "function";
}
async function callSafely(disposer) {
  const result = disposer();
  if (isPromiseLike(result)) await result;
}
function createLifecycle() {
  let disposed = false;
  const disposers = [];
  const add = (disposer) => {
    if (typeof disposer !== "function") throw new TypeError("A disposer must be a function");
    if (disposed) {
      void callSafely(disposer).catch((error) => console.error("[roam-margin-notes] Late cleanup failed", error));
      return disposer;
    }
    disposers.push(disposer);
    return disposer;
  };
  return {
    get disposed() {
      return disposed;
    },
    add,
    async command(commandApi, config) {
      if (!commandApi?.addCommand || !commandApi?.removeCommand) {
        throw new TypeError("A command API with addCommand/removeCommand is required");
      }
      await commandApi.addCommand(config);
      add(() => commandApi.removeCommand({ label: config.label }));
    },
    event(target, type, listener, options) {
      target.addEventListener(type, listener, options);
      add(() => target.removeEventListener(type, listener, options));
      return listener;
    },
    interval(callback, delay, ...args) {
      const id = globalThis.setInterval(callback, delay, ...args);
      add(() => globalThis.clearInterval(id));
      return id;
    },
    timeout(callback, delay, ...args) {
      const id = globalThis.setTimeout(callback, delay, ...args);
      add(() => globalThis.clearTimeout(id));
      return id;
    },
    observer(observer, target, options) {
      observer.observe(target, options);
      add(() => observer.disconnect());
      return observer;
    },
    node(node, parent = globalThis.document?.body) {
      if (!parent) throw new Error("A parent node is required outside the browser");
      parent.append(node);
      add(() => node.remove());
      return node;
    },
    pullWatch(dataApi, pattern, entity, callback) {
      if (!dataApi?.addPullWatch || !dataApi?.removePullWatch) {
        throw new TypeError("A Roam data API with addPullWatch/removePullWatch is required");
      }
      dataApi.addPullWatch(pattern, entity, callback);
      add(() => dataApi.removePullWatch(pattern, entity, callback));
      return callback;
    },
    async settingsPanel(extensionAPI, config) {
      await extensionAPI.settings.panel.create(config);
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      const errors = [];
      for (const disposer of disposers.splice(0).reverse()) {
        try {
          await callSafely(disposer);
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, "One or more extension cleanups failed");
    }
  };
}

// src/view.js
var SIDE = "side";
var OUTLINE = "outline";
function normalizeViewType(value) {
  if (value == null) return "";
  if (typeof value !== "string") return "";
  if (value.startsWith(":")) return value.slice(1);
  return value;
}
function isSideView(value) {
  return normalizeViewType(value) === SIDE;
}
function getBlockViewInfo(roamAlphaAPI, uid) {
  if (!roamAlphaAPI || !uid) return { viewType: "", childCount: 0 };
  const selector = "[:block/view-type :block/children]";
  const eid = `[:block/uid "${uid}"]`;
  let pulled = null;
  try {
    if (typeof roamAlphaAPI.data?.pull === "function") {
      pulled = roamAlphaAPI.data.pull(selector, eid);
    }
  } catch {
  }
  if (pulled == null) {
    try {
      if (typeof roamAlphaAPI.pull === "function") {
        pulled = roamAlphaAPI.pull(selector, eid);
      }
    } catch {
    }
  }
  if (!pulled) return { viewType: "", childCount: 0 };
  const viewType = normalizeViewType(pulled[":block/view-type"]);
  const childCount = Array.isArray(pulled[":block/children"]) ? pulled[":block/children"].length : 0;
  return { viewType, childCount };
}
async function setBlockViewType(roamAlphaAPI, uid, viewType) {
  await roamAlphaAPI.data.block.update({
    block: { uid, "block-view-type": viewType }
  });
}
async function ensureChild(roamAlphaAPI, parentUid) {
  if (!roamAlphaAPI || !parentUid) return null;
  const info = getBlockViewInfo(roamAlphaAPI, parentUid);
  if (info.childCount > 0) return null;
  const childUid = roamAlphaAPI.util.generateUID();
  await roamAlphaAPI.data.block.create({
    location: { "parent-uid": parentUid, order: "last" },
    block: { uid: childUid, string: "" }
  });
  return childUid;
}

// src/commands.js
function focusBlock(roamAlphaAPI, uid, windowId = "main-window") {
  if (!roamAlphaAPI?.ui?.setBlockFocusAndSelection) return;
  try {
    roamAlphaAPI.ui.setBlockFocusAndSelection({
      location: { "block-uid": uid, "window-id": windowId },
      selection: { start: 0 }
    });
  } catch (error) {
    console.warn("[roam-margin-notes] setBlockFocusAndSelection failed", error);
  }
}
function resolveFocus(extensionAPI, roamAlphaAPI) {
  const focused = extensionAPI?.ui?.getFocusedBlock?.() ?? roamAlphaAPI?.ui?.getFocusedBlock?.();
  if (focused && focused["block-uid"]) return focused;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (!active) return null;
  const container = active.closest?.("[data-block-uid]");
  if (container && container.dataset.blockUid) {
    return { "block-uid": container.dataset.blockUid, "window-id": "main-window" };
  }
  return null;
}
async function applySideView({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId }) {
  const focused = resolveFocus(extensionAPI, roamAlphaAPI);
  const uid = contextUid || focused?.["block-uid"];
  if (!uid) {
    console.warn("[roam-margin-notes] applySideView: no focused block");
    return;
  }
  const windowId = contextWindowId || focused?.["window-id"] || "main-window";
  await setBlockViewType(roamAlphaAPI, uid, SIDE);
  const childUid = await ensureChild(roamAlphaAPI, uid);
  focusBlock(roamAlphaAPI, childUid || uid, windowId);
}
async function toggleSideView({ extensionAPI, roamAlphaAPI, contextUid, contextWindowId }) {
  const focused = resolveFocus(extensionAPI, roamAlphaAPI);
  const uid = contextUid || focused?.["block-uid"];
  if (!uid) {
    console.warn("[roam-margin-notes] toggleSideView: no focused block");
    return;
  }
  const windowId = contextWindowId || focused?.["window-id"] || "main-window";
  const info = getBlockViewInfo(roamAlphaAPI, uid);
  if (isSideView(info.viewType)) {
    await setBlockViewType(roamAlphaAPI, uid, OUTLINE);
    return;
  }
  await setBlockViewType(roamAlphaAPI, uid, SIDE);
  const childUid = await ensureChild(roamAlphaAPI, uid);
  focusBlock(roamAlphaAPI, childUid || uid, windowId);
}
async function installCommands({ extensionAPI, roamAlphaAPI, lifecycle }) {
  const args = (context) => ({
    extensionAPI,
    roamAlphaAPI,
    contextUid: context?.["block-uid"],
    contextWindowId: context?.["window-id"]
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Side view",
    callback: () => {
      void applySideView(args());
    }
  });
  await lifecycle.command(extensionAPI.ui.commandPalette, {
    label: "Margin Notes: Toggle side view",
    callback: () => {
      void toggleSideView(args());
    }
  });
  if (extensionAPI.ui.slashCommand?.addCommand) {
    const slash = extensionAPI.ui.slashCommand;
    await slash.addCommand({
      label: "sidenote",
      callback: () => {
        void applySideView(args());
      }
    });
    lifecycle.add(() => {
      try {
        slash.removeCommand?.({ label: "sidenote" });
      } catch (error) {
        console.warn("[roam-margin-notes] slashCommand remove failed", error);
      }
    });
  }
  if (extensionAPI.ui.blockContextMenu?.addCommand) {
    const menu = extensionAPI.ui.blockContextMenu;
    await menu.addCommand({
      label: "Side view",
      callback: (context) => {
        void applySideView(args(context));
      }
    });
    lifecycle.add(() => {
      try {
        menu.removeCommand?.({ label: "Side view" });
      } catch (error) {
        console.warn("[roam-margin-notes] blockContextMenu remove failed", error);
      }
    });
  }
}

// src/core/attr.js
var NAME_RE = /^\s*([^:\n]{1,60})::/;
var CLASS_RE = /[ \t]*(?:#\[\[\.(?:[^[\]]|\[\[[^[\]]*\]\])*\]\]|#\.[^\s#[\],]+)/g;
var TAG_Y = /#([^\s,#[\]]+)/y;
var BLOCK_Y = /\(\(([\w-]+)\)\)/y;
var PASS_THROUGH_FIXED = "roam/meta";
var isSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13;
var stripClassTags = (s) => s.indexOf("#") === -1 ? s : s.replace(CLASS_RE, "");
function wikiEnd(s, i, to) {
  let depth = 0;
  for (let j = i; j < to - 1; j++) {
    if (s.charCodeAt(j) === 91 && s.charCodeAt(j + 1) === 91) {
      depth++;
      j++;
    } else if (s.charCodeAt(j) === 93 && s.charCodeAt(j + 1) === 93) {
      depth--;
      j++;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
}
function balanced(s) {
  if (s.indexOf("[") === -1 && s.indexOf("]") === -1) return true;
  let depth = 0;
  for (let j = 0; j < s.length - 1; j++) {
    if (s.startsWith("[[", j)) {
      depth++;
      j++;
    } else if (s.startsWith("]]", j)) {
      depth--;
      j++;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}
function scanRefs(s, from, to) {
  const tokens = [];
  let i = from;
  while (i < to) {
    const c = s.charCodeAt(i);
    if (isSpace(c)) {
      i++;
      continue;
    }
    if (c === 35 && s.startsWith("#[[", i)) {
      const end = wikiEnd(s, i + 1, to);
      if (end < 0) return null;
      const inner = s.slice(i + 3, end - 2);
      if (!inner.startsWith(".")) {
        if (!inner.trim()) return null;
        tokens.push({ kind: "tag", value: inner, start: i, end });
      }
      i = end;
      continue;
    }
    if (c === 91 && s.charCodeAt(i + 1) === 91) {
      const end = wikiEnd(s, i, to);
      if (end < 0) return null;
      const inner = s.slice(i + 2, end - 2);
      if (!inner.trim()) return null;
      tokens.push({ kind: "page", value: inner, start: i, end });
      i = end;
      continue;
    }
    if (c === 40 && s.charCodeAt(i + 1) === 40) {
      BLOCK_Y.lastIndex = i;
      const m = BLOCK_Y.exec(s);
      if (!m || i + m[0].length > to) return null;
      tokens.push({ kind: "block", value: m[1], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if (c === 35) {
      TAG_Y.lastIndex = i;
      const m = TAG_Y.exec(s);
      if (!m || i + m[0].length > to) return null;
      if (!m[1].startsWith(".")) tokens.push({ kind: "tag", value: m[1], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    return null;
  }
  return tokens;
}
function nameOf(raw) {
  const t = stripClassTags(raw).trim();
  if (!t || !balanced(t)) return null;
  if (t.startsWith("[[") && wikiEnd(t, 0, t.length) === t.length) return t.slice(2, -2).trim() || null;
  return t;
}
function parseAttr(string) {
  if (typeof string !== "string" || string.indexOf("::") === -1) return null;
  const m = NAME_RE.exec(string);
  if (!m) return null;
  const name = nameOf(m[1]);
  if (!name) return null;
  return { name, tail: string.slice(m[0].length), tailAt: m[0].length };
}
function codeEnd(s, i) {
  if (s.startsWith("```", i)) {
    const close2 = s.indexOf("```", i + 3);
    return close2 < 0 ? -1 : close2 + 3;
  }
  const close = s.indexOf("`", i + 1);
  return close < 0 ? -1 : close + 1;
}
var TAG_BEFORE_RE = /[\w/&#]/;
function refTokens(text) {
  const s = String(text ?? "");
  const only = scanRefs(s, 0, s.length);
  if (only) return only;
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s.charCodeAt(i);
    if (c === 96) {
      const end = codeEnd(s, i);
      if (end < 0) {
        i++;
        continue;
      }
      i = end;
      continue;
    }
    if (c === 35 && s.startsWith("#[[", i) && (i === 0 || !TAG_BEFORE_RE.test(s[i - 1]))) {
      const end = wikiEnd(s, i + 1, s.length);
      if (end > 0) {
        const inner = s.slice(i + 3, end - 2);
        if (inner.trim() && !inner.startsWith(".")) out.push({ kind: "tag", value: inner, start: i, end });
        i = end;
        continue;
      }
    }
    if (c === 91 && s.charCodeAt(i + 1) === 91) {
      const end = wikiEnd(s, i, s.length);
      if (end > 0) {
        const inner = s.slice(i + 2, end - 2);
        if (inner.trim()) out.push({ kind: "page", value: inner, start: i, end });
        i = end;
        continue;
      }
    }
    if (c === 40 && s.charCodeAt(i + 1) === 40) {
      BLOCK_Y.lastIndex = i;
      const m = BLOCK_Y.exec(s);
      if (m) {
        out.push({ kind: "block", value: m[1], start: i, end: i + m[0].length });
        i += m[0].length;
        continue;
      }
    }
    if (c === 35 && (i === 0 || !TAG_BEFORE_RE.test(s[i - 1]))) {
      TAG_Y.lastIndex = i;
      const m = TAG_Y.exec(s);
      if (m) {
        if (!m[1].startsWith(".")) out.push({ kind: "tag", value: m[1], start: i, end: i + m[0].length });
        i += m[0].length;
        continue;
      }
    }
    i++;
  }
  return out;
}
function refsOnlyTokens(text) {
  const s = String(text ?? "");
  const r = scanRefs(s, 0, s.length);
  return r && r.length ? r : null;
}
function refsOnly(text) {
  return refsOnlyTokens(text) !== null;
}
function isBlank(text) {
  return !stripClassTags(String(text ?? "")).trim();
}

// src/core/labels.js
var DEFAULT_LABEL = "about";
var QUOTE_ATTR = "quote";
var MAX_LABEL = 60;
function passTest(passThrough) {
  if (typeof passThrough === "function") return (n) => n === PASS_THROUGH_FIXED || !!passThrough(n);
  const set = passThrough instanceof Set ? passThrough : new Set(Array.isArray(passThrough) ? passThrough : []);
  return (n) => n === PASS_THROUGH_FIXED || set.has(n);
}
var isReservedName = (name) => name === QUOTE_ATTR || name.startsWith("BT_attr");
function checkLabel(label, { passThrough = [] } = {}) {
  if (typeof label !== "string") return { ok: false, reason: "empty" };
  const t = label.trim();
  if (!t) return { ok: false, reason: "empty" };
  if (/[\r\n]/.test(t)) return { ok: false, reason: "line-break" };
  if (t.includes(":")) return { ok: false, reason: "has-colons" };
  if (t.length > MAX_LABEL) return { ok: false, reason: "too-long" };
  if (isReservedName(t)) return { ok: false, reason: "reserved" };
  if (passTest(passThrough)(t)) return { ok: false, reason: "pass-through" };
  const back = parseAttr(`${t}:: x`);
  if (!back || back.name !== t) return { ok: false, reason: "invalid" };
  return { ok: true, label: t };
}

// src/core/links.js
var PASS_DEPTH = 4;
function sortedChildren(node) {
  const raw = node?.children;
  if (!Array.isArray(raw) || !raw.length) return [];
  let clean = true;
  let sorted = true;
  let numbered = false;
  let loose = false;
  let last = -Infinity;
  for (const c of raw) {
    if (!c || typeof c !== "object") {
      clean = false;
      break;
    }
    if (typeof c.order === "number") {
      numbered = true;
      if (c.order < last || loose) sorted = false;
      last = c.order;
    } else loose = true;
  }
  if (clean && (sorted || !numbered)) return raw;
  const list = clean ? raw : raw.filter((c) => c && typeof c === "object");
  if (!list.some((c) => typeof c.order === "number")) return list;
  const at = new Map(list.map((c, i) => [c, i]));
  return list.slice().sort((a, b) => {
    const ao = typeof a.order === "number" ? a.order : Infinity;
    const bo = typeof b.order === "number" ? b.order : Infinity;
    return ao - bo || at.get(a) - at.get(b);
  });
}
var str = (n) => typeof n?.string === "string" ? n.string : "";
function quoteOf(attrNode) {
  for (const k of sortedChildren(attrNode)) {
    const s = str(k);
    if (s.indexOf("::") === -1) continue;
    const p = parseAttr(s);
    if (p && p.name === QUOTE_ATTR) return p.tail.trim() || null;
  }
  return null;
}
function attrValues(node, p = parseAttr(str(node))) {
  const out = [];
  if (!p) return out;
  const tail = refsOnlyTokens(p.tail);
  if (tail) {
    let index = 0;
    for (const t of tail) {
      if (t.kind === "block") out.push({ target: t.value, valueUid: node.uid, form: "tail", index: index++ });
    }
    return out;
  }
  if (!isBlank(p.tail)) return out;
  for (const k of sortedChildren(node)) {
    const s = str(k);
    if (s.indexOf("::") !== -1 && parseAttr(s)) continue;
    const toks = refsOnlyTokens(s);
    if (!toks) continue;
    let index = 0;
    for (const t of toks) {
      if (t.kind === "block") out.push({ target: t.value, valueUid: k.uid, form: "child", index: index++ });
    }
  }
  return out;
}
function walk(list, pass, meta, depth, out) {
  for (const c of list) {
    const s = str(c);
    if (s.indexOf("::") === -1) continue;
    const p = parseAttr(s);
    if (!p) continue;
    if (pass(p.name)) {
      if (depth <= PASS_DEPTH) walk(sortedChildren(c), pass, true, depth + 1, out);
      continue;
    }
    if (isReservedName(p.name)) continue;
    const values = attrValues(c, p);
    if (!values.length) continue;
    const quote = values.length === 1 ? quoteOf(c) : null;
    for (const v of values) {
      out.push({ label: p.name, target: v.target, quote, attrUid: c.uid, valueUid: v.valueUid, form: v.form, index: v.index, meta });
    }
  }
}
function readLinks(note, { passThrough = [] } = {}) {
  const out = [];
  walk(sortedChildren(note), passTest(passThrough), false, 1, out);
  return out;
}

// src/core/plan.js
var UID_RE = /^[\w-]+$/;
var str2 = (n) => typeof n?.string === "string" ? n.string : "";
var fail = (reason) => ({ ok: false, reason, ops: [] });
var none = () => ({ ok: true, ops: [] });
function normQuote(quote) {
  if (typeof quote !== "string") return null;
  const q = quote.trim();
  return q || null;
}
function findNode(root, uid) {
  if (!root || uid == null) return null;
  if (root.uid === uid) return { node: root, parent: null };
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    for (const c of Array.isArray(n.children) ? n.children : []) {
      if (!c || typeof c !== "object") continue;
      if (c.uid === uid) return { node: c, parent: n };
      stack.push(c);
    }
  }
  return null;
}
var isQuoteBlock = (n) => {
  const s = str2(n);
  return s.indexOf("::") !== -1 && parseAttr(s)?.name === QUOTE_ATTR;
};
function removeAt(s, at, len) {
  let a = s.slice(0, at);
  let b = s.slice(at + len);
  if (!a) b = b.trimStart();
  else if (/\s$/.test(a) && /^\s/.test(b)) b = b.slice(1);
  else if (!b.trim()) a = a.trimEnd();
  return a + b;
}
function locate(note, link) {
  if (!link || typeof link !== "object") return null;
  const hit = findNode(note, link.attrUid);
  if (!hit || hit.node === note) return null;
  const attr = hit.node;
  const p = parseAttr(str2(attr));
  if (!p || p.name !== link.label || isReservedName(p.name) || p.name === PASS_THROUGH_FIXED) return null;
  const values = attrValues(attr, p);
  const value = values.find((v) => v.valueUid === link.valueUid && v.index === link.index && v.target === link.target);
  return value ? { attr, parent: hit.parent, p, values, value } : null;
}
function joinable(note, label, pass) {
  const out = [];
  const walk2 = (list, depth) => {
    for (const c of list) {
      const s = str2(c);
      if (s.indexOf("::") === -1) continue;
      const p = parseAttr(s);
      if (!p) continue;
      if (pass(p.name)) {
        if (depth <= PASS_DEPTH) walk2(sortedChildren(c), depth + 1);
        continue;
      }
      if (p.name !== label) continue;
      const kids = sortedChildren(c);
      if (kids.some(isQuoteBlock)) continue;
      if (refsOnly(p.tail)) {
        out.push({ node: c, p, kind: "tail" });
        continue;
      }
      if (!isBlank(p.tail)) continue;
      const ok = kids.every((k) => {
        const ks = str2(k);
        if (ks.indexOf("::") !== -1 && parseAttr(ks)) return true;
        return !ks.trim() || refsOnly(ks);
      });
      if (ok) out.push({ node: c, p, kind: "children" });
    }
  };
  walk2(sortedChildren(note), 1);
  return out;
}
function hasLink(links, label, target, quote) {
  return links.some((l) => l.label === label && l.target === target && (l.quote ?? null) === quote);
}
function planLink(note, { target, label = DEFAULT_LABEL, quote = null, newUid, passThrough = [] } = {}) {
  if (!note || typeof note !== "object" || note.uid == null) return fail("no-note");
  const checked = checkLabel(label ?? DEFAULT_LABEL, { passThrough });
  if (!checked.ok) return fail(checked.reason);
  const name = checked.label;
  if (typeof target !== "string" || !UID_RE.test(target)) return fail("bad-target");
  if (target === note.uid) return fail("self");
  const q = normQuote(quote);
  if (hasLink(readLinks(note, { passThrough }), name, target, q)) return none();
  const ref = `((${target}))`;
  if (q === null) {
    const spot = joinable(note, name, passTest(passThrough))[0];
    if (spot?.kind === "tail") {
      return { ok: true, ops: [{ op: "update", uid: spot.node.uid, string: `${str2(spot.node).replace(/\s+$/, "")} ${ref}` }] };
    }
    if (spot) {
      if (typeof newUid !== "function") return fail("no-uid");
      return { ok: true, ops: [{ op: "create", uid: newUid(), parent: spot.node.uid, order: "last", string: ref }] };
    }
  }
  if (typeof newUid !== "function") return fail("no-uid");
  const attrUid = newUid();
  const ops = [{ op: "create", uid: attrUid, parent: note.uid, order: "last", string: `${name}:: ${ref}` }];
  if (q !== null) ops.push({ op: "create", uid: newUid(), parent: attrUid, order: "last", string: `${QUOTE_ATTR}:: ${q}` });
  return { ok: true, ops };
}
function planUnlink(note, link) {
  const at = locate(note, link);
  if (!at) return fail("not-found");
  const { attr, p, value } = at;
  const kids = sortedChildren(attr);
  if (value.form === "tail") {
    const tok2 = refTokens(p.tail).filter((t) => t.kind === "block")[value.index];
    const s = str2(attr);
    const next2 = removeAt(s, p.tailAt + tok2.start, tok2.end - tok2.start);
    const np = parseAttr(next2);
    if (np && refTokens(np.tail).length) return { ok: true, ops: [{ op: "update", uid: attr.uid, string: next2 }] };
    const others = kids.filter((k) => !isQuoteBlock(k));
    if (!others.length) return { ok: true, ops: [{ op: "delete", uid: attr.uid }] };
    const promoted = others.some((k) => {
      const ks = str2(k);
      if (ks.indexOf("::") !== -1 && parseAttr(ks)) return false;
      return refsOnly(ks) && refTokens(ks).some((t) => t.kind === "block");
    });
    if (promoted) return fail("sub-content");
    return { ok: true, ops: [{ op: "update", uid: attr.uid, string: next2.replace(/\s+$/, "") }] };
  }
  const child = kids.find((k) => k.uid === value.valueUid);
  const cs = str2(child);
  const tok = refTokens(cs).filter((t) => t.kind === "block")[value.index];
  const next = removeAt(cs, tok.start, tok.end - tok.start);
  if (refTokens(next).length) return { ok: true, ops: [{ op: "update", uid: child.uid, string: next }] };
  const childKids = Array.isArray(child.children) && child.children.length > 0;
  if (childKids) return { ok: true, ops: [{ op: "update", uid: child.uid, string: "" }] };
  const rest = kids.filter((k) => k !== child);
  if (rest.every(isQuoteBlock)) return { ok: true, ops: [{ op: "delete", uid: attr.uid }] };
  return { ok: true, ops: [{ op: "delete", uid: child.uid }] };
}
function planRelabel(note, link, label, { newUid, passThrough = [] } = {}) {
  const checked = checkLabel(label, { passThrough });
  if (!checked.ok) return fail(checked.reason);
  const at = locate(note, link);
  if (!at) return fail("not-found");
  if (checked.label === link.label) return none();
  const quote = at.values.length === 1 ? quoteOf(at.attr) : null;
  return replace(note, link, { label: checked.label, quote, newUid, passThrough });
}
function replace(note, link, { label, quote, newUid, passThrough }) {
  if (typeof newUid !== "function") return fail("no-uid");
  const out = planUnlink(note, link);
  if (!out.ok) return out;
  const after = applyOps(note, out.ops);
  const add = planLink(after, { target: link.target, label, quote, newUid, passThrough });
  if (!add.ok) return add;
  return { ok: true, ops: [...out.ops, ...add.ops] };
}
function planSetQuote(note, link, quote, { newUid, passThrough = [] } = {}) {
  const at = locate(note, link);
  if (!at) return fail("not-found");
  const { attr, p, values } = at;
  const q = normQuote(quote);
  const quoteKids = sortedChildren(attr).filter(isQuoteBlock);
  const current = values.length === 1 ? quoteOf(attr) : null;
  if (q === current) return none();
  const others = readLinks(note, { passThrough }).filter((l) => !(l.attrUid === link.attrUid && l.valueUid === link.valueUid && l.index === link.index));
  if (hasLink(others, p.name, link.target, q)) return planUnlink(note, link);
  const line = `${QUOTE_ATTR}:: ${q}`;
  if (current !== null) {
    if (q === null) return { ok: true, ops: quoteKids.map((k) => ({ op: "delete", uid: k.uid })) };
    return { ok: true, ops: [{ op: "update", uid: quoteKids[0].uid, string: line }] };
  }
  const own = values.length === 1 && link.form === "tail" && refTokens(p.tail).length === 1;
  if (own) {
    if (quoteKids.length) return { ok: true, ops: [{ op: "update", uid: quoteKids[0].uid, string: line }] };
    if (typeof newUid !== "function") return fail("no-uid");
    return { ok: true, ops: [{ op: "create", uid: newUid(), parent: attr.uid, order: "last", string: line }] };
  }
  return replace(note, link, { label: p.name, quote: q, newUid, passThrough });
}
var clone = (n) => ({ ...n, children: Array.isArray(n.children) ? n.children.map(clone) : [] });
function renumber(list) {
  list.forEach((c, i) => {
    c.order = i;
  });
}
function applyOps(note, ops) {
  const root = clone(note);
  for (const op of ops || []) {
    if (op.op === "create") {
      const hit = findNode(root, op.parent);
      if (!hit) throw new Error(`applyOps: no parent ${op.parent}`);
      if (findNode(root, op.uid)) throw new Error(`applyOps: uid ${op.uid} exists`);
      const list = sortedChildren(hit.node);
      const node = { uid: op.uid, string: String(op.string ?? ""), children: [] };
      const at = op.order === "last" || typeof op.order !== "number" ? list.length : Math.max(0, Math.min(op.order, list.length));
      list.splice(at, 0, node);
      renumber(list);
      hit.node.children = list;
    } else if (op.op === "update") {
      const hit = findNode(root, op.uid);
      if (!hit) throw new Error(`applyOps: no block ${op.uid}`);
      hit.node.string = String(op.string ?? "");
    } else if (op.op === "delete") {
      const hit = findNode(root, op.uid);
      if (!hit || !hit.parent) throw new Error(`applyOps: cannot delete ${op.uid}`);
      const list = sortedChildren(hit.parent).filter((c) => c !== hit.node);
      renumber(list);
      hit.parent.children = list;
    } else {
      throw new Error(`applyOps: unknown op ${op?.op}`);
    }
  }
  return root;
}

// src/core/spans.js
var PAIRS = ["**", "__", "~~", "^^"];
var CURLY = { "“": '"', "”": '"', "‘": "'", "’": "'" };
function normText(s) {
  return String(s ?? "").replace(/[“”‘’]/g, (c) => CURLY[c]).replace(/\s+/g, " ").trim();
}
function wikiEnd2(s, i, to) {
  let depth = 0;
  for (let j = i; j < to - 1; j++) {
    if (s[j] === "[" && s[j + 1] === "[") {
      depth++;
      j++;
    } else if (s[j] === "]" && s[j + 1] === "]") {
      depth--;
      j++;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
}
function codeEnd2(s, i, to) {
  if (s.startsWith("```", i)) {
    const close2 = s.indexOf("```", i + 3);
    return close2 < 0 || close2 + 3 > to ? -1 : close2 + 3;
  }
  const close = s.indexOf("`", i + 1);
  return close < 0 || close + 1 > to ? -1 : close + 1;
}
function curlyEnd(s, i, to) {
  let depth = 0;
  for (let j = i; j < to - 1; j++) {
    if (s[j] === "{" && s[j + 1] === "{") {
      depth++;
      j++;
    } else if (s[j] === "}" && s[j + 1] === "}") {
      depth--;
      j++;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
}
function parenEnd(s, i, to) {
  let depth = 0;
  for (let j = i; j < to; j++) {
    if (s[j] === "(") depth++;
    else if (s[j] === ")") {
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
}
function aliasAt(s, i, to) {
  let depth = 0;
  for (let j = i; j < to; j++) {
    if (s[j] === "[") depth++;
    else if (s[j] === "]") {
      depth--;
      if (depth === 0) {
        if (s[j + 1] !== "(") return null;
        const end = parenEnd(s, j + 1, to);
        return end < 0 ? null : { textEnd: j, end };
      }
    } else if (s[j] === "\n") return null;
  }
  return null;
}
var TAG_RE = /#([^\s,#[\]]+)/y;
var TAG_BEFORE_RE2 = /[\w/&#]/;
function scan(s, from, to, emit) {
  const open = /* @__PURE__ */ new Set();
  let i = from;
  while (i < to) {
    const c = s[i];
    if (c === "`") {
      const end = codeEnd2(s, i, to);
      if (end > 0) {
        const fence = s.startsWith("```", i) ? 3 : 1;
        for (let j = i + fence; j < end - fence; j++) emit(s[j], j);
        i = end;
        continue;
      }
    }
    const two = s.slice(i, i + 2);
    if (PAIRS.includes(two)) {
      if (open.has(two)) {
        open.delete(two);
        i += 2;
        continue;
      }
      const later = s.indexOf(two, i + 2);
      if (later >= 0 && later + 2 <= to) {
        open.add(two);
        i += 2;
        continue;
      }
    }
    if (two === "{{") {
      const end = curlyEnd(s, i, to);
      if (end > 0) {
        for (let j = i; j < end; j++) emit(s[j], j);
        i = end;
        continue;
      }
    }
    if (two === "((") {
      const m = /\(\([\w-]+\)\)/y;
      m.lastIndex = i;
      const hit = m.exec(s);
      if (hit && i + hit[0].length <= to) {
        for (let j = i; j < i + hit[0].length; j++) emit(s[j], j);
        i += hit[0].length;
        continue;
      }
    }
    if (c === "#" && s.startsWith("#[[", i) && (i === from || !TAG_BEFORE_RE2.test(s[i - 1]))) {
      const end = wikiEnd2(s, i + 1, to);
      if (end > 0) {
        if (s[i + 3] !== ".") {
          emit("#", i);
          scan(s, i + 3, end - 2, emit);
        }
        i = end;
        continue;
      }
    }
    if (c === "#" && (i === from || !TAG_BEFORE_RE2.test(s[i - 1]))) {
      TAG_RE.lastIndex = i;
      const hit = TAG_RE.exec(s);
      if (hit && i + hit[0].length <= to) {
        if (hit[1][0] !== ".") for (let j = i; j < i + hit[0].length; j++) emit(s[j], j);
        i += hit[0].length;
        continue;
      }
    }
    if (two === "[[") {
      const end = wikiEnd2(s, i, to);
      if (end > 0) {
        scan(s, i + 2, end - 2, emit);
        i = end;
        continue;
      }
    }
    if (c === "!" && s[i + 1] === "[") {
      const a = aliasAt(s, i + 1, to);
      if (a) {
        i = a.end;
        continue;
      }
    }
    if (c === "[") {
      const a = aliasAt(s, i, to);
      if (a) {
        scan(s, i + 1, a.textEnd, emit);
        i = a.end;
        continue;
      }
    }
    emit(c, i);
    i++;
  }
}
function visibleText(string) {
  const s = typeof string === "string" ? string : "";
  const { text, map } = layout(s);
  const toSource = (offset, side = "start") => {
    const o = Math.max(0, Math.min(Math.floor(Number(offset) || 0), text.length));
    if (side === "end") return o === 0 ? map.length ? map[0] : s.length : map[o - 1] + 1;
    return o < map.length ? map[o] : s.length;
  };
  return { text, toSource };
}
function layout(s) {
  let text = "";
  const map = [];
  const emit = (ch, at) => {
    text += ch;
    map.push(at);
  };
  let from = 0;
  const p = s.indexOf("::") === -1 ? null : parseAttr(s);
  if (p) {
    const colon = p.tailAt - 2;
    scan(s, 0, colon, emit);
    emit(":", colon);
    from = p.tailAt;
  }
  scan(s, from, s.length, emit);
  return { text, map };
}
function codeRanges(s) {
  const out = [];
  for (let i = s.indexOf("`"); i >= 0 && i < s.length; i = s.indexOf("`", i)) {
    const end = codeEnd2(s, i, s.length);
    if (end < 0) {
      i++;
      continue;
    }
    out.push([i, end]);
    i = end;
  }
  return out;
}
var inRanges = (ranges, at) => ranges.some(([a, b]) => at >= a && at < b);
var COLOR_TAG_RE = /(?:#\[\[c:[A-Za-z0-9_]+\]\]|#c:[A-Za-z0-9_]+)[ \t]*$/;
function spansOf(string) {
  const s = typeof string === "string" ? string : "";
  if (s.indexOf("^^") === -1) return [];
  const code = codeRanges(s);
  const marks = [];
  for (let i = s.indexOf("^^"); i >= 0; i = s.indexOf("^^", i + 2)) if (!inRanges(code, i)) marks.push(i);
  const out = [];
  let floor = 0;
  for (let k = 0; k + 1 < marks.length; k += 2) {
    const open = marks[k];
    const close = marks[k + 1];
    const inner = s.slice(open + 2, close);
    const end = close + 2;
    if (!inner.trim()) {
      floor = end;
      continue;
    }
    const tag = COLOR_TAG_RE.exec(s.slice(floor, open));
    const tagStart = tag ? floor + tag.index : null;
    out.push({ start: open, end, text: visibleText(inner).text, inner, tagStart, color: tag ? /c:([A-Za-z0-9_]+)/.exec(tag[0])[1].toLowerCase() : null });
    floor = end;
  }
  return out;
}
function atoms(s) {
  const out = [];
  const p = s.indexOf("::") === -1 ? null : parseAttr(s);
  if (p) out.push([0, p.tailAt, "markup"]);
  let i = p ? p.tailAt : 0;
  while (i < s.length) {
    const c = s[i];
    const two = s.slice(i, i + 2);
    let end = -1;
    let kind = "markup";
    if (c === "`") {
      end = codeEnd2(s, i, s.length);
      kind = "code";
    } else if (two === "{{") end = curlyEnd(s, i, s.length);
    else if (two === "((") {
      const m = /\(\([\w-]+\)\)/y;
      m.lastIndex = i;
      const h = m.exec(s);
      end = h ? i + h[0].length : -1;
    } else if (c === "#" && s.startsWith("#[[", i)) end = wikiEnd2(s, i + 1, s.length);
    else if (c === "#" && (i === 0 || !TAG_BEFORE_RE2.test(s[i - 1]))) {
      TAG_RE.lastIndex = i;
      const h = TAG_RE.exec(s);
      end = h ? i + h[0].length : -1;
    } else if (two === "[[") end = wikiEnd2(s, i, s.length);
    else if (c === "!" && s[i + 1] === "[") {
      const a = aliasAt(s, i + 1, s.length);
      end = a ? a.end : -1;
    } else if (c === "[") {
      const a = aliasAt(s, i, s.length);
      end = a ? a.end : -1;
    } else if (/^https?:\/\//.test(s.slice(i, i + 8))) {
      const m = /\S+/y;
      m.lastIndex = i;
      end = i + m.exec(s)[0].length;
    }
    if (end > i) {
      out.push([i, end, kind]);
      i = end;
      continue;
    }
    i++;
  }
  return out;
}
function markerPairs(s, regions) {
  const out = [];
  for (const m of ["**", "__", "~~"]) {
    const at = [];
    for (let i = s.indexOf(m); i >= 0; i = s.indexOf(m, i + 2)) if (!regions.some(([a, b]) => i >= a && i < b)) at.push(i);
    for (let k = 0; k + 1 < at.length; k += 2) out.push([at[k], at[k + 1]]);
  }
  return out;
}
function findVisible(text, quote, occurrence) {
  const hits = [];
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) hits.push([at, at + quote.length]);
  if (!hits.length) {
    const norm = [];
    let out = "";
    let space = false;
    for (let i = 0; i < text.length; i++) {
      const ch = CURLY[text[i]] ?? text[i];
      if (/\s/.test(ch)) {
        if (space) continue;
        space = true;
        out += " ";
        norm.push(i);
        continue;
      }
      space = false;
      out += ch;
      norm.push(i);
    }
    const q = normText(quote);
    if (q) for (let at = out.indexOf(q); at >= 0; at = out.indexOf(q, at + 1)) hits.push([norm[at], norm[at + q.length - 1] + 1]);
  }
  return hits[occurrence] ?? null;
}
function wrapSpan(string, where) {
  const s = typeof string === "string" ? string : "";
  let start;
  let end;
  if (where && typeof where.quote === "string") {
    const occurrence = Number.isInteger(where.occurrence) && where.occurrence >= 0 ? where.occurrence : 0;
    if (!where.quote.trim()) return { ok: false, reason: "empty" };
    const vt = visibleText(s);
    const hit = findVisible(vt.text, where.quote, occurrence);
    if (!hit) return { ok: false, reason: "not-found" };
    start = vt.toSource(hit[0]);
    end = vt.toSource(hit[1], "end");
  } else {
    start = where?.start;
    end = where?.end;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > s.length || start >= end) {
      return { ok: false, reason: "out-of-range" };
    }
  }
  while (start < end && /\s/.test(s[start])) start++;
  while (end > start && /\s/.test(s[end - 1])) end--;
  if (start >= end) return { ok: false, reason: "empty" };
  for (const sp of spansOf(s)) {
    if (end <= sp.start || start >= sp.end) continue;
    if (start >= sp.start + 2 && end <= sp.end - 2) return { ok: false, reason: "already-highlighted" };
    return { ok: false, reason: "overlaps-highlight" };
  }
  if (s.slice(start, end).includes("^^")) return { ok: false, reason: "overlaps-highlight" };
  const regions = atoms(s);
  const shown = new Set(layout(s).map);
  const blankBetween = (a, b) => {
    for (let k = a; k < b; k++) if (shown.has(k)) return false;
    return true;
  };
  for (const [a, b] of regions) {
    if (start > a && start < b && blankBetween(a, start)) start = a;
    if (end > a && end < b && blankBetween(end, b)) end = b;
  }
  for (const [o, c] of markerPairs(s, regions)) {
    if (start === o + 2 && end >= c + 2) start = o;
    if (end === c && start <= o) end = c + 2;
  }
  for (const [a, b, kind] of regions) {
    const cuts = start > a && start < b || end > a && end < b;
    if (cuts) return { ok: false, reason: kind === "code" ? "in-code" : "crosses-markup" };
  }
  for (const [o, c] of markerPairs(s, regions)) {
    const inside = (x) => x > o && x < o + 2 || x > c && x < c + 2;
    if (inside(start) || inside(end)) return { ok: false, reason: "crosses-markup" };
    const hasOpen = start <= o && end >= o + 2;
    const hasClose = start <= c && end >= c + 2;
    if (hasOpen !== hasClose) return { ok: false, reason: "crosses-markup" };
  }
  const next = `${s.slice(0, start)}^^${s.slice(start, end)}^^${s.slice(end)}`;
  return { ok: true, string: next, start, end: end + 4 };
}
function matchSpan(spans, quote) {
  if (!Array.isArray(spans) || typeof quote !== "string") return -1;
  const exact = spans.findIndex((sp) => sp?.text === quote);
  if (exact >= 0) return exact;
  const q = normText(quote);
  if (!q) return -1;
  return spans.findIndex((sp) => normText(sp?.text) === q);
}

// src/core/model.js
function hash36(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36);
}
function anchorId(uid, quote) {
  const q = typeof quote === "string" ? normText(quote) : "";
  return q ? `${uid}~${hash36(q)}${q.length.toString(36)}` : String(uid);
}

// src/core/index.js
var CORE_REV = 1;

// src/page/data.js
var isNoteParent = (block) => !!block && !block.page && (block.viewType === "side" || !!block.highlight);
function implicitLink(target) {
  return { label: "", target, quote: null, attrUid: null, valueUid: null, form: "parent", index: 0, meta: false, implicit: true };
}
function addFirstSteps(tree, link, result) {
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
var sameQuote = (a, b) => normText(normQuote(a) ?? "") === normText(normQuote(b) ?? "");
function createData(host, { passThrough = null, onWrite } = {}) {
  let pass = Array.isArray(passThrough) ? passThrough : null;
  const passList = () => {
    if (!pass) pass = host.passThrough ? host.passThrough() : [];
    return pass;
  };
  const isPass = (name) => passTest(passList())(name);
  let queue = Promise.resolve();
  const listeners = new Set(onWrite ? [onWrite] : []);
  const noteTree = (uid) => uid ? host.tree(uid) : null;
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
  function notesFor(anchorUid, quote) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const wanted = (link) => {
      if (link.target !== anchorUid) return false;
      if (quote === void 0) return true;
      if (quote === null) return link.quote == null;
      return link.quote != null && sameQuote(link.quote, quote);
    };
    if (quote === void 0 || quote === null) {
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
      return { ok: false, reason: "kept-both", ops: result.ops, done: [...result.steps.add, ...error.done || []] };
    }
    return result;
  }
  function write(noteUid, plan) {
    const job = queue.then(async () => {
      const tree = noteTree(noteUid);
      if (!tree) return { ok: false, reason: "no-note", ops: [] };
      const result = plan(tree);
      if (!result.ok || !result.ops.length) return result;
      const out = result.steps ? await addFirst(result) : (await run(result.ops), result);
      if (out.ok || out.done?.length) {
        for (const fn of listeners) {
          try {
            fn(noteUid, result.ops);
          } catch (error) {
            console.error("[roam-margin-notes] write listener failed", error);
          }
        }
      }
      return out;
    });
    queue = job.catch(() => {
    });
    return job;
  }
  const opts = () => ({ newUid: host.newUid, passThrough: passList() });
  return {
    host,
    passThrough: passList,
    refreshPassThrough() {
      pass = null;
      return passList();
    },
    onWrite(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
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
    linkMany(noteUid, items, { first: first2 = [] } = {}) {
      return write(noteUid, (tree) => {
        let ops = [];
        let current = tree;
        for (const { target, label = DEFAULT_LABEL, quote = null } of items) {
          const plan = planLink(current, { target, label, quote, ...opts() });
          if (!plan.ok) return plan;
          ops = ops.concat(plan.ops);
          current = applyOps(current, plan.ops);
        }
        return { ok: true, ops: [...first2, ...ops] };
      });
    }
  };
}

// src/page/roam-host.js
var NOTE_DEPTH = 6;
var ANCESTOR_DEPTH = 7;
var BLOCK_KEYS = ":block/uid :block/string :block/order :block/open :block/view-type";
var HL_KEYS = "{:annotation/origin [:block/uid]}";
function childrenPattern(depth) {
  let p = `[${BLOCK_KEYS}]`;
  for (let i = 0; i < depth; i += 1) p = `[${BLOCK_KEYS} {:block/children ${p}}]`;
  return p;
}
function ancestorPattern(depth) {
  let p = "[:block/uid :block/string :node/title]";
  for (let i = 1; i < depth; i += 1) p = `[:block/uid :block/string :node/title {:block/_children ${p}}]`;
  return p;
}
var TREE_PATTERN = `[${BLOCK_KEYS} {:block/children ${childrenPattern(NOTE_DEPTH - 1)}}]`;
var BLOCK_PATTERN = `[${BLOCK_KEYS} ${HL_KEYS} {:block/_children [${BLOCK_KEYS} :node/title ${HL_KEYS}]} {:block/children [${BLOCK_KEYS} {:block/children [:block/uid :block/string]}]}]`;
var REFS_PATTERN = `[:block/uid {(limit :block/_refs nil) [:block/uid :block/string {:block/_children ${ancestorPattern(ANCESTOR_DEPTH)}}]}]`;
var PROBE_PATTERN = "[:block/uid :block/string {:block/children [:block/string {:block/children [:block/string {:block/children [:block/string]}]}]} {:block/_children [:block/uid :block/string :block/view-type :node/title {:annotation/origin [:db/id]} {:block/_children [:block/uid :block/string :node/title {:block/_children [:block/uid :node/title]}]}]}]";
var PASS_THROUGH_QUERY = "[:find ?t :where [?p :attr/proxy true] [?p :node/title ?t]]";
var viewOf = (v) => typeof v === "string" ? v.replace(/^:/, "") : "";
var first = (v) => (Array.isArray(v) ? v[0] : v) || null;
function toNode(raw) {
  if (!raw || typeof raw !== "object" || typeof raw[":block/uid"] !== "string") return null;
  const kids = Array.isArray(raw[":block/children"]) ? raw[":block/children"].map(toNode).filter(Boolean) : [];
  kids.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return {
    uid: raw[":block/uid"],
    string: typeof raw[":block/string"] === "string" ? raw[":block/string"] : "",
    order: typeof raw[":block/order"] === "number" ? raw[":block/order"] : 0,
    open: raw[":block/open"] !== false,
    viewType: viewOf(raw[":block/view-type"]),
    children: kids
  };
}
function toBrief(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    uid: raw[":block/uid"] ?? null,
    string: typeof raw[":block/string"] === "string" ? raw[":block/string"] : "",
    viewType: viewOf(raw[":block/view-type"]),
    page: typeof raw[":node/title"] === "string",
    highlight: !!raw[":annotation/origin"]
  };
}
function toBlock(raw) {
  const node = toNode(raw);
  if (!node) return null;
  const parent = toBrief(first(raw[":block/_children"]));
  return { ...node, highlight: !!raw[":annotation/origin"], parent };
}
function toReferrers(raw) {
  const list = Array.isArray(raw?.[":block/_refs"]) ? raw[":block/_refs"] : [];
  return list.map((r) => {
    const ancestors = [];
    for (let n = first(r[":block/_children"]); n; n = first(n[":block/_children"])) ancestors.push(toBrief(n));
    return { uid: r[":block/uid"], string: typeof r[":block/string"] === "string" ? r[":block/string"] : "", ancestors };
  }).filter((r) => typeof r.uid === "string");
}
var hasRef = (n) => typeof n?.string === "string" && n.string.indexOf("((") !== -1;
var kidsOf = (n) => Array.isArray(n?.children) ? n.children : [];
function linkKids(kids) {
  for (const k of kids) {
    if (typeof k?.string !== "string" || k.string.indexOf("::") === -1) continue;
    const p = parseAttr(k.string);
    if (!p || p.name.startsWith("BT_attr") || p.name === QUOTE_ATTR) continue;
    if (hasRef(k)) return true;
    for (const c of kidsOf(k)) if (hasRef(c) || kidsOf(c).some(hasRef)) return true;
  }
  return false;
}
var rawKids = (raw) => (Array.isArray(raw?.[":block/children"]) ? raw[":block/children"] : []).map((k) => ({
  string: typeof k?.[":block/string"] === "string" ? k[":block/string"] : "",
  children: rawKids(k)
}));
function toProbes(list) {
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
      parent: chain(first(raw[":block/_children"]))
    };
  });
}
function roamHost(roam) {
  const data = roam.data;
  const pull = (pattern, uid) => {
    try {
      return data.pull(pattern, [":block/uid", uid]);
    } catch {
      return null;
    }
  };
  return {
    tree: (uid) => toNode(pull(TREE_PATTERN, uid)),
    block: (uid) => toBlock(pull(BLOCK_PATTERN, uid)),
    referrers: (uid) => toReferrers(pull(REFS_PATTERN, uid)),
    exists: (uid) => !!pull("[:block/uid]", uid),
    text(uid) {
      const r = pull("[:block/string :node/title]", uid);
      if (!r) return null;
      return typeof r[":block/string"] === "string" ? r[":block/string"] : r[":node/title"] ?? "";
    },
    probe(uids) {
      if (!uids.length) return [];
      try {
        if (typeof data.pull_many === "function") return toProbes(data.pull_many(PROBE_PATTERN, uids.map((u) => [":block/uid", u])));
      } catch {
      }
      return toProbes(uids.map((u) => pull(PROBE_PATTERN, u)));
    },
    passThrough() {
      try {
        return (data.q(PASS_THROUGH_QUERY) || []).map((r) => r[0]).filter((t) => typeof t === "string");
      } catch {
        return [];
      }
    },
    newUid: () => roam.util.generateUID(),
    create: ({ parent, order, uid, string }) => data.block.create({ location: { "parent-uid": parent, order }, block: { uid, string } }),
    update: ({ uid, string }) => data.block.update({ block: { uid, string } }),
    remove: (uid) => data.block.delete({ block: { uid } }),
    setOpen: (uid, open) => data.block.update({ block: { uid, open } }),
    setViewType: (uid, viewType) => data.block.update({ block: { uid, "block-view-type": viewType } })
  };
}

// src/kit/theme.js
var DARK_MARKERS = [
  ["html", "bp3-dark"],
  ["body", "rm-dark-theme"],
  ["body", "roam-body", "dark"],
  ["body", "bt-theme-dark"]
];
function parseColor(value) {
  const s = String(value || "").trim().toLowerCase();
  if (!s || s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  let m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (m) {
    let a = m[4] == null ? 1 : parseFloat(m[4]);
    if (m[4]?.endsWith("%")) a /= 100;
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let hex = m[1];
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join("");
    const n = (i) => parseInt(hex.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) / 255 : 1 };
  }
  return null;
}
function luminance({ r, g, b }) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function hasDarkMarker(doc, el) {
  for (const [where, ...classes] of DARK_MARKERS) {
    const node = where === "html" ? doc.documentElement : doc.body;
    if (node && classes.every((c) => node.classList.contains(c))) return true;
  }
  return !!el.closest?.(".bp3-dark");
}
function measuredTheme(el) {
  const win = el.ownerDocument?.defaultView;
  if (!win?.getComputedStyle) return null;
  for (let node = el; node && node.nodeType === 1; node = node.parentNode) {
    const color = parseColor(win.getComputedStyle(node).backgroundColor);
    if (color && color.a >= 0.5) return luminance(color) < 0.179 ? "dark" : "light";
  }
  return null;
}
function resolveTheme(el, explicit) {
  if (explicit === "light" || explicit === "dark") return explicit;
  const doc = el?.ownerDocument || globalThis.document;
  if (!el || !doc) return "light";
  if (!el.isConnected) {
    const win = doc.defaultView;
    return win?.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
  }
  if (hasDarkMarker(doc, el)) return "dark";
  return measuredTheme(el) || "light";
}
function applyTheme(node, theme) {
  node.classList.toggle("mgn-dark", theme === "dark");
  node.classList.toggle("mgn-light", theme !== "dark");
  return theme;
}

// src/kit/dom.js
var counter = 0;
function nextId(prefix = "mgn") {
  counter += 1;
  return `${prefix}-${counter}`;
}
function make(doc, tag, { className, attrs, text } = {}, children = []) {
  const el = doc.createElement(tag);
  if (className) el.setAttribute("class", className);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v === true ? "" : String(v));
  }
  if (text != null) el.textContent = String(text);
  for (const child of children) if (child) el.append(child);
  return el;
}
function button(doc, className, label, text) {
  return make(doc, "button", { className, attrs: { type: "button", "aria-label": label, title: label }, text });
}
var OWNER_ATTR = "data-mgn-owner";
function markOwner(el, owner) {
  if (!el || !owner) throw new TypeError("markOwner needs an element and an owner name");
  const before = el.getAttribute(OWNER_ATTR);
  el.setAttribute(OWNER_ATTR, owner);
  return () => {
    if (el.getAttribute(OWNER_ATTR) !== owner) return;
    if (before == null) el.removeAttribute(OWNER_ATTR);
    else el.setAttribute(OWNER_ATTR, before);
  };
}
function ownerOf(el) {
  const marked = el?.closest?.(`[${OWNER_ATTR}]`);
  return marked ? marked.getAttribute(OWNER_ATTR) : null;
}
function checkMount(root, owner) {
  if (!root || root.nodeType !== 1) return { ok: false, reason: "no-root" };
  const found = ownerOf(root);
  if (found != null && found !== owner) return { ok: false, reason: "owned", owner: found };
  return { ok: true };
}
function rectIn(root, el) {
  const r = el.getBoundingClientRect();
  const o = root.getBoundingClientRect();
  return {
    x: r.left - o.left + (root.scrollLeft || 0),
    y: r.top - o.top + (root.scrollTop || 0),
    w: r.width,
    h: r.height
  };
}
function listenerBag() {
  const items = [];
  return {
    on(target, type, fn, options) {
      target.addEventListener(type, fn, options);
      const entry = () => target.removeEventListener(type, fn, options);
      items.push(entry);
      return () => {
        const i = items.indexOf(entry);
        if (i >= 0) items.splice(i, 1);
        entry();
      };
    },
    clear() {
      for (const off of items.splice(0).reverse()) off();
    },
    get size() {
      return items.length;
    }
  };
}
function stopKeys(bag, el) {
  const stop = (e) => e.stopPropagation();
  bag.on(el, "keydown", stop);
  bag.on(el, "keyup", stop);
  bag.on(el, "keypress", stop);
}
function truncate(text, max = 40) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

// src/kit/connectors.js
var SVG_NS = "http://www.w3.org/2000/svg";
var layers = /* @__PURE__ */ new WeakMap();
function curvePath(from, to, { lead = 14 } = {}) {
  const fromCenter = from.x + from.w / 2;
  const toCenter = to.x + to.w / 2;
  const leftward = toCenter < fromCenter;
  const sx = leftward ? from.x : from.x + from.w;
  const sy = from.y + Math.min(lead, from.h / 2);
  let ex;
  if (leftward) ex = Math.min(to.x + to.w, sx);
  else ex = Math.max(to.x, sx);
  const ey = to.y + to.h / 2;
  const bend = Math.max(24, Math.abs(ex - sx) * 0.45);
  const dir = leftward ? -1 : 1;
  const r = (n) => Math.round(n * 10) / 10;
  const d = `M${r(sx)} ${r(sy)} C${r(sx + dir * bend)} ${r(sy)} ${r(ex - dir * bend)} ${r(ey)} ${r(ex)} ${r(ey)}`;
  return { d, start: { x: sx, y: sy }, end: { x: ex, y: ey } };
}
function svgEl(doc, tag, attrs) {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}
function acquireLayer(root, theme) {
  let layer = layers.get(root);
  if (layer) {
    layer.refs += 1;
    return layer;
  }
  const doc = root.ownerDocument;
  const wrap = make(doc, "div", { className: "mgn-root mgn-layer", attrs: { "aria-hidden": "true" } });
  const svg = svgEl(doc, "svg", { class: "mgn-connectors", width: 1, height: 1, focusable: "false", "pointer-events": "none" });
  wrap.append(svg);
  applyTheme(wrap, resolveTheme(root, theme));
  root.append(wrap);
  layer = { wrap, svg, refs: 1 };
  layers.set(root, layer);
  return layer;
}
function releaseLayer(root, layer) {
  layer.refs -= 1;
  if (layer.refs > 0) return;
  layer.wrap.remove();
  if (layers.get(root) === layer) layers.delete(root);
}
function createConnectors(root, { owner, theme } = {}) {
  const allowed = checkMount(root, owner);
  if (!allowed.ok) return allowed;
  const doc = root.ownerDocument;
  const layer = acquireLayer(root, theme);
  const lines = svgEl(doc, "g", { class: "mgn-lines" });
  const marks = svgEl(doc, "g", { class: "mgn-marks" });
  layer.svg.append(marks, lines);
  let currentKey = null;
  let destroyed = false;
  const clearGroup = (group) => {
    for (const child of [...group.childNodes]) child.remove();
  };
  const api = {
    ok: true,
    get element() {
      return layer.svg;
    },
    get key() {
      return currentKey;
    },
    show(from, toRects, options = {}) {
      return api.showPairs((toRects || []).map((to) => ({ from, to })), options);
    },
    showPairs(pairs, { key = null, kind = "hover" } = {}) {
      if (destroyed) return 0;
      clearGroup(lines);
      currentKey = key;
      let drawn = 0;
      for (const { from, to } of pairs || []) {
        if (!to || !from) continue;
        const { d, end } = curvePath(from, to);
        lines.append(svgEl(doc, "path", { class: `mgn-line mgn-line--${kind}`, d }));
        lines.append(svgEl(doc, "circle", { class: `mgn-line-end mgn-line--${kind}`, cx: end.x, cy: end.y, r: 2.25 }));
        drawn += 1;
      }
      return drawn;
    },
    clear(key) {
      if (destroyed) return;
      if (key != null && currentKey != null && key !== currentKey) return;
      clearGroup(lines);
      currentKey = null;
    },
    mark(list) {
      if (destroyed) return;
      clearGroup(marks);
      for (const { rect, kind = "linked" } of list || []) {
        if (!rect) continue;
        marks.append(svgEl(doc, "rect", {
          class: `mgn-mark mgn-mark--${kind}`,
          x: rect.x - 2,
          y: rect.y - 1,
          width: rect.w + 4,
          height: rect.h + 2,
          rx: 3
        }));
      }
    },
    unmark() {
      if (!destroyed) clearGroup(marks);
    },
    refreshTheme(explicit) {
      applyTheme(layer.wrap, resolveTheme(root, explicit ?? theme));
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      lines.remove();
      marks.remove();
      releaseLayer(root, layer);
    }
  };
  return api;
}

// src/kit/chips.js
var PREVIEW_MAX = 80;
function linkKey(link) {
  return [
    link.attrUid || "",
    link.valueUid || "",
    link.label || "",
    link.target || "",
    link.quote || "",
    link.index ?? "",
    link.implicit ? "i" : ""
  ].join("|");
}
function isImplicit(link) {
  return !!link.implicit || link.form === "child" && !link.label;
}
function describeLink(link, describe) {
  const extra = describe && describe(link) || {};
  const missing = !!(extra.missing ?? link.missing);
  const elsewhere = !missing && !!(extra.elsewhere ?? link.elsewhere);
  const raw = extra.text ?? link.preview ?? link.quote ?? (link.target ? `((${link.target}))` : "");
  return { missing, elsewhere, text: missing ? "missing block" : truncate(raw, PREVIEW_MAX), full: String(raw ?? "") };
}
var previewText = (doc, text) => make(doc, "span", { className: "mgn-chip__text", text });
function renderChip(doc, link, info) {
  const li = make(doc, "li", { className: "mgn-chip" });
  li.classList.toggle("mgn-chip--missing", info.missing);
  li.classList.toggle("mgn-chip--elsewhere", info.elsewhere);
  li.classList.toggle("mgn-chip--implicit", isImplicit(link));
  if (isImplicit(link)) {
    li.append(make(doc, "span", { className: "mgn-chip__label mgn-chip__label--fixed", attrs: { title: "Note under this highlight" }, text: "on" }));
  } else {
    li.append(button(doc, "mgn-chip__label", `Rename label ${link.label}`, link.label));
  }
  if (info.missing) {
    li.append(make(doc, "span", { className: "mgn-chip__target mgn-chip__target--missing", attrs: { title: `Block ${link.target || ""} no longer exists` } }, [previewText(doc, info.text)]));
  } else {
    const where = info.elsewhere ? ", elsewhere" : "";
    const open = button(doc, "mgn-chip__target", `Open ${info.full}${where}`);
    open.setAttribute("title", info.full || info.text);
    open.append(previewText(doc, info.text));
    if (info.elsewhere) open.append(make(doc, "span", { className: "mgn-chip__where", attrs: { "aria-hidden": "true" }, text: " ↗" }));
    li.append(open);
  }
  if (!isImplicit(link)) {
    const label = info.missing ? `Remove missing link ${link.label}` : `Unlink ${link.label} from ${info.full}`;
    li.append(button(doc, "mgn-chip__x", label, "×"));
  }
  return li;
}
function sameInfo(a, b) {
  return a.missing === b.missing && a.elsewhere === b.elsewhere && a.text === b.text && a.full === b.full;
}
function createChips(container, {
  links = [],
  owner,
  theme,
  describe,
  onRename,
  onUnlink,
  onOpen,
  onHover,
  isolate = true
} = {}) {
  const allowed = checkMount(container, owner);
  if (!allowed.ok) return allowed;
  const doc = container.ownerDocument;
  const bag = listenerBag();
  const wrap = make(doc, "div", { className: "mgn-root mgn-chipset" });
  const list = make(doc, "ul", { className: "mgn-chips", attrs: { "aria-label": "Links" } });
  wrap.append(list);
  const themed = () => !!container.closest(".mgn-light, .mgn-dark");
  if (!themed()) applyTheme(wrap, resolveTheme(container, theme));
  container.append(wrap);
  const rows = /* @__PURE__ */ new Map();
  const rowOf2 = (node) => {
    const li = node?.closest?.(".mgn-chip");
    if (!li || !list.contains(li)) return null;
    for (const row of rows.values()) if (row.li === li) return row;
    return null;
  };
  bag.on(list, "click", (e) => {
    const btn = e.target.closest?.("button");
    const row = rowOf2(btn);
    if (!btn || !row) return;
    e.preventDefault();
    if (btn.classList.contains("mgn-chip__label")) onRename?.(row.link, btn);
    else if (btn.classList.contains("mgn-chip__x")) onUnlink?.(row.link);
    else if (btn.classList.contains("mgn-chip__target")) onOpen?.(row.link);
  });
  let hovered = null;
  const hover = (row) => {
    const link = row ? row.link : null;
    if (link === hovered) return;
    hovered = link;
    onHover?.(link);
  };
  bag.on(list, "pointerover", (e) => hover(rowOf2(e.target)));
  bag.on(list, "pointerleave", () => hover(null));
  bag.on(list, "focusin", (e) => hover(rowOf2(e.target)));
  bag.on(list, "focusout", (e) => {
    if (!list.contains(e.relatedTarget)) hover(null);
  });
  if (isolate) for (const type of ["pointerdown", "mousedown", "click"]) bag.on(wrap, type, (e) => e.stopPropagation());
  const update = (next) => {
    const seen = /* @__PURE__ */ new Set();
    let i = 0;
    for (const link of next || []) {
      const key = linkKey(link);
      if (seen.has(key)) continue;
      seen.add(key);
      const info = describeLink(link, describe);
      let row = rows.get(key);
      if (!row || !sameInfo(row.info, info) || row.link.label !== link.label) {
        const li = renderChip(doc, link, info);
        if (row) {
          list.insertBefore(li, row.li);
          row.li.remove();
        }
        row = { li, link, info };
        rows.set(key, row);
      } else {
        row.link = link;
      }
      if (list.childNodes[i] !== row.li) list.insertBefore(row.li, list.childNodes[i] || null);
      i += 1;
    }
    for (const [key, row] of rows) {
      if (seen.has(key)) continue;
      row.li.remove();
      rows.delete(key);
    }
    wrap.classList.toggle("mgn-chipset--empty", rows.size === 0);
  };
  update(links);
  return {
    ok: true,
    element: wrap,
    update,
    get size() {
      return rows.size;
    },
    focusFirst() {
      const first2 = list.querySelector("button");
      first2?.focus();
      return !!first2;
    },
    refreshTheme(explicit) {
      if (!themed()) applyTheme(wrap, resolveTheme(container, explicit ?? theme));
    },
    destroy() {
      bag.clear();
      wrap.remove();
      rows.clear();
    }
  };
}

// src/kit/label-editor.js
var LABEL_MESSAGES = {
  empty: "Type a label.",
  "too-long": "60 characters at most.",
  "has-colons": "A label cannot contain a colon.",
  "line-break": "One line only.",
  reserved: "That name is reserved.",
  "pass-through": "That name is a pass-through attribute.",
  invalid: "Roam would not read that as an attribute name."
};
var editors = /* @__PURE__ */ new WeakMap();
function fallbackCheck(label) {
  const trimmed = String(label ?? "").trim();
  return trimmed ? { ok: true, label: trimmed } : { ok: false, reason: "empty" };
}
function filterSuggestions(suggestions, typed, { limit = 8, exclude } = {}) {
  const q = String(typed || "").trim().toLowerCase();
  const skip = String(exclude ?? "").trim().toLowerCase();
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const s of suggestions || []) {
    const label = String(s || "").trim();
    const k = label.toLowerCase();
    if (!label || seen.has(k) || skip && k === skip) continue;
    seen.add(k);
    if (q && (!k.includes(q) || k === q)) continue;
    out.push(label);
    if (out.length >= limit) break;
  }
  return out;
}
function openLabelEditor({
  root,
  anchor,
  value = "",
  suggestions = [],
  checkLabel: checkLabel2,
  onCommit,
  onCancel,
  owner,
  theme,
  title = "Link label"
} = {}) {
  const allowed = checkMount(root, owner);
  if (!allowed.ok) return allowed;
  editors.get(root)?.cancel();
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const check = typeof checkLabel2 === "function" ? checkLabel2 : fallbackCheck;
  const bag = listenerBag();
  const returnTo = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : anchor;
  const msgId = nextId("mgn-msg");
  const el = make(doc, "div", { className: "mgn-root mgn-editor", attrs: { role: "dialog", "aria-label": title } });
  const input = make(doc, "input", {
    className: "mgn-editor__input",
    attrs: { type: "text", "aria-label": title, "aria-describedby": msgId, autocomplete: "off", spellcheck: "false" }
  });
  input.value = value;
  const msg = make(doc, "div", { className: "mgn-editor__msg", attrs: { id: msgId, "aria-live": "polite" } });
  const list = make(doc, "ul", { className: "mgn-editor__list", attrs: { "aria-label": "Recent labels" } });
  el.append(input, msg, list);
  applyTheme(el, resolveTheme(root, theme));
  root.append(el);
  const place = () => {
    if (!anchor || !anchor.isConnected) return;
    const r = rectIn(root, anchor);
    const o = root.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const top0 = root.scrollTop || 0;
    const left0 = root.scrollLeft || 0;
    const winH = win?.innerHeight ? win.innerHeight - o.top : Infinity;
    const winW = win?.innerWidth ? win.innerWidth - o.left : Infinity;
    const visH = Math.min(root.clientHeight || o.height || Infinity, winH);
    const visW = Math.min(root.clientWidth || o.width || Infinity, winW);
    let top = r.y + r.h + 4;
    if (box.height && top + box.height > top0 + visH && r.y - 4 - box.height >= top0) top = r.y - 4 - box.height;
    let left = r.x;
    if (box.width && left + box.width > left0 + visW) left = Math.max(left0 + 4, left0 + visW - box.width - 4);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.classList.toggle("mgn-editor--above", top < r.y);
  };
  let options = [];
  let active = -1;
  let closed = false;
  let blurTimer = null;
  const renderOptions = () => {
    const typed = input.value === value ? "" : input.value;
    options = filterSuggestions(suggestions, typed, { exclude: value });
    list.textContent = "";
    active = Math.min(active, options.length - 1);
    options.forEach((label, i) => {
      const li = make(doc, "li");
      const b = button(doc, "mgn-editor__option", `Use label ${label}`, label);
      b.setAttribute("data-index", String(i));
      if (i === active) {
        b.classList.add("mgn-editor__option--active");
        b.setAttribute("aria-current", "true");
      }
      li.append(b);
      list.append(li);
    });
    list.hidden = options.length === 0;
    place();
  };
  const validate = (candidate) => {
    const result = check(candidate);
    const bad = !result || !result.ok;
    input.setAttribute("aria-invalid", bad ? "true" : "false");
    msg.textContent = bad ? LABEL_MESSAGES[result?.reason] || String(result?.reason || "Not a valid label.") : "";
    return bad ? null : result.label ?? String(candidate).trim();
  };
  const finish = () => {
    closed = true;
    if (blurTimer != null) win.clearTimeout(blurTimer);
    bag.clear();
    el.remove();
    if (editors.get(root) === api) editors.delete(root);
    if (returnTo && returnTo.isConnected && returnTo.focus) returnTo.focus({ preventScroll: true });
  };
  const commit = (candidate) => {
    if (closed) return false;
    const label = validate(candidate);
    if (label == null) {
      input.focus();
      return false;
    }
    finish();
    onCommit?.(label);
    return true;
  };
  const cancel = () => {
    if (closed) return;
    finish();
    onCancel?.();
  };
  bag.on(input, "input", () => {
    active = -1;
    renderOptions();
    if (input.getAttribute("aria-invalid") === "true") validate(input.value);
  });
  bag.on(input, "keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      commit(active >= 0 ? options[active] : input.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!options.length) return;
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const slots = options.length + 1;
      active = (active + 1 + step + slots) % slots - 1;
      renderOptions();
    }
  });
  bag.on(list, "pointerdown", (e) => e.preventDefault());
  bag.on(list, "click", (e) => {
    const b = e.target.closest?.(".mgn-editor__option");
    if (b) commit(options[Number(b.getAttribute("data-index"))]);
  });
  bag.on(list, "keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  });
  bag.on(el, "focusout", () => {
    if (blurTimer != null) win.clearTimeout(blurTimer);
    blurTimer = win.setTimeout(() => {
      blurTimer = null;
      if (closed) return;
      if (doc.hasFocus && !doc.hasFocus()) return;
      if (!el.contains(doc.activeElement)) cancel();
    }, 0);
  });
  for (const type of ["pointerdown", "mousedown", "click"]) bag.on(el, type, (e) => e.stopPropagation());
  stopKeys(bag, el);
  renderOptions();
  input.focus({ preventScroll: true });
  input.select?.();
  const api = {
    ok: true,
    element: el,
    input,
    commit: () => commit(input.value),
    cancel,
    close: cancel,
    get open() {
      return !closed;
    },
    destroy: () => {
      if (!closed) finish();
    }
  };
  editors.set(root, api);
  return api;
}

// src/kit/pick.js
var HELP = "Click highlights to link this note. Enter or Done to finish, Escape to cancel.";
function createPick({
  root,
  owner,
  theme,
  barParent,
  isLinked,
  describe,
  onFinish,
  onCancel,
  onChange
} = {}) {
  const allowed = checkMount(root, owner);
  if (!allowed.ok) return allowed;
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const bag = listenerBag();
  let offEscape = null;
  const dock = make(doc, "div", { className: "mgn-root mgn-pick-dock" });
  const bar = make(doc, "div", { className: "mgn-pick-bar", attrs: { role: "group", "aria-label": "Pick mode" } });
  const text = make(doc, "span", { className: "mgn-pick-bar__text", text: HELP });
  const count = make(doc, "span", { className: "mgn-pick-bar__count" });
  const done = button(doc, "mgn-pick-bar__done", "Done: link the picked highlights", "Done");
  const stop = button(doc, "mgn-pick-bar__cancel", "Cancel pick mode", "Cancel");
  bar.append(text, count, done, stop);
  bar.hidden = true;
  const live = make(doc, "div", { className: "mgn-sr", attrs: { role: "status", "aria-live": "polite" } });
  dock.append(bar, live);
  applyTheme(dock, resolveTheme(root, theme));
  const parent = barParent || root;
  parent.insertBefore(dock, parent.firstChild || null);
  const state = { active: false, noteId: null, picks: [] };
  let returnTo = null;
  const announce = (message) => {
    live.textContent = "";
    live.textContent = message;
  };
  const emit = () => onChange?.({ active: state.active, noteId: state.noteId, picks: [...state.picks] });
  const nameOf2 = (anchorId2) => describe && describe(anchorId2) || "highlight";
  const renderCount = () => {
    const n = state.picks.length;
    count.textContent = n ? `${n} picked` : "";
  };
  const end = () => {
    state.active = false;
    state.picks = [];
    bar.hidden = true;
    dock.classList.remove("mgn-pick-dock--on");
    offEscape?.();
    offEscape = null;
    const target = returnTo;
    returnTo = null;
    if (target && target.isConnected && target.focus && bar.contains(doc.activeElement)) target.focus({ preventScroll: true });
  };
  const api = {
    ok: true,
    element: dock,
    get active() {
      return state.active;
    },
    get noteId() {
      return state.noteId;
    },
    get picks() {
      return [...state.picks];
    },
    stateOf(anchorId2) {
      if (!state.active) return null;
      if (state.picks.includes(anchorId2)) return "picked";
      if (isLinked?.(state.noteId, anchorId2)) return "linked";
      return null;
    },
    start(noteId) {
      if (noteId == null) return { ok: false, reason: "no-note" };
      if (state.active) api.cancel();
      const focused = doc.activeElement;
      returnTo = focused && focused !== doc.body ? focused : null;
      state.active = true;
      state.noteId = noteId;
      state.picks = [];
      bar.hidden = false;
      dock.classList.add("mgn-pick-dock--on");
      renderCount();
      offEscape = bag.on(win, "keydown", (e) => {
        if (e.key !== "Escape") return;
        if (e.target?.closest?.(".mgn-editor")) return;
        e.preventDefault();
        e.stopPropagation();
        api.cancel();
      }, true);
      done.focus({ preventScroll: true });
      announce(`Pick mode. ${HELP}`);
      emit();
      return { ok: true };
    },
    offer(anchorId2) {
      if (!state.active) return { ok: false, reason: "inactive" };
      if (anchorId2 == null) return { ok: false, reason: "no-anchor" };
      if (isLinked?.(state.noteId, anchorId2)) {
        announce(`Already linked: ${nameOf2(anchorId2)}.`);
        done.focus({ preventScroll: true });
        return { ok: false, reason: "linked" };
      }
      const at = state.picks.indexOf(anchorId2);
      if (at >= 0) state.picks.splice(at, 1);
      else state.picks.push(anchorId2);
      renderCount();
      announce(at >= 0 ? `Removed ${nameOf2(anchorId2)}.` : `Picked ${nameOf2(anchorId2)}. ${state.picks.length} picked.`);
      done.focus({ preventScroll: true });
      emit();
      return { ok: true, picked: at < 0 };
    },
    finish() {
      if (!state.active) return { ok: false, reason: "inactive" };
      const noteId = state.noteId;
      const picks = [...state.picks];
      end();
      announce(picks.length ? `Linked ${picks.length}.` : "Nothing picked.");
      emit();
      onFinish?.(noteId, picks);
      return { ok: true, noteId, picks };
    },
    cancel() {
      if (!state.active) return { ok: false, reason: "inactive" };
      const noteId = state.noteId;
      end();
      announce("Pick mode cancelled.");
      emit();
      onCancel?.(noteId);
      return { ok: true, noteId };
    },
    refreshTheme(explicit) {
      applyTheme(dock, resolveTheme(root, explicit ?? theme));
    },
    destroy() {
      if (state.active) end();
      bag.clear();
      dock.remove();
    }
  };
  bag.on(done, "click", (e) => {
    e.stopPropagation();
    api.finish();
  });
  bag.on(stop, "click", (e) => {
    e.stopPropagation();
    api.cancel();
  });
  for (const type of ["pointerdown", "mousedown"]) bag.on(dock, type, (e) => e.stopPropagation());
  stopKeys(bag, dock);
  return api;
}

// src/page/overlay.js
var OWNER = "roam-margin-notes";
var TOAST_MS = 3200;
function createOverlay(doc, { owner = OWNER } = {}) {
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
      timer = message ? win.setTimeout(() => {
        timer = null;
        toast.classList.remove("rmn-toast--on");
        toast.textContent = "";
      }, TOAST_MS) : null;
    },
    get message() {
      return toast.textContent;
    },
    destroy() {
      if (timer != null) win.clearTimeout(timer);
      timer = null;
      unmark();
      root.remove();
    }
  };
}

// src/page/settings.js
var KEYS = {
  label: "default-label",
  wrap: "wrap-selection",
  side: "side-view-on-note",
  fold: "fold-link-lines",
  hover: "lines-on-hover"
};
var flag = (value) => value !== false && value !== "false";
function readSettings(extensionAPI) {
  const get = (key) => {
    try {
      return extensionAPI?.settings?.get?.(key) ?? null;
    } catch {
      return null;
    }
  };
  const label = get(KEYS.label);
  return {
    label: typeof label === "string" && label.trim() ? label.trim() : DEFAULT_LABEL,
    wrap: flag(get(KEYS.wrap)),
    side: flag(get(KEYS.side)),
    fold: flag(get(KEYS.fold)),
    hover: flag(get(KEYS.hover))
  };
}
var TAB_TITLE = "Margin Notes";
function panelConfig(onChange = () => {
}) {
  const sw = (id, name, description) => ({ id, name, description, action: { type: "switch", onChange: () => onChange(id) } });
  return {
    tabTitle: TAB_TITLE,
    settings: [
      { id: KEYS.label, name: "Default label", description: `Label of a new link (no colons). Empty: "${DEFAULT_LABEL}".`, action: { type: "input", placeholder: DEFAULT_LABEL, onChange: () => onChange(KEYS.label) } },
      sw(KEYS.wrap, "Wrap the selection as a highlight", "Note on selection and pick mode put ^^ ^^ around selected words."),
      sw(KEYS.side, "Side view when a note is made", "The block gets Roam's Side view so the note sits beside it."),
      sw(KEYS.fold, "Fold link lines under a note", "A new note is folded so its label:: lines stay out of the way."),
      sw(KEYS.hover, "Lines on hover", "Hovering a chip or a highlight with notes draws lines to them.")
    ]
  };
}
async function seedDefaults(extensionAPI) {
  const s = extensionAPI?.settings;
  if (!s?.set || s.canSet === false) return [];
  const seeded = [];
  for (const id of [KEYS.wrap, KEYS.side, KEYS.fold, KEYS.hover]) {
    let value = null;
    try {
      value = s.get(id);
    } catch {
      value = null;
    }
    if (value == null) {
      await s.set(id, true);
      seeded.push(id);
    }
  }
  return seeded;
}

// src/page/dom.js
var BLOCK_SEL = ".roam-block-container";
var UID_ATTR = "data-block-uid";
var INPUT_PREFIX = "block-input-";
var hasClass = (el, name) => !!el && el.nodeType === 1 && el.classList.contains(name);
function all(doc, selector) {
  const scope = doc?.body || doc;
  return scope?.querySelectorAll ? [...scope.querySelectorAll(selector)] : [];
}
function blockOf(el) {
  return el?.closest?.(BLOCK_SEL) || null;
}
var uidOf = (container) => container?.getAttribute?.(UID_ATTR) || null;
function rowOf(container) {
  for (const c of container?.children || []) if (hasClass(c, "rm-block-main")) return c;
  return null;
}
function inputOf(container) {
  const row = rowOf(container);
  if (!row) return null;
  for (const c of row.children) {
    if (hasClass(c, "rm-block__input")) return c;
    if (hasClass(c, "rm-autocomplete__wrapper")) {
      for (const k of c.children) if (hasClass(k, "rm-block__input")) return k;
    }
  }
  return null;
}
var isView = (input) => hasClass(input, "rm-block__input--view") || !!input && input.localName !== "textarea" && hasClass(input, "rm-block__input");
function windowIdOf(input, uid) {
  const id = input?.id || "";
  if (!id.startsWith(INPUT_PREFIX) || !uid || !id.endsWith(`-${uid}`)) return null;
  return id.slice(INPUT_PREFIX.length, id.length - uid.length - 1) || null;
}
function containersOf(doc, uid) {
  if (!uid || !/^[\w-]+$/.test(uid)) return [];
  return all(doc, `${BLOCK_SEL}[${UID_ATTR}="${uid}"]`);
}
function editorOf(doc, uid) {
  for (const c of containersOf(doc, uid)) {
    const input = inputOf(c);
    if (input && input.localName === "textarea") return input;
  }
  return null;
}
function highlightsIn(input, quote) {
  if (!input || quote == null) return [];
  const q = normText(quote);
  return [...input.querySelectorAll(".rm-highlight")].filter((el) => normText(el.textContent) === q);
}
function toRect(r) {
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}
function visibleRect(el, view) {
  if (!el?.getBoundingClientRect) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  if (view && (r.bottom < 0 || r.top > view.h || r.right < 0 || r.left > view.w)) return null;
  return toRect(r);
}
function lineRects(el, view) {
  if (!el?.getClientRects) {
    const one = visibleRect(el, view);
    return one ? [one] : [];
  }
  const out = [];
  for (const r of el.getClientRects()) {
    if (!r.width && !r.height) continue;
    if (view && (r.bottom < 0 || r.top > view.h || r.right < 0 || r.left > view.w)) continue;
    out.push(toRect(r));
  }
  if (!out.length) {
    const one = visibleRect(el, view);
    if (one) out.push(one);
  }
  return out;
}
function viewport(doc) {
  const win = doc.defaultView;
  return { w: win?.innerWidth || doc.documentElement?.clientWidth || 0, h: win?.innerHeight || doc.documentElement?.clientHeight || 0 };
}
function currentBlock(roam, doc) {
  const focused = roam?.ui?.getFocusedBlock?.();
  if (focused?.["block-uid"]) return { uid: focused["block-uid"], windowId: focused["window-id"] || null };
  const selected = selectedUids(roam, doc);
  if (selected.length) return { uid: selected[0], windowId: null };
  const c = blockOf(doc.activeElement);
  return c ? { uid: uidOf(c), windowId: windowIdOf(inputOf(c), uidOf(c)) } : null;
}
function selectedUids(roam, doc) {
  let uids = [];
  try {
    uids = roam?.ui?.individualMultiselect?.getSelectedUids?.() || [];
  } catch {
    uids = [];
  }
  if (uids.length) return uids;
  const out = [];
  for (const c of all(doc, ".block-highlight-blue")) {
    const b = hasClass(c, "roam-block-container") ? c : blockOf(c);
    const uid = uidOf(b);
    if (uid && !out.includes(uid)) out.push(uid);
  }
  return out;
}

// src/page/plans.js
var REFUSALS = {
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
  "kept-both": "The new label was added, but the old link could not be removed: the note now has both. Remove the old one."
};
var LABEL_REFUSALS = {
  empty: "A label cannot be empty.",
  "line-break": "A label must be one line.",
  "has-colons": "A label cannot contain a colon.",
  "too-long": "A label can be 60 characters at most.",
  reserved: "That label is a reserved name.",
  "pass-through": "That label is a pass-through name, like roam/meta.",
  invalid: "Roam would not read that label as an attribute name."
};
function refusalText(reason, { label = false } = {}) {
  if (label && LABEL_REFUSALS[reason]) return LABEL_REFUSALS[reason];
  return REFUSALS[reason] || LABEL_REFUSALS[reason] || `Not done (${reason}).`;
}
function usableLabel(label, passThrough = []) {
  const c = checkLabel(typeof label === "string" ? label : "", { passThrough });
  return c.ok ? c.label : DEFAULT_LABEL;
}
function selectionQuote(string, start, end, { wrap = true } = {}) {
  const s = typeof string === "string" ? string : "";
  if (!Number.isInteger(start) || !Number.isInteger(end) || start === end) return { ok: true, quote: null, string: null };
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  if (!s.slice(a, b).trim()) return { ok: true, quote: null, string: null };
  for (const sp2 of spansOf(s)) {
    if (a >= sp2.start && b <= sp2.end) return { ok: true, quote: sp2.text, string: null };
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
function quoteInRendered(string, quote, occurrence = 0, { wrap = true } = {}) {
  const q = normText(quote);
  if (!q) return { ok: false, reason: "empty" };
  const spans = spansOf(string);
  const whole = matchSpan(spans, q);
  if (whole >= 0) return { ok: true, quote: spans[whole].text, string: null };
  if (!wrap) return { ok: true, quote: q, string: null };
  const w = wrapSpan(string, { quote, occurrence });
  if (!w.ok) {
    const inside = w.reason === "already-highlighted" ? spans.find((sp2) => normText(sp2.text).includes(q)) : null;
    return inside ? { ok: true, quote: inside.text, string: null } : { ok: false, reason: w.reason };
  }
  const sp = spansOf(w.string).find((x) => x.start === w.start);
  return { ok: true, quote: sp ? sp.text : q, string: w.string };
}
function planNoteOnSelection({ blockUid, string, start = null, end = null, wrap = true, label = DEFAULT_LABEL, newUid, passThrough = [] }) {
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
function planLinkSelected({ uids, label = DEFAULT_LABEL, newUid, passThrough = [] }) {
  const list = [...new Set((uids || []).filter((u) => typeof u === "string" && u))];
  if (list.length < 2) return { ok: false, reason: "need-two", ops: [] };
  const [first2, ...rest] = list;
  const noteUid = newUid();
  const ops = [{ op: "create", uid: noteUid, parent: first2, order: "last", string: "" }];
  let tree = { uid: noteUid, string: "", children: [] };
  const name = usableLabel(label, passThrough);
  for (const target of rest) {
    const plan = planLink(tree, { target, label: name, newUid, passThrough });
    if (!plan.ok) return { ok: false, reason: plan.reason, ops: [] };
    ops.push(...plan.ops);
    tree = applyOps(tree, plan.ops);
  }
  return { ok: true, noteUid, parent: first2, ops };
}

// src/page/link-pick.js
var MOUSE = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"];
function selectionIn(doc) {
  const sel = doc.defaultView?.getSelection?.();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const startBlock = blockOf(range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentNode);
  const endBlock = blockOf(range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentNode);
  if (!startBlock || startBlock !== endBlock) return null;
  const input = inputOf(startBlock);
  if (!input || !isView(input) || !input.contains(range.startContainer)) return null;
  const text = sel.toString();
  if (!text.trim()) return null;
  const before = doc.createRange();
  before.setStart(input, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const head = before.toString();
  const full = input.textContent;
  let occurrence = 0;
  for (let at = full.indexOf(text); at >= 0 && at < head.length; at = full.indexOf(text, at + 1)) occurrence += 1;
  return { uid: uidOf(startBlock), text, occurrence, container: startBlock, rects: [...range.getClientRects()].map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })) };
}
function planPicks(items, { blockString, wrap = true }) {
  const strings = /* @__PURE__ */ new Map();
  const words = /* @__PURE__ */ new Map();
  const quotes = [];
  for (const item of items) {
    if (!item.rendered) {
      quotes.push(item.quote ?? null);
      continue;
    }
    const before = strings.has(item.target) ? strings.get(item.target) : blockString(item.target);
    const r = quoteInRendered(before, item.rendered.text, item.rendered.occurrence, { wrap });
    if (!r.ok) return { ok: false, reason: r.reason };
    quotes.push(r.quote);
    if (r.string != null && r.string !== before) {
      strings.set(item.target, r.string);
      words.set(item.target, [...words.get(item.target) || [], r.quote]);
    }
  }
  const wraps = [...strings].map(([uid, string]) => ({ op: "update", uid, string, words: words.get(uid) }));
  return { ok: true, quotes, wraps };
}
function partialText(done, wraps) {
  const wrapped = wraps.filter((w) => done.some((op) => op.op === "update" && op.uid === w.uid && op.string === w.string));
  const linked = done.length - wrapped.length;
  if (!done.length) return "Linking failed. Nothing was written.";
  const words = wrapped.flatMap((w) => w.words || []).map((q) => `"${q}"`).join(", ");
  if (!linked) return `Linking failed after ${words} ${wrapped.length > 1 || (wrapped[0]?.words?.length || 0) > 1 ? "were" : "was"} highlighted. No link was made.`;
  if (!wrapped.length) return "Linking failed part way. Some links were made, not all.";
  return `Linking failed part way. ${words} highlighted; some links were made, not all.`;
}
function createLinkPick({ doc, overlay, data, owner, settings, toast, blockString, onLinked }) {
  const win = doc.defaultView;
  let session = null;
  const end = () => {
    if (!session) return;
    const s = session;
    session = null;
    for (const off of s.offs.splice(0)) off();
    s.connectors.destroy();
    s.pick.destroy();
    if (s.returnTo?.isConnected && s.returnTo.focus) s.returnTo.focus({ preventScroll: true });
  };
  function anchorFromClick(target, s) {
    const container = blockOf(target);
    const uid = uidOf(container);
    if (!uid) return null;
    if (uid === s.noteUid || containersOf(doc, s.noteUid).some((n) => n.contains(container))) return { refused: "self" };
    const hl = target.closest?.(".rm-highlight");
    const input = inputOf(container);
    if (hl && input && input.contains(hl)) {
      const string = blockString(uid);
      const spans = spansOf(string);
      const i = matchSpan(spans, hl.textContent);
      const quote = i >= 0 ? spans[i].text : normText(hl.textContent);
      return { id: anchorId(uid, quote), target: uid, quote, name: `"${quote}"`, el: hl };
    }
    return { id: anchorId(uid, null), target: uid, quote: null, name: "the block", el: input || container };
  }
  function draw() {
    const s = session;
    if (!s) return;
    const view = viewport(doc);
    const marks = [];
    for (const link of s.links) {
      for (const c of containersOf(doc, link.target)) {
        const input = inputOf(c);
        const els = link.quote ? highlightsIn(input, link.quote) : [input];
        for (const el of els) for (const rect of lineRects(el, view)) marks.push({ rect, kind: "linked" });
      }
    }
    const pairs = [];
    const noteRect = containersOf(doc, s.noteUid).map((c) => visibleRect(inputOf(c) || c, view)).find(Boolean);
    for (const id of s.pick.picks) {
      const p = s.anchors.get(id);
      const rects = p?.rects || (p?.el ? lineRects(p.el, view) : []);
      for (const rect of rects) marks.push({ rect, kind: "picked" });
      if (noteRect && rects[0]) pairs.push({ from: noteRect, to: rects[0] });
    }
    s.connectors.mark(marks);
    s.connectors.showPairs(pairs, { key: "pick", kind: "pick" });
  }
  async function finish(noteUid, ids, s) {
    const items = ids.map((id) => s.anchors.get(id)).filter(Boolean);
    if (!items.length) return;
    const label = usableLabel(settings().label, data.passThrough());
    const plan = planPicks(items, { blockString, wrap: settings().wrap });
    if (!plan.ok) {
      toast(refusalText(plan.reason));
      return;
    }
    const wraps = plan.wraps.map(({ op, uid, string }) => ({ op, uid, string }));
    let result;
    try {
      result = await data.linkMany(noteUid, items.map((i, k) => ({ target: i.target, quote: plan.quotes[k], label })), { first: wraps });
    } catch (error) {
      console.error("[roam-margin-notes] pick mode write failed", error);
      toast(partialText(error?.done || [], plan.wraps));
      return;
    }
    if (!result.ok) toast(refusalText(result.reason));
    else onLinked?.(noteUid, result);
  }
  function start(noteUid) {
    end();
    if (!noteUid) {
      toast(refusalText("no-block"));
      return { ok: false, reason: "no-block" };
    }
    const offs = [];
    const s = { noteUid, offs, anchors: /* @__PURE__ */ new Map(), links: data.linksOf(noteUid) };
    const linked = new Set(s.links.map((l) => anchorId(l.target, l.quote)));
    const pick = createPick({
      root: overlay.root,
      owner,
      isLinked: (_note, id) => linked.has(id),
      describe: (id) => s.anchors.get(id)?.name || "highlight",
      onChange: () => draw(),
      onFinish: (note, ids) => {
        const snapshot = s;
        end();
        void finish(note, ids, snapshot).catch((e) => {
          console.error(e);
          toast("Linking failed.");
        });
      },
      onCancel: () => end()
    });
    if (!pick.ok) {
      toast("Another extension owns this view.");
      return pick;
    }
    s.pick = pick;
    s.connectors = createConnectors(overlay.root, { owner });
    session = s;
    const inOverlay = (t) => overlay.root.contains(t);
    const onMouse = (e) => {
      const t = e.target;
      if (!session || inOverlay(t)) return;
      const container = blockOf(t);
      if (!container) return;
      const other = ownerOf(container);
      if (other && other !== owner) return;
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (e.type === "dblclick") e.preventDefault();
      if (e.type !== "click") return;
      if (selectionIn(doc)) return;
      const a = anchorFromClick(t, s);
      if (!a) return;
      if (a.refused) {
        toast(refusalText(a.refused));
        return;
      }
      s.anchors.set(a.id, a);
      pick.offer(a.id);
    };
    for (const type of MOUSE) {
      win.addEventListener(type, onMouse, true);
      offs.push(() => win.removeEventListener(type, onMouse, true));
    }
    const onKey = (e) => {
      if (!session || e.key !== "Enter" || e.target?.closest?.(".mgn-editor")) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      const sel = selectionIn(doc);
      if (sel && sel.uid !== s.noteUid) {
        const id = `${sel.uid}~sel${sel.occurrence}:${normText(sel.text)}`;
        s.anchors.set(id, { id, target: sel.uid, quote: null, name: `"${normText(sel.text)}"`, rendered: { text: sel.text, occurrence: sel.occurrence }, rects: sel.rects });
        if (!pick.picks.includes(id)) pick.offer(id);
        doc.defaultView.getSelection?.()?.removeAllRanges?.();
      }
      pick.finish();
    };
    win.addEventListener("keydown", onKey, true);
    offs.push(() => win.removeEventListener("keydown", onKey, true));
    let frame2 = null;
    const onScroll = () => {
      if (frame2 != null) return;
      frame2 = win.requestAnimationFrame(() => {
        frame2 = null;
        draw();
      });
    };
    doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
    offs.push(() => {
      doc.removeEventListener("scroll", onScroll, { capture: true, passive: true });
      if (frame2 != null) win.cancelAnimationFrame(frame2);
    });
    const active = doc.activeElement;
    s.returnTo = (active && active.localName === "textarea" && !overlay.root.contains(active) ? active : null) || editorOf(doc, noteUid);
    active?.blur?.();
    pick.start(noteUid);
    draw();
    return { ok: true };
  }
  return {
    start,
    cancel: () => session?.pick.cancel(),
    get active() {
      return !!session;
    },
    get state() {
      return session ? { noteUid: session.noteUid, picks: session.pick.picks } : null;
    },
    offerElement(el) {
      if (!session) return { ok: false, reason: "inactive" };
      const a = anchorFromClick(el, session);
      if (!a || a.refused) return { ok: false, reason: a?.refused || "no-anchor" };
      session.anchors.set(a.id, a);
      return session.pick.offer(a.id);
    },
    destroy: end
  };
}

// src/page/actions.js
var sleep = (_win, ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms));
function createActions({ roam, doc, data, settings, toast, linkPick, onWrote }) {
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
  async function leaveEditor(textarea) {
    if (!textarea) return;
    textarea.blur();
    await sleep(win, 60);
  }
  async function noteOnSelection(context = {}) {
    const here = context.uid ? { uid: context.uid, windowId: context.windowId || null } : currentBlock(roam, doc);
    if (!here?.uid) {
      toast(refusalText("no-block"));
      return { ok: false, reason: "no-block" };
    }
    const s = settings();
    const textarea = editorOf(doc, here.uid);
    const block = host.block(here.uid);
    if (!block) {
      toast(refusalText("no-block"));
      return { ok: false, reason: "no-block" };
    }
    const string = textarea ? textarea.value : block.string;
    const start = context.start ?? (textarea ? textarea.selectionStart : null);
    const end = context.end ?? (textarea ? textarea.selectionEnd : null);
    const plan = planNoteOnSelection({ blockUid: here.uid, string, start, end, wrap: s.wrap, label: s.label, newUid: host.newUid, passThrough: data.passThrough() });
    if (!plan.ok) {
      toast(refusalText(plan.reason));
      return plan;
    }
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
    if (!plan.ok) {
      toast(refusalText(plan.reason));
      return plan;
    }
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

// src/page/colors.js
var PDF_COLORS = {
  yellow: "#ffea85",
  red: "#f8b6a8",
  green: "#a7e8c8",
  blue: "#c3effc",
  purple: "#eadbf6",
  orange: "#facd9a"
};
var PDF_TAG = /(?:^|\s)#(?:\[\[)?h\/([a-z]+)(?:\]\])?(?=\s|$)/i;
function pdfColorOf(string) {
  const m = typeof string === "string" ? PDF_TAG.exec(string) : null;
  return m ? PDF_COLORS[m[1].toLowerCase()] || null : null;
}
function stripPdfTag(string) {
  return typeof string === "string" ? string.replace(/(^|\s)#(?:\[\[)?h\/[a-z]+(?:\]\])?(?=\s|$)/gi, "$1").trim() : "";
}
function renderedPdfColor(input) {
  const icon = input?.querySelector?.(".rm-pdf-highlight-color-icon");
  const v = icon?.style?.getPropertyValue?.("--rm-highlight-color");
  return v ? v.trim() : null;
}
function highlightColor(string, quote) {
  const pdf = pdfColorOf(string);
  if (pdf) return pdf;
  if (quote == null) return null;
  const spans = spansOf(string);
  let i = matchSpan(spans, quote);
  if (i < 0) {
    const q = normText(quote);
    i = spans.findIndex((sp) => normText(sp.text).includes(q));
  }
  const color = i >= 0 ? spans[i].color : null;
  return color && /^[a-z]+$/.test(color) ? color : null;
}

// src/page/decorate.js
var HOST_CLASS = "rmn-chiphost";
var ANCESTORS = 4;
var PREVIEW_WORDS = 6;
var RECENT_MAX = 12;
function firstWords(string, n = PREVIEW_WORDS) {
  const words = visibleText(stripPdfTag(string || "")).text.replace(/\s+/g, " ").trim().split(" ");
  return words.length > n ? `${words.slice(0, n).join(" ")}…` : words.join(" ");
}
var mayHoldLinks = (probe) => !!probe && (probe.attrKids || isNoteParent(probe.parent));
var byClass = (node, name) => node.getElementsByClassName ? node.getElementsByClassName(name) : node.querySelectorAll ? node.querySelectorAll(`.${name}`) : [];
function containersIn(node, out) {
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
function createDecorator({
  doc,
  data,
  overlay,
  owner,
  roam = null,
  toast = () => {
  },
  onHover = null,
  observe = true
} = {}) {
  const host = data.host;
  const hosts = /* @__PURE__ */ new Map();
  const known = /* @__PURE__ */ new Map();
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
    if (text === void 0) {
      text = host.text ? host.text(link.target) : host.block(link.target)?.string ?? null;
      cache.set(link.target, text);
    }
    if (text == null) return { missing: true };
    return { text: link.quote != null ? link.quote : firstWords(text) };
  };
  function suggestions() {
    const out = [];
    const add = (l) => {
      if (l && !out.includes(l)) out.push(l);
    };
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
      onCancel: () => {
        editor = null;
      }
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
  function chipOf(rec, link) {
    const list = rec.chips?.element?.firstChild;
    const want = linkKey(link);
    const seen = /* @__PURE__ */ new Set();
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
  function paint(rec, cache) {
    const list = rec.chips.element.firstChild;
    const seen = /* @__PURE__ */ new Set();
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
  function hostEvents(el, rec) {
    const fixedOf = (e) => {
      const f = e.target?.closest?.(".mgn-chip__label--fixed");
      return f && el.contains(f) ? f : null;
    };
    const linkOfChip = (chip) => {
      const list = chip?.parentNode;
      if (!list) return null;
      const idx = [...list.children].indexOf(chip);
      const seen = /* @__PURE__ */ new Set();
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
      onUnlink: (link) => {
        void unlink(rec.uid, link);
      },
      onOpen: (link) => {
        const s = shift;
        shift = false;
        open(link, s);
      },
      onHover: (link) => onHover?.(rec.uid, link, link ? chipOf(rec, link) : null)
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
  function decorate(uids, { probe = true } = {}) {
    if (destroyed || !uids.length) return;
    const cache = /* @__PURE__ */ new Map();
    let notes = uids;
    if (probe && host.probe) {
      const found = host.probe(uids);
      notes = uids.filter((u, i) => mayHoldLinks(found[i]) || known.has(u));
    }
    for (const uid of notes) render(uid, data.linksOf(uid), cache);
  }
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
        if (!found) found = /* @__PURE__ */ new Set();
        containersIn(n, found);
      }
    }
    if (!found || !found.size) return;
    const uids = [];
    const above = /* @__PURE__ */ new Set();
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
  function scan2() {
    const found = /* @__PURE__ */ new Set();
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
      scan2();
      return api;
    },
    handle,
    scan: scan2,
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
    }
  };
  return api;
}

// src/page/hover.js
var POPOVER_MS = 450;
var CLOSE_MS = 250;
var POP_W = 320;
function typing(doc, root) {
  const a = doc.activeElement;
  if (!a || a === doc.body || root && root.contains(a)) return false;
  const tag = a.localName;
  return tag === "textarea" || tag === "input" || a.isContentEditable === true;
}
function anchorGroups(doc, target, quote, view = viewport(doc)) {
  const out = [];
  for (const c of containersOf(doc, target)) {
    const input = inputOf(c);
    if (!input || !isView(input)) continue;
    if (quote != null) {
      const els = highlightsIn(input, quote);
      if (els.length) {
        for (const el of els) {
          const g = lineRects(el, view);
          if (g.length) out.push(g);
        }
        continue;
      }
    }
    const r = visibleRect(input, view);
    if (r) out.push([r]);
  }
  return out;
}
function pdfHighlightView(input) {
  if (!input?.querySelectorAll) return false;
  for (const el of input.querySelectorAll(".rm-block-highlight-view, .rm-pdf-highlight-color-icon")) {
    if (!el.closest(".rm-block-ref")) return true;
  }
  return false;
}
function noteRects(doc, noteUid, view = viewport(doc)) {
  const out = [];
  for (const c of containersOf(doc, noteUid)) {
    const r = visibleRect(inputOf(c) || c, view);
    if (r) out.push(r);
  }
  return out;
}
function createHover({ doc, data, overlay, owner, roam = null, settings = () => ({ hover: true }), linksShown = () => null }) {
  const win = doc.defaultView;
  const root = overlay.root;
  const hover = createConnectors(root, { owner });
  const all2 = createConnectors(root, { owner });
  const cache = /* @__PURE__ */ new Map();
  let showing = false;
  let current = null;
  let pop = null;
  let popTimer = null;
  let closeTimer = null;
  let frame2 = null;
  let scrollOn = false;
  let destroyed = false;
  const linesOn = () => settings().hover !== false;
  const notesAt = (uid, quote) => {
    const id = anchorId(uid, quote);
    if (!cache.has(id)) cache.set(id, data.notesFor(uid, quote === null ? void 0 : quote));
    return cache.get(id);
  };
  function drawChip({ noteUid, link, chip }) {
    const view = viewport(doc);
    const groups = anchorGroups(doc, link.target, link.quote, view);
    const from = chip && visibleRect(chip, view) || noteRects(doc, noteUid, view)[0];
    hover.mark(link.quote != null ? groups.flat().map((rect) => ({ rect, kind: "linked" })) : []);
    if (from) hover.showPairs(groups.map((g) => ({ from, to: g[0] })), { key: "chip" });
  }
  function drawAnchor({ uid, quote, el }) {
    const view = viewport(doc);
    const from = el && lineRects(el, view) || [];
    if (!from.length) return;
    const pairs = [];
    for (const { note } of notesAt(uid, quote)) for (const r of noteRects(doc, note, view)) pairs.push({ from: r, to: from[0] });
    hover.mark(quote != null ? from.map((rect) => ({ rect, kind: "linked" })) : []);
    hover.showPairs(pairs, { key: "anchor" });
  }
  function drawAll() {
    if (!showing) return;
    const view = viewport(doc);
    const pairs = [];
    const marks = [];
    const done = /* @__PURE__ */ new Set();
    for (const host of doc.body.querySelectorAll(".rmn-chiphost")) {
      const c = blockOf(host);
      const noteUid = uidOf(c);
      if (!noteUid || done.has(noteUid)) continue;
      done.add(noteUid);
      const from = noteRects(doc, noteUid, view);
      if (!from.length) continue;
      for (const link of linksShown(noteUid) || []) {
        const groups = anchorGroups(doc, link.target, link.quote, view);
        if (link.quote != null) for (const rect of groups.flat()) marks.push({ rect, kind: "linked" });
        for (const g of groups) pairs.push({ from: from[0], to: g[0] });
      }
    }
    all2.mark(marks);
    all2.showPairs(pairs, { key: "all", kind: "hover" });
  }
  function redraw() {
    if (destroyed) return;
    if (current && !typing(doc, root) && linesOn()) {
      if (current.kind === "chip") drawChip(current);
      else drawAnchor(current);
    }
    drawAll();
  }
  const onScroll = () => {
    if (frame2 != null) return;
    frame2 = win.requestAnimationFrame(() => {
      frame2 = null;
      redraw();
    });
  };
  function scrollListen(on) {
    if (on === scrollOn) return;
    scrollOn = on;
    if (on) doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
    else {
      doc.removeEventListener("scroll", onScroll, { capture: true, passive: true });
      if (frame2 != null) win.cancelAnimationFrame(frame2);
      frame2 = null;
    }
  }
  const syncScroll = () => scrollListen(showing || !!current);
  function clearHover() {
    current = null;
    cache.clear();
    hover.clear();
    hover.unmark();
    syncScroll();
  }
  function closePop() {
    if (popTimer != null) win.clearTimeout(popTimer);
    if (closeTimer != null) win.clearTimeout(closeTimer);
    popTimer = null;
    closeTimer = null;
    pop?.remove();
    pop = null;
  }
  function openNote(noteUid, inSidebar) {
    closePop();
    const shown = containersOf(doc, noteUid)[0];
    if (!inSidebar && shown?.scrollIntoView) {
      shown.scrollIntoView({ block: "center", behavior: "smooth" });
      return "scrolled";
    }
    void roam?.ui?.rightSidebar?.addWindow?.({ window: { type: "block", "block-uid": noteUid } });
    return "sidebar";
  }
  function openPop(a) {
    closePop();
    const list = notesAt(a.uid, a.quote);
    if (!list.length) return null;
    const el = doc.createElement("div");
    el.className = "mgn-root rmn-pop";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Notes on this highlight");
    applyTheme(el, resolveTheme(a.el || doc.body));
    const ul = doc.createElement("ul");
    ul.className = "rmn-pop__list";
    const seen = /* @__PURE__ */ new Set();
    for (const { note, link } of list) {
      if (seen.has(note)) continue;
      seen.add(note);
      const li = doc.createElement("li");
      li.className = "rmn-pop__item";
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "rmn-pop__note";
      b.setAttribute("data-note", note);
      const text = firstWords(data.host.text ? data.host.text(note) : data.host.block(note)?.string ?? "", 10) || "(empty note)";
      const shown = containersOf(doc, note).length > 0;
      b.setAttribute("title", shown ? "Scroll to this note (Shift: open in the sidebar)" : "Open this note in the sidebar");
      if (link.label) {
        const lab = doc.createElement("span");
        lab.className = "rmn-pop__label";
        lab.textContent = link.label;
        b.append(lab, " ");
      }
      b.append(text);
      li.append(b);
      ul.append(li);
    }
    el.append(ul);
    el.addEventListener("click", (e) => {
      const b = e.target?.closest?.(".rmn-pop__note");
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      openNote(b.getAttribute("data-note"), !!e.shiftKey);
    });
    for (const type of ["pointerdown", "mousedown"]) el.addEventListener(type, (e) => e.stopPropagation());
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closePop();
      }
    });
    el.addEventListener("pointerenter", () => {
      if (closeTimer != null) win.clearTimeout(closeTimer);
      closeTimer = null;
    });
    el.addEventListener("pointerleave", () => scheduleClose());
    const rects = a.el ? lineRects(a.el) : [];
    if (rects.length) {
      const view = viewport(doc);
      const last = rects[rects.length - 1];
      const x = Math.min(...rects.map((r) => r.x));
      const left = view.w ? Math.min(x, view.w - POP_W - 8) : x;
      el.style.left = `${Math.round(Math.max(4, left))}px`;
      el.style.top = `${Math.round(last.y + last.h + 4)}px`;
    }
    root.append(el);
    pop = el;
    return el;
  }
  function scheduleClose() {
    if (closeTimer != null) win.clearTimeout(closeTimer);
    closeTimer = win.setTimeout(() => {
      closeTimer = null;
      closePop();
    }, CLOSE_MS);
  }
  function anchorAt(target) {
    if (!target?.closest || root.contains(target)) return null;
    if (target.closest(".rmn-chiphost")) return null;
    const hl = target.closest(".rm-highlight");
    const container = blockOf(target);
    if (!container) return null;
    const other = ownerOf(container);
    if (other && other !== owner) return null;
    const input = inputOf(container);
    if (!input || !isView(input) || !input.contains(target)) return null;
    const uid = uidOf(container);
    if (hl) return { uid, quote: normText(hl.textContent), el: hl };
    if (!pdfHighlightView(input)) return null;
    const text = data.host.text ? data.host.text(uid) : null;
    if (text && pdfColorOf(text)) return { uid, quote: null, el: input };
    return null;
  }
  const onOver = (e) => {
    if (destroyed || current?.kind === "chip") return;
    const a = anchorAt(e.target);
    if (current?.kind === "anchor" && a && a.el === current.el) return;
    if (!a) {
      if (current?.kind === "anchor") {
        clearHover();
        if (pop) scheduleClose();
        else closePop();
      }
      return;
    }
    if (typing(doc, root)) return;
    if (!notesAt(a.uid, a.quote).length) {
      if (current) clearHover();
      return;
    }
    current = { kind: "anchor", ...a };
    syncScroll();
    if (linesOn()) drawAnchor(current);
    if (popTimer != null) win.clearTimeout(popTimer);
    if (closeTimer != null) {
      win.clearTimeout(closeTimer);
      closeTimer = null;
    }
    popTimer = win.setTimeout(() => {
      popTimer = null;
      if (current?.el === a.el) openPop(a);
    }, POPOVER_MS);
  };
  doc.addEventListener("pointerover", onOver, { passive: true });
  return {
    // From the decorator: a chip was hovered (link) or left (null).
    chip(noteUid, link, chipEl) {
      if (!link) {
        if (current?.kind === "chip") clearHover();
        return;
      }
      if (typing(doc, root) || !linesOn()) return;
      current = { kind: "chip", noteUid, link, chip: chipEl };
      syncScroll();
      drawChip(current);
    },
    get showing() {
      return showing;
    },
    toggleAll(on = !showing) {
      showing = !!on;
      if (showing) drawAll();
      else {
        all2.clear();
        all2.unmark();
      }
      syncScroll();
      return showing;
    },
    invalidate() {
      cache.clear();
      if (showing) drawAll();
    },
    hoverAt: (el) => onOver({ target: el }),
    openPop,
    openNote,
    get popover() {
      return pop;
    },
    destroy() {
      destroyed = true;
      doc.removeEventListener("pointerover", onOver, { passive: true });
      scrollListen(false);
      closePop();
      hover.destroy();
      all2.destroy();
      cache.clear();
    }
  };
}

// src/page/api.js
var API_NAME = "RoamMarginNotes";
var API_VERSION = 1;
function createApi({ version, data, actions, decorator, hover }) {
  const after = (uid) => (result) => {
    if (result?.ok && result.ops?.length) {
      decorator?.refresh([uid]);
      hover?.invalidate();
    }
    return result;
  };
  const find = (noteUid, link) => {
    if (!link) return null;
    const list = data.linksOf(noteUid);
    if (link.attrUid !== void 0 || link.implicit) {
      return list.find((l) => l.attrUid === link.attrUid && l.valueUid === link.valueUid && (l.index ?? 0) === (link.index ?? 0) && !!l.implicit === !!link.implicit) || null;
    }
    return list.find((l) => l.target === link.target && (link.label == null || l.label === link.label) && (link.quote === void 0 || (l.quote ?? null) === (link.quote ?? null))) || null;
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
    startLink: (context) => actions.startLink(context || {})
  });
}
function installApi(win, api) {
  if (!win) return () => {
  };
  win[API_NAME] = api;
  return () => {
    if (win[API_NAME] === api) delete win[API_NAME];
  };
}

// src/page/app.js
var COMMANDS = {
  note: "Margin Notes: Note on selection",
  link: "Margin Notes: Link note to…",
  selected: "Margin Notes: Link selected blocks to a new note",
  show: "Margin Notes: Show links on this page"
};
var MENU = { note: "Margin note", link: "Link note to…", selected: "Link selected blocks to a new note", show: "Show links on this page" };
async function installMargin({ extensionAPI, roam, lifecycle, doc = globalThis.document, host = null, version = null }) {
  const store = host || roamHost(roam);
  const data = createData(store);
  const overlay = createOverlay(doc);
  lifecycle.add(() => overlay.destroy());
  const settings = () => readSettings(extensionAPI);
  if (extensionAPI.settings?.panel?.create) {
    await seedDefaults(extensionAPI);
    await lifecycle.settingsPanel(extensionAPI, panelConfig());
  }
  const toast = (message) => overlay.toast(message);
  const blockString = (uid) => store.block(uid)?.string ?? "";
  const listeners = /* @__PURE__ */ new Set();
  const wrote = (uids) => {
    for (const fn of listeners) fn(uids);
  };
  data.onWrite((noteUid) => wrote([noteUid]));
  const linkPick = createLinkPick({ doc, overlay, data, owner: OWNER, settings, toast, blockString, onLinked: (uid) => wrote([uid]) });
  lifecycle.add(() => linkPick.destroy());
  const actions = createActions({ roam, doc, data, settings, toast, linkPick, onWrote: wrote });
  const hover = createHover({ doc, data, overlay, owner: OWNER, roam, settings, linksShown: (uid) => decorator.linksShown(uid) });
  lifecycle.add(() => hover.destroy());
  const decorator = createDecorator({ doc, data, overlay, owner: OWNER, roam, toast, onHover: (note, link, chip) => hover.chip(note, link, chip) });
  lifecycle.add(() => decorator.destroy());
  listeners.add((uids) => {
    decorator.refresh(uids);
    hover.invalidate();
  });
  const api = createApi({ version, data, actions, decorator, hover });
  lifecycle.add(installApi(doc.defaultView, api));
  const toggleLinks = () => toast(hover.toggleAll() ? "Showing every link on this page." : "Links hidden.");
  decorator.start();
  const run = (fn) => () => {
    void Promise.resolve().then(fn).catch((error) => {
      console.error("[roam-margin-notes]", error);
      toast("Something went wrong.");
    });
  };
  const palette = extensionAPI.ui.commandPalette;
  await lifecycle.command(palette, { label: COMMANDS.note, callback: run(() => actions.noteOnSelection()) });
  await lifecycle.command(palette, { label: COMMANDS.link, callback: run(() => actions.startLink()) });
  await lifecycle.command(palette, { label: COMMANDS.selected, callback: run(() => actions.linkSelected()) });
  await lifecycle.command(palette, { label: COMMANDS.show, callback: run(toggleLinks) });
  const menu = extensionAPI.ui.blockContextMenu;
  if (menu?.addCommand) {
    const ctx = (c) => ({ uid: c?.["block-uid"], windowId: c?.["window-id"] });
    await menu.addCommand({ label: MENU.note, callback: (c) => run(() => actions.noteOnSelection(ctx(c)))() });
    await menu.addCommand({ label: MENU.link, callback: (c) => run(() => actions.startLink(ctx(c)))() });
    await menu.addCommand({ label: MENU.selected, callback: (c) => run(() => actions.linkSelected(ctx(c)))() });
    await menu.addCommand({ label: MENU.show, callback: () => run(toggleLinks)() });
    lifecycle.add(() => {
      for (const label of Object.values(MENU)) {
        try {
          menu.removeCommand?.({ label });
        } catch (error) {
          console.warn("[roam-margin-notes] blockContextMenu remove failed", error);
        }
      }
    });
  }
  return {
    data,
    overlay,
    settings,
    actions,
    linkPick,
    decorator,
    hover,
    api,
    onWrote(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}

// src/extension.js
var activeLifecycle = null;
async function onload({ extensionAPI, extension }) {
  if (!extensionAPI) throw new TypeError("Roam did not provide extensionAPI");
  if (activeLifecycle) await activeLifecycle.dispose();
  const lifecycle = createLifecycle();
  activeLifecycle = lifecycle;
  const roamAlphaAPI = typeof window !== "undefined" ? window.roamAlphaAPI : void 0;
  try {
    await installCommands({ extensionAPI, roamAlphaAPI, lifecycle });
    const doc = typeof document !== "undefined" ? document : null;
    if (doc && roamAlphaAPI) await installMargin({ extensionAPI, roam: roamAlphaAPI, lifecycle, doc, version: extension?.version });
    console.info(`[roam-margin-notes] Loaded v${extension?.version || "development"}`);
  } catch (error) {
    if (activeLifecycle === lifecycle) activeLifecycle = null;
    await lifecycle.dispose().catch((cleanupError) => console.error(cleanupError));
    throw error;
  }
  return async () => {
    if (activeLifecycle === lifecycle) activeLifecycle = null;
    await lifecycle.dispose();
  };
}
async function onunload() {
  const lifecycle = activeLifecycle;
  activeLifecycle = null;
  if (lifecycle) await lifecycle.dispose();
  console.info("[roam-margin-notes] Unloaded");
}
var extension_default = { onload, onunload };
export {
  extension_default as default,
  onload,
  onunload
};
