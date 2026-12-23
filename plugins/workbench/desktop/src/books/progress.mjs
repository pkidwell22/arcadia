// How far through the book the reader is, in words: for the foot's progress hairline (foot.mjs) and the scrolling
// column's header. Near the start of a long book the share rounds to 0, so a place past the start reads as at least 1%
// (the reader once showed "0%" on page 2 of a long book: it rounded the share itself instead of clamping it).
//
// The share of the book read as a whole percent for words: 0 only at the very start, 100 only at the very end, else 1 to
// 99 (the first pages of a long book are not "0%", the last not "100%").
export function bookPercent(fraction) {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0) return 0;
  if (fraction >= 0.995) return 100;
  return Math.max(1,Math.min(99,Math.round(fraction * 100)));
}
export const percentText = fraction => `${bookPercent(fraction)}%`;
export function progressWords(fraction) {
  const n = bookPercent(fraction);
  return n === 0 ? 'The start of the book' : n === 100 ? 'The end of the book' : `${n}% through the book`;
}
