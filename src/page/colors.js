// The colour a chip takes from the highlight its link ends on. PDF highlight blocks carry a #h/<color> tag; inline
// highlights may carry a Color Highlighter tag (#c:<color>, read by the core's spansOf). Plain ^^…^^ highlights and
// whole blocks give null, and the chip keeps the theme's colours.

import { matchSpan, normText, spansOf } from "../core/index.js";

// Roam's own six names and values, read from its script (js/compiled/route-app.js, 2026-12-15).
export const PDF_COLORS = {
  yellow: "#ffea85",
  red: "#f8b6a8",
  green: "#a7e8c8",
  blue: "#c3effc",
  purple: "#eadbf6",
  orange: "#facd9a",
};

const PDF_TAG = /(?:^|\s)#(?:\[\[)?h\/([a-z]+)(?:\]\])?(?=\s|$)/i;

export function pdfColorOf(string) {
  const m = typeof string === "string" ? PDF_TAG.exec(string) : null;
  return m ? (PDF_COLORS[m[1].toLowerCase()] || null) : null;
}

export function stripPdfTag(string) {
  return typeof string === "string" ? string.replace(/(^|\s)#(?:\[\[)?h\/[a-z]+(?:\]\])?(?=\s|$)/gi, "$1").trim() : "";
}

// The colour Roam paints on a rendered PDF highlight block (its own value wins over the table above).
export function renderedPdfColor(input) {
  const icon = input?.querySelector?.(".rm-pdf-highlight-color-icon");
  const v = icon?.style?.getPropertyValue?.("--rm-highlight-color");
  return v ? v.trim() : null;
}

// -> a CSS colour or null.
export function highlightColor(string, quote) {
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
