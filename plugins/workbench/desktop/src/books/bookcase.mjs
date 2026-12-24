// The bookcase: Artifacts' Books as spines on shelves. A book turns to its cover under the pointer or the keyboard
// focus, a click opens it in the reader, and the panel beside the shelves shows that book large with its progress,
// the way into the reader, its star and the other covers it could wear. Covers are paintings from the user's own
// catalogue when one suits the book (covers.mjs), else the book's own cover, else a typographic one.
import { createElement as h, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ICONS, IconButton } from '../icons.mjs';
import { Dialog, useApp } from '../ui.mjs';
import { useBlob } from './blobs.mjs';
import { authorsText } from './helpers.mjs';
import { COVERS_EVENT, OWN, coverFor, focalPosition, loadIndex, otherCovers, paintingStore, readChosen, searchCovers, suggestCovers, writeChosen } from './covers.mjs';
import { ARRANGEMENTS, ARRANGE_KEY, actionFor, arrangeShelves, fitTitle, leanOf, readLabel, shelfState as state, spineAuthor, spineOf, spineTitle } from './shelves.mjs';

function useCoverIndex(files) {
  const [works,setWorks] = useState([]);
  useEffect(() => { let live = true; loadIndex(files).then(list => { if (live) setWorks(list) }); return () => { live = false } },[files]);
  return works;
}
function usePainting(files, id) {
  const [url,setUrl] = useState(null);
  useEffect(() => {
    setUrl(null);
    if (!id || !files) return undefined;
    let live = true;
    paintingStore(files)(id).then(found => { if (live) setUrl(found) });
    return () => { live = false };
  },[files,id]);
  return url;
}

// The picture for a cover and where to hold it when it is cropped.
function useCoverPicture(book, cover) {
  const app = useApp();
  const painting = usePainting(app.ctx?.files,cover.kind === 'painting' ? cover.work.id : null);
  const own = useBlob(app.api,book.id,cover.kind === 'own' ? book.coverBlob : null,{eager:true});
  if (cover.kind === 'painting') return {url:painting, position:focalPosition(cover.work)};
  return {url:cover.kind === 'own' ? own.url : null, position:'50% 50%'};
}

// What a book wears on the bookcase, for its picture elsewhere in Artifacts: {kind, url, position}, following a change of
// cover at once. kind is null until the paintings are known, so no other cover flashes first.
export function useBookPicture(book) {
  const app = useApp(), files = app.ctx?.files, storage = app.ctx?.storage;
  const [works,setWorks] = useState(null), [chosen,setChosen] = useState(() => readChosen(storage));
  useEffect(() => { let live = true; loadIndex(files).then(list => { if (live) setWorks(list) }); return () => { live = false } },[files]);
  useEffect(() => {
    const follow = () => setChosen(readChosen(storage));
    globalThis.addEventListener?.(COVERS_EVENT,follow);
    return () => globalThis.removeEventListener?.(COVERS_EVENT,follow);
  },[storage]);
  const cover = useMemo(() => (works ? coverFor(book,new Map(works.map(work => [work.id,work])),chosen,suggestCovers(book,works)) : {kind:null}),[works,chosen,book.id,book.title,book.coverBlob]);
  return {kind:cover.kind, url:usePainting(files,cover.kind === 'painting' ? cover.work.id : null), position:cover.kind === 'painting' ? focalPosition(cover.work) : null};
}

// How long each book is, which its thickness comes from. Artifacts' list leaves it out, so the library is asked once
// for the books it is missing for. The shelves wait for the answer (a moment, never longer than WAIT) rather than
// showing books that then change shape; a book whose length stays unknown gets a made-up one.
const lengths = new Map(), WAIT = 1500;
function useLengths(api, books) {
  const missing = books.some(book => !(book.textChars > 0) && !lengths.has(book.id)), [,settle] = useState(0);
  const key = books.map(book => book.id).join();
  useEffect(() => {
    if (!missing) return undefined;
    let live = true;
    const done = items => {
      for (const item of items) if (item?.textChars > 0) lengths.set(item.id,item.textChars);
      for (const book of books) if (!lengths.has(book.id)) lengths.set(book.id,null);
      if (live) settle(turn => turn + 1);
    };
    const late = setTimeout(() => done([]),WAIT);
    Promise.resolve().then(() => api.get('/books',{view:'library'})).then(out => (Array.isArray(out?.items) ? out.items : []),() => []).then(items => { clearTimeout(late); done(items) });
    return () => { live = false; clearTimeout(late) };
  },[api,key,missing]);
  return missing;
}

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// The pointer moves the eye, not the book: the pulled-out book is seen from a little further left, right, up or down.
function look(event) {
  if (still()) return;
  const el = event.currentTarget, box = el.getBoundingClientRect();
  el.style.perspectiveOrigin = `${(50 + ((event.clientX - box.left) / box.width - .5) * 90).toFixed(0)}% ${(30 + ((event.clientY - box.top) / box.height - .5) * 50).toFixed(0)}%`;
}
const lookAway = event => { event.currentTarget.style.perspectiveOrigin = '' };

const Book = memo(function Book({book, cover, flat, order, lean, gap, onShow, onRest, onOpen}) {
  const size = spineOf(book), {url, position} = useCoverPicture(book,cover), author = authorsText(book.authors), read = readLabel(book);
  const part = typeof book.progress === 'number' && Number.isFinite(book.progress) ? Math.max(0,Math.min(1,book.progress)) : 0;
  const meter = `${Math.round((state(book) === 'finished' ? 1 : state(book) === 'unread' ? 0 : part) * 100)}%`;
  const picture = url ? h('img',{src:url, alt:'', draggable:false, style:{objectPosition:position}}) : null;
  const title = spineTitle(book.title), reading = state(book) === 'reading', across = size.w - (reading ? 19 : 14);
  // The whole title comes first: where it would be cut beside the author's name, the name goes.
  let name = flat ? '' : spineAuthor(book), set = flat ? fitTitle(title,size.flatW - 34,size.flatH - 6,16) : fitTitle(title,size.h - 58 - (name ? 74 : 0),across);
  if (name && !set.fits) { name = ''; set = fitTitle(title,size.h - 58,across) }
  return h('button',{type:'button', className:`bs-book${flat ? ' bs-book--flat' : ''}`, 'data-book':book.id, 'data-cover':cover.kind,
    'aria-label':`Open ${[book.title,author,read].filter(Boolean).join(', ')}`, title:book.title, 'data-lean':lean ? '' : undefined,
    style:{'--w':`${size.w}px`, '--h':`${size.h}px`, '--deep':`${size.deep}px`, '--fw':`${size.flatW}px`, '--fh':`${size.flatH}px`,
      '--lean':`${-(lean ?? 0)}deg`, '--gap':`${gap ?? 0}px`, animationDelay:`${order * 40}ms`},
    onClick:() => onOpen(book), onMouseEnter:() => onShow(book), onFocus:() => onShow(book),
    onMouseMove:look, onMouseLeave:event => { lookAway(event); onRest() }, onBlur:onRest},
    h('span',{className:'bs-turn'},
      h('span',{className:'bs-spine'},
        picture,
        h('span',{className:'bs-spine__shade', 'aria-hidden':'true'}),
        h('span',{className:'bs-spine__set', dir:'auto', 'data-marked':reading ? '' : undefined},
          h('span',{className:'bs-spine__title', style:{fontSize:`${set.size}px`, '--lines':set.lines}},h('span',null,title)),
          name ? h('span',{className:'bs-spine__author'},h('span',null,name)) : null),
        reading ? h('span',{className:'bs-ribbon', 'aria-hidden':'true', style:{'--read':part}}) : null),
      flat ? null : h('span',{className:'bs-pages', 'aria-hidden':'true'}),
      h('span',{className:'bs-cover'},
        picture,
        h('span',{className:'bs-cover__shade', 'aria-hidden':'true'}),
        h('span',{className:'bs-cover__text'},
          author ? h('span',{className:'bs-cover__author', dir:'auto'},author) : null,
          h('span',{className:'bs-cover__title', dir:'auto'},book.title),
          h('span',{className:'bs-meter', 'aria-hidden':'true'},h('span',{style:{width:meter}})),
          h('span',{className:'bs-cover__read'},read)))));
});

function Thumb({book, cover, onPick}) {
  const {url, position} = useCoverPicture(book,cover);
  const label = cover.kind === 'own' ? 'Use the book’s own cover' : `Use ${[cover.work.artist,cover.work.title].filter(Boolean).join(', ')} as the cover`;
  return h('button',{type:'button', className:'bs-thumb', 'aria-label':label, title:label, onClick:() => onPick(cover.kind === 'own' ? OWN : cover.work.id)},
    url ? h('img',{src:url, alt:'', draggable:false, style:{objectPosition:position}}) : null);
}

// Any painting in the catalogue as this book's cover: a search box over all of them.
function CoverPicker({book, works, onPick, onClose}) {
  const [query,setQuery] = useState('');
  const found = useMemo(() => searchCovers(works,query),[works,query]);
  return h(Dialog,{title:`A cover for ${book.title}`, onClose, wide:true},
    h('div',{className:'bs-pick', 'data-cover-picker':''},
      h('input',{className:'wb__search bs-pick__find', type:'search', 'data-autofocus':'', 'aria-label':'Search your paintings', placeholder:'Search titles, artists, subjects', maxLength:120,
        value:query, onChange:event => setQuery(event.target.value)}),
      h('p',{className:'bs-pick__count', role:'status'},found.length ? `${found.length === 60 ? 'First 60' : found.length} of ${works.length} paintings` : 'No paintings match.'),
      h('div',{className:'bs-pick__grid'},found.map(work => h(PickTile,{key:work.id, book, work, onPick}))),
      h('div',{className:'wb-dialog__acts'},h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'))));
}
function PickTile({book, work, onPick}) {
  const {url, position} = useCoverPicture(book,{kind:'painting', work});
  const label = [work.artist,work.title].filter(Boolean).join(', ');
  return h('button',{type:'button', className:'bs-pick__tile', 'data-pick':work.id, 'aria-label':`Use ${label} as the cover`, title:label, onClick:() => onPick(work.id)},
    h('span',{className:'bs-pick__art'},url ? h('img',{src:url, alt:'', draggable:false, loading:'lazy', style:{objectPosition:position}}) : null),
    h('span',{className:'bs-pick__name'},work.title),
    h('span',{className:'bs-pick__by'},work.artist));
}

function Panel({book, cover, others, resting, canStar, canBrowse, onOpen, onStar, onCover, onBrowse}) {
  const {url, position} = useCoverPicture(book,cover), author = authorsText(book.authors);
  const part = typeof book.progress === 'number' && Number.isFinite(book.progress) ? Math.max(0,Math.min(1,book.progress)) : 0;
  const meter = `${Math.round((state(book) === 'finished' ? 1 : state(book) === 'unread' ? 0 : part) * 100)}%`;
  const credit = cover.kind === 'painting' ? `Cover from your paintings: ${[cover.work.artist,cover.work.title].filter(Boolean).join(', ')}` : cover.kind === 'own' ? 'The book’s own cover' : null;
  return h('aside',{className:'bs-panel', 'aria-label':`${book.title}, selected book`, 'data-shelf-panel':book.id},
    h('div',{className:'bs-panel__head'},
      h('span',{className:'bs-label'},resting ? 'Pick up where you left off' : 'On the shelf'),
      canStar && h(IconButton,{icon:book.starred ? 'starred' : 'star', label:book.starred ? `Unstar ${book.title}` : `Star ${book.title}`, 'aria-pressed':Boolean(book.starred), onClick:() => onStar(book)})),
    h('div',{className:'bs-panel__art', 'data-cover':cover.kind},
      url ? h('img',{src:url, alt:'', draggable:false, style:{objectPosition:position}})
        : cover.kind === 'type' ? h('span',{className:'bs-panel__type', dir:'auto'},book.title) : null),
    h('h3',{className:'bs-panel__title', dir:'auto'},book.title),
    author ? h('p',{className:'bs-panel__author', dir:'auto'},author) : null,
    h('div',{className:'bs-panel__progress'},h('span',{className:'bs-meter', 'aria-hidden':'true'},h('span',{style:{width:meter}})),h('span',{className:'bs-panel__read'},readLabel(book))),
    h('button',{type:'button', className:'wb-btn wb-btn--go bs-panel__go', 'data-shelf-open':'', onClick:() => onOpen(book)},actionFor(book)),
    credit ? h('p',{className:'bs-panel__credit'},credit) : null,
    (others.length > 0 || canBrowse) && h('div',{className:'bs-covers', role:'group', 'aria-label':'Change cover'},
      h('span',{className:'bs-label'},'Change cover'),
      h('span',{className:'bs-covers__row'},others.map(other => h(Thumb,{key:other.kind === 'own' ? OWN : other.work.id, book, cover:other, onPick:id => onCover(book,id)})),
        canBrowse && h(IconButton,{icon:'search', label:'Choose from all paintings', className:'bs-covers__all', 'data-cover-browse':'', onClick:() => onBrowse(book)}))));
}

export function Bookcase({books:listed, onOpen, onStar, canStar = true}) {
  const app = useApp(), waiting = useLengths(app.api,listed);
  const books = useMemo(() => listed.map(book => (book.textChars > 0 ? book : {...book, textChars:lengths.get(book.id) ?? null})),[listed,waiting]);
  const storage = app.ctx?.storage, works = useCoverIndex(app.ctx?.files);
  const [arrange,setArrange] = useState(() => { const saved = storage?.get?.(ARRANGE_KEY,'progress'); return ARRANGEMENTS.some(item => item.id === saved) ? saved : 'progress' });
  const [chosen,setChosen] = useState(() => readChosen(storage));
  const [shown,setShown] = useState(null), [active,setActive] = useState(false), [browsing,setBrowsing] = useState(null);
  // The Paintings site can set a cover too: follow the stored choices when they change.
  useEffect(() => {
    const follow = () => setChosen(readChosen(storage));
    globalThis.addEventListener?.(COVERS_EVENT,follow);
    return () => globalThis.removeEventListener?.(COVERS_EVENT,follow);
  },[storage]);
  const byId = useMemo(() => new Map(works.map(work => [work.id,work])),[works]);
  const suggested = useMemo(() => new Map(books.map(book => [book.id,suggestCovers(book,works)])),[books,works]);
  const shelves = useMemo(() => arrangeShelves(books,arrange),[books,arrange]);
  const coverOf = book => coverFor(book,byId,chosen,suggested.get(book.id));
  const pickArrange = id => { setArrange(id); try { storage?.set?.(ARRANGE_KEY,id) } catch { /* lasts this session */ } };
  const onShow = useCallback(book => { setShown(book.id); setActive(true) },[]);
  const onRest = useCallback(() => setActive(false),[]);
  const onCover = (book, id) => setChosen(now => writeChosen(storage,{...now, [book.id]:id}));
  const find = id => books.find(book => book.id === id);
  const reading = books.filter(book => state(book) === 'reading').sort((a,b) => (b.openedAt ?? 0) - (a.openedAt ?? 0))[0];
  const picked = find(shown), current = picked ?? reading ?? books[0];
  if (!books.length) return null;
  let order = 0;
  const render = (book, flat, tip) => h(Book,{key:book.id, book, cover:coverOf(book), flat, order:order++, lean:tip?.deg, gap:tip?.gap, onShow, onRest, onOpen});
  // With nothing lying at the end of the shelf to hold it, the last book leans on the one beside it.
  const tipOf = (shelf, at) => at > 1 && at === shelf.books.length - 1 && !shelf.flats.length ? leanOf(spineOf(shelf.books[at]),spineOf(shelf.books[at - 1])) : null;
  return h('div',{className:'bs', 'data-bookcase':''},
    h('div',{className:'bs-main'},
      h('div',{className:'bs-arrange', role:'group', 'aria-label':'Arrange books by'},
        ARRANGEMENTS.map(item => h('button',{key:item.id, type:'button', className:'bs-arrange__pick', 'aria-pressed':arrange === item.id, onClick:() => pickArrange(item.id)},item.label))),
      h('div',{className:'bs-case', 'data-active':active ? '' : undefined, 'aria-busy':waiting || undefined},
        !waiting && shelves.map(shelf => h('section',{key:shelf.key, className:'bs-shelf', 'aria-label':`${shelf.name}, ${shelf.count} ${shelf.count === 1 ? 'book' : 'books'}`},
          h('div',{className:'bs-bay'},
            shelf.books.map((book,at) => render(book,false,tipOf(shelf,at))),
            shelf.flats.length > 0 && h('div',{className:'bs-stack'},shelf.flats.map(book => render(book,true)))),
          h('div',{className:'bs-board'},h('span',null,shelf.name),h('span',null,`${shelf.count} ${shelf.count === 1 ? 'book' : 'books'}`)))))),
    current && h(Panel,{book:current, cover:coverOf(current), others:otherCovers(current,byId,coverOf(current),suggested.get(current.id)),
      resting:!picked, canStar, canBrowse:works.length > 0, onOpen, onStar, onCover, onBrowse:book => setBrowsing(book.id)}),
    find(browsing) && h(CoverPicker,{book:find(browsing), works, onClose:() => setBrowsing(null), onPick:id => { onCover(find(browsing),id); setBrowsing(null) }}));
}

// A still, tiling weave for the cloth. Inline, so nothing is fetched.
const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><filter id="g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9 .55" numOctaves="3" seed="4" stitchTiles="stitch"/><feColorMatrix values="1.1 0 0 0 -.05  1.1 0 0 0 -.05  1.1 0 0 0 -.05  0 0 0 0 1"/></filter><rect width="180" height="180" filter="url(#g)"/></svg>')}")`;
export const bookcaseCss = `
.bs{--bs-grain:${GRAIN}}
.bs{font-family:var(--wb-label);display:flex;flex-wrap:wrap;align-items:flex-start;gap:28px 44px;margin-top:8px}
.bs-main{flex:999 1 520px;min-width:0;display:flex;flex-direction:column}
.bs-arrange{display:flex;justify-content:flex-end;gap:2px;margin-bottom:6px}
.bs-arrange__pick{appearance:none;min-height:32px;padding:0 12px;border:0;border-radius:8px;background:none;color:var(--wb-dim);font:inherit;font-size:.95em;cursor:pointer}
.bs-arrange__pick:hover{color:var(--wb-ink)}
.bs-arrange__pick[aria-pressed=true]{background:var(--wb-hover);color:var(--wb-ink);font-weight:700}
.bs-arrange__pick:focus-visible,.bs-thumb:focus-visible,.bs-book:focus-visible{outline:2px solid var(--wb-ink);outline-offset:3px}
.bs-shelf{position:relative;isolation:isolate}
/* The shelf itself: plain black behind the books (no glow), the board they stand on seen a
   little from above, and its front edge. It fades out at both ends, so there is no box. */
.bs-shelf::before{content:"";position:absolute;z-index:-1;left:0;right:0;top:326px;height:24px;pointer-events:none;
  background:linear-gradient(180deg,#151516,#101011) 0 0 / 100% 13px no-repeat,linear-gradient(180deg,#3a3a3b 1px,#121213 1px,#0a0a0b) 0 13px / 100% 11px no-repeat;
  mask-image:linear-gradient(90deg,transparent,#000 60px,#000 72%,transparent)}
.bs-bay{display:flex;align-items:flex-end;gap:1px;height:339px;box-sizing:border-box;padding:0 16px 8px 22px;overflow-x:auto;overflow-y:hidden}
.bs-stack{flex:0 0 auto;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:2px;margin-left:28px}
.bs-board{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:24px 0 30px 22px;color:var(--wb-dim);font-size:.78em;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.bs-book{appearance:none;flex:0 0 auto;position:relative;width:var(--w);height:var(--h);border:0;padding:0;margin:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;perspective:1100px;perspective-origin:50% 30%;animation:bs-settle .6s cubic-bezier(.2,.9,.25,1) backwards;transition:width .5s cubic-bezier(.22,1,.3,1),margin .5s cubic-bezier(.22,1,.3,1),rotate .4s cubic-bezier(.22,1,.3,1),filter .3s,perspective-origin .25s ease-out;transform-origin:0 100%}
.bs-book[data-lean]{margin-left:var(--gap);rotate:var(--lean)}
.bs-book--flat{width:var(--fw);height:var(--fh);transition:height .5s cubic-bezier(.22,1,.3,1),filter .3s}
/* Where a book meets the board: tight and dark under it, longer and softer to the right, away from the light. */
.bs-book::before,.bs-book::after{content:"";position:absolute;pointer-events:none;border-radius:50%;background:#000;transition:opacity .3s}
.bs-book::before{left:1px;right:-3px;bottom:-4px;height:7px;opacity:.95;filter:blur(2px)}
.bs-book::after{left:20%;right:-24px;bottom:-8px;height:12px;opacity:.75;filter:blur(6px)}
.bs-book--flat::before,.bs-stack .bs-book--flat::after{border-radius:2px;left:2px;right:-4px;bottom:-3px;height:5px}
.bs-turn{position:absolute;display:block;top:0;bottom:0;left:var(--w);width:0;transform-origin:0 100%;transform:rotateX(0deg) rotateY(0deg);transform-style:preserve-3d;transition:translate .3s cubic-bezier(.3,.9,.3,1) .12s,transform .5s cubic-bezier(.22,1,.3,1),left .5s cubic-bezier(.22,1,.3,1),bottom .5s cubic-bezier(.22,1,.3,1)}
.bs-book--flat .bs-turn{top:auto;left:0;right:0;width:auto;height:0;bottom:var(--fh);transform-origin:50% 0}
.bs-spine,.bs-cover{position:absolute;display:block;box-sizing:border-box;overflow:hidden;background:#141415;color:#fff}
.bs-spine{outline:1px solid transparent;border-radius:3px 3px 2px 2px / 5px 5px 3px 3px}
.bs-cover{border-radius:1px 3px 3px 1px}
/* Cloth: a fine woven grain over the printed painting, and boards worn pale along their edges. */
.bs-spine::after,.bs-cover::after{content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;background:var(--bs-grain);background-size:180px 180px;mix-blend-mode:overlay;opacity:.42;box-shadow:inset 0 2px 1px -1px rgb(255 255 255 / 75%),inset 0 -2px 1px -1px rgb(255 255 255 / 40%)}
.bs-cover::after{opacity:.24}
.bs-spine img,.bs-cover img,.bs-panel__art img,.bs-thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.bs-spine{top:0;bottom:0;right:0;width:var(--w)}
.bs-cover{top:0;bottom:0;left:0;width:var(--deep);transform-origin:0 50%;transform:rotateY(90deg)}
/* The page block, seen from above once the book is out: paper between two boards, as thick as the book. */
.bs-pages{position:absolute;display:block;right:0;top:3px;width:var(--w);height:calc(var(--deep) - 4px);transform-origin:50% 0;transform:rotateX(-90deg);
  background:linear-gradient(90deg,#0c0c0d 2px,transparent 2px calc(100% - 2px),#0c0c0d calc(100% - 2px)),linear-gradient(180deg,rgb(0 0 0 / 85%),rgb(0 0 0 / 15%) 12px,rgb(0 0 0 / 0%) 60%,rgb(0 0 0 / 30%)),repeating-linear-gradient(90deg,#d9d2c3 0 1px,#b9b1a1 1px 2px,#cfc7b7 2px 3px,#a59d8d 3px 4px)}
.bs-book--flat .bs-spine{left:0;right:0;top:0;bottom:auto;width:auto;height:var(--fh)}
.bs-book--flat .bs-cover{left:0;right:0;top:auto;bottom:0;width:auto;height:196px;transform-origin:50% 100%;transform:rotateX(90deg)}
/* A rounded back under one light from the upper left, a groove down each side where the boards hinge, and the
   neighbour's shade along its left side. */
.bs-spine__shade{position:absolute;inset:0;background:
  linear-gradient(90deg,transparent 4px,rgb(0 0 0 / 55%) 4px 5px,rgb(255 255 255 / 13%) 5px 6px,transparent 6px calc(100% - 6px),rgb(0 0 0 / 55%) calc(100% - 6px) calc(100% - 5px),rgb(255 255 255 / 8%) calc(100% - 5px) calc(100% - 4px),transparent calc(100% - 4px)),
  linear-gradient(180deg,rgb(0 0 0 / 60%),transparent 5px calc(100% - 6px),rgb(0 0 0 / 65%)),
  linear-gradient(90deg,transparent 12%,rgb(255 255 255 / 17%) 31%,transparent 52%),
  linear-gradient(90deg,rgb(0 0 0 / 78%),rgb(0 0 0 / 34%) 13%,rgb(0 0 0 / 12%) 32%,rgb(0 0 0 / 26%) 58%,rgb(0 0 0 / 66%) 87%,rgb(0 0 0 / 86%))}
.bs-book--flat .bs-spine__shade{background:linear-gradient(180deg,rgb(0 0 0 / 45%),rgb(255 255 255 / 10%) 28%,rgb(0 0 0 / 30%) 55%,rgb(0 0 0 / 80%)),linear-gradient(rgb(0 0 0 / 30%),rgb(0 0 0 / 30%))}
/* The lettering: the title on a quiet dark label between two rules, the author at the foot. */
.bs-spine__set{position:absolute;inset:20px 6px 16px;display:flex;flex-direction:column;gap:12px}
.bs-spine__set[data-marked]{right:11px}
.bs-spine__title,.bs-spine__author{display:flex;align-items:center;justify-content:center;min-height:0;overflow:hidden}
.bs-spine__title{flex:1 1 auto;background:linear-gradient(90deg,rgb(9 9 10 / 70%),rgb(9 9 10 / 48%) 35%,rgb(9 9 10 / 72%));box-shadow:inset 0 1px rgb(237 237 237 / 42%),inset 0 -1px rgb(237 237 237 / 42%)}
.bs-spine__title>span{writing-mode:vertical-rl;max-height:calc(100% - 14px);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:var(--lines);overflow:hidden;text-align:center;text-wrap:balance;font-weight:700;line-height:1.1;letter-spacing:.01em;color:#f1efe9}
.bs-spine__author{flex:0 0 62px}
.bs-spine__author>span{writing-mode:vertical-rl;max-height:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:700;font-size:12px;line-height:1.1;letter-spacing:.04em;color:#f1efe9;text-shadow:0 1px 3px #000,0 0 8px rgb(0 0 0 / 80%)}
.bs-book--flat .bs-spine__set,.bs-book--flat .bs-spine__set[data-marked]{inset:1px 16px}
.bs-book--flat .bs-spine__title{background:none;box-shadow:none}
.bs-book--flat .bs-spine__title>span{writing-mode:horizontal-tb;max-width:100%;max-height:none;text-shadow:0 1px 3px #000,0 0 8px rgb(0 0 0 / 80%)}
/* The reading ribbon: over the head of the book and down the spine as far as the book is read. */
.bs-ribbon{position:absolute;right:6px;top:0;width:3px;height:calc(16px + (100% - 34px) * var(--read));background:linear-gradient(90deg,#98948b,#d8d4ca 45%,#a09c93);clip-path:polygon(0 0,100% 0,100% 100%,50% calc(100% - 3px),0 100%);filter:drop-shadow(1px 1px 1px rgb(0 0 0 / 70%))}
.bs-book--flat .bs-ribbon{display:none}
.bs-cover__shade{position:absolute;inset:0;background:linear-gradient(90deg,rgb(0 0 0 / 45%),transparent 5px 9px,rgb(0 0 0 / 50%) 10px 12px,rgb(255 255 255 / 14%) 13px,transparent 17px),linear-gradient(180deg,rgb(0 0 0 / 10%),rgb(0 0 0 / 0%) 30%,rgb(0 0 0 / 55%) 62%,rgb(0 0 0 / 92%))}
.bs-cover__text{position:absolute;left:22px;right:12px;bottom:12px;display:flex;flex-direction:column;gap:5px;text-shadow:0 1px 4px rgb(0 0 0 / 90%)}
.bs-book--flat .bs-cover__text{bottom:16px}
.bs-cover__author{font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;line-height:1.3;color:#ededed;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bs-cover__title{font-size:21px;font-weight:700;line-height:1.08;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.bs-cover__read{font-size:13px;color:#ededed}
.bs-meter{display:block;height:2px;background:color-mix(in srgb,currentColor 26%,transparent)}
.bs-meter>span{display:block;height:100%;background:currentColor;transition:width .4s}
.bs-cover .bs-meter{margin-top:4px}
.bs-book:not(.bs-book--flat):is(:hover,:focus-visible){width:calc(var(--deep) + var(--w) * .3 + 22px);rotate:0deg;z-index:2}
/* Out of the row first, then round to face you, tipped forward enough to show the pages. */
.bs-book:is(:hover,:focus-visible) .bs-turn{translate:0 0 44px;transition:translate .24s cubic-bezier(.3,.9,.3,1),transform .52s cubic-bezier(.22,1,.3,1) .1s,left .5s cubic-bezier(.22,1,.3,1) .06s,bottom .5s cubic-bezier(.22,1,.3,1)}
.bs-book:not(.bs-book--flat):is(:hover,:focus-visible) .bs-turn{left:calc(var(--w) * .26 + 10px);transform:rotateX(-15deg) rotateY(-74deg)}
.bs-book--flat:is(:hover,:focus-visible){height:198px;z-index:2}
.bs-book--flat:is(:hover,:focus-visible) .bs-turn{bottom:1px;translate:none;transform:rotateX(-82deg)}
.bs-case[data-active] .bs-book:not(:hover,:focus-visible){filter:brightness(.6)}
.bs-panel{flex:1 1 280px;max-width:340px;min-width:0;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;padding:18px;border:1px solid var(--wb-line);border-radius:22px;background:color-mix(in srgb,var(--wb-surface) 55%,transparent)}
.bs-panel__head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px}
.bs-label{color:var(--wb-dim);font-size:.78em;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.bs-panel__art{position:relative;aspect-ratio:3 / 4;border-radius:14px;overflow:hidden;background:#0b0b0b}
.bs-panel__type{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:18px;color:#fff;font-size:1.5em;font-weight:700;line-height:1.1;text-align:center;overflow-wrap:anywhere}
.bs-panel__title{margin:8px 0 0;font-size:1.6em;font-weight:400;line-height:1.12;color:var(--wb-ink);overflow-wrap:anywhere}
.bs-panel__author{margin:0;color:var(--wb-soft)}
.bs-panel__progress{display:flex;align-items:center;gap:14px;padding-top:4px;color:var(--wb-ink)}
.bs-panel__progress .bs-meter{flex:1 1 auto}
.bs-panel__read{font-weight:700;font-size:.95em;white-space:nowrap}
.bs-panel__go{margin-top:10px;min-height:44px;text-align:center;font-weight:700}
.bs-panel__credit{margin:6px 0 0;color:var(--wb-dim);font-size:.85em;line-height:1.35}
.bs-covers{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px;padding-top:10px;border-top:1px solid var(--wb-line)}
.bs-covers .bs-label{flex:1 0 100%}
.bs-covers__row{display:flex;gap:8px}
.bs-thumb{appearance:none;position:relative;flex:0 0 auto;width:44px;height:58px;padding:0;border:0;border-radius:8px;overflow:hidden;background:#0b0b0b;cursor:pointer;opacity:.72;transition:opacity .2s}
.bs-thumb:hover,.bs-thumb:focus-visible{opacity:1}
.bs-covers__all{flex:0 0 auto;width:44px;height:58px;border:1px dashed var(--wb-line-strong);border-radius:8px}
.bs-pick{display:flex;flex-direction:column;gap:10px;min-height:0}
.bs-pick__find{width:100%;box-sizing:border-box}
.bs-pick__count{margin:0;color:var(--wb-dim);font-size:.85em}
.bs-pick__grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:14px 12px;max-height:min(60vh,560px);overflow-y:auto;padding:2px}
.bs-pick__tile{appearance:none;display:flex;flex-direction:column;gap:4px;padding:0;border:0;background:none;color:var(--wb-ink);font:inherit;text-align:left;cursor:pointer}
.bs-pick__tile:focus-visible{outline:2px solid var(--wb-ink);outline-offset:3px}
.bs-pick__art{position:relative;display:block;aspect-ratio:3 / 4;border-radius:10px;overflow:hidden;background:#0b0b0b}
.bs-pick__art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.bs-pick__name{font-size:.9em;line-height:1.2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bs-pick__by{color:var(--wb-dim);font-size:.8em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@keyframes bs-settle{from{opacity:0;transform:translateY(14px)}}
@media (prefers-reduced-motion:reduce){.bs-book,.bs-turn,.bs-meter>span{transition:none!important;animation:none!important}}
`;
