// A small fake DOM for the kit tests. Zero dependencies, only what the kit uses.

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = init.bubbles ?? true;
    this.cancelable = true;
    Object.assign(this, init);
    this.defaultPrevented = false;
    this._stop = false;
    this._stopNow = false;
    this.target = null;
    this.currentTarget = null;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this._stop = true; }
  stopImmediatePropagation() { this._stop = true; this._stopNow = true; }
}

class Target {
  constructor(realm) {
    this._realm = realm;
    this._listeners = [];
  }
  addEventListener(type, fn, options) {
    const capture = typeof options === "boolean" ? options : !!options?.capture;
    if (this._listeners.some((l) => l.type === type && l.fn === fn && l.capture === capture)) return;
    this._listeners.push({ type, fn, capture, once: !!options?.once });
    this._realm.targets.add(this);
  }
  removeEventListener(type, fn, options) {
    const capture = typeof options === "boolean" ? options : !!options?.capture;
    this._listeners = this._listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
  }
  _fire(event, phase) {
    for (const l of [...this._listeners]) {
      if (l.type !== event.type) continue;
      if (phase === "capture" && !l.capture) continue;
      if (phase === "bubble" && l.capture) continue;
      event.currentTarget = this;
      if (l.once) this.removeEventListener(l.type, l.fn, l.capture);
      if (typeof l.fn === "function") l.fn.call(this, event); else l.fn.handleEvent(event);
      if (event._stopNow) return;
    }
  }
  dispatchEvent(event) {
    event.target = this;
    const path = [];
    for (let n = this._parentTarget(); n; n = n._parentTarget()) path.push(n);
    for (const n of [...path].reverse()) { n._fire(event, "capture"); if (event._stop) return !event.defaultPrevented; }
    this._fire(event, "target");
    if (event._stop) return !event.defaultPrevented;
    if (event.bubbles) for (const n of path) { n._fire(event, "bubble"); if (event._stop) break; }
    return !event.defaultPrevented;
  }
  _parentTarget() { return null; }
}

class Text {
  constructor(doc, text) { this.nodeType = 3; this.ownerDocument = doc; this.textContent = String(text); this.parentNode = null; }
  remove() { this.parentNode?._removeChild(this); }
}

class ClassList {
  constructor(el) { this._el = el; }
  _get() { return (this._el.getAttribute("class") || "").split(/\s+/).filter(Boolean); }
  _set(list) { this._el.setAttribute("class", list.join(" ")); }
  add(...names) { const l = this._get(); for (const n of names) if (!l.includes(n)) l.push(n); this._set(l); }
  remove(...names) { this._set(this._get().filter((n) => !names.includes(n))); }
  contains(n) { return this._get().includes(n); }
  toggle(n, force) {
    const on = force === undefined ? !this.contains(n) : !!force;
    if (on) this.add(n); else this.remove(n);
    return on;
  }
}

class Style {
  constructor() { this._props = {}; }
  setProperty(k, v) { this._props[k] = String(v); }
  removeProperty(k) { delete this._props[k]; }
  getPropertyValue(k) { return this._props[k] ?? ""; }
}

function parseSelector(selector) {
  return selector.split(",").map((group) => group.trim().split(/\s+/).map((compound) => {
    const parts = { tag: null, ids: [], classes: [], attrs: [] };
    const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
    let m;
    while ((m = re.exec(compound))) {
      if (m[1]) parts.tag = m[1].toLowerCase();
      else if (m[2]) parts.ids.push(m[2]);
      else if (m[3]) parts.classes.push(m[3]);
      else parts.attrs.push([m[4], m[5]]);
    }
    return parts;
  }));
}

function matchCompound(el, p) {
  if (el.nodeType !== 1) return false;
  if (p.tag && el.localName !== p.tag) return false;
  if (p.ids.some((id) => el.getAttribute("id") !== id)) return false;
  if (p.classes.some((c) => !el.classList.contains(c))) return false;
  for (const [name, value] of p.attrs) {
    if (!el.hasAttribute(name)) return false;
    if (value !== undefined && el.getAttribute(name) !== value) return false;
  }
  return true;
}

function matchChain(el, chain) {
  if (!matchCompound(el, chain[chain.length - 1])) return false;
  let i = chain.length - 2;
  let n = el.parentNode;
  while (i >= 0 && n && n.nodeType === 1) {
    if (matchCompound(n, chain[i])) i -= 1;
    n = n.parentNode;
  }
  return i < 0;
}

class Element extends Target {
  constructor(doc, tag, ns) {
    super(doc._realm);
    this.nodeType = 1;
    this.ownerDocument = doc;
    this.localName = tag.toLowerCase();
    this.tagName = tag.toUpperCase();
    this.namespaceURI = ns || "http://www.w3.org/1999/xhtml";
    this.childNodes = [];
    this.parentNode = null;
    this._attrs = new Map();
    this.classList = new ClassList(this);
    this.style = new Style();
    this._rect = null;
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.value = "";
    this.disabled = false;
    this.hidden = false;
  }
  _parentTarget() { return this.parentNode || (this.ownerDocument.documentElement === this ? this.ownerDocument : null); }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get firstChild() { return this.childNodes[0] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  get nextSibling() { const s = this.parentNode?.childNodes; return s ? s[s.indexOf(this) + 1] || null : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument.documentElement; }
  get className() { return this.getAttribute("class") || ""; }
  set className(v) { this.setAttribute("class", v); }
  get id() { return this.getAttribute("id") || ""; }
  set id(v) { this.setAttribute("id", v); }
  get tabIndex() { return Number(this.getAttribute("tabindex") ?? -1); }
  set tabIndex(v) { this.setAttribute("tabindex", String(v)); }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(""); }
  set textContent(v) { for (const n of [...this.childNodes]) this._removeChild(n); if (v !== "" && v != null) this.append(String(v)); }
  setAttribute(k, v) { this._attrs.set(k, String(v)); }
  getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
  hasAttribute(k) { return this._attrs.has(k); }
  removeAttribute(k) { this._attrs.delete(k); }
  _adopt(node) {
    if (typeof node === "string") node = new Text(this.ownerDocument, node);
    if (node.parentNode) node.parentNode._removeChild(node);
    node.parentNode = this;
    return node;
  }
  _removeChild(node) {
    const i = this.childNodes.indexOf(node);
    if (i >= 0) this.childNodes.splice(i, 1);
    node.parentNode = null;
    const doc = this.ownerDocument;
    if (doc._active && (doc._active === node || node.contains?.(doc._active))) doc._active = null;
  }
  append(...nodes) { for (const n of nodes) this.childNodes.push(this._adopt(n)); }
  appendChild(n) { this.append(n); return n; }
  prepend(...nodes) { this.childNodes.unshift(...nodes.map((n) => this._adopt(n))); }
  insertBefore(node, ref) {
    if (!ref) return this.appendChild(node);
    const adopted = this._adopt(node);
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, adopted);
    return node;
  }
  removeChild(n) { this._removeChild(n); return n; }
  remove() { this.parentNode?._removeChild(this); }
  after(node) { this.parentNode.insertBefore(node, this.nextSibling); }
  replaceChildren(...nodes) { for (const n of [...this.childNodes]) this._removeChild(n); this.append(...nodes); }
  contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
  matches(sel) { return parseSelector(sel).some((chain) => matchChain(this, chain)); }
  closest(sel) { for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (n.matches(sel)) return n; return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  getBoundingClientRect() {
    const r = this._rect || { left: 0, top: 0, width: 0, height: 0 };
    return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top };
  }
  get offsetHeight() { return this._rect?.height || 0; }
  get offsetWidth() { return this._rect?.width || 0; }
  focus() { this.ownerDocument._focus(this); }
  blur() { if (this.ownerDocument._active === this) this.ownerDocument._focus(null); }
  scrollIntoView() { this._scrolledIntoView = (this._scrolledIntoView || 0) + 1; }
  click() { this.dispatchEvent(new FakeEvent("click")); }
}

class Document extends Target {
  constructor(realm) {
    super(realm);
    this.nodeType = 9;
    this._realm = realm;
    this._active = null;
    this.documentElement = new Element(this, "html");
    this.head = new Element(this, "head");
    this.body = new Element(this, "body");
    this.documentElement.append(this.head, this.body);
    this.defaultView = null;
  }
  _parentTarget() { return this.defaultView; }
  get activeElement() { return this._active || this.body; }
  hasFocus() { return true; }
  createElement(tag) { return new Element(this, tag); }
  createElementNS(ns, tag) { return new Element(this, tag, ns); }
  createTextNode(t) { return new Text(this, t); }
  _focus(el) {
    const old = this._active;
    if (old === el) return;
    this._active = el;
    if (old?.isConnected) old.dispatchEvent(new FakeEvent("focusout", { relatedTarget: el }));
    if (el) el.dispatchEvent(new FakeEvent("focusin", { relatedTarget: old }));
  }
}

class Window extends Target {
  constructor() {
    const realm = { targets: new Set() };
    super(realm);
    realm.targets.add(this);
    this.document = new Document(realm);
    this.document.defaultView = this;
    this._frames = [];
    this._frameId = 0;
    this._timers = new Map();
    this._timerId = 0;
    this.prefersDark = false;
    this.resizeObservers = new Set();
    this.intersectionObservers = new Set();
    const win = this;
    this.ResizeObserver = class {
      constructor(cb) { this.cb = cb; this.targets = new Set(); }
      observe(t) { this.targets.add(t); win.resizeObservers.add(this); }
      unobserve(t) { this.targets.delete(t); }
      disconnect() { this.targets.clear(); win.resizeObservers.delete(this); }
    };
    this.IntersectionObserver = class {
      constructor(cb, opts) { this.cb = cb; this.opts = opts; this.targets = new Set(); }
      observe(t) { this.targets.add(t); win.intersectionObservers.add(this); }
      unobserve(t) { this.targets.delete(t); }
      disconnect() { this.targets.clear(); win.intersectionObservers.delete(this); }
    };
    this.performance = { now: () => performance.now() };
  }
  getComputedStyle(el) {
    return { backgroundColor: el._bg || "rgba(0, 0, 0, 0)", overflowY: el._overflowY || "visible", getPropertyValue() { return ""; } };
  }
  matchMedia(q) { return { matches: /dark/.test(q) ? this.prefersDark : false, media: q }; }
  requestAnimationFrame(cb) { const id = ++this._frameId; this._frames.push({ id, cb }); return id; }
  cancelAnimationFrame(id) { this._frames = this._frames.filter((f) => f.id !== id); }
  setTimeout(cb, ms = 0) { const id = ++this._timerId; this._timers.set(id, { cb, ms }); return id; }
  clearTimeout(id) { this._timers.delete(id); }
  flushFrames() {
    let rounds = 0;
    while (this._frames.length && rounds < 20) {
      const frames = this._frames.splice(0);
      for (const f of frames) f.cb(this.performance.now());
      rounds += 1;
    }
  }
  flushTimers() {
    let rounds = 0;
    while (this._timers.size && rounds < 20) {
      const timers = [...this._timers.entries()];
      this._timers.clear();
      for (const [, t] of timers) t.cb();
      rounds += 1;
    }
  }
  resize(target, height) {
    target._rect = { ...(target._rect || { left: 0, top: 0, width: 0 }), height };
    for (const ro of [...this.resizeObservers]) {
      if (ro.targets.has(target)) ro.cb([{ target, borderBoxSize: [{ blockSize: height, inlineSize: target._rect.width }], contentRect: { height } }], ro);
    }
  }
  intersect(target, isIntersecting) {
    for (const io of [...this.intersectionObservers]) {
      if (io.targets.has(target)) io.cb([{ target, isIntersecting }], io);
    }
  }
  intersectAll(isIntersecting = true) {
    for (const io of [...this.intersectionObservers]) {
      io.cb([...io.targets].map((target) => ({ target, isIntersecting })), io);
    }
  }
  listenerCount() {
    let n = 0;
    for (const t of this._realm.targets) n += t._listeners.length;
    return n;
  }
  pendingTimers() { return this._timers.size; }
  pendingFrames() { return this._frames.length; }
}

export function createFakeWindow() {
  return new Window();
}

export function event(type, init) {
  return new FakeEvent(type, init);
}

export function snapshot(node) {
  const attrs = node.nodeType === 1 ? [...node._attrs.entries()].sort() : [];
  return {
    tag: node.localName || "#text",
    attrs,
    text: node.nodeType === 3 ? node.textContent : undefined,
    children: (node.childNodes || []).map(snapshot),
  };
}
