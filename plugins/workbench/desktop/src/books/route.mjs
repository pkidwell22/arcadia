import { buildDriveRoute, parseRoute } from '../route.mjs';

// The reader's hash route: /books?book=<id>&at=<spine>:<offset>. An ID not shaped like one is never looked up;
// a position that is not shaped like one is left out (the book opens at its start).
export const BOOKS_ROUTE = '/books';
export const BOOKS_TAB = '/drive?kind=book';
export const DRIVE_BOOKS = buildDriveRoute({kind:'book'});

// Only an Artifacts listing can be a return address. Drop one-shot actions such as creating a folder.
export function bookReturnPath(from) {
  const {view, folder, driveView, kind, q} = parseRoute(from);
  return view === 'drive' ? buildDriveRoute({folder, view:driveView, kind, q}) : DRIVE_BOOKS;
}

const BOOK = /^bk_[0-9a-f]{32}$/;
const AT = /^(\d{1,6}):(\d{1,10})$/;
export const isBookId = value => typeof value === 'string' && BOOK.test(value);

export function parseAt(value) {
  const found = AT.exec(String(value ?? ''));
  if (!found) return null;
  const spine = Number(found[1]), offset = Number(found[2]);
  return Number.isSafeInteger(spine) && Number.isSafeInteger(offset) ? {spine, offset} : null;
}

// A passage to mark for a moment when the reader opens (a search result): `mark=<start>-<end>` in the `at` chapter.
const MARK = /^(\d{1,10})-(\d{1,10})$/;
export function parseMark(value) {
  const found = MARK.exec(String(value ?? ''));
  if (!found) return null;
  const start = Number(found[1]), end = Number(found[2]);
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start < end ? {start, end} : null;
}

// parseBooksRoute('#/books?book=bk_…&at=3:120') → {view:'book', book, at:{spine:3, offset:120}}; `mark` (with an
// `at`) and `q` (the search row, open with those words) are added only when present.
export function parseBooksRoute(hash) {
  const raw = String(hash ?? '').replace(/^#/,'');
  const cut = raw.indexOf('?');
  const path = (cut < 0 ? raw : raw.slice(0,cut)).replace(/\/+$/,'') || '/';
  if (path !== BOOKS_ROUTE) return {view:'elsewhere', path};
  let query;
  try { query = new URLSearchParams(cut < 0 ? '' : raw.slice(cut + 1)) } catch { return {view:'unavailable'} }
  const book = query.get('book');
  if (book === null) return {view:'library'};
  if (!isBookId(book)) return {view:'unavailable'};
  const out = {view:'book', book, at:parseAt(query.get('at'))};
  const mark = out.at ? parseMark(query.get('mark')) : null, q = (query.get('q') ?? '').trim().slice(0,200);
  if (mark) out.mark = mark;
  if (q) out.q = q;
  return out;
}

export function buildBooksRoute({book, at, mark, q} = {}) {
  if (!isBookId(book)) return BOOKS_TAB;
  const query = new URLSearchParams({book});
  const place = at && Number.isSafeInteger(at.spine) && at.spine >= 0 && Number.isSafeInteger(at.offset) && at.offset >= 0;
  if (place) query.set('at',`${at.spine}:${at.offset}`);
  if (place && mark && Number.isSafeInteger(mark.start) && Number.isSafeInteger(mark.end) && mark.start >= 0 && mark.start < mark.end) query.set('mark',`${mark.start}-${mark.end}`);
  if (typeof q === 'string' && q.trim()) query.set('q',q.trim().slice(0,200));
  return `${BOOKS_ROUTE}?${query.toString().replace('%3A',':')}`;
}
