// The foot of the pages: where the spread is in this chapter ("Page 2 of 116", "Pages 2–3 of 116") and a hairline for
// the whole book along the foot of the text block, the read part in the accent, the rest very quiet; the percentage is
// only the bar's accessible value and tooltip. The place's name is in the header (it was said twice before).
//
// SLOT for a running head (the verse range on the pages shown, by the reader's verse-aware work): `running`, a string or
// an element, set at the start of the foot line, opposite the page count. Nothing is drawn there when it is empty, so a
// book without verse numbers shows nothing in its place.
import { createElement as h } from 'react';
import { bookPercent, progressWords } from './progress.mjs';

// The hairline: role progressbar, its value in words as its label and tooltip. Without a fraction (a book whose length
// is unknown) nothing is drawn.
export function ProgressLine({fraction}) {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return null;
  const words = progressWords(fraction), share = Math.min(1,Math.max(0,fraction));
  return h('div',{className:'bk-bookline', role:'progressbar', 'aria-label':'Through the book', 'aria-valuemin':0, 'aria-valuemax':100,
    'aria-valuenow':bookPercent(fraction), 'aria-valuetext':words, title:words, 'data-book-progress':bookPercent(fraction)},
    h('span',{className:'bk-bookline__read', style:{width:`${(share * 100).toFixed(2)}%`}}));
}

// The foot line under the pages. `style` lines it up with the text block; `pages` the page count words.
export function PageFoot({style, dir, pages, fraction, running = null}) {
  return h('div',{className:'bk-pagefoot', style, 'data-page-foot':'', dir},
    h('span',{className:'bk-pagefoot__running', dir:'auto', 'data-running-head':''},running || null),
    h('span',{className:'bk-pagefoot__where'},pages),
    h(ProgressLine,{fraction}));
}
