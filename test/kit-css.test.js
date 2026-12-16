import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const kitDir = new URL("../src/kit/", import.meta.url);

function rules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(clean))) out.push({ selectors: m[1].split(",").map((s) => s.trim()).filter(Boolean), body: m[2] });
  return out;
}

test("kit.css: every selector under .mgn-root, none of the banned patterns", async () => {
  const css = await readFile(new URL("kit.css", kitDir), "utf8");
  assert.doesNotMatch(css, /@media|@import|!important/);
  const list = rules(css);
  assert.ok(list.length > 30);
  for (const { selectors } of list) {
    for (const sel of selectors) {
      assert.match(sel, /^\.mgn-root[.\s:]/, `not under .mgn-root: ${sel}`);
      assert.doesNotMatch(sel, /:has\(/, sel);
      assert.doesNotMatch(sel, /\*/, sel);
      assert.doesNotMatch(sel, /\][^,]*?(\s|>|\+|~)/, `attribute test left of a combinator: ${sel}`);
      const last = sel.split(/[\s>+~]+/).at(-1);
      assert.doesNotMatch(last, /^:(is|where)\(/, `bare :is/:where as last compound: ${sel}`);
      if (/::selection/.test(sel)) assert.doesNotMatch(sel, /\s/, sel);
    }
  }
});

test("kit.css: colours only in the two theme blocks, every variable defined in both", async () => {
  const css = await readFile(new URL("kit.css", kitDir), "utf8");
  const list = rules(css);
  const themes = { light: new Set(), dark: new Set() };
  for (const { selectors, body } of list) {
    const sel = selectors.join(",");
    const themeBlock = sel === ".mgn-root.mgn-light" ? "light" : sel === ".mgn-root.mgn-dark" ? "dark" : null;
    if (themeBlock) {
      for (const m of body.matchAll(/(--mgn-[\w-]+)\s*:/g)) themes[themeBlock].add(m[1]);
      continue;
    }
    assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, `literal colour outside the theme blocks in ${sel}`);
    assert.doesNotMatch(body, /(^|[;\s])(color|background|fill|stroke)\s*:\s*(white|black|red|gray|grey)\b/i, sel);
  }
  assert.deepEqual([...themes.light].sort(), [...themes.dark].sort());
  const used = new Set([...css.matchAll(/var\((--mgn-[\w-]+)/g)].map((m) => m[1]));
  for (const name of used) {
    if (name === "--mgn-col-w" || name === "--mgn-col-offset") continue;
    assert.ok(themes.light.has(name), `${name} has no light value`);
  }
});

test("kit sources: imports only from the kit folder, no Roam API, no prefers-color-scheme decision alone", async () => {
  const files = (await readdir(kitDir)).filter((f) => f.endsWith(".js"));
  assert.ok(files.includes("index.js"));
  for (const file of files) {
    const src = await readFile(new URL(file, kitDir), "utf8");
    for (const m of src.matchAll(/^\s*(?:import|export)[^"'`]*?from\s*["']([^"']+)["']/gm)) {
      assert.match(m[1], /^\.\/[\w-]+\.js$/, `${file} imports ${m[1]}`);
    }
    assert.doesNotMatch(src, /roamAlphaAPI|setPointerCapture|addEventListener\(\s*["']scroll["']/, file);
    if (/prefers-color-scheme/.test(src)) assert.equal(file, "theme.js");
  }
});

test("index exports the documented surface", async () => {
  const kit = await import("../src/kit/index.js");
  assert.equal(kit.KIT_REV, 2);
  assert.equal(kit.DEFAULT_LABEL, "about");
  for (const name of ["placeNotes", "resolveTheme", "applyTheme", "markOwner", "checkMount", "createConnectors", "createChips", "openLabelEditor", "createPick", "createColumn"]) {
    assert.equal(typeof kit[name], "function", name);
  }
  const doc = await readFile(new URL("../docs/kit-api.md", import.meta.url), "utf8").catch(() => "");
  if (doc) for (const name of Object.keys(kit)) assert.match(doc, new RegExp(`\\b${name}\\b`), `docs/kit-api.md does not mention ${name}`);
  if (doc) {
    assert.match(doc.split("\n")[0], new RegExp(`KIT_REV ${kit.KIT_REV}\\)`), "the doc's title names the current revision");
    assert.match(doc, new RegExp(`^\\s*- \\*\\*${kit.KIT_REV}\\*\\*`, "m"), "the revision list has an entry for the current revision");
  }
});

// The body of the @container block named name, braces matched.
function containerBlock(css, name) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const head = new RegExp(`@container ${name} \\(([^)]*)\\)\\s*\\{`).exec(clean);
  if (!head) return null;
  let depth = 1;
  let i = head.index + head[0].length;
  const from = i;
  for (; depth && i < clean.length; i += 1) depth += clean[i] === "{" ? 1 : clean[i] === "}" ? -1 : 0;
  return { query: head[1].trim(), body: clean.slice(from, i - 1) };
}

test("kit.css: under 15em the chip list gives the preview its own two lines", async () => {
  const css = await readFile(new URL("kit.css", kitDir), "utf8");
  const list = rules(css).find((r) => r.selectors.join() === ".mgn-root .mgn-chips");
  assert.match(list.body, /container-type:\s*inline-size/);
  assert.match(list.body, /container-name:\s*mgn-chips/);
  const narrow = containerBlock(css, "mgn-chips");
  assert.ok(narrow, "no @container mgn-chips block");
  assert.equal(narrow.query, "max-width: 14.99em");
  const inner = rules(narrow.body);
  for (const { selectors } of inner) {
    for (const sel of selectors) {
      assert.match(sel, /^\.mgn-root\s/, sel);
      assert.doesNotMatch(sel, /:has\(|:is\(|:where\(|\*|\[/, sel);
    }
  }
  const bodyOf = (end) => inner.filter((r) => r.selectors.some((s) => s.endsWith(end))).map((r) => r.body).join();
  assert.match(bodyOf(".mgn-chip"), /flex-wrap:\s*wrap/);
  assert.match(bodyOf("> .mgn-chip__x"), /margin-left:\s*auto/);
  assert.match(bodyOf("> .mgn-chip__target"), /flex:\s*0 0 100%/);
  assert.match(bodyOf("> .mgn-chip__text"), /-webkit-line-clamp:\s*2[\s\S]*white-space:\s*normal/);
  assert.ok(css.indexOf("@container") > css.indexOf(".mgn-root.mgn-inline .mgn-chip__target"), "last, so it wins over inline mode");
});
