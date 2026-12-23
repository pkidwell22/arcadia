// How the reader sets a page, beyond the block tree itself (style.mjs, the "look and layout" block): justified,
// hyphenated body text where the line is long enough for it, and a chapter's opening paragraph marked for a drop
// capital. Nothing here changes a character of the text or an offset (CONTRACT.md 7.3): the drop capital is the
// paragraph's own ::first-letter, and the marks are classes on the paragraph that is already drawn.
import { leafText } from './tree.mjs';

// Justified text needs a line long enough to spread its spaces without rivers: under this measure (in em of the reading
// face, about 48 characters) paragraphs stay ragged right and are not hyphenated, whatever the setting says.
export const JUSTIFY_MIN_EM = 22;
// A paragraph shorter than this (code units of its text) gets no drop capital: a capital three lines tall needs three
// lines beside it, and a one-line opening ("Night.") with a large capital reads as a mistake.
export const OPENING_MIN_CHARS = 200;

// The classes the article carries for the text settings and the line it is set on: `measure` the page (or column) width
// in px, `size` the text size in px.
export function typesetClasses(prefs, measure, size) {
  const em = measure > 0 && size > 0 ? measure / size : 0;
  return [prefs?.justify !== false && em >= JUSTIFY_MIN_EM ? 'bk--justify' : 'bk--ragged', prefs?.dropcaps === false ? 'bk--nodrop' : ''].filter(Boolean).join(' ');
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const kind = node => (isObject(node) && typeof node.t === 'string' ? node.t : null);
const kids = node => (Array.isArray(node?.c) ? node.c : []);
const fxOf = node => (typeof node?.fx === 'string' && node.fx.length <= 120 ? node.fx.split(' ') : []);
const has = (node, ...tokens) => { const own = fxOf(node); return tokens.some(token => own.includes(token)) };
const BARE = /^\s*(\d{1,4}|[ivxlcdm]{1,8})\s*$/i;
// Space, then any opening punctuation a drop capital may carry with its letter (as ::first-letter does), then a letter.
const SPACE = /^[\s \u2000-\u200b\u202f\u205f\u3000]*/u;
const OPENERS = /^[“‘"'«‹„‚(\[]*/u;
const LETTER = /^\p{L}/u;
const INLINE = new Set(['em','strong','span','a']);

// Where a paragraph's text begins: 'letter' (a drop capital can take its first letter), 'no' (a number, a footnote
// marker, a picture, a line break or punctuation alone come first), or 'more' (only space so far). A raised verse number
// as the very first thing is allowed and reported as `lead`: it is set beside the capital, not under it.
function scan(items, depth, state) {
  for (const item of items) {
    if (typeof item === 'string') {
      const rest = item.replace(SPACE,'');
      if (!rest) continue;
      const after = rest.replace(OPENERS,'');
      if (!after) { state.punct = true; continue }       // a quotation mark alone: the letter must follow in plain text
      return LETTER.test(after) ? 'letter' : 'no';
    }
    const t = kind(item);
    if (!t) continue;
    if (state.punct) return 'no';
    if (has(item,'rs')) { if (depth === 0 && !state.lead && !state.seen) { state.lead = true; state.seen = true; continue } return 'no' }
    state.seen = true;
    if (has(item,'drop')) return 'no';
    if (INLINE.has(t) && depth < 4) { const inner = scan(kids(item),depth + 1,state); if (inner !== 'more') return inner; continue }
    return 'no';
  }
  return 'more';
}
export function openingStart(node) {
  const state = {lead:false, seen:false, punct:false};
  return scan(kids(node),0,state) === 'letter' ? {lead:state.lead} : null;
}

// The paragraphs of a chapter that open it, as Map(leaf index -> {lead}). A chapter opens at the start of its spine
// item and again after a heading that starts a new part of it: one the book marks as an opener or a new page, a
// top-level heading, a heading that is only a number (a scripture's chapters), or a heading made from the contents.
// The opening paragraph is the first block after that heading (a second heading, a rule, an epigraph, a short centred
// line and an empty paragraph are passed over). It gets a drop capital only when it is prose: a plain paragraph long
// enough, not verse, not indented, not bold, not small, not already a drop label, whose text begins (after space, a
// raised verse number and opening quotation marks) with a letter. A list, a table, a figure or verse first: none.
export function openings(blocks, {min = OPENING_MIN_CHARS} = {}) {
  const out = new Map();
  let pending = true;
  for (const node of Array.isArray(blocks) ? blocks : []) {
    const t = kind(node);
    if (!t) continue;
    if (t === 'h') { if (!pending) pending = has(node,'op','pb') || node.l === 1 || BARE.test(leafText(node)); continue }
    if (t === 'hs') { pending = true; continue }
    if (!pending) continue;
    if (t === 'hr' || t === 'quote' || t === 'note') continue;
    if (t !== 'p') { pending = false; continue }
    const text = leafText(node).trim();
    if (!text) continue;
    const centred = node.align === 'center' || node.align === 'right' || node.align === 'end';
    if (centred && text.length < 120) continue;                 // a dateline or a subtitle under the title
    pending = false;
    if (centred || text.length < min || !Number.isSafeInteger(node.i)) continue;
    if (has(node,'hang','in1','in2','in3','drop','sm','b','it','sc','flsc')) continue;
    const start = openingStart(node);
    if (start) out.set(node.i,start);
  }
  return out;
}
// The same map, kept while its content is the same, so the parts drawn with it are not drawn again for nothing.
export function sameOpenings(a, b) {
  if (a === b) return true;
  if (!a || !b || a.size !== b.size) return false;
  for (const [i, v] of a) { const w = b.get(i); if (!w || w.lead !== v.lead) return false }
  return true;
}
