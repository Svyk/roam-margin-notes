export const WIDE_THRESHOLD = 190;

export function gutterMode(gutterWidth) {
  return gutterWidth >= WIDE_THRESHOLD ? "side" : "ear";
}

export function computeGutterWidth(parentRect, articleRect) {
  if (!parentRect || !articleRect) return 0;
  return Math.max(0, articleRect.right - parentRect.right);
}