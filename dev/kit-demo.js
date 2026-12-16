// Demo host for the margin notes kit: a made-up essay on tea with 40
// highlights, a fake note store and geometry. Not shipped, not bundled.
import { createChips, createColumn, DEFAULT_LABEL } from "../src/kit/index.js";

const PARAGRAPHS = [
  "Tea begins as a leaf that wilts. [Withering softens the leaf so it can be rolled without breaking], and the length of that rest already decides much of the cup. [A short wither keeps the grassy notes]; a long one invites the [first slow browning of the cell walls].",
  "Rolling bruises the leaf on purpose. [Every crack lets air reach the juices inside], and the maker watches the colour turn from green to copper. [Oxidation is not fermentation], though the old word survives in many tea rooms. [What stops it is heat]: a pan, a steamer, or a drum of hot air.",
  "Green tea is the leaf caught early. [Steaming in the Japanese manner keeps a marine sweetness], while [pan firing gives a toasted, nutty edge]. Both aim at the same thing: [to hold the leaf near the moment it was picked].",
  "Black tea is the leaf allowed to finish. [Full oxidation turns the catechins into theaflavins], the compounds that give [the bright, brisk bite that milk softens]. [A strong black tea is built to stand up to additions].",
  "Between them lies oolong, the patient middle. [Makers shake and rest the leaf many times over a night], bruising only the edges. [The result can taste of orchids, stone fruit or roasted grain], depending on [how far the edges were allowed to darken].",
  "Water matters as much as leaf. [Hard water dulls the aroma and leaves a film], and [soft water can make a tea taste thin]. Most guides settle on [water with a little mineral content and no chlorine].",
  "Temperature is the second lever. [Delicate green teas scald above eighty degrees], while [black teas want water just off the boil]. [Too hot draws out bitterness faster than flavour], and the cup turns harsh before it turns rich.",
  "Time is the third. [A minute too long can undo a careful wither]. Many drinkers steep the same leaves several times, [each infusion shorter or longer than the last], and find that [the second cup is often the best one].",
  "The pot shapes the cup too. [Unglazed clay slowly takes on the oils of the teas brewed in it], which is why [some owners keep one pot for one kind of tea]. [Glass shows the leaves but holds heat poorly].",
  "Tea also has a history of trade routes and taxes. [Compressed bricks travelled by caravan for months], and [a pressed cake could pay for a horse]. [The bricks aged on the road], and some drinkers still prefer that aged taste.",
  "Storage decides what survives the year. [Light and air flatten green tea within weeks], while [some dark teas improve for decades in a cool room]. [A sealed tin in a dark cupboard is the plain answer].",
  "In the end the cup is a record of choices. [No single rule makes good tea], only [attention to leaf, water, heat and time], and [the willingness to taste and adjust].",
  "Ceremony slows all of this down. [Whisking powdered tea makes the leaf itself part of the drink], [the bowl is turned before drinking], and [the guest admires the vessel afterwards]. [Ritual turns a process into a pause].",
];

const NOTES = [
  { uid: "n1", text: "The wither is the first decision and nobody sees it.", links: [["about", 0], ["supports", 2]] },
  { uid: "n2", text: "Worth saying plainly: oxidation and fermentation are different processes.", links: [["about", 4], ["contradicts", 3]] },
  { uid: "n3", text: "Heat as the stop button: compare with how bread crust sets.", links: [["about", 5], ["see also", -1]] },
  { uid: "n4", text: "Steamed against pan-fired: try both side by side.", links: [["about", 6], ["questions", 7]] },
  { uid: "n5", text: "Milk softens what the black tea was built to deliver.", links: [["supports", 10], ["about", 11]] },
  { uid: "n6", text: "The oolong night shift: how many rounds of shaking?", links: [["about", 12], ["questions", 14]] },
  { uid: "n7", text: "Water chemistry is the part most guides skip.", links: [["about", 15], ["contradicts", 16], ["supports", 17]] },
  { uid: "n8", text: "Eighty degrees is a rule of thumb, not a law.", links: [["questions", 18], ["about", 20]] },
  { uid: "n9", text: "The second infusion claim needs a blind test.", links: [["questions", 23], ["about", 22]] },
  { uid: "n10", text: "One pot for one tea: habit or real flavour carry-over?", links: [["about", 25], ["questions", 24]] },
  { uid: "n11", text: "A cake for a horse. Find the source for this.", links: [["about", 28], ["see also", -2]] },
  { uid: "n12", text: "Storage: dark teas improve, green teas fade. Same tin?", links: [["about", 31], ["contradicts", 30]] },
  { uid: "n13", text: "The closing list is the whole essay in four words.", links: [["about", 33], ["supports", 34], ["supports", 35]] },
  { uid: "n14", text: "A pause, not a process: the ceremony keeps the attention the essay asks for.", links: [["about", 39], ["supports", 34]] },
];

const doc = document;
const article = doc.getElementById("demo-article");
const root = doc.getElementById("demo-root");
const reader = doc.getElementById("demo-reader");
const out = doc.getElementById("demo-out");

let notes = [];
let explicitTheme;
let column = null;
const marks = new Map(); // anchorId -> mark
const recentLabels = ["about", "supports", "contradicts", "questions", "see also"];

function checkLabel(label) {
  const s = String(label ?? "").trim();
  if (!s) return { ok: false, reason: "empty" };
  if (s.length > 60) return { ok: false, reason: "too-long" };
  if (s.includes("::")) return { ok: false, reason: "has-colons" };
  if (/[\r\n]/.test(s)) return { ok: false, reason: "line-break" };
  if (/^BT_attr/.test(s) || s === "quote") return { ok: false, reason: "reserved" };
  if (s === "roam/meta") return { ok: false, reason: "pass-through" };
  return { ok: true, label: s };
}

function renderEssay(paragraphs) {
  article.textContent = "";
  marks.clear();
  const h = doc.createElement("h1");
  h.textContent = "Leaf, water, heat and time";
  article.append(h);
  let n = 0;
  for (const text of paragraphs) {
    const p = doc.createElement("p");
    for (const part of text.split(/(\[[^\]]+\])/)) {
      if (part.startsWith("[")) {
        const mark = doc.createElement("mark");
        mark.className = "hl";
        mark.dataset.anchor = `a${n}`;
        mark.textContent = part.slice(1, -1);
        marks.set(`a${n}`, mark);
        p.append(mark);
        n += 1;
      } else if (part) {
        p.append(part);
      }
    }
    article.append(p);
  }
  return n;
}

function linkOf(noteUid, label, index, i) {
  if (index === -1) return { label, target: "far1", anchorId: null, elsewhere: true, preview: "A note on bridges: load paths and rest", quote: null, attrUid: `${noteUid}-${i}`, valueUid: null, form: "tail", index: 0, meta: false };
  if (index === -2) return { label, target: "gone1", anchorId: null, missing: true, quote: null, attrUid: `${noteUid}-${i}`, valueUid: null, form: "tail", index: 0, meta: false };
  return { label, target: `hl${index}`, anchorId: `a${index}`, quote: null, attrUid: `${noteUid}-${i}`, valueUid: null, form: "tail", index: 0, meta: false };
}

function model() {
  const anchors = {};
  for (const [id, mark] of marks) anchors[id] = { preview: mark.textContent };
  return {
    notes: notes.map((n) => ({ uid: n.uid, links: n.links.map(([label, index], i) => linkOf(n.uid, label, index, i)) })),
    anchors,
  };
}

const sync = () => column?.setData(model());

const rootRect = () => root.getBoundingClientRect();
const geometry = {
  rectsOf(anchorId) {
    const mark = marks.get(anchorId);
    if (!mark) return [];
    const o = rootRect();
    return [...mark.getClientRects()].map((r) => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }));
  },
  yOf(anchorId) {
    const mark = marks.get(anchorId);
    if (!mark) return null;
    return mark.getBoundingClientRect().top - rootRect().top;
  },
  anchorAt(x, y) {
    return doc.elementFromPoint(x, y)?.closest?.("mark.hl")?.dataset.anchor ?? null;
  },
  onChange(cb) {
    const ro = new ResizeObserver(() => cb());
    ro.observe(article);
    return () => ro.disconnect();
  },
  inlineSlot(anchorId) {
    return marks.get(anchorId)?.closest("p") ?? null;
  },
};

const host = {
  mountNote(noteId, el) {
    const note = notes.find((n) => n.uid === noteId);
    const body = doc.createElement("div");
    body.className = "demo-body";
    body.contentEditable = "true";
    body.textContent = note?.text ?? "";
    body.addEventListener("input", () => { if (note) note.text = body.textContent; });
    el.append(body);
    return () => body.remove();
  },
  createNote(anchorId) {
    const uid = `n${Date.now().toString(36)}`;
    notes.push({ uid, text: "", links: [[DEFAULT_LABEL, Number(anchorId.slice(1))]] });
    notes.sort((a, b) => firstIndex(a) - firstIndex(b));
    sync();
    requestAnimationFrame(() => column.focusNote(uid));
    return uid;
  },
  link(noteId, anchorId, label) {
    const note = notes.find((n) => n.uid === noteId);
    if (!note) return;
    note.links.push([label, Number(anchorId.slice(1))]);
    sync();
  },
  unlink(noteId, link) {
    const note = notes.find((n) => n.uid === noteId);
    if (!note) return;
    const i = Number(link.attrUid.split("-").pop());
    note.links.splice(i, 1);
    sync();
  },
  relabel(noteId, link, label) {
    const note = notes.find((n) => n.uid === noteId);
    if (!note) return;
    note.links[Number(link.attrUid.split("-").pop())][0] = label;
    if (!recentLabels.includes(label)) recentLabels.unshift(label);
    sync();
  },
  open(target) {
    const mark = [...marks.values()].find((m) => `hl${m.dataset.anchor.slice(1)}` === target);
    mark?.scrollIntoView({ block: "center", behavior: "smooth" });
  },
  labels: () => recentLabels,
  checkLabel,
  theme: () => explicitTheme,
  describeAnchor: (anchorId) => marks.get(anchorId)?.textContent.slice(0, 40),
};

const firstIndex = (n) => n.links.find(([, i]) => i >= 0)?.[1] ?? 1e9;

function build(mode = "column") {
  column?.destroy();
  column = createColumn({ root, scroller: reader, side: "right", width: 240, offset: 24, mode, geometry, host, owner: "kit-demo" });
  if (!column.ok) throw new Error(`column refused: ${column.reason}`);
  root.classList.toggle("demo-narrow", mode === "strip");
  root.classList.toggle("demo-inline", mode === "inline");
}

function measure(label) {
  const t0 = performance.now();
  sync();
  column.flush();
  void root.offsetHeight;
  const sync1 = performance.now() - t0;
  return new Promise((resolve) => requestAnimationFrame(() => {
    const painted = performance.now() - t0;
    setTimeout(() => {
      const stats = column.stats();
      const text = `${label}: ${stats.notes} notes, setData+layout ${sync1.toFixed(1)} ms, first frame ${painted.toFixed(1)} ms, mounted ${stats.mounted}`;
      out.textContent = text;
      resolve({ sync: sync1, painted, ...stats });
    }, 60);
  }));
}

function essay() {
  renderEssay(PARAGRAPHS);
  notes = NOTES.map((n) => ({ ...n, links: n.links.map((l) => [...l]) }));
  return measure("essay");
}

function stress() {
  const many = [];
  for (let i = 0; i < 25; i += 1) many.push(...PARAGRAPHS);
  const count = renderEssay(many);
  notes = [];
  for (let i = 0; i < 300; i += 1) {
    const a = Math.floor((i * count) / 300);
    notes.push({ uid: `s${i}`, text: `Stress note ${i + 1} on highlight ${a}.`, links: [[DEFAULT_LABEL, a], ["see also", (a + 7) % count]] });
  }
  return measure("stress");
}

// The same three links in a 100 px host (about the width of the Side view column) and in a 320 px host.
const CHIP_LINKS = [
  { label: "about", target: "hl0", attrUid: "c0", preview: "the leaves keep their grassy colour" },
  { label: "contradicts", target: "hl1", attrUid: "c1", preview: "Oxidation turns the leaf dark and the cup malty." },
  { label: "", target: "hl2", implicit: true, form: "parent", preview: "Water just off the boil suits black tea, not green tea" },
];
const chipPanel = doc.getElementById("demo-chips");
let chipLists = [];

function showChips() {
  chipPanel.hidden = false;
  if (chipLists.length) return chipLists.forEach((c) => c.refreshTheme());
  chipLists = [...chipPanel.children].map((el) => createChips(el, { links: CHIP_LINKS, owner: "kit-demo" }));
}

function hideChips() {
  chipPanel.hidden = true;
}

function setTheme(theme) {
  doc.body.classList.toggle("demo-dark", theme === "dark");
  explicitTheme = undefined; // let the kit measure the body background
  column.refreshTheme();
  for (const list of chipLists) list.refreshTheme();
}

article.addEventListener("click", (e) => {
  const mark = e.target.closest?.("mark.hl");
  if (!mark) return;
  const anchorId = mark.dataset.anchor;
  if (column.pick.active) { column.offer(anchorId); return; }
  const existing = column.notesOf(anchorId);
  if (existing.length) column.focusNote(existing[0]);
  else host.createNote(anchorId);
});
article.addEventListener("pointerover", (e) => {
  const mark = e.target.closest?.("mark.hl");
  if (!mark) return;
  mark.classList.add("demo-hover");
  column.hoverAnchor(mark.dataset.anchor);
});
article.addEventListener("pointerout", (e) => {
  const mark = e.target.closest?.("mark.hl");
  if (!mark || mark.contains(e.relatedTarget)) return;
  mark.classList.remove("demo-hover");
  column.hoverAnchor(null);
});

doc.querySelector(".demo-bar").addEventListener("click", (e) => {
  const act = e.target.closest("button")?.dataset.act;
  if (act === "light" || act === "dark") setTheme(act);
  else if (act === "narrow") column.setMode("strip"), root.classList.add("demo-narrow"), root.classList.remove("demo-inline");
  else if (act === "inline") column.setMode("inline"), root.classList.add("demo-inline"), root.classList.remove("demo-narrow");
  else if (act === "column") column.setMode("column"), root.classList.remove("demo-narrow", "demo-inline");
  else if (act === "stress") stress();
  else if (act === "reset") hideChips(), essay();
  else if (act === "chips") showChips();
});

build();
window.__demo = { get column() { return column; }, essay, stress, setTheme, showChips, hideChips, marks, notes: () => notes, build };
window.__demoReady = essay();
