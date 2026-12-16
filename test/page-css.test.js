import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

function rules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(clean))) out.push({ selectors: m[1].split(",").map((s) => s.trim()).filter(Boolean), body: m[2] });
  return out;
}

test("extension.css: every rule on an rmn- element, none of the banned patterns, colours only through variables", async () => {
  const css = await readFile(new URL("../src/extension.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /@media|@import|!important|overflow/);
  const list = rules(css);
  assert.ok(list.length >= 6);
  for (const { selectors, body } of list) {
    for (const sel of selectors) {
      assert.match(sel, /^\.rmn-[\w-]+/, `not on an rmn- element: ${sel}`);
      assert.doesNotMatch(sel, /:has\(|\*|::selection/, sel);
      assert.doesNotMatch(sel, /\][^,]*?(\s|>|\+|~)/, `attribute test left of a combinator: ${sel}`);
      assert.doesNotMatch(sel.replace(/\s*([>+~])\s*/g, "$1"), /\s/, `descendant selector: ${sel}`);
    }
    assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, `literal colour in ${selectors.join(", ")}`);
    for (const m of body.matchAll(/var\((--[\w-]+)/g)) assert.match(m[1], /^--mgn-/, m[1]);
  }
});

test("extension.css: in a narrow list the highlight colour underlines the words, not the two-line box", async () => {
  const css = (await readFile(new URL("../src/extension.css", import.meta.url), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  const kit = await readFile(new URL("../src/kit/kit.css", import.meta.url), "utf8");
  const query = /@container mgn-chips \([^)]*\)/;
  assert.equal(query.exec(css)?.[0], query.exec(kit)?.[0], "same query as the kit");
  const narrow = rules(css.slice(css.search(query)));
  const bodyOf = (sel) => narrow.find((r) => r.selectors.includes(sel))?.body || "";
  assert.match(bodyOf(".rmn-chip--hl > .mgn-chip__target"), /box-shadow:\s*none/);
  assert.match(bodyOf(".rmn-chip--hl > .mgn-chip__target > .mgn-chip__text"), /text-decoration-color:\s*var\(--mgn-chip-hl/);
  assert.match(bodyOf(".rmn-chip--hl > .mgn-chip__target > .mgn-chip__text"), /text-decoration-thickness:\s*2px;\s*text-underline-offset:\s*2px/, "below the letters");
});
