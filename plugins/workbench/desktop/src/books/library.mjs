// A book's cover, its progress and the search inside books, as Artifacts shows them.
import { createElement as h, useRef, useState } from 'react';
import { ListState, Menu, focusHome, useApp, useList } from '../ui.mjs';
import { useBlob } from './blobs.mjs';
import { ICONS, IconButton } from '../icons.mjs';
import { FILE_LIMIT, fileSizeText, importBook, sendingText } from './importing.mjs';
import { buildDriveRoute } from '../route.mjs';
import { BOOKS_TAB } from './route.mjs';
import { authorsText, since, withMarks } from './helpers.mjs';
import { BookGroups, MIN_QUERY, useBookSearch } from './search.mjs';

export const CAN_READ = 'books.read.v1', CAN_WRITE = 'books.v1';

// A note the reader shows once when it opens a given book ("This book was already in your library…"), filed
// under the owner so it is only ever shown for the connection the book was imported on.
const notes = new Map();
const noteKey = (api, bookId) => `${api?.cacheKey?.() ?? ''}\u0000${bookId}`;
export const leaveNote = (api, bookId, text) => notes.set(noteKey(api,bookId),text);
export const takeNote = (api, bookId) => { const key = noteKey(api,bookId), text = notes.get(key) ?? null; notes.delete(key); return text };

// A cover: the book's own picture, or a typographic cover (title in bold, author beneath, set high).
export function Cover({book}) {
  const {api} = useApp(), {ref, url, failed} = useBlob(api,book.id,book.coverBlob);
  const typographic = !book.coverBlob || failed;
  return h('span',{ref, className:`bk-cover${typographic ? ' bk-cover--type' : ''}`, 'data-cover':typographic ? 'type' : url ? 'image' : 'loading', 'aria-hidden':'true'},
    typographic ? [h('span',{key:'t', className:'bk-cover__title', dir:'auto'},book.title),
      authorsText(book.authors) ? h('span',{key:'a', className:'bk-cover__author', dir:'auto'},authorsText(book.authors)) : null]
      : url ? h('img',{src:url, alt:'', draggable:false}) : null);
}

// Search across Books (Artifacts' search, or its Books filter with ?q=): titles and authors, then the books' text, a group per book.
// `from` is the search itself: the way back from a book opened here.
// `starred`: the search is in Starred, so it looks through the starred books alone and its buttons stay there.
export function BookResults({q, from, starred = false, limit = 20, compact = false}) {
  const app = useApp(), found = useBookSearch(app.api,q,limit,starred), home = starred ? buildDriveRoute({view:'starred', kind:'book'}) : BOOKS_TAB;
  const go = path => app.go(path);
  if (compact && (found.phase === 'loading' || found.phase === 'short' || found.phase === 'ready' && !found.groups.length)) return null;   // under Artifacts' own results: only when there is something
  const count = found.phase === 'ready' ? (found.books ? `${found.books} ${found.books === 1 ? 'book' : 'books'}` : '') : '';
  const body = found.phase === 'loading' ? h('p',{className:'wb-state', role:'status'},'Searching…')
    : found.phase === 'short' ? h('p',{className:'wb-state', role:'status'},`Type at least ${MIN_QUERY} letters to search Books.`)
    : found.phase === 'error' ? h('p',{className:'wb-state', role:'alert'},h('span',null,"Couldn't search Books."),h('button',{type:'button', className:'wb-btn', onClick:found.retry},'Retry'))
    : !found.groups.length ? h('p',{className:'wb-state', role:'status', 'data-book-results-empty':''},`No ${starred ? 'starred ' : ''}books match “${q}”.`)
    : h(BookGroups,{groups:found.groups, open:spec => app.showBook({...spec, from})});
  return h('section',{className:`bk-results${compact ? ' bk-results--compact' : ''}`, 'aria-label':compact ? 'Books' : `Books matching ${q}`, 'data-book-results':''},
    h('div',{className:'wb-sec__head'},h('h2',{className:'wb-sec__title', tabIndex:-1, 'data-focus-home':compact ? undefined : ''},compact ? 'Books' : `Results for “${q}”`),
      count ? h('span',{className:'wb-sec__meta'},compact ? `In ${count}` : count) : null,
      h('span',{className:'wb-sec__act'},compact ? h('button',{type:'button', className:'wb-btn', onClick:() => go(`${home}&q=${encodeURIComponent(q)}`)},'Search in Books')
        : h('button',{type:'button', className:'wb-btn', onClick:() => go(home)},starred ? 'Starred books' : 'All books'))),
    body,
    found.next && !compact && h('button',{type:'button', className:'wb-btn bk-results__more', onClick:() => void found.more()},'Show more books'));
}
