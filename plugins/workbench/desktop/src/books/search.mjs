// Search in Books (CONTRACT.md 7.7): the search row inside a book (under the reader's header, no panel and no
// fill) and the grouped results across the library (the Books tab and a Books group on the Spaces search page).
// Snippets are clean text from the backend with the matched words given as code-point ranges; they are drawn as
// text with the matches in bold, upright.
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { ICONS, IconButton } from '../icons.mjs';
import { authorsText } from './helpers.mjs';
import { snippetParts } from './anchors.mjs';

export const MIN_QUERY = 2;
const DELAY = 220;

// The excerpt as text with its marks in <strong> (code points, so an astral character is one).
export function Snippet({text, marks}) {
  return h('span',{className:'bk-snippet', dir:'auto'},...snippetParts(text,marks).map((part, k) => (part.match ? h('strong',{key:k, className:'bk-hit'},part.text) : part.text)));
}

const countText = (out, shown) => {
  if (!out) return '';
  if (out.searched === 'too_short') return `Type at least ${MIN_QUERY} letters.`;
  if (out.searched === 'off') return "Search isn't available for this book.";
  if (!out.total) return 'No matches in this book.';
  return `${out.total.toLocaleString()}${out.capped ? '+' : ''} ${out.total === 1 ? 'match' : 'matches'}${shown < out.total ? `, ${shown} shown` : ''}`;
};

// The search row of the reader. Typing searches (after a short pause); ArrowDown / ArrowUp move through the results,
// Enter goes to the one marked (and again moves on to the next), Escape folds the list, then closes the row.
// It is also the reader's Go to: what is typed that names a place (`goTo(text)`: "John 3:16", "Ps 23", "Chapter 3",
// a chapter's title; refs.mjs) is offered first, above the matches, as "Go to John 3:16"; Enter on fresh text takes it.
export function FindRow({api, bookId, initial = '', where = null, onJump, onClose, goTo = null, onGo = null}) {
  const [text,setText] = useState(initial), [out,setOut] = useState(null), [items,setItems] = useState([]), [busy,setBusy] = useState(false);
  const [active,setActive] = useState(-1), [open,setOpen] = useState(true), [cursor,setCursor] = useState(null), [failed,setFailed] = useState(false);
  const field = useRef(null), asked = useRef(0), list = useRef(null);
  const option = useMemo(() => (goTo && onGo ? goTo(text) : null),[text]), lead = option ? 1 : 0, rows = lead + items.length;
  useEffect(() => { field.current?.focus(); field.current?.select() },[]);
  useEffect(() => { if (option) { setOpen(true); setActive(-1) } },[option?.label]);
  useEffect(() => {
    const q = text.trim(), mine = ++asked.current;
    if (q.length < MIN_QUERY) { setOut(q ? {searched:'too_short'} : null); setItems([]); setActive(-1); setBusy(false); setFailed(false); return }
    setBusy(true);
    const wait = setTimeout(() => {
      api.get('/books/search',{q, book:bookId, limit:30}).then(answer => {
        if (mine !== asked.current) return;
        setOut(answer); setItems(Array.isArray(answer?.items) ? answer.items : []); setCursor(answer?.nextCursor ?? null); setActive(-1); setOpen(true); setBusy(false); setFailed(false);
      },() => { if (mine === asked.current) { setBusy(false); setFailed(true) } });
    },DELAY);
    return () => clearTimeout(wait);
  },[text]);
  const more = () => {
    const mine = asked.current;
    api.get('/books/search',{q:text.trim(), book:bookId, limit:30, cursor}).then(answer => {
      if (mine !== asked.current) return;
      setItems(old => [...old,...(answer?.items ?? [])]); setCursor(answer?.nextCursor ?? null);
    },() => setFailed(true));
  };
  useEffect(() => { if (active >= 0) list.current?.querySelector(`[data-hit="${active}"]`)?.scrollIntoView?.({block:'nearest'}) },[active,open]);
  const choose = n => {
    if (option && n === 0) { setActive(0); setOpen(false); onGo(option); return }
    const hit = items[n - lead];
    if (!hit) return;
    setActive(n); setOpen(false);
    onJump(hit);
  };
  const keys = event => {
    if (event.key === 'ArrowDown' && rows) { event.preventDefault(); setOpen(true); setActive(n => Math.min(rows - 1,n + 1)) }
    else if (event.key === 'ArrowUp' && rows) { event.preventDefault(); setOpen(true); setActive(n => Math.max(0,n - 1)) }
    else if (event.key === 'Enter') { event.preventDefault(); if (rows) choose(open ? Math.max(0,active) : Math.min(rows - 1,Math.max(lead,active + 1))) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (open && rows && active >= 0) setOpen(false); else onClose() }
  };
  const id = n => `bk-hit-${n}`;
  const summary = failed ? "Search didn't finish. Type again to retry." : busy ? 'Searching…' : !open && active >= lead ? `Match ${active - lead + 1} of ${(out?.total ?? items.length).toLocaleString()}${out?.capped ? '+' : ''}. Enter for the next.`
    : option && (out?.searched === 'too_short' || (!open && active === 0)) ? '' : countText(out,items.length);
  return h('div',{className:'bk-find', role:'search', 'data-find-row':''},
    h('div',{className:'bk-find__bar'},
      h('span',{className:'bk-find__icon', 'aria-hidden':'true'},ICONS.search()),
      h('input',{ref:field, className:'bk-find__field', type:'search', value:text, maxLength:200, placeholder:'Search this book', 'aria-label':'Search this book',
        role:'combobox', 'aria-expanded':open && rows > 0, 'aria-controls':'bk-hits', 'aria-autocomplete':'list',
        'aria-activedescendant':open && active >= 0 ? id(active) : undefined, onChange:event => setText(event.target.value), onKeyDown:keys,
        onFocus:() => { if (items.length) setOpen(true) }}),
      h('span',{className:'bk-find__count', role:'status', 'data-find-count':''},summary),
      h(IconButton,{icon:'close', label:'Close search', onClick:onClose})),
    open && rows > 0 && h('ul',{className:'bk-hits', id:'bk-hits', role:'listbox', 'aria-label':'Matches', ref:list},
      option && h('li',{key:'go', id:id(0), role:'option', 'aria-selected':active === 0, className:'bk-hits__row bk-hits__row--go', 'data-hit':0, 'data-go':'',
        onMouseDown:event => event.preventDefault(), onClick:() => choose(0)},
        h('span',{className:'bk-hits__go', dir:'auto'},'Go to ',h('strong',null,option.label.replace(/^Go to /,'')))),
      ...items.map((hit, k) => { const n = k + lead; return h('li',{key:`${hit.spineIdx}:${hit.blockIdx}:${k}`, id:id(n), role:'option', 'aria-selected':n === active, className:'bk-hits__row', 'data-hit':n,
        onMouseDown:event => event.preventDefault(), onClick:() => choose(n)},
        h('span',{className:'bk-hits__where', dir:'auto'},where?.(hit) || hit.chapterTitle || `Chapter ${hit.spineIdx + 1}`),
        h(Snippet,{text:hit.excerpt, marks:hit.marks})) }),
      cursor && h('li',{key:'more', role:'presentation', className:'bk-hits__more'},h('button',{type:'button', className:'wb-btn', onMouseDown:event => event.preventDefault(), onClick:more},'Show more matches'))));
}

// Library results, a group per book: the book (title bold, author), whether its title or author matched, and its
// first passages; a passage opens the book there and marks it, the book's name opens it, "All N" opens its search.
// open({book, title, at?, mark?, q?}): the book's tab (or, without tabs, its route).
export function BookGroups({groups, open}) {
  return h('ul',{className:'bk-groups', 'data-book-groups':''},...groups.map(group => {
    const book = group.book, author = authorsText(book.authors);
    const why = [group.matchedTitle && 'Title matches', group.matchedAuthor && 'Author matches', group.total ? `${group.total.toLocaleString()} ${group.total === 1 ? 'passage' : 'passages'}` : null].filter(Boolean).join(' · ');
    return h('li',{key:book.id, className:'bk-group', 'data-book-group':book.id},
      h('div',{className:'bk-group__head'},
        h('button',{type:'button', className:'bk-group__title', dir:'auto', onClick:() => open({book:book.id, title:book.title})},book.title),
        h('span',{className:'bk-group__meta'},[author,why].filter(Boolean).join(' · '))),
      group.hits.length > 0 && h('ul',{className:'bk-group__hits'},...group.hits.map((hit, n) => h('li',{key:n},
        h('button',{type:'button', className:'bk-group__hit', onClick:() => open({book:book.id, title:book.title, at:{spine:hit.spineIdx, offset:hit.start}, mark:{start:hit.matchStart, end:hit.matchEnd}})},
          h('span',{className:'bk-hits__where', dir:'auto'},hit.chapterTitle || `Chapter ${hit.spineIdx + 1}`),
          h(Snippet,{text:hit.excerpt, marks:hit.marks}))))),
      group.total > group.hits.length && h('button',{type:'button', className:'wb-btn bk-group__all', onClick:() => open({book:book.id, title:book.title, q:group.query})},
        `All ${group.total.toLocaleString()} in this book`));
  }));
}

// The search across Books: used by the Books tab (q from its route) and, with `limit`, as a group of the Spaces search page.
// `starred`: only the starred books are looked through.
export function useBookSearch(api, q, limit = 20, starred = false) {
  const [state,setState] = useState({phase:'loading', groups:[], next:null}), [extra,setExtra] = useState(0);
  useEffect(() => {
    let live = true;
    setState({phase:'loading', groups:[], next:null});
    api.get('/books/search',{q, limit, ...(starred && {starred:true})}).then(out => {
      if (!live) return;
      setState({phase:out?.searched === 'too_short' ? 'short' : 'ready', groups:(out?.groups ?? []).map(group => ({...group, query:q})), next:out?.nextCursor ?? null, books:out?.books ?? 0});
    },problem => { if (live) setState({phase:'error', problem, groups:[], next:null}) });
    return () => { live = false };
  },[q,limit,starred,extra]);
  const more = () => api.get('/books/search',{q, limit, cursor:state.next, ...(starred && {starred:true})}).then(out => setState(old => ({...old, groups:[...old.groups,...(out?.groups ?? []).map(group => ({...group, query:q}))], next:out?.nextCursor ?? null})),() => {});
  return {...state, more, retry:() => setExtra(n => n + 1)};
}
