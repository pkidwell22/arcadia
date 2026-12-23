// Small pure helpers for the books UI (no React here, so the unit tests import them directly).

// Is an element on screen? The app keeps a tab it is not showing mounted under visibility:hidden (its box unchanged),
// so a key or a lookup that reaches the document must ask this before it acts for a reader.
export function onScreen(element) {
  if (!element?.isConnected) return false;
  if (typeof element.checkVisibility === 'function') return element.checkVisibility({visibilityProperty:true});
  return element.ownerDocument?.defaultView?.getComputedStyle?.(element).visibility !== 'hidden';
}

// "3 days ago", "yesterday", "5 minutes ago": the time since a moment, in plain words.
export function since(seconds, now = Date.now() / 1000) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '';
  const words = new Intl.RelativeTimeFormat(undefined,{numeric:'auto'}), gap = Math.max(0,now - seconds);
  if (gap < 60) return 'just now';
  if (gap < 3600) return words.format(-Math.floor(gap / 60),'minute');
  if (gap < 86400) return words.format(-Math.floor(gap / 3600),'hour');
  if (gap < 86400 * 30) return words.format(-Math.floor(gap / 86400),'day');
  if (gap < 86400 * 365) return words.format(-Math.floor(gap / (86400 * 30)),'month');
  return words.format(-Math.floor(gap / (86400 * 365)),'year');
}
export const authorsText = authors => (Array.isArray(authors) ? authors.filter(a => typeof a === 'string' && a.trim()).slice(0,3).join(', ') : '');

// A spine item's name: its own (from the contents or its first heading), else the contents entry pointing into it,
// else "Section 7" (a spine item is not always a chapter: a book scanned page by page has one per printed page).
export const chapterTitle = (book, idx) => {
  const entry = book.toc?.find(row => row.spineIdx === idx);
  return book.spine[idx]?.title || entry?.label || `Section ${idx + 1}`;
};
// The first chapter worth opening a book at: the first readable linear one that has something in it and is not a
// contents page (an empty navigation document, a missing cover page or the book's own contents is passed over).
const filled = item => item.available && (!Array.isArray(item.parts) || !item.parts.length || item.parts.some(part => (part?.blocks ?? 1) > 0));
export const firstReadable = spine => {
  for (const test of [item => filled(item) && item.linear && !item.contents, item => filled(item) && item.linear, filled, item => item.available && item.linear, item => item.available]) {
    const at = spine.findIndex(test);
    if (at >= 0) return at;
  }
  return 0;
};

// The book's outline: its contents list, with the headings found in the text under an entry whose section holds at
// least two headings besides its own and that the contents list says nothing more about (a Bible's chapter numbers
// under each book; a chapter's sections). Depth of a heading: one below its entry, more by its level. In reading
// order, so entryAt / ancestorsOf (paging.mjs) work on it as on the contents. Heading entries carry `heading:true`.
const same = (a, b) => String(a ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim() === String(b ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const outlines = new WeakMap();
export function outline(book) {
  if (!book || typeof book !== 'object') return [];
  if (outlines.has(book)) return outlines.get(book);
  const toc = (Array.isArray(book.toc) ? book.toc : []).filter(row => row && typeof row === 'object');
  const spine = Array.isArray(book.spine) ? book.spine : [];
  const at = row => [row.spineIdx, typeof row.blockIdx === 'number' ? row.blockIdx : 0];
  const before = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const out = [];
  toc.forEach((entry, k) => {
    out.push(entry);
    if (typeof entry.spineIdx !== 'number' || entry.spineIdx >= spine.length) return;
    const from = at(entry), next = toc.slice(k + 1).find(row => typeof row.spineIdx === 'number' && !before(at(row),from));
    const to = next ? at(next) : [spine.length, 0];
    if (next && next.depth > entry.depth) return;       // the contents list goes deeper here itself
    const heads = [];
    for (let s = from[0]; s < Math.min(spine.length,to[0] + 1) && heads.length < 400; s++) for (const head of Array.isArray(spine[s]?.headings) ? spine[s].headings : []) {
      if (!head || typeof head.label !== 'string' || !head.label.trim() || typeof head.blockIdx !== 'number') continue;
      const where = [s, head.blockIdx];
      if (!before(where,from) && before(where,to)) heads.push({...head, spineIdx:s});
    }
    const own = heads[0] && ((heads[0].spineIdx === from[0] && heads[0].blockIdx <= from[1] + 2) || same(heads[0].label,entry.label)) ? heads[0] : null;
    const kids = heads.filter(head => head !== own && !same(head.label,entry.label));
    if (kids.length < 2) return;
    const top = Math.min(...kids.map(head => head.level || 2));
    const depth = Number.isSafeInteger(entry.depth) ? entry.depth : 0;
    for (const head of kids) out.push({ord:`h${head.spineIdx}:${head.blockIdx}`, depth:depth + 1 + Math.max(0,Math.min(2,(head.level || 2) - top)), label:head.label.trim(),
      spineIdx:head.spineIdx, blockIdx:head.blockIdx, heading:true});
  });
  outlines.set(book,out);
  return out;
}

// Which delivered part of a chapter holds a chapter offset ({offset}) or a block index ({block}).
export function partFor(parts, target) {
  if (!Array.isArray(parts) || !parts.length) return 0;
  let found = 0;
  parts.forEach((part, n) => {
    if (target.offset !== undefined && typeof part.start === 'number' && part.start <= target.offset) found = n;
    if (target.block !== undefined && typeof part.firstBlock === 'number' && part.firstBlock <= target.block) found = n;
  });
  return found;
}
export const inPart = (part, leaf) => typeof part?.firstBlock === 'number' && leaf >= part.firstBlock && leaf < part.firstBlock + part.blocks;

// The flat contents list ({ord, depth, label, spineIdx, blockIdx}) as a tree, by depth.
export function nestToc(toc) {
  const root = {depth:-1, children:[]}, stack = [root];
  for (const entry of Array.isArray(toc) ? toc : []) {
    if (!entry || typeof entry !== 'object') continue;
    const depth = Math.max(0,Math.min(8,Number.isSafeInteger(entry.depth) ? entry.depth : 0));
    while (stack.length > 1 && stack.at(-1).depth >= depth) stack.pop();
    const node = {entry, depth, children:[]};
    stack.at(-1).children.push(node);
    stack.push(node);
  }
  return root.children;
}
// The contents entry for the chapter being read: its own, else the last one before it.
export const currentEntry = (toc, idx) => (toc ?? []).find(row => row.spineIdx === idx) ?? (toc ?? []).filter(row => typeof row.spineIdx === 'number' && row.spineIdx < idx).at(-1) ?? null;

// What else a delete takes with it: ", and its 12 highlights (3 with notes)".
export function withMarks(book) {
  const marks = Number.isSafeInteger(book.highlightCount) ? book.highlightCount : 0, notes = Number.isSafeInteger(book.noteCount) ? book.noteCount : 0;
  if (!marks) return '';
  const what = `${marks} ${marks === 1 ? 'highlight' : 'highlights'}`;
  return notes ? `, and its ${what} (${notes === marks ? (marks === 1 ? 'with its note' : 'all with notes') : `${notes} with ${notes === 1 ? 'a note' : 'notes'}`})` : `, and its ${what}`;
}
