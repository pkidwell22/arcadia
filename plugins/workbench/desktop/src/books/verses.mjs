// Verses: what the reader knows about a chapter's verse numbers, read from its cleaned block tree (CONTRACT.md 7.3).
// Pure (no React, no DOM), so the unit tests import it directly.
//
// A verse number is an inline mark the cleaner marked small and raised (`fx` "rs", from the book's CSS or a class
// such as `verse`, `v`, `versenum`) holding only a number ("14", "14 " with a no-break space, "14a"). It stays text
// and keeps its place in the offsets (CONTRACT 7.3, "Verse numbers stay text"); nothing here changes the tree.
// A chapter of a book of the Bible starts at a heading that is only a number ("1", "Chapter 1", "Psalm 23",
// "Genesis 1"), at a drop label holding only a number at a paragraph's start, or at a "3:1" verse mark. Books whose
// raised numbers do not count up by one (line numbers every fifth line of a poem) have no verses, and every feature
// built on verses disappears for them.
import { LEAVES, MAX_DEPTH, cpLength } from './tree.mjs';
import { outline } from './helpers.mjs';
import { ancestorsOf, entryAt } from './paging.mjs';

const INLINE = new Set(['em','strong','sup','sub','code','span','a']);
const NUMBER = /^[\s\u00a0]*(\d{1,3})[a-z]?[\s\u00a0.]*$/;
const PAIR = /^[\s\u00a0]*(\d{1,3})[:.](\d{1,3})[a-z]?[\s\u00a0]*$/;
const HEADING = /^\s*(?:[\p{L}][\p{L}\p{M}'’. ]{0,40}?\s)?(\d{1,3})\s*$/u;
const own = (node, key) => (node && Object.prototype.hasOwnProperty.call(node,key) ? node[key] : undefined);
const kind = node => (node && typeof node === 'object' && !Array.isArray(node) && typeof own(node,'t') === 'string' ? node.t : null);
const kids = node => (Array.isArray(own(node,'c')) ? node.c : []);
const hasFx = (node, token) => typeof own(node,'fx') === 'string' && node.fx.split(' ').includes(token);
const textOf = (node, depth = 0) => {
  if (depth > MAX_DEPTH) return '';
  let out = '';
  for (const item of kids(node)) if (typeof item === 'string') out += item; else if (kind(item) === 'br') out += '\n'; else if (INLINE.has(kind(item))) out += textOf(item,depth + 1);
  return out;
};
const SPACE = /[\s\u00a0]/;

// The verse index of a chapter's blocks (in order, as delivered: all of a chapter's parts joined):
// {verses:[{verse, chapter, start, numEnd, end, block}], chapters:[{chapter, start, numEnd, block}], length}. Offsets are chapter
// code points; `numEnd` is just after the number (and the space it carries); `end` is where the verse's text ends
// (before the next verse number, the next heading or chapter mark, or the chapter's end, without the spaces before it).
// `chapter` is null where nothing in the text names it (a book whose every chapter is its own file).
export function verseIndex(blocks) {
  const verses = [], chapters = [], heads = [];
  const chunks = [];
  let length = 0, chapter = null, leaves = 0, whole = true;
  const visitInline = (items, at, block, depth) => {
    if (depth > MAX_DEPTH) return at;
    for (const item of items) {
      if (typeof item === 'string') { chunks.push(item); at += cpLength(item); continue }
      const t = kind(item);
      if (t === 'br') { chunks.push('\n'); at += 1; continue }
      if (!INLINE.has(t)) continue;
      if (hasFx(item,'rs') || hasFx(item,'drop')) {
        const text = textOf(item), size = cpLength(text);
        const pair = hasFx(item,'rs') ? PAIR.exec(text) : null, single = NUMBER.exec(text);
        if (pair) {
          chapter = Number(pair[1]);
          chapters.push({chapter, start:at, numEnd:at, block});
          verses.push({verse:Number(pair[2]), chapter, start:at, numEnd:at + size, block});
        } else if (single && hasFx(item,'rs')) verses.push({verse:Number(single[1]), chapter, start:at, numEnd:at + size, block});
        else if (single) { chapter = Number(single[1]); chapters.push({chapter, start:at, numEnd:at + size, block}) }
        if (pair || single) { chunks.push(text); at += size; continue }
      }
      at = visitInline(kids(item),at,block,depth + 1);
    }
    return at;
  };
  const visit = (items, depth) => {
    if (!Array.isArray(items) || depth > MAX_DEPTH) return;
    for (const node of items) {
      const t = kind(node);
      if (!t) continue;
      if (!LEAVES.has(t)) { if (t !== 'hs' && t !== 'img') visit(kids(node),depth + 1); continue }
      const block = Number.isSafeInteger(own(node,'i')) ? node.i : null;
      if (leaves++) { chunks.push('\n'); length += 1 }
      const start = Number.isSafeInteger(own(node,'o')) ? node.o : length;
      if (start !== length) whole = false;      // offsets from the tree win (a part delivered alone): no text to trim with
      length = start;
      if (t === 'h') {
        heads.push(start);
        const words = textOf(node), named = HEADING.exec(words);
        if (named) { chapter = Number(named[1]); chapters.push({chapter, start, numEnd:start + cpLength(words), block}) }
      }
      length = visitInline(kids(node),start,block,0);
    }
  };
  visit(blocks,0);
  const text = whole ? chunks.join('') : '';
  // Raised numbers that do not count up by one (a poem's line numbers, 5, 10, 15) are not verses.
  let steps = 0, ones = 0;
  for (let k = 1; k < verses.length; k++) if (verses[k].chapter === verses[k - 1].chapter && verses[k].block !== null) { steps++; if (verses[k].verse === verses[k - 1].verse + 1) ones++ }
  if (steps && ones / steps < 0.5) return {verses:[], chapters:[], length, text:''};
  const stops = [...heads,...chapters.map(row => row.start)].sort((a, b) => a - b);
  const at = cp => text.length === length ? text[cp] : null;
  for (let k = 0; k < verses.length; k++) {
    const v = verses[k], next = verses[k + 1]?.start ?? length;
    const stop = stops.find(s => s > v.start && s >= v.numEnd) ?? length;
    let end = Math.max(v.numEnd,Math.min(next,stop));
    while (end > v.numEnd && at(end - 1) !== null && SPACE.test(at(end - 1))) end--;
    v.end = end;
  }
  return {verses, chapters, length, text:text.length === length ? text : ''};
}
export const hasVerses = index => Boolean(index?.verses?.length);

// The verse whose number is at chapter offset `cp` (a click on it), or null.
export function verseAtNumber(index, cp) {
  for (const v of index?.verses ?? []) { if (v.start <= cp && cp < v.numEnd) return v; if (v.start > cp) break }
  return null;
}
// The verse holding offset `cp` (its number or its text), or null.
export function verseAt(index, cp) {
  let found = null;
  for (const v of index?.verses ?? []) { if (v.start > cp) break; found = v }
  return found && cp < Math.max(found.end,found.numEnd) ? found : null;
}

// What to call a place in a book of the Bible: the book's name and the chapter number. The name is the contents entry
// the verse is under (its parent when that entry only numbers the chapter: "Chapter 3" under "The First Book"; the
// words before the number when it names both: "Psalm 23"); the chapter is the one the text marks, else the number in
// that entry. `book` is the reader's book (its contents and spine), `spineIdx` the chapter file.
const GENERIC = /^(?:chapter|chap\.?|ch\.?|section|part|kapitel|chapitre|cap[ií]tulo|capitolo)$/i;
const ENDS = /^(.*?)[\s\u00a0]*(\d{1,3})$/;
export function namer(book, spineIdx) {
  const items = outline(book), cache = new Map();
  const fallback = book?.spine?.[spineIdx]?.title || book?.title || '';
  return v => {
    const key = `${v.block}:${v.chapter}`;
    if (cache.has(key)) return cache.get(key);
    const entry = entryAt(items,spineIdx,v.block ?? null);
    const mine = entry && !entry.heading ? entry : entry ? ancestorsOf(items,entry).find(row => !row.heading) ?? null : null;
    const usable = mine && (mine.spineIdx === spineIdx || entry?.spineIdx === spineIdx) ? mine : null;
    const parent = usable ? ancestorsOf(items,usable).find(row => !row.heading) ?? null : null;
    let name = (usable?.label ?? fallback).trim(), chapter = v.chapter;
    const split = ENDS.exec(name);
    if (split && (chapter === null || Number(split[2]) === chapter)) {
      const words = split[1].replace(/[\s:.,·–-]+$/,'').trim();
      chapter = Number(split[2]);
      name = words && !GENERIC.test(words) ? words : (parent?.label ?? book?.title ?? name).trim();
    }
    const out = {book:name, chapter};
    cache.set(key,out);
    return out;
  };
}

// "Genesis 1:14", "Genesis 1:14–15", "Genesis 1:31–2:3", "Kings III 22:53–Kings IV 1:1", "Jude 3" (no chapter known).
export function formatReference(from, to = from) {
  const one = p => (p.chapter === null || p.chapter === undefined ? `${p.verse}` : `${p.chapter}:${p.verse}`);
  const head = `${from.book} ${one(from)}`;
  if (to.book === from.book && to.chapter === from.chapter) return to.verse === from.verse ? head : `${head}–${to.verse}`;
  if (to.book === from.book) return `${head}–${one(to)}`;
  return `${head}–${to.book} ${one(to)}`;
}

// The reference of the passage [start, end) of a chapter whose verse index is `index`, or null when no verse is in it.
// The first verse is the one the passage starts in (or the first that starts inside it, for a passage that begins
// before verse 1 or between verses); the last is the last whose text the passage reaches (a passage that ends on a
// verse number does not take that verse). `name(verse)` gives {book, chapter} (namer above). Answers
// {label, from:{book, chapter, verse}, to:{…}}.
export function referenceOf({index, start, end, name}) {
  const verses = index?.verses ?? [];
  if (!verses.length || !(end > start)) return null;
  let first = verseAt(index,start);
  if (!first) first = verses.find(v => v.start >= start && v.start < end) ?? null;
  if (!first) return null;
  let last = first;
  for (const v of verses) { if (v.start >= end) break; if (v.start > first.start && end > v.numEnd) last = v }
  const label = p => ({...(name ? name(p) : {book:'', chapter:p.chapter}), verse:p.verse});
  const from = label(first), to = label(last);
  return {label:formatReference(from,to).trim(), from, to};
}

// The passage's text without its verse numbers (and the no-break space that follows each), as copied with a
// reference: "In the beginning God made the heaven and the earth. But the earth was unsightly". `start` is the
// passage's chapter offset.
export function withoutNumbers(quote, start, index) {
  const chars = [...String(quote ?? '')], end = start + chars.length;
  const drop = new Uint8Array(chars.length);
  // The verse numbers, and the chapter numbers (a heading "2", a drop label) a passage over two chapters carries.
  for (const v of [...(index?.verses ?? []),...(index?.chapters ?? [])]) {
    if (v.numEnd <= start || v.start >= end) continue;
    for (let k = Math.max(v.start,start); k < Math.min(v.numEnd,end); k++) drop[k - start] = 1;
  }
  return chars.filter((_, k) => !drop[k]).join('').replace(/[ \u00a0]{2,}/g,' ').replace(/ +\n/g,'\n').replace(/\n[ \u00a0]+/g,'\n').replace(/\n{2,}/g,'\n').trim();
}

// What Copy puts on the clipboard: for a passage with verses, its text without the numbers and its reference with the
// book's title, "And God said, Let there be lights… (Genesis 1:14, Updated Brenton English Septuagint)"; for anything
// else, the text exactly as selected (a chapter title and the book's name after a sentence of a novel is noise, not help).
export function copyWithReference({quote, start, index, name, bookTitle}) {
  const ref = referenceOf({index, start, end:start + [...String(quote ?? '')].length, name});
  if (!ref) return {text:String(quote ?? ''), reference:null};
  const title = String(bookTitle ?? '').trim();
  return {text:`${withoutNumbers(quote,start,index)} (${ref.label}${title ? `, ${title}` : ''})`, reference:ref.label};
}

// The whole verse a click on its number selects: from its number to where its text ends.
export const verseSpan = v => ({start:v.start, end:Math.max(v.end,v.numEnd)});
