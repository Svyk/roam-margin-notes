import assert from "node:assert/strict";
import test from "node:test";

import {
  MARKER,
  SIDENOTE_RE,
  isSidenote,
  noteText,
  withMarker,
  stripMarker,
} from "../src/marker.js";

test("MARKER and SIDENOTE_RE are stable identifiers", () => {
  assert.equal(MARKER, "#sidenote");
  assert.ok(SIDENOTE_RE instanceof RegExp);
});

test("isSidenote is true for valid sidenote strings", () => {
  assert.equal(isSidenote("#sidenote hello"), true);
  assert.equal(isSidenote("  #Sidenote  hi"), true);
  assert.equal(isSidenote("#sidenote"), true);
  assert.equal(isSidenote("#sidenote   "), true);
  assert.equal(isSidenote("  #SIDENOTE multi word note "), true);
});

test("isSidenote is false for non-sidenote strings", () => {
  assert.equal(isSidenote("#ctx"), false);
  assert.equal(isSidenote("#ctx/work"), false);
  assert.equal(isSidenote("#sidenote/foo"), false);
  assert.equal(isSidenote("see #sidenote"), false);
  assert.equal(isSidenote(""), false);
  assert.equal(isSidenote("hello world"), false);
  assert.equal(isSidenote("#sidenotes"), false);
  assert.equal(isSidenote(null), false);
  assert.equal(isSidenote(undefined), false);
  assert.equal(isSidenote(123), false);
});

test("noteText returns the trimmed capture group, or empty string", () => {
  assert.equal(noteText("#sidenote hello"), "hello");
  assert.equal(noteText("  #Sidenote  hi  "), "hi");
  assert.equal(noteText("  #SIDENOTE multi word note "), "multi word note");
  assert.equal(noteText("#sidenote"), "");
  assert.equal(noteText("#sidenote   "), "");
  assert.equal(noteText("#ctx"), "");
  assert.equal(noteText(""), "");
  assert.equal(noteText("see #sidenote"), "");
  assert.equal(noteText(null), "");
});

test("withMarker always produces a leading #sidenote token", () => {
  assert.equal(withMarker("hello"), "#sidenote hello");
  assert.equal(withMarker("  hi  "), "#sidenote hi");
  assert.equal(withMarker(""), "#sidenote");
  assert.equal(withMarker("multi word note"), "#sidenote multi word note");
  assert.equal(withMarker("#sidenote already"), "#sidenote #sidenote already");
  assert.equal(withMarker(null), "#sidenote");
  assert.equal(withMarker(undefined), "#sidenote");
  assert.equal(withMarker(123), "#sidenote");
});

test("stripMarker removes the leading marker + following space; returns original when not a sidenote", () => {
  assert.equal(stripMarker("#sidenote hello"), "hello");
  assert.equal(stripMarker("  #Sidenote  hi  "), "hi");
  assert.equal(stripMarker("  #SIDENOTE multi word note "), "multi word note");
  assert.equal(stripMarker("#sidenote"), "");
  assert.equal(stripMarker("#sidenote   "), "");
  assert.equal(stripMarker("#ctx"), "#ctx");
  assert.equal(stripMarker(""), "");
  assert.equal(stripMarker("see #sidenote"), "see #sidenote");
  assert.equal(stripMarker(null), null);
  assert.equal(stripMarker(undefined), undefined);
  assert.equal(stripMarker(123), 123);
});