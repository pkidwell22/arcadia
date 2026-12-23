// Verses in the reader (the DOM and React side of verses.mjs): the verse index of the chapter shown, verse numbers
// that select their verse (a click, or Enter / Space on one), the running head naming the verses on the page or
// spread shown, the text Copy puts on the clipboard, and the references of highlights in other chapters (Send to a
// Page). For a book without verse numbers every hook here does nothing and every label is null.
//
// Keyboard: verse numbers are buttons (role, name "Select verse 14", a tooltip) with ONE tab stop between them: the
// first verse number on the page or spread shown (scrolled: the first one in view) takes Tab; from a verse number,
// ArrowDown / ArrowUp move to the next or previous one (turning the page when it is on the next), Enter or Space
// selects that verse. So a chapter of fifty verses adds one stop to the tab order, not fifty.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { chapterOf, firstVisibleLeaf, leafLength, leafOf, leavesOf, offsetAtPoint, offsetsToRange, pointOffset } from './offsets.mjs';
import { firstOffsetIn } from './paging.mjs';
import { partOf } from './chapters.mjs';
import { copyWithReference, hasVerses, namer, referenceOf, verseIndex, verseSpan, withoutNumbers } from './verses.mjs';

const EMPTY = Object.freeze({verses:[], chapters:[], length:0, text:''});

// The chapter's verse index from the blocks drawn (all its parts, once they are in) and how its verses are named.
export function useVerses(book, idx, blocks) {
  const index = useMemo(() => (Array.isArray(blocks) && blocks.length ? verseIndex(blocks) : EMPTY),[blocks]);
  const name = useMemo(() => namer(book,idx),[book,idx]);
  return useMemo(() => {
    const has = hasVerses(index);
    return {index, name, has,
      // "Genesis 1:14–15", or null (no verse in the passage, or a book without verses).
      reference:(start, end) => (has ? referenceOf({index, start, end, name})?.label ?? null : null),
      // What Copy puts on the clipboard for a passage of this chapter.
      copy:(quote, start) => (has ? copyWithReference({quote, start, index, name, bookTitle:book.title}).text : String(quote ?? '')),
      // A passage's words as they are shown (the Ask rail's quote): without its verse numbers; any other book's as they are.
      words:(quote, start) => (has ? withoutNumbers(quote,start,index) : String(quote ?? ''))};
  },[index,name,book]);
}

// The verse index of a chapter that is not drawn (a Go to into it, the references of its highlights), from its parts
// as the reader fetches them (kept by chapters.mjs). A few are kept here too, keyed by the chapter's digest.
const indexes = new Map();
export function chapterVerses(api, book, spineIdx) {
  const item = book?.spine?.[spineIdx];
  if (!item?.available) return Promise.resolve(EMPTY);
  const key = `${api.cacheKey?.() ?? api.epoch?.() ?? 0}/${book.id}/${spineIdx}/${item.digest ?? ''}`;
  if (!indexes.has(key)) {
    const job = (async () => {
      const blocks = [];
      for (let k = 0; k < Math.max(1,item.parts?.length ?? 1); k++) blocks.push(...((await partOf(api,book.id,spineIdx,k))?.blocks ?? []));
      return verseIndex(blocks);
    })();
    job.catch(() => indexes.delete(key));
    indexes.set(key,job);
    while (indexes.size > 12) indexes.delete(indexes.keys().next().value);
  }
  return indexes.get(key);
}
// id → {where:"Genesis 1:14", quote:<its words without the verse numbers>} for highlights (in any chapter) whose passage
// has verses. Chapters are read only when the chapter shown has verses (`known`), so a novel never fetches anything.
export async function verseLabels(api, book, items, known) {
  const out = new Map();
  if (!known) return out;
  const by = new Map();
  for (const item of items ?? []) if (typeof item?.spineIdx === 'number' && item.anchorState !== 'orphaned') { if (!by.has(item.spineIdx)) by.set(item.spineIdx,[]); by.get(item.spineIdx).push(item) }
  for (const [spineIdx, rows] of by) {
    let index;
    try { index = await chapterVerses(api,book,spineIdx) } catch { continue }
    if (!hasVerses(index)) continue;
    const name = namer(book,spineIdx);
    for (const item of rows) { const ref = referenceOf({index, start:item.start, end:item.end, name}); if (ref) out.set(item.id,{where:ref.label, quote:withoutNumbers(item.quote,item.start,index)}) }
  }
  return out;
}

const boxOf = node => node?.getBoundingClientRect?.() ?? null;
const inside = (r, view) => r.width > 0 && r.left >= view.left - 1 && r.right <= view.right + 1 && r.top >= view.top - 1 && r.bottom <= view.bottom + 1;

// The first verse number inside `box` (falling back to the first in the chapter). Elements run monotonically along the
// inline axis in paged mode (left-to-right for LTR, right-to-left for RTL) and vertically in scrolled mode, so binary
// search jumps straight to the visible window instead of measuring thousands of off-screen verse numbers.
export function firstVisibleVerse(all, box, paged, rtl = false) {
  const n = all.length;
  if (!n) return null;
  const reached = paged
    ? (rtl ? r => r.right <= box.right + 1 : r => r.left >= box.left - 1)
    : r => r.bottom >= box.top - 1;
  const past = paged
    ? (rtl ? r => r.right < box.left - 1 : r => r.left > box.right + 1)
    : r => r.top > box.bottom + 1;
  let low = 0, high = n - 1, at = n;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (reached(all[mid].getBoundingClientRect())) { at = mid; high = mid - 1 } else low = mid + 1;
  }
  for (let i = at; i < n; i++) {
    const r = all[i].getBoundingClientRect();
    if (inside(r,box)) return all[i];
    if (past(r)) break;
  }
  return all[0];
}

// Verse numbers that select their verse. `view`: the clipped spread (pages) or the scrolling box.
export function useVerseNumbers({article, verses, view, paged, spread, scroller, reveal}) {
  const latest = useRef(null);
  latest.current = {verses, view, paged, reveal};
  // Mark each verse number of this chapter (not of a footnote shown from elsewhere) as the button it is.
  useLayoutEffect(() => {
    if (!article || !verses.has) return;
    const byStart = new Map(verses.index.verses.map(v => [v.start,v]));
    let fresh = false;
    for (const el of article.querySelectorAll('.bk-rs:not([data-verse])')) {
      const leaf = leafOf(el);
      if (!leaf || chapterOf(leaf) !== article) continue;
      const v = byStart.get(Number(leaf.dataset.o) + pointOffset(leaf,el,0));
      if (!v) continue;
      const words = `Select verse ${v.verse}`;
      el.dataset.verse = String(v.verse);
      el.dataset.verseAt = String(v.start);
      el.setAttribute('role','button');
      el.setAttribute('aria-label',words);
      el.title = words;
      el.tabIndex = -1;
      fresh = true;
    }
    if (fresh) roving();
  },[article,verses]);
  // One tab stop: the first verse number shown.
  const roving = () => {
    if (!article || !verses.has) return;
    const box = boxOf(latest.current.view) ?? {top:0, bottom:window.innerHeight, left:-Infinity, right:Infinity};
    const all = article.querySelectorAll('[data-verse]');
    const first = firstVisibleVerse(all,box,latest.current.paged,latest.current.paged && getComputedStyle(article).direction === 'rtl');
    for (const el of article.querySelectorAll('[data-verse][tabindex="0"]')) if (el !== first) el.tabIndex = -1;
    if (first && first.tabIndex !== 0) first.tabIndex = 0;
  };
  useEffect(() => { roving() },[spread,paged,verses]);
  useEffect(() => {
    const box = scroller?.current;
    if (paged || !box || !verses.has) return;
    let frame = 0;
    const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; roving() }) };
    box.addEventListener('scroll',later,{passive:true});
    return () => { cancelAnimationFrame(frame); box.removeEventListener('scroll',later) };
  },[paged,verses,scroller?.current]);
  // A click (or Enter / Space) on a verse number selects the verse; ArrowDown / ArrowUp move between verse numbers.
  useEffect(() => {
    if (!article || !verses.has) return;
    const select = el => {
      const {verses} = latest.current, at = Number(el.dataset.verseAt);
      const v = verses.index.verses.find(row => row.start === at);
      if (!v) return false;
      const span = verseSpan(v), leaves = leavesOf(article), last = leaves.at(-1);
      const end = last ? Math.min(span.end,Number(last.dataset.o) + leafLength(last)) : span.end;
      const range = offsetsToRange(article,span.start,end);
      if (!range) return false;
      const selection = article.ownerDocument.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    };
    const click = event => {
      const el = event.target?.closest?.('[data-verse]');
      if (!el || event.button !== 0 || !article.contains(el) || event.detail > 1) return;
      const now = article.ownerDocument.getSelection();
      // A selection dragged from or to the number is the reader's own, and stays.
      if (now && !now.isCollapsed && now.toString().replace(/\s+/g,'').length > el.textContent.replace(/\s+/g,'').length) return;
      select(el);
    };
    const keys = event => {
      const el = event.target?.closest?.('[data-verse]');
      if (!el || event.target !== el || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') { event.preventDefault(); select(el); return }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const all = [...article.querySelectorAll('[data-verse]')], k = all.indexOf(el), next = all[k + (event.key === 'ArrowDown' ? 1 : -1)];
      event.preventDefault();
      if (!next) return;
      el.tabIndex = -1;
      next.tabIndex = 0;
      next.focus({preventScroll:latest.current.paged});
      if (latest.current.paged) latest.current.reveal?.(next);
    };
    article.addEventListener('click',click);
    article.addEventListener('keydown',keys);
    return () => { article.removeEventListener('click',click); article.removeEventListener('keydown',keys) };
  },[article,verses.has]);
}

// The verses on the page or spread shown, for the running head: "Genesis 1:11–25" (null without verses). Pages: from
// the spread's first character to the next spread's; scrolled: the text between the header and the foot of the view.
export function useVerseHead({article, verses, paged, geometry, spread, spreads, placed, scroller, head, onHead}) {
  const said = useRef(undefined);
  const tell = label => { if (said.current !== label) { said.current = label; onHead?.(label) } };
  useLayoutEffect(() => {
    if (!paged || !article || !geometry || !placed) return;
    if (!verses.has) { tell(null); return }
    const start = firstOffsetIn(article,spread,geometry).offset;
    const end = spread + 1 < spreads ? firstOffsetIn(article,spread + 1,geometry).offset : verses.index.length;
    tell(verses.reference(start,Math.max(end,start + 1)));
  },[paged,article,geometry,spread,spreads,placed,verses]);
  useEffect(() => {
    const box = scroller?.current;
    if (paged || !box || !article) return;
    if (!verses.has) { tell(null); return }
    let frame = 0;
    const read = () => {
      frame = 0;
      const top = (head?.current?.getBoundingClientRect().bottom ?? box.getBoundingClientRect().top) + 4, bottom = box.getBoundingClientRect().bottom - 4;
      const first = firstVisibleLeaf(article,top);
      if (!first) return;
      const fr = first.getBoundingClientRect();
      const start = fr.top >= top ? Number(first.dataset.o) : offsetAtPoint(article,fr.left + 2,top + 12) ?? Number(first.dataset.o);
      let last = first;
      for (const leaf of leavesOf(article)) { const r = leaf.getBoundingClientRect(); if (r.top >= bottom) break; last = leaf }
      const lr = last.getBoundingClientRect(), lastEnd = Number(last.dataset.o) + leafLength(last);
      const end = lr.bottom <= bottom ? lastEnd : offsetAtPoint(article,lr.right - 2,bottom - 12) ?? lastEnd;
      tell(verses.reference(start,Math.max(end,start + 1)));
    };
    const later = () => { if (!frame) frame = requestAnimationFrame(read) };
    read();
    box.addEventListener('scroll',later,{passive:true});
    return () => { cancelAnimationFrame(frame); box.removeEventListener('scroll',later) };
  },[paged,article,verses,scroller?.current]);
}
