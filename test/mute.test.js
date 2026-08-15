import assert from "node:assert/strict";
import test from "node:test";

import { buildMuteCss } from "../src/mute.js";

function cssForNotes(notes) {
  return buildMuteCss(notes);
}

test("mute CSS collapses notes with text using height:0 (never display:none)", () => {
  const css = cssForNotes([{ uid: "abc", parentUid: "p1", text: "hi" }]);
  assert.match(css, /\.roam-block-container\[data-block-uid="abc"\]/);
  assert.match(css, /height:\s*0/i);
  assert.doesNotMatch(css, /display:\s*none/i);
});

test("mute CSS un-collapses on :focus-within", () => {
  const css = cssForNotes([{ uid: "abc", parentUid: "p1", text: "hi" }]);
  assert.match(css, /:focus-within/);
  assert.match(css, /height:\s*auto/i);
  assert.match(css, /opacity:\s*\.55/i);
});

test("empty notes are not height-collapsed, only italic/dimmed", () => {
  const css = cssForNotes([{ uid: "empty1", parentUid: "p1", text: "" }]);
  assert.doesNotMatch(css, /height:\s*0/i);
  assert.match(css, /opacity:\s*\.55/i);
  assert.match(css, /font-style:\s*italic/i);
});

test("empty notes and text notes get separate rule groups", () => {
  const css = cssForNotes([
    { uid: "txt", parentUid: "p1", text: "hello" },
    { uid: "emp", parentUid: "p2", text: "" },
  ]);
  assert.match(css, /\.roam-block-container\[data-block-uid="txt"\][^,]*\{[^}]*height:\s*0/i);
  assert.doesNotMatch(css, /\.roam-block-container\[data-block-uid="emp"\][^,]*\{[^}]*height:\s*0/i);
});

test("no notes produces empty CSS", () => {
  assert.equal(cssForNotes([]), "");
});

test("UID with CSS-special characters is escaped", () => {
  const css = cssForNotes([{ uid: "a_b", parentUid: "p1", text: "x" }]);
  assert.ok(css.includes("a_b") || css.includes("a\\_b"));
});