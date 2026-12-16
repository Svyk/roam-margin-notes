// Builds test/fixtures/attr-parity.json from plexus-Diagram's own attribute model, so the core can be tested against it.
// usage: node scripts/make-attr-parity.mjs <plexus-Diagram checkout>   (reads test/fixtures/attr-parity-input.json)
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [diagramDir] = process.argv.slice(2);
if (!diagramDir) {
  process.stderr.write("usage: node scripts/make-attr-parity.mjs <plexus-Diagram checkout>\n");
  process.exit(2);
}
const input = JSON.parse(await readFile(resolve("test/fixtures/attr-parity-input.json"), "utf8"));
const model = await import(pathToFileURL(resolve(diagramDir, "src/model/attr-model.js")).href);
const commit = execFileSync("git", ["-C", diagramDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const tok = (t) => ({ type: t.type, key: t.key, at: t.at, raw: t.raw });

const strings = input.strings.map((input) => {
  const p = model.parseAttr(input);
  const r = model.refTokens(input);
  return {
    input,
    parseAttr: p ? { name: p.name, kind: p.kind, tailAt: p.tailAt, tokens: p.tokens.map(tok), text: p.text } : null,
    refTokens: r ? r.map(tok) : null,
  };
});

const trees = input.trees.map(({ name, note }) => {
  const walk = (list) => list.map((a) => ({
    name: a.name,
    uid: a.uid,
    form: a.form,
    values: a.values.map((v) => ({ kind: v.kind, key: v.key, uid: v.uid })),
    rel: walk(a.rel),
  }));
  return { name, note, assertions: walk(model.assertionsOf(note.children, { parent: note.uid })) };
});

const out = {
  source: "plexus-Diagram src/model/attr-model.js (parseAttr, refTokens, assertionsOf), default options",
  diagramCommit: commit,
  strings,
  trees,
};
await writeFile(resolve("test/fixtures/attr-parity.json"), `${JSON.stringify(out, null, 1)}\n`, "utf8");
process.stdout.write(`attr-parity.json: ${strings.length} strings, ${trees.length} trees, diagram ${commit}\n`);
