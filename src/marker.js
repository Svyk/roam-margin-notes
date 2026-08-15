export const MARKER = "#sidenote";

export const SIDENOTE_RE = /^\s*#sidenote(?:\s+|$)(.*)$/i;

export function isSidenote(string) {
  if (typeof string !== "string") return false;
  return SIDENOTE_RE.test(string);
}

export function noteText(string) {
  if (typeof string !== "string") return "";
  const match = string.match(SIDENOTE_RE);
  if (!match) return "";
  return match[1].trim();
}

export function withMarker(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed.length === 0) return MARKER;
  return `${MARKER} ${trimmed}`;
}

export function stripMarker(string) {
  if (typeof string !== "string") return string;
  const match = string.match(SIDENOTE_RE);
  if (!match) return string;
  return match[1].trim();
}