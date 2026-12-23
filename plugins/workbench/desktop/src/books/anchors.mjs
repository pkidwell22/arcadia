// The pure side of highlights and search in the reader (no React here, so the unit tests import it directly):
// painting ranges with the CSS Custom Highlight API, reading a selection into chapter offsets, the passage handed to
// selection actions, the drawer's grouping, and snippet pieces. See marks.mjs, selection.mjs and search.mjs.
import { chapterOf, chapterSlice, leafIndex, rangeIn, rangeToOffsets } from './offsets.mjs';
import { COLORS, cleanColor, paintNames } from './colors.mjs';

export const PAINT = {mark:'bk-mark', active:'bk-mark-active', find:'bk-find', flash:'bk-flash'};
// Every name a highlight is painted under: amber keeps the two above, each other colour has its own pair (colors.mjs).
const PAINTED = [...new Set(COLORS.flatMap(color => Object.values(paintNames(color.id))))];
export const NOTE_LIMIT = 4000;
export const canPaint = () => typeof CSS !== 'undefined' && Boolean(CSS.highlights) && typeof Highlight === 'function';
export const cps = text => [...String(text ?? '')].length;
export const clip = (text, n = 60) => { const chars = [...String(text ?? '').replace(/\s+/g,' ').trim()]; return chars.length > n ? `${chars.slice(0,n - 1).join('')}…` : chars.join('') };

// The highlight registry is the document's, and several readers can be mounted at once (a book tab kept open behind
// another): each painter files its ranges under its own key, and a name is painted with every painter's ranges, so
// one reader never wipes another's highlights. With no painter left, every name is removed.
const layers = new Map();   // painter → Map(name → [Range])
const NAMES = new Set([...Object.values(PAINT),...PAINTED]);
function repaint(names) {
  for (const name of layers.size ? names : NAMES) {
    const all = [...layers.values()].flatMap(layer => layer.get(name) ?? []);
    if (!all.length && (!layers.size || (name !== PAINT.mark && name !== PAINT.active))) { CSS.highlights.delete(name); continue }
    const paint = new Highlight(...all);
    if (name.startsWith('bk-mark-active')) paint.priority = 1;
    CSS.highlights.set(name,paint);
  }
}

// id → [Range] for the highlights of one chapter, per rendered part (each part div carries data-start / data-end, its
// chapter offsets), and the same ranges registered for painting in each highlight's colour; the active one (its card
// open) is a little stronger. `owner`: the painter (one chapter of one reader), whose ranges replace its last ones.
export function paint(article, items, activeId = null, owner = article) {
  const ranges = new Map();
  if (article) for (const part of article.querySelectorAll(':scope > .bk-part')) {
    const low = Number(part.dataset.start), high = Number(part.dataset.end);
    let index = null;
    for (const item of items) {
      if (Number.isFinite(low) && Number.isFinite(high) && (item.end <= low || item.start > high)) continue;
      index ??= leafIndex(part,article);
      const range = rangeIn(index,item.start,item.end);
      if (!range) continue;
      if (!ranges.has(item.id)) ranges.set(item.id,[]);
      ranges.get(item.id).push(range);
    }
  }
  if (canPaint()) {
    const by = new Map(PAINTED.map(name => [name,[]])), colour = new Map(items.map(item => [item.id,cleanColor(item.color)]));
    for (const [id,list] of ranges) { const names = paintNames(colour.get(id)); by.get(id === activeId ? names.active : names.mark).push(...list) }
    layers.set(owner,by);
    repaint(by.keys());
  }
  return ranges;
}
// A painter is gone (its chapter or its reader closed): its ranges go; without `owner`, every painter's.
export function unpaint(owner) {
  if (!canPaint()) return;
  if (owner === undefined) layers.clear(); else layers.delete(owner);
  repaint(NAMES);
}

// A search result, marked for a moment and faded (at once, with reduced motion) by the article's --bk-find. `name`:
// PAINT.flash for a verse a Go to landed on (quieter).
export function markFor(article, range, reduce, name = PAINT.find) {
  if (!canPaint() || !article || !range) return () => {};
  const timers = [], key = {};
  layers.set(key,new Map([[name,[range]]]));
  repaint([name]);
  article.setAttribute('data-find','on');
  const end = () => { if (layers.delete(key)) repaint([name]); article.removeAttribute('data-find') };
  if (reduce) timers.push(setTimeout(end,1800));
  else { timers.push(setTimeout(() => article.setAttribute('data-find','fade'),1400)); timers.push(setTimeout(end,2400)) }
  return () => { timers.forEach(clearTimeout); end() };
}

// The highlights under a chapter offset, the shortest first (the one a click most likely meant).
export const hitsAt = (items, cp) => items.filter(item => item.start <= cp && cp < item.end).sort((a, b) => (a.end - a.start) - (b.end - b.start));

const DATE = new Intl.DateTimeFormat(undefined,{year:'numeric', month:'short', day:'numeric'});
export const noteDate = seconds => (typeof seconds === 'number' && Number.isFinite(seconds) ? DATE.format(new Date(seconds * 1000)) : '');

// Group a book's highlights for the drawer: chapters in reading order, then those not found in this edition.
export function groupNotes(items) {
  const placed = [], lost = [];
  for (const item of Array.isArray(items) ? items : []) (item.anchorState === 'orphaned' || item.spineIdx === null ? lost : placed).push(item);
  const chapters = [];
  for (const item of placed) {
    const last = chapters.at(-1);
    if (last && last.spineIdx === item.spineIdx) last.items.push(item);
    else chapters.push({spineIdx:item.spineIdx, title:item.chapterTitle || `Chapter ${item.spineIdx + 1}`, items:[item]});
  }
  return {chapters, lost};
}

export const HIGHLIGHT_LIMIT = 10000;
export const CONTEXT = 64;
const BUILT_IN = [
  {id:'highlight', icon:'highlight', label:'Highlight', key:'h', needsWrite:true},
  {id:'note', icon:'note', label:'Highlight and add a note', key:'n', needsWrite:true},
  {id:'copy', icon:'copy', label:'Copy'}
];
export function selectionActions(extra = [], write = true) {
  return [...BUILT_IN,...(Array.isArray(extra) ? extra : [])].filter(action => action && typeof action.id === 'string' && typeof action.icon === 'string' && (!action.needsWrite || write));
}

// What a selection in `article` is: {kind:'passage', offsets, range}, {kind:'cross'} (it leaves the chapter),
// {kind:'long'}, or null (no selection, or nothing of this chapter's text in it).
export function readSelection(article, selection = article?.ownerDocument?.getSelection?.()) {
  if (!article || !selection || !selection.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const inStart = article.contains(range.startContainer), inEnd = article.contains(range.endContainer);
  if (!inStart && !inEnd) return null;
  const startRoot = chapterOf(range.startContainer), endRoot = chapterOf(range.endContainer);
  if (inStart && inEnd && startRoot !== article && endRoot !== article && startRoot === endRoot) return null;   // inside a footnote shown from elsewhere
  const offsets = startRoot === article && endRoot === article ? rangeToOffsets(range) : null;
  if (!offsets) return {kind:'cross', range};
  if (offsets.end <= offsets.start) return null;
  if (offsets.end - offsets.start > HIGHLIGHT_LIMIT) return {kind:'long', range};
  const quote = chapterSlice(article,offsets.start,offsets.end);
  if (!quote.trim()) return null;
  return {kind:'passage', range, offsets, quote};
}

// A passage picked with the pointer is whole words: a drag that starts or ends inside one takes all of it. The same
// range when there is nothing to add. Within a run of text only (a word cut by markup keeps its cut).
const WORD = /[\p{L}\p{M}\p{N}'’]/u;
export function wholeWords(range) {
  const next = range.cloneRange(), from = next.startContainer, to = next.endContainer;
  const inside = (text, at) => at > 0 && at < text.length && WORD.test(text[at - 1]) && WORD.test(text[at]);
  if (from.nodeType === 3) { let at = next.startOffset; while (inside(from.data,at)) at -= 1; next.setStart(from,at) }
  if (to.nodeType === 3) { let at = next.endOffset; while (inside(to.data,at)) at += 1; next.setEnd(to,at) }
  return next;
}

// Where the selection control goes (selection.mjs). Pure, so the placement is tested without a browser.
export const BAR_ROOM = 40, BAR_GAP = 8;   // the row's height (34 px icons, 2 px padding, hairline) and its distance from the text
export const MARGIN_GAP = 40;              // from the text column to a row in the margin (the note marks sit in the first 30 px)
// Where the row goes, in viewport terms: `top` of the visible area is the bottom of the sticky header (the row
// is never put under it), `bottom` the bottom of the view. With `margin` ({x, width}: where the row would start in
// the free margin beside the text column, and its width), when the selection's first line is in view: in the
// margin, level with that line, so it covers no text at all. Else above the first line when it fits there; else
// below the last; else (a selection taller than the view) pinned at the bottom of the view. x: the middle of that line.
export function placeRow(rects, top, bottom, room = BAR_ROOM, gap = BAR_GAP, margin = null) {
  const lines = rects.filter(r => r.width > 0 && r.height > 0);
  if (!lines.length) return null;
  const first = lines[0], last = lines.at(-1), mid = r => r.left + r.width / 2;
  const firstSeen = lines.find(r => r.top >= top && r.bottom <= bottom);
  if (margin && firstSeen) return {y:Math.max(top + gap,Math.min(bottom - room - gap,firstSeen.top + firstSeen.height / 2 - room / 2)), x:margin.x + margin.width / 2, where:'margin'};
  if (first.top - gap - room >= top && first.top <= bottom) return {y:first.top - gap - room, x:mid(first), where:'above'};
  if (last.bottom + gap + room <= bottom && last.bottom >= top) return {y:last.bottom + gap, x:mid(last), where:'below'};
  const seen = lines.filter(r => r.bottom > top && r.top < bottom);
  return {y:Math.max(top + gap,bottom - room - gap), x:mid(seen.at(-1) ?? last), where:'pinned'};
}

export function passageOf(article, book, idx, digest, picked) {
  const {start, end} = picked.offsets;
  return Object.freeze({bookId:book.id, bookTitle:book.title, spineIdx:idx, spineHref:picked.offsets.spineHref, chapterTitle:article.getAttribute('aria-label') ?? null,
    digest, start, end, quote:picked.quote, prefix:chapterSlice(article,Math.max(0,start - CONTEXT),start), suffix:chapterSlice(article,end,end + CONTEXT)});
}


// A search excerpt as [{text, match}] pieces from its code-point marks; overlapping or out-of-range marks are dropped.
export function snippetParts(text, marks) {
  const chars = [...String(text ?? '')], out = [];
  let at = 0;
  for (const [a, b] of (Array.isArray(marks) ? marks : []).filter(m => Array.isArray(m) && Number.isSafeInteger(m[0]) && Number.isSafeInteger(m[1]) && m[1] > m[0]).sort((x, y) => x[0] - y[0])) {
    if (a < at || a >= chars.length) continue;
    if (a > at) out.push({text:chars.slice(at,a).join(''), match:false});
    out.push({text:chars.slice(a,Math.min(b,chars.length)).join(''), match:true});
    at = Math.min(b,chars.length);
  }
  if (at < chars.length) out.push({text:chars.slice(at).join(''), match:false});
  return out;
}
