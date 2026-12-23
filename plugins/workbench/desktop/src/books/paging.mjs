// Pages instead of a scrolling column (CONTRACT.md 7.6). The chapter's DOM is drawn once, exactly as in the scrolling
// layout, and laid out by the browser in CSS columns of a fixed height: one column is one page, one or two pages make
// a spread, and turning moves the columns sideways with a transform. Nothing in the text is wrapped, split or moved,
// so the offsets (offsets.mjs), the painted highlights (anchors.mjs) and selections that cross a page are unchanged.
//
// The pure half (geometry, keys, the wheel, labels) is tested without a browser; the measuring half reads the boxes
// the browser laid out (getClientRects), relative to the article's own box so the current transform never matters.
import { leavesOf, leafLength } from './offsets.mjs';
import { outline } from './helpers.mjs';

export const SIDE = 56;            // room each side of the pages for the turn chevrons and the note marks
export const NARROW_SIDE = 20;     // the same on a window too narrow for one page and that room
export const MIN_MEASURE = 220;    // a page never gets narrower than this (a phone-sized window)
// The narrowest comfortable page of a two-page spread, in em of the reading face (about 55 characters a line). With
// Pages: Auto, a window wide enough for two pages of at least this measure shows two, each narrowed from the chosen
// line width as far as needed (never wider than chosen); below it, one page at the chosen width.
export const SPREAD_MIN_EM = 25;

// The layout of the paged area: how many pages, how wide, how tall, where. `width`/`height` is the area under the
// header and above the foot line; `size` the text size in px; `em` the line width in em; `spread` 'auto' (two pages
// when two fit, at the chosen width or narrowed down to SPREAD_MIN_EM, with room for the chevrons) or 'one';
// `narrowed` a panel is open beside the text (then one page, so the text never runs under or right up against the panel).
export function pageGeometry({width, height, size = 19, em = 27, spread = 'auto', narrowed = false}) {
  const w = Math.max(0, Math.floor(width || 0)), hgt = Math.max(0, Math.floor(height || 0));
  const gap = Math.max(64, Math.round(size * 4));
  const wanted = Math.round(em * size);
  const room = Math.floor((w - gap - 2 * SIDE) / 2);                   // the widest each of two pages can be
  const least = Math.min(wanted, Math.round(SPREAD_MIN_EM * size));    // a chosen width under the minimum is never widened
  const two = spread !== 'one' && !narrowed && room >= least;
  const pages = two ? 2 : 1;
  const side = w >= wanted + 2 * SIDE ? SIDE : NARROW_SIDE;
  const measure = two ? Math.min(wanted, room) : Math.max(Math.min(MIN_MEASURE, w), Math.min(wanted, w - 2 * side));
  const pitch = measure + gap;
  const articleWidth = pages * measure + (pages - 1) * gap;
  // The top margin holds the selection's toolbar over the text (toolbar.mjs) at the usual window heights.
  const padTop = Math.round(Math.min(60, Math.max(18, hgt * 0.056)));
  const padBottom = Math.round(Math.min(18, Math.max(6, hgt * 0.015)));
  const columnHeight = Math.max(4 * Math.round(size * 1.6), hgt - padTop - padBottom);
  return {pages, measure, gap, pitch, spreadPitch:pages * pitch, articleWidth, columnHeight, padTop, padBottom,
    left:Math.round((w - articleWidth) / 2), width:w, height:hgt, size};
}
export const sameGeometry = (a, b) => Boolean(a && b) && ['pages','measure','gap','columnHeight','left','padTop'].every(key => a[key] === b[key]);

// The column (page) a box is in, counted from the start of the chapter: by its distance from the article's start edge.
export function columnAt(rect, origin, geometry, rtl = false) {
  const from = rtl ? origin.right - rect.right : rect.left - origin.left;
  return Math.max(0, Math.floor((from + 2) / geometry.pitch));
}
export const spreadOfColumn = (column, geometry) => Math.floor(column / geometry.pages);

// A key that turns the page: +1 (on), -1 (back) or 0. Typing in a field, a key with a modifier, Shift with an arrow
// (the browser extends a selection with it) and Space on a button or a link (it presses them) never turn.
export function turnKey(event, rtl = false) {
  if (!event || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return 0;
  const target = event.target, tag = target?.tagName ?? '';
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || target?.isContentEditable) return 0;
  const key = event.key;
  if ((key === 'ArrowRight' || key === 'ArrowLeft') && event.shiftKey) return 0;
  if (key === ' ' || key === 'Spacebar') return /^(BUTTON|A|SUMMARY)$/.test(tag) || target?.getAttribute?.('role') === 'button' ? 0 : event.shiftKey ? -1 : 1;
  if (key === 'PageDown') return 1;
  if (key === 'PageUp') return -1;
  if (key === 'ArrowRight') return rtl ? -1 : 1;
  if (key === 'ArrowLeft') return rtl ? 1 : -1;
  return 0;
}

// One wheel or trackpad gesture turns one page. Movement is summed until it passes `threshold` px (horizontal or
// vertical, whichever is larger; a mouse wheel's notch is one gesture); then nothing more turns until the wheel has
// been still for `quiet` ms, so a trackpad's momentum after a swipe never turns a second page.
export function createWheelTurner({threshold = 36, quiet = 240, now = () => performance.now()} = {}) {
  let sum = 0, locked = false, last = -Infinity;
  return event => {
    if (!event || event.ctrlKey) return 0;            // a pinch zooms; it never turns
    const t = now();
    if (t - last > quiet) { locked = false; sum = 0 }
    last = t;
    if (locked) return 0;
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
    const dx = (event.deltaX || 0) * scale, dy = (event.deltaY || 0) * scale;
    sum += Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (Math.abs(sum) < threshold) return 0;
    const step = Math.sign(sum);
    locked = true; sum = 0;
    return step;
  };
}

// A chapter worth turning to: readable, with at least one leaf (text or a picture). Spine items with nothing in them
// (an empty navigation document, a missing cover page) are passed over.
export const turnable = item => Boolean(item?.available) && (item.parts ?? []).some(part => (part?.blocks ?? 0) > 0);
export function nextTurnable(spine, idx, step) {
  for (let k = idx + step; k >= 0 && k < (spine?.length ?? 0); k += step) if (turnable(spine[k])) return k;
  return null;
}

// "Pages 11–12 of 31", "Page 31 of 31": where the spread is in this chapter.
export function pagesLabel(spread, columns, pages) {
  const first = spread * pages + 1, last = Math.min(columns, first + pages - 1);
  return last > first ? `Pages ${first}–${last} of ${columns}` : `Page ${first} of ${columns}`;
}

// The contents entry for a place: the last entry at or before it (by chapter, then by block within the chapter).
export function entryAt(toc, spineIdx, block = null) {
  let found = null;
  for (const row of Array.isArray(toc) ? toc : []) {
    if (typeof row?.spineIdx !== 'number') continue;
    if (row.spineIdx < spineIdx || (row.spineIdx === spineIdx && (typeof row.blockIdx !== 'number' || (block !== null && row.blockIdx <= block)))) found = row;
  }
  return found;
}
// The entry's ancestors, nearest first (by depth, from the flat list).
export function ancestorsOf(toc, entry) {
  const out = [];
  if (!entry) return out;
  let depth = entry.depth ?? 0;
  for (let k = (toc ?? []).indexOf(entry) - 1; k >= 0 && depth > 0; k--) if ((toc[k].depth ?? 0) < depth) { out.push(toc[k]); depth = toc[k].depth ?? 0 }
  return out;
}
// The name of where the reader is (the header's line, the foot line under the pages, a search match, a highlight):
// the nearest contents entry at or before the place, with its parent when nested ("Part two › A Long Night"), then the
// nearest heading the text has under it ("Genesis 2" for a bare number, else "Chapter 3 · The Storm"); for a book with
// no contents list the made-up one names the chapters. Else the chapter's own name, else "Section 7 of 1365".
const BARE = /^\s*(\d{1,4}|[ivxlcdm]{1,8})\s*$/i;
const MADE_UP = new Set(['no_toc','toc_unreadable']);
export function placeLabel(book, spineIdx, block = null) {
  if (!book || typeof spineIdx !== 'number') return '';
  const real = !(book.warnings ?? []).some(row => MADE_UP.has(row?.code));
  const items = outline(book), entry = entryAt(items,spineIdx,block);
  const head = entry?.heading && (real || entry.spineIdx === spineIdx) ? entry : null;
  let name = '';
  if (real && entry?.label) {
    const own = head ? ancestorsOf(items,entry).find(row => !row.heading) : entry;
    const parent = own ? ancestorsOf(items,own).find(row => !row.heading) : null;
    name = own?.label ? (parent?.label ? `${parent.label} › ${own.label}` : own.label) : '';
  }
  if (!name) name = book.spine?.[spineIdx]?.title || (real && entry?.label && !entry.heading ? entry.label : '') || `Section ${spineIdx + 1} of ${book.spine?.length ?? spineIdx + 1}`;
  if (!head) return name;
  return BARE.test(head.label) ? `${name} ${head.label.trim()}` : `${name} · ${head.label}`;
}

// ---- measuring what the browser laid out ----------------------------------------------------------------------------
const rtlOf = article => getComputedStyle(article).direction === 'rtl';
const boxes = node => [...node.getClientRects()].filter(r => r.width > 0 || r.height > 0);

// The column a DOM node starts in (its first box), or null when it has none.
export function columnOfNode(article, node, geometry) {
  const first = boxes(node)[0];
  return first ? columnAt(first,article.getBoundingClientRect(),geometry,rtlOf(article)) : null;
}
// How many columns (pages) the chapter takes: where its end marker is.
export function columnCount(article, end, geometry) {
  const at = end ? columnOfNode(article,end,geometry) : null;
  return Math.max(1,(at ?? 0) + 1);
}
// One character of a leaf as a range (the character at `k`, or the last one at the leaf's end).
function charRange(leaf, k) {
  const doc = leaf.ownerDocument, length = leafLength(leaf);
  if (!length) return null;
  let left = Math.min(Math.max(0,k),length - 1), found = null;
  const walk = root => {
    for (let n = root.firstChild; n && !found; n = n.nextSibling) {
      if (n.nodeType === 3) {
        const chars = [...n.data];
        if (left < chars.length) { const start = chars.slice(0,left).join('').length; found = [n,start,start + chars[left].length] } else left -= chars.length;
      } else if (n.nodeType === 1 && !n.hasAttribute('data-skip')) { if (n.tagName === 'BR') { if (left === 0) return; left -= 1 } else walk(n) }
    }
  };
  walk(leaf);
  if (!found) return null;
  const range = doc.createRange(); range.setStart(found[0],found[1]); range.setEnd(found[0],found[2]);
  return range;
}
function columnOfChar(article, leaf, k, geometry, origin, rtl) {
  const range = charRange(leaf,k), rect = range ? boxes(range)[0] : null;
  if (rect) return columnAt(rect,origin,geometry,rtl);
  const own = boxes(leaf)[0];
  return own ? columnAt(own,origin,geometry,rtl) : null;
}
// The column holding chapter offset `cp` (the leaf holding it, then the character).
export function columnOfOffset(article, cp, geometry) {
  const leaves = leavesOf(article);
  if (!leaves.length) return 0;
  let low = 0, high = leaves.length - 1, found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (Number(leaves[mid].dataset.o) <= cp) { found = mid; low = mid + 1 } else high = mid - 1;
  }
  const leaf = leaves[found];
  const origin = article.getBoundingClientRect(), rtl = rtlOf(article);
  return columnOfChar(article,leaf,cp - Number(leaf.dataset.o),geometry,origin,rtl) ?? 0;
}
// The chapter offset of the first character shown in spread `spread` (the place a page turn saves), and the leaf's
// block index. A spread that shows no text (a picture, a note) gives the first leaf that starts after it.
export function firstOffsetIn(article, spread, geometry) {
  const leaves = leavesOf(article);
  if (!leaves.length) return {offset:0, block:null};
  const origin = article.getBoundingClientRect(), rtl = rtlOf(article), first = spread * geometry.pages;
  const lastColumn = leaf => { const all = boxes(leaf); return all.length ? columnAt(all[all.length - 1],origin,geometry,rtl) : -1 };
  // The first leaf that reaches into this spread (or beyond): binary search, leaves run through the columns in order.
  let low = 0, high = leaves.length - 1, at = leaves.length - 1;
  while (low <= high) { const mid = (low + high) >> 1; if (lastColumn(leaves[mid]) >= first) { at = mid; high = mid - 1 } else low = mid + 1 }
  const leaf = leaves[at], o = Number(leaf.dataset.o), block = Number(leaf.dataset.i);
  const startColumn = columnOfChar(article,leaf,0,geometry,origin,rtl);
  if (startColumn === null || startColumn >= first) return {offset:o, block};
  // The leaf began on an earlier page: the first of its characters on this one.
  let lo = 0, hi = Math.max(0,leafLength(leaf) - 1), found = hi;
  while (lo <= hi) { const mid = (lo + hi) >> 1; const column = columnOfChar(article,leaf,mid,geometry,origin,rtl); if (column !== null && column >= first) { found = mid; hi = mid - 1 } else lo = mid + 1 }
  return {offset:o + found, block};
}
