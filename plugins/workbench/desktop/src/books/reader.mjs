// The book reader: in a tab of its own beside the chat tabs (tabs.mjs, through host.openWorkspace), or, in an app
// without that door, at the route /books?book=<id>&at=<spine>:<offset>[&mark=<start>-<end>][&q=<words>]. One chapter at a time,
// laid out in pages (the default: the text fills the view in one or two pages, turned with the arrow keys, Space,
// Page Up / Page Down, a swipe or the chevrons at the sides; paging.mjs) or in one scrolling column (Text settings,
// Layout: Scroll). Parts of a chapter are fetched from the backend, the neighbouring chapters ahead of time
// (chapters.mjs). Contents, Text settings and the book's Highlights and notes open in a drawer at the side; Search
// opens a row under the header. The place is saved to the backend (position.mjs) and the book reopens there unless
// the link names a place. Where the reader is open is its location, {route, token, write(bookId, at), reveal?}: the
// window's hash on the route (useHashLocation, as before tabs) or the tab's own place in memory (useTabLocation).
import { createElement as h, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { writeClipboardText } from '@hermes/plugin-sdk';
import { ownerKey, ownerOk } from '../api.mjs';
import { negotiate } from '../caps.mjs';
import { css, retainStyle } from '../style.mjs';
import { makeBookImage } from './blobs.mjs';
import { IconButton, ICONS } from '../icons.mjs';
import { CAN_READ, CAN_WRITE, leaveNote, takeNote } from './library.mjs';
import { canChat, continueBookInChat, groupsOf, lastAnswered } from './sharing.mjs';
import { PagePicker } from './send.mjs';
import { buildRoute } from '../route.mjs';
import { authorsText, chapterTitle, firstReadable, inPart, nestToc, onScreen, outline, partFor } from './helpers.mjs';
import { chapterSlice, firstVisibleLeaf, leafAtOffset, offsetAtPoint, offsetsToRange } from './offsets.mjs';
import { PAINT, hitsAt, markFor, paint, passageOf, selectionActions, unpaint } from './anchors.mjs';
import { HighlightCard, Marks, NotesList } from './marks.mjs';
import { AskSide, CAN_ASK, CONTEXT_AFTER, CONTEXT_BEFORE, passageOfItem } from './asking.mjs';
import { createPositionSaver, fractionOf, takeStash } from './position.mjs';
import { LAYOUTS, SIZES, SPREADS, WIDTHS, readPrefs, sizePx, widthEm, writePrefs } from './prefs.mjs';
import { SLIDE, readingRoom } from './reading-room.mjs';
import { openings as openingsOf, sameOpenings, typesetClasses } from './typeset.mjs';
import { percentText } from './progress.mjs';
import { PageFoot } from './foot.mjs';
import { DRIVE_BOOKS, buildBooksRoute, parseBooksRoute } from './route.mjs';
import { FindRow } from './search.mjs';
import { SelectionBar } from './selection.mjs';
import { goToOf, landing } from './refs.mjs';
import { CAN_COLOR, cleanColor, readColor, writeColor } from './colors.mjs';
import { chapterVerses, useVerseHead, useVerseNumbers, useVerses, verseLabels } from './versing.mjs';
import { noteFor, noteTargets, renderBlocks } from './tree.mjs';
import { partNow, partOf, prefetch } from './chapters.mjs';
import { ancestorsOf, columnCount, columnOfNode, columnOfOffset, createWheelTurner, entryAt, firstOffsetIn, nextTurnable, pageGeometry, pagesLabel,
  placeLabel, spreadOfColumn, turnKey } from './paging.mjs';

const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8}){0,6}$/;
const BARE = /^\s*(\d{1,4}|[ivxlcdm]{1,8})\s*$/i;
const PLACE = 10;     // px between the header and the leaf a place is opened at (the scrolling layout)
const DRAWERS = {contents:'Contents', text:'Text', notes:'Highlights and notes'};
const CLOSE = {contents:'Close contents', text:'Close text settings', notes:'Close highlights and notes'};
// Panels and fields where a key belongs to what has focus, never to turning the page.
const OWN_KEYS = '.bk-drawer, .bk-find, .bk-askside, .bk-hlcard, .bk-noteopen, .bk-selbar, [role=toolbar], [role=listbox]';
const useHash = () => {
  const [hash,setHash] = useState(() => window.location.hash);
  useEffect(() => { const sync = () => setHash(window.location.hash); window.addEventListener('hashchange',sync); sync(); return () => window.removeEventListener('hashchange',sync) },[]);
  return hash;
};
// The route's location: the hash is read, and replaced (never pushed) as the reader moves.
function useHashLocation(tabs, epoch) {
  const hash = useHash();
  const route = useMemo(() => parseBooksRoute(hash),[hash]);
  const back = useMemo(() => tabs?.routeBack(route.book) ?? DRIVE_BOOKS,[tabs,route,epoch]);
  useLayoutEffect(() => { tabs?.clearRoute() },[tabs,route]);
  return useMemo(() => ({route, token:hash, back:() => back, write:(bookId, at) => {
    const next = '#' + buildBooksRoute({book:bookId, at});
    if (window.location.hash !== next) window.history.replaceState(window.history.state,'',next);
    return next;
  }}),[hash,route,back]);
}
// A tab's location (tabs.mjs createTabLocation): the window's address is never read or written.
function useTabLocation(tab) {
  const state = useSyncExternalStore(tab.location.subscribe,tab.location.get);
  return useMemo(() => ({route:state, token:state.n, write:(bookId, at) => tab.location.write(at), back:tab.back, reveal:tab.front, named:tab.named}),[state,tab]);
}
// Whether a tab is the one on screen (host.paneVisibility, feature-detected; without it, always).
function usePaneShown(host, paneId) {
  const store = useMemo(() => { try { return typeof host.paneVisibility === 'function' ? host.paneVisibility(paneId) : null } catch { return null } },[host,paneId]);
  const subscribe = useCallback(fn => (typeof store?.listen === 'function' ? store.listen(fn) : () => {}),[store]);
  return useSyncExternalStore(subscribe,() => (store ? store.get() !== false : true));
}
const stateLine = (text, {alert = false, children = null, ...rest} = {}) => h('p',{className:'bk-state', role:alert ? 'alert' : 'status', ...rest},h('span',null,text),children);
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
async function copyText(text) { try { await writeClipboardText(text) } catch { await navigator.clipboard?.writeText?.(text) } }

function useSharedStyle(ref) {
  const [inline,setInline] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current, doc = node?.ownerDocument;
    if (!node || !doc?.head || node.getRootNode?.() !== doc) { setInline(true); return }
    return retainStyle(doc);
  },[]);
  return inline ? h('style',null,css) : null;
}

// The route. With book tabs (`tabs`, in an app with host.openWorkspace) a link to /books?book=… opens or fronts that
// book's tab and the route is replaced by Artifacts' Books filter; without them the reader is drawn here, as before.
export function BooksRoute({ctx, api, host, tabs = null}) {
  const [epoch,setEpoch] = useState(() => api.epoch()), rootRef = useRef(null);
  const location = useHashLocation(tabs,epoch);
  const styleEl = useSharedStyle(rootRef);
  useEffect(() => api.onOwnerChange(setEpoch),[api]);
  return h('section',{ref:rootRef, className:'wb bk', 'aria-label':'Book', 'data-owner-ok':ownerOk(host)},styleEl,
    tabs?.supported() ? h(RouteToTab,{host, tabs, route:location.route}) : h(Gate,{key:epoch, ctx, api, host, location}));
}

// An old link, a bookmark or the app's restored route: Artifacts' Books filter replaces the route in the history (so Back never
// comes here again), and the book's tab opens once the app has shown that page, since the app fronts a page it
// navigates to and would otherwise put Artifacts over the book.
function RouteToTab({host, tabs, route}) {
  const spec = route.view === 'book' ? {book:route.book, at:route.at, mark:route.mark, q:route.q} : null;
  const leaving = route.view === 'book' || route.view === 'library';
  useEffect(() => {
    if (!leaving) return;
    let done = false;
    const run = () => { if (!done) { done = true; if (spec) void tabs.open(spec) } };
    const late = setTimeout(run,1500);   // the app kept this route: the tab still opens
    try { window.location.replace('#' + DRIVE_BOOKS) } catch { host.navigate(DRIVE_BOOKS) }
    return () => { clearTimeout(late); if (!done) setTimeout(run,0) };
  },[spec ? JSON.stringify(spec) : route.view]);
  if (leaving) return h('div',{className:'bk-page'},stateLine('Opening the book…'));
  return h('div',{className:'bk-page'},stateLine('This link is unavailable.',{alert:true,
    children:h('button',{type:'button', className:'wb-btn', onClick:() => host.navigate(DRIVE_BOOKS)},'Open Books')}));
}

// A book's tab: the reader as on the route, with the tab's own location. A tab opened on one connection shows nothing
// of that book while the app is on another, and shows it again on the way back.
export function BookTab({ctx, api, host, tab}) {
  const location = useTabLocation(tab), shown = usePaneShown(host,tab.paneId), [epoch,setEpoch] = useState(() => api.epoch()), rootRef = useRef(null);
  const styleEl = useSharedStyle(rootRef);
  useEffect(() => api.onOwnerChange(setEpoch),[api]);
  const elsewhere = api.ownerOk() && ownerKey(api.owner()) !== tab.owner;
  return h('section',{ref:rootRef, className:'wb bk', 'aria-label':'Book', 'data-owner-ok':ownerOk(host), 'data-book-tab':tab.bookId},styleEl,
    elsewhere ? h('div',{className:'bk-page'},stateLine('This book is in the library of another connection.',{'data-book-elsewhere':''}))
      : h(Gate,{key:epoch, ctx, api, host, location, shown}));
}

// The owner and the capability, asked when the reader opens. Without books.read.v1 nothing of a book is shown.
function Gate({ctx, api, host, location, shown = true}) {
  const route = location.route;
  const [state,setState] = useState({phase:'checking'}), [attempt,setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({phase:'checking'});
    if (!api.ownerOk()) { setState({phase:'down'}); return }
    api.get('/capabilities').then(out => { const caps = negotiate(out).caps; if (live) setState(caps.has(CAN_READ) ? {phase:'ready', write:caps.has(CAN_WRITE), ask:caps.has(CAN_WRITE) && caps.has(CAN_ASK), colors:caps.has(CAN_WRITE) && caps.has(CAN_COLOR)} : {phase:'down'}) },() => { if (live) setState({phase:'down'}) });
    return () => { live = false };
  },[attempt]);
  useEffect(() => { if (route.view === 'library') host.navigate(DRIVE_BOOKS) },[route.view]);
  if (state.phase === 'checking') return h('div',{className:'bk-page'},stateLine('Opening the book…'));
  if (state.phase === 'down') return h('div',{className:'bk-page'},stateLine("Books aren't available on this connection.",{alert:true, 'data-unavailable':'',
    children:h('button',{type:'button', className:'wb-btn', onClick:() => setAttempt(n => n + 1)},'Retry')}));
  if (route.view !== 'book') return h('div',{className:'bk-page'},stateLine('This link is unavailable.',{alert:true,
    children:h('button',{type:'button', className:'wb-btn', onClick:() => host.navigate(DRIVE_BOOKS)},'Open Books')}));
  return h(Reader,{key:route.book, ctx, api, host, bookId:route.book, at:route.at, mark:route.mark ?? null, q:route.q ?? '', location, shown, write:state.write, canAsk:state.ask, colors:state.colors, down:() => setState({phase:'down'})});
}

function Reader({ctx, api, host, bookId, at, mark, q, location, shown = true, write, canAsk, colors = false, down}) {
  const token = location.token, address = useRef(location), seen = useRef(shown), firstToken = useRef(token), root = useRef(null);
  address.current = location; seen.current = shown;
  // Keys that reach the window act only for the reader on screen (a tab kept open behind another is hidden).
  const onShow = () => seen.current && onScreen(root.current);
  const [book,setBook] = useState({phase:'loading'}), [turn,setTurn] = useState(0);
  const [prefs,setPrefs] = useState(() => readPrefs(ctx.storage));
  const [drawer,setDrawer] = useState(null), [view,setView] = useState(null), [note] = useState(() => takeNote(api,bookId));
  const [finding,setFinding] = useState(() => Boolean(q)), [findKey,setFindKey] = useState(0), [place,setPlace] = useState(null), [version,setVersion] = useState(0);
  const [toast,setToast] = useState(null), [said,setSaid] = useState(''), [asking,setAsking] = useState(null), [sending,setSending] = useState(null), [notesItems,setNotesItems] = useState([]);
  // Verses (versing.mjs): the running head's verses, the references of highlights for the drawer and a Page, the colour
  // Highlight uses.
  const [verseHead,setVerseHead] = useState(null), [refLabels,setRefLabels] = useState(() => new Map()), [color,setColor] = useState(() => readColor(ctx.storage));
  const scroller = useRef(null), head = useRef(null), openers = useRef({}), written = useRef(null), reading = useRef(null), toastTimer = useRef(null), pager = useRef(null), lastArea = useRef(null);
  const paged = prefs.layout === 'pages';
  // On screen, the book has the window to itself (reading-room.mjs); its text shows once the width has settled.
  const room = useMemo(() => readingRoom(ctx.storage),[]), [entering,setEntering] = useState(false);
  useLayoutEffect(() => {
    if (!shown) return undefined;
    if (!room.enter(bookId)) return () => room.leave(bookId);
    setEntering(true);
    const timer = setTimeout(() => setEntering(false),SLIDE + 40);
    return () => { clearTimeout(timer); setEntering(false); room.leave(bookId) };
  },[shown,bookId]);
  useEffect(() => () => room.leave(bookId,{closed:true}),[bookId]);
  const stashOwner = useMemo(() => ownerKey(api.owner()),[]);
  // A place is only ever sent to the owner the reader opened on (a flush as the app switches owner sends nothing).
  const saver = useMemo(() => createPositionSaver({bookId, storage:ctx.storage, owner:stashOwner, send:spot => (!write ? Promise.resolve()
    : ownerKey(api.owner()) !== stashOwner ? Promise.reject(Object.assign(new Error('owner changed'),{code:'owner_changed'})) : api.put(`/books/${bookId}/position`,spot))}),[bookId,write]);
  useEffect(() => {
    let live = true;
    setBook({phase:'loading'});
    api.get(`/books/${bookId}`).then(data => { if (live) setBook({phase:'ready', data}) },problem => {
      if (!live) return;
      if (problem?.unreachable) down(); else setBook({phase:problem?.code === 'unavailable' ? 'missing' : 'error'});
    });
    return () => { live = false };
  },[bookId,turn]);
  const data = book.data;
  // Opening a book moves it to the front of the library. A tab opened without the book's title takes it now.
  useEffect(() => { if (data && write && !data.trashed) api.post(`/books/${bookId}/opened`).catch(() => {}) },[data]);
  useEffect(() => { if (data?.title) address.current.named?.(data.title) },[data]);
  // Where to go: the location's `at` (the link wins), else the saved place (or a newer one stashed at the last unload),
  // else the start. Again whenever the location changes from outside (a hash typed or linked, a link into the tab).
  useEffect(() => {
    if (!data || data.trashed) return;
    if (written.current !== null && written.current === token) return;
    const spine = data.spine, start = {spineIdx:firstReadable(spine), offset:0};
    const stored = data.position && data.position.spineIdx < spine.length ? data.position : null;
    const stash = takeStash(ctx.storage,bookId,data.position?.updatedAt,stashOwner);
    saver.known(stored ?? start);
    if (at && at.spine < spine.length) setView({idx:at.spine, target:{offset:at.offset, mark:mark ?? undefined}, n:Date.now()});
    else {
      const resume = stash && stash.spineIdx < spine.length ? stash : stored;
      if (resume) setView({idx:resume.spineIdx, target:{offset:resume.offset}, n:Date.now()});
      else setView({idx:start.spineIdx, target:{top:true}, n:Date.now()});
      if (stash) saver.flush(stash);
    }
  },[data,token]);
  // A link that opens the search row with its words, into a reader already open: the row opens again with them.
  useEffect(() => { if (token !== firstToken.current && q) { setFinding(true); setFindKey(n => n + 1) } },[token]);
  // The location follows the reader (the route's URL: replaced, never pushed).
  const moved = useCallback(position => { written.current = address.current.write(bookId,position) },[bookId]);
  // Where the reader is once scrolling or turning settles (or the reader is hidden or left): the header, the URL, the backend.
  const settle = useCallback(() => {
    const spot = reading.current?.();
    if (!spot) return null;
    setPlace(spot);
    moved({spine:spot.spineIdx, offset:spot.offset});
    return spot;
  },[moved]);
  // A chapter was opened or jumped to: that place is saved at once.
  const placed = useCallback(spot => { setPlace(spot); moved({spine:spot.spineIdx, offset:spot.offset}); saver.flush(spot) },[moved,saver]);
  // A page was turned inside the chapter: the header follows now, the URL and the backend once turning settles.
  const turned = useCallback(spot => { setPlace(spot); saver.later(settle) },[saver,settle]);
  // Hidden, the window left, the page unloading, the reader left: the place as it is now, without touching the URL.
  const now = () => reading.current?.() ?? null;
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === 'hidden') saver.flush(now()) };
    const away = () => saver.flush(now());
    const unload = () => saver.stash(now());
    document.addEventListener('visibilitychange',hidden);
    window.addEventListener('blur',away);
    window.addEventListener('pagehide',unload);
    window.addEventListener('beforeunload',unload);
    return () => { document.removeEventListener('visibilitychange',hidden); window.removeEventListener('blur',away); window.removeEventListener('pagehide',unload); window.removeEventListener('beforeunload',unload) };
  },[saver]);
  // Its tab put behind another one: the place as it is now (the tab stays open, so nothing else changes).
  useEffect(() => { if (!shown) saver.flush(now()) },[shown,saver]);
  // Its tab brought to the front (opened, or chosen in the tab strip): the keys are the book's, unless focus is
  // already somewhere on screen.
  useEffect(() => {
    if (!shown) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body || !onScreen(focused)) root.current?.querySelector('article.bk-text')?.focus({preventScroll:true});
  },[shown]);
  // Leaving the reader (another route, or its tab closed): the last place, read while the text is still on the page.
  useLayoutEffect(() => () => { saver.flush(now()); saver.dispose() },[saver]);
  const go = useCallback((idx, target = {top:true}) => { if (data && idx >= 0 && idx < data.spine.length) setView({idx, target, n:Date.now()}) },[data]);
  // Turning past the last page of a chapter opens the next one at its start; before the first, the previous one at its end.
  const edge = useCallback((idx, step) => {
    const k = data ? nextTurnable(data.spine,idx,step) : null;
    if (k !== null) go(k,step > 0 ? {top:true, turned:true} : {end:true, turned:true});
    return k !== null;
  },[data,go]);
  const toggle = which => { setAsking(null); setDrawer(open => (open === which ? null : which)) };
  const closeDrawer = () => { const opener = openers.current[drawer]; setDrawer(null); queueMicrotask(() => opener?.focus()) };
  // Ask about a passage: the rail takes the side of the reader (a drawer that was open closes), one passage at a time.
  const openAsk = useCallback(spec => { setDrawer(null); setAsking({...spec, n:Date.now()}) },[]);
  const closeAsk = () => { const from = asking?.from; setAsking(null); queueMicrotask(() => (from?.isConnected ? from.focus() : root.current?.querySelector('article.bk-text')?.focus({preventScroll:true}))) };
  // A text setting. Switching between pages and the scrolling column keeps the place: the chapter is placed again there.
  const setPref = (key, value) => {
    const spot = key === 'layout' && value !== prefs.layout ? reading.current?.() : null;
    setPrefs(old => writePrefs(ctx.storage,{...old, [key]:value}));
    if (spot) setView({idx:spot.spineIdx, target:{offset:spot.offset, keepFocus:true, quiet:true}, n:Date.now()});
  };
  const announce = useCallback(text => { setSaid(''); requestAnimationFrame(() => setSaid(text)) },[]);
  const changed = useCallback(() => setVersion(n => n + 1),[]);
  const offer = useCallback(next => {
    clearTimeout(toastTimer.current);
    setToast(next);
    if (next) toastTimer.current = setTimeout(() => setToast(null),next.undo || next.open ? 8000 : 5000);
  },[]);
  useEffect(() => () => clearTimeout(toastTimer.current),[]);
  const sendRef = useRef(null), chatRef = useRef(null);
  const onPickColor = useCallback(next => setColor(writeColor(ctx.storage,next)),[ctx.storage]);
  const onVerseHead = useCallback((at, words) => setVerseHead(old => (old?.idx === at && old.label === words ? old : {idx:at, label:words})),[]);
  const onSendOne = useCallback((item, from) => sendRef.current?.([item],null,from),[]);
  const onChatFromChapter = useCallback(spec => chatRef.current?.(spec),[]);
  const rtl = data?.direction === 'rtl';
  const keys = event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return;
    if (event.key === 'Escape' && drawer) { event.preventDefault(); closeDrawer(); return }
    if (event.key === 'Escape' && asking) { event.preventDefault(); closeAsk(); return }
    if (!view) return;
    const step = paged && !target.closest?.(OWN_KEYS) ? turnKey(event,rtl) : 0;
    if (step && pager.current) { event.preventDefault(); pager.current.turn(step); return }
    if (event.key === '[') { event.preventDefault(); go(view.idx - 1) }
    else if (event.key === ']') { event.preventDefault(); go(view.idx + 1) }
    else if (event.key === 't' || event.key === 'T') { event.preventDefault(); toggle('contents') }
    else if (event.key === '/') { event.preventDefault(); setFinding(true) }
  };
  // With nothing focused (focus fell back to the page), the turning keys still turn: the reader on screen only.
  useEffect(() => {
    if (!paged) return;
    const loose = event => {
      if (event.target !== document.body && event.target !== document.documentElement) return;
      if (!onShow()) return;
      const step = turnKey(event,rtl);
      if (step && pager.current) { event.preventDefault(); pager.current.turn(step) }
    };
    window.addEventListener('keydown',loose);
    return () => window.removeEventListener('keydown',loose);
  },[paged,rtl]);
  // The drawer names each highlight by its verses in a book that has them ("Genesis 1:14").
  const versed = Boolean(verseHead?.label);
  useEffect(() => {
    if (drawer !== 'notes' || !versed || !data) return;
    let live = true;
    verseLabels(api,data,notesItems,true).then(map => { if (live) setRefLabels(map) },() => {});
    return () => { live = false };
  },[drawer,notesItems,versed]);
  const back = h(IconButton,{icon:'back', label:'Back to Artifacts', onClick:() => host.navigate(location.back())});
  if (book.phase !== 'ready') return h('div',{className:'bk-page'},h('div',{className:'bk-head bk-head--bare'},back),
    book.phase === 'loading' ? stateLine('Opening the book…')
      : book.phase === 'missing' ? stateLine('This book is unavailable.',{alert:true})
      : stateLine("Couldn't open this book.",{alert:true, children:h('button',{type:'button', className:'wb-btn', onClick:() => setTurn(n => n + 1)},'Retry')}));
  if (data.trashed) return h('div',{className:'bk-page'},h('div',{className:'bk-head bk-head--bare'},back),
    stateLine('This book is in the Trash.',{children:h('button',{type:'button', className:'wb-btn', onClick:() => host.navigate('/drive?view=trash')},'Open Trash')}));
  const idx = view?.idx ?? null, author = authorsText(data.authors);
  const lang = typeof data.language === 'string' && LANG.test(data.language) ? data.language : undefined;
  const dir = rtl ? 'rtl' : 'ltr';
  const opener = which => element => { openers.current[which] = element };
  const fraction = fractionOf(data,place) ?? data.position?.fraction ?? null;
  const percent = fraction !== null ? percentText(fraction) : null;
  // The header names where the reader is by the book's own contents: the nearest entry.
  const label = idx !== null ? (verseHead?.idx === idx && verseHead.label) || placeLabel(data,idx,place?.spineIdx === idx ? place.block ?? null : null) : null;
  const where = label ? `${label}${!paged && percent ? ` · ${percent}` : ''}` : null;
  // Send to a Page: highlights in groups per chapter, each with its place, for the picker.
  const whereOf = (item, refs = refLabels) => refs.get(item.id)?.where ?? placeLabel(data,item.spineIdx,typeof item.blockIdx === 'number' ? item.blockIdx : null);
  const groupsFor = (items, refs) => groupsOf(items,{where:item => whereOf(item,refs), chapter:spineIdx => placeLabel(data,spineIdx,null)});
  const sendHighlights = async (items, scope, from) => { const refs = await verseLabels(api,data,items,Boolean(verseHead?.label)).catch(() => new Map()); const groups = groupsFor(items,refs); if (groups.length) setSending({groups, scope, from, n:Date.now()}) };
  sendRef.current = sendHighlights;
  // A reference typed in the search row: its chapter, then its verse (found in the chapter's text), marked for a moment.
  const goRef = async option => {
    if (option.verse === null && !option.inText) { go(option.spineIdx,option.blockIdx === null ? {top:true, keepFocus:true} : {block:option.blockIdx, keepFocus:true}); return }
    const index = await chapterVerses(api,data,option.spineIdx).catch(() => null);
    const at = index ? landing(index,option,option.inText ? null : option.blockIdx) : null;
    if (at) go(option.spineIdx,{offset:at.start, mark:at.end > at.start ? {start:at.start, end:at.end} : undefined, flash:true, keepFocus:true});
    else { go(option.spineIdx,option.blockIdx === null ? {top:true, keepFocus:true} : {block:option.blockIdx, keepFocus:true}); announce(`${option.label.replace(/^Go to /,'')} isn't in the text of this book.`) }
  };
  const sent = ({pageId, text}) => { setSending(null); offer({text, open:() => host.navigate(buildRoute({page:pageId}))}); announce(text) };
  // Continue in chat: a new chat draft with the passage, the book and the place, and the last answer. Never sent.
  const chatOk = canChat(host);
  const toChat = async ({quote, location, last}) => {
    const from = window.location.hash;
    const out = await continueBookInChat(host,{book:data, location, quote, question:last?.question ?? '', answer:last?.answer ?? ''});
    if (out.ok) return;
    const words = out.reason === 'owner' ? 'Artifacts isn’t available on this connection. Nothing was sent.' : 'Couldn’t put the passage in a new chat. Nothing was sent.';
    // In a tab the reader is still open: its tab comes back to the front, and says so.
    if (address.current.reveal) { try { address.current.reveal() } catch { /* the tab is gone */ } offer({text:words}); return }
    if (window.location.hash !== from) { leaveNote(api,bookId,words); try { host.navigate(from.replace(/^#/,'')) } catch { /* stay where the app put us */ } }
    else offer({text:words});
  };
  chatRef.current = toChat;
  const drawerButton = (which, icon, label) => h(IconButton,{icon, label, ref:opener(which), 'aria-expanded':drawer === which, 'aria-controls':'bk-drawer', onClick:() => toggle(which)});
  const narrowed = Boolean(drawer || asking);
  return h('div',{className:'bk-reader', ref:root, onKeyDown:keys, 'data-drawer':drawer ?? (asking ? 'ask' : undefined), 'data-layout':paged ? 'pages' : 'scroll', 'data-entering':entering ? '' : undefined},
    h('div',{className:'bk__scroll', ref:scroller, onScroll:event => {
      if (paged) { if (event.currentTarget.scrollTop || event.currentTarget.scrollLeft) { event.currentTarget.scrollTop = 0; event.currentTarget.scrollLeft = 0 } return }
      head.current?.toggleAttribute('data-scrolled',event.currentTarget.scrollTop > 4); saver.later(settle);
    }},
      h('header',{className:'bk-head', ref:head},
        back,
        h('div',{className:'bk-head__text'},
          h('h1',{className:'bk-head__title', 'data-focus-home':'', tabIndex:-1},h('bdi',null,data.title)),
          h('p',{className:'bk-head__meta', 'data-reader-where':''},author ? h('bdi',null,author) : null,author && where ? ' · ' : null,where ? h('bdi',null,where) : null)),
        h('div',{className:'bk-head__acts'},
          h(IconButton,{icon:'search', label:'Search this book', 'aria-expanded':finding, onClick:() => setFinding(open => !open)}),
          drawerButton('notes','notebook','Highlights and notes'),
          drawerButton('contents','contents','Contents'),
          drawerButton('text','text','Text settings')),
        finding && h(FindRow,{key:findKey, api, bookId, initial:q, goTo:text => goToOf(data,text,idx === null ? null : {spineIdx:idx, blockIdx:place?.spineIdx === idx ? place.block ?? null : null}), onGo:goRef, where:hit => placeLabel(data,hit.spineIdx,typeof hit.blockIdx === 'number' ? hit.blockIdx : null), onClose:() => { setFinding(false); queueMicrotask(() => root.current?.querySelector('.bk-head__acts [aria-label="Search this book"]')?.focus()) },
          onJump:hit => go(hit.spineIdx,{offset:hit.start, mark:{start:hit.matchStart, end:hit.matchEnd}, keepFocus:true})})),
      note && h('p',{className:'bk-note-line', role:'status', 'data-reader-note':''},note),
      idx !== null && h(Chapter,{key:idx, api, ctx, book:data, idx, target:view.target, n:view.n, prefs, lang, dir, scroller, head, placed, turned, go, edge, write, reading,
        version, changed, offer, announce, canAsk, colors, color, setColor:onPickColor, onHead:onVerseHead, onAsk:openAsk, onSend:write ? onSendOne : null, onChat:chatOk ? onChatFromChapter : null, asking:asking && asking.passage.spineIdx === idx ? asking : null, paged, narrowed, pager, fraction, lastArea})),
    drawer && h(Drawer,{which:drawer, onClose:closeDrawer, top:head.current?.offsetHeight ?? 0,
      acts:drawer === 'notes' && write && notesItems.some(item => item.anchorState !== 'orphaned') ? h(IconButton,{icon:'toPage', label:'Send all highlights to a doc', 'data-send-all':'',
        title:'Send all highlights of this book to a doc', onClick:event => sendHighlights(notesItems,null,event.currentTarget)}) : null},
      drawer === 'contents' ? h(Contents,{book:data, idx, block:place?.spineIdx === idx ? place.block ?? null : null, choose:(spineIdx, blockIdx) => { setDrawer(null); go(spineIdx,blockIdx === null || blockIdx === undefined ? {top:true} : {block:blockIdx}) }})
        : drawer === 'notes' ? h(NotesList,{api, bookId, version, write, canAsk, colors, onItems:setNotesItems, onSend:write ? (items, scope, from) => sendHighlights(items,scope,from) : null, where:item => whereOf(item), quoteOf:item => refLabels.get(item.id)?.quote ?? item.quote, onJump:item => { setDrawer(null); go(item.spineIdx,{offset:item.start, open:item.id}) },
          onAsk:item => { setDrawer(null); go(item.spineIdx,{offset:item.start, ask:item.id}) },
          onDelete:item => void deleteHighlight(api,bookId,item,{changed, offer, announce})})
        : h(TextSettings,{prefs, setPref})),
    asking && h(AskSide,{key:asking.n, api, book:data, asking, top:head.current?.offsetHeight ?? 0, onClose:closeAsk, onSaved:changed,
      onChat:chatOk ? turns => toChat({quote:asking.passage.quote, location:asking.passage.chapterTitle, last:lastAnswered(turns)}) : null,
      openExternal:url => { void ctx.os?.openExternal?.(url) }}),
    sending && h(PagePicker,{key:sending.n, api, book:data, groups:sending.groups, scope:sending.scope, from:sending.from, onClose:() => setSending(null), onSent:sent}),
    toast && h('div',{className:'bk-toast', role:'status', 'data-toast':''},h('span',null,toast.text),
      toast.undo && h('button',{type:'button', className:'wb-btn', onClick:() => { const run = toast.undo; offer(null); void run() }},'Undo'),
      toast.open && h('button',{type:'button', className:'wb-btn', 'data-toast-open':'', onClick:() => { const run = toast.open; offer(null); run() }},'Open Doc')),
    h('p',{className:'wb-sr', role:'status', 'aria-live':'polite', 'data-reader-said':''},said));
}

// Delete with Undo, from a highlight's card or from the drawer: the row is soft deleted, and Undo restores it.
async function deleteHighlight(api, bookId, item, {changed, offer, announce, after}) {
  try { await api.del(`/books/${bookId}/highlights/${item.id}`) }
  catch { offer({text:"Couldn't delete the highlight."}); return false }
  after?.();
  changed();
  offer({text:'Highlight deleted.', undo:async () => {
    try { await api.post(`/books/${bookId}/highlights/${item.id}/restore`); changed(); announce('Highlight restored.') }
    catch { offer({text:"Couldn't restore the highlight."}) }
  }});
  return true;
}

// Below the header, so its actions stay in reach; the page background, with a hairline edge.
function Drawer({which, onClose, top, acts = null, children}) {
  const heading = useRef(null), title = DRAWERS[which];
  useEffect(() => { heading.current?.focus({preventScroll:true}) },[which]);
  return h('aside',{className:'bk-drawer', id:'bk-drawer', 'aria-label':title, 'data-drawer-panel':title, style:{top:`${top}px`}},
    h('div',{className:'bk-drawer__head'},h('h2',{className:'bk-drawer__title', tabIndex:-1, ref:heading},title),acts,h(IconButton,{icon:'close', label:CLOSE[which], onClick:onClose})),
    h('div',{className:'bk-drawer__body'},children));
}

// The nested table of contents. Levels below the top are folded, except the ones that lead to where the reader is;
// the entry for the current place is marked and scrolled into the middle of the drawer when it opens (a contents
// list of a thousand entries opens at the reader's place). An entry without a target is plain text.
// The contents is the book's outline (helpers.mjs): its own list, with the headings found in the text under an entry
// where the list says nothing more (a Bible's chapter numbers under each book). It follows the reader: turning a page
// beside the open drawer marks the new place, unfolds the levels leading to it and brings it into view.
function Contents({book, idx, block, choose}) {
  const toc = book.toc ?? [];
  const items = useMemo(() => outline(book),[book]);
  const current = useMemo(() => entryAt(items,idx,block),[items,idx,block]);
  const tree = useMemo(() => nestToc(items),[items]);
  // Unfolded: the levels that lead to the reader's place, and the sections of the entry it is at.
  const [open,setOpen] = useState(() => new Set([...ancestorsOf(items,current).map(entry => entry.ord),...(current ? [current.ord] : [])]));
  const nav = useRef(null);
  useEffect(() => {
    if (!current) return;
    const want = ancestorsOf(items,current).map(entry => entry.ord);
    setOpen(old => (want.every(ord => old.has(ord)) ? old : new Set([...old,...want])));
  },[current?.ord]);
  useLayoutEffect(() => {
    const item = nav.current?.querySelector('[aria-current]'), body = nav.current?.closest('.bk-drawer__body');
    if (!item || !body) return;
    const a = item.getBoundingClientRect(), b = body.getBoundingClientRect();
    if (a.top >= b.top + 24 && a.bottom <= b.bottom - 24 && body.dataset.placed) return;
    body.dataset.placed = '1';
    body.scrollTop += a.top - b.top - (body.clientHeight - a.height) / 2;
  },[current?.ord,open]);
  const flip = ord => setOpen(old => { const next = new Set(old); if (next.has(ord)) next.delete(ord); else next.add(ord); return next });
  // Sections that are only numbers (a Bible book's chapters) are a wrapped row of numbers, not a long column.
  const numbers = nodes => nodes.length > 1 && nodes.every(node => !node.children.length && BARE.test(node.entry.label) && typeof node.entry.spineIdx === 'number');
  const list = (nodes, top) => (!top && numbers(nodes) ? h('ol',{className:'bk-toc bk-toc--nums', role:'group'},...nodes.map(({entry}) => h('li',{key:entry.ord},
    h('button',{type:'button', className:'bk-toc__item', 'aria-current':entry === current ? 'location' : undefined, onClick:() => choose(entry.spineIdx,entry.blockIdx)},entry.label.trim()))))
    : h('ol',{className:'bk-toc', role:top ? undefined : 'group'},...nodes.map(node => {
    const entry = node.entry, folded = node.children.length > 0 && !open.has(entry.ord);
    return h('li',{key:entry.ord, className:node.children.length ? 'bk-toc__branch' : undefined},
      h('div',{className:'bk-toc__row'},
        node.children.length ? h(IconButton,{icon:'next', className:'bk-toc__fold', label:`${folded ? 'Show' : 'Hide'} the sections of ${entry.label}`, 'aria-expanded':!folded, onClick:() => flip(entry.ord)}) : null,
        typeof entry.spineIdx === 'number' && entry.spineIdx < book.spine.length
          ? h('button',{type:'button', className:'bk-toc__item', dir:'auto', 'aria-current':entry === current ? 'location' : undefined, onClick:() => choose(entry.spineIdx,entry.blockIdx)},entry.label)
          : h('span',{className:'bk-toc__item bk-toc__item--plain', dir:'auto'},entry.label)),
      node.children.length && !folded ? list(node.children,false) : null);
  })));
  return h('nav',{'aria-label':'Contents', className:'bk-contents', ref:nav, 'data-toc-entries':toc.length, 'data-nested':tree.some(node => node.children.length) ? '' : undefined},toc.length ? list(tree,true) : h('p',{className:'bk-state'},'This book has no contents list.'));
}

function TextSettings({prefs, setPref}) {
  const choices = (key, label, items) => h('div',{className:'bk-set', role:'group', 'aria-label':label},
    h('p',{className:'bk-set__label'},label),
    h('div',{className:'bk-set__row'},...items.map(item => h('button',{key:item.id, type:'button', className:'bk-choice', 'aria-pressed':prefs[key] === item.id, onClick:() => setPref(key,item.id)},item.label))));
  return h('div',{className:'bk-settings'},
    choices('layout','Layout',LAYOUTS),
    prefs.layout === 'pages' ? choices('spread','Pages',SPREADS) : null,
    prefs.layout === 'pages' ? h('label',{className:'bk-check bk-set'},
      h('input',{type:'checkbox', checked:prefs.breaks, onChange:event => setPref('breaks',event.target.checked)}),
      h('span',null,h('span',{className:'bk-check__label'},'Start sections on a new page'),
        h('span',{className:'bk-check__hint'},prefs.breaks ? 'A chapter or section the book’s contents opens starts a new page when it is long enough.' : 'Off: sections run on from the page before.'))) : null,
    choices('size','Text size',SIZES),
    choices('width','Line width',WIDTHS),
    h('label',{className:'bk-check bk-set'},
      h('input',{type:'checkbox', checked:prefs.justify, onChange:event => setPref('justify',event.target.checked)}),
      h('span',null,h('span',{className:'bk-check__label'},'Justify'),
        h('span',{className:'bk-check__hint'},prefs.justify ? 'Lines run to both edges, hyphenated as in a printed book; a short line stays ragged.' : 'Off: lines end where their words do, without hyphens.'))),
    h('label',{className:'bk-check bk-set'},
      h('input',{type:'checkbox', checked:prefs.dropcaps, onChange:event => setPref('dropcaps',event.target.checked)}),
      h('span',null,h('span',{className:'bk-check__label'},'Drop capitals'),
        h('span',{className:'bk-check__hint'},prefs.dropcaps ? 'A chapter’s first paragraph opens with a large capital.' : 'Off: chapters open with their first line as it is.'))),
    h('label',{className:'bk-check'},
      h('input',{type:'checkbox', checked:prefs.italics, onChange:event => setPref('italics',event.target.checked)}),
      h('span',null,h('span',{className:'bk-check__label'},"Show the author's italics"),
        h('span',{className:'bk-check__hint'},prefs.italics ? 'Emphasis in the text is set in italic, as the author marked it.' : 'Off: emphasis in the text is set in bold, as everywhere in Artifacts.'))));
}

// One delivered part of a chapter. Re-drawn only when its own blocks, the notes it hides, its open footnote or the
// highlight card it holds change; data-start / data-end are its chapter offsets (highlights are applied per part).
const Part = memo(function Part({blocks, options, start, end}) {
  return h('div',{className:'bk-part', 'data-start':start ?? undefined, 'data-end':end ?? undefined},...renderBlocks(blocks,h,options));
},(a, b) => a.blocks === b.blocks && a.options.hidden === b.options.hidden && a.openNote === b.openNote && a.openCard === b.openCard && a.options.Image === b.options.Image && a.options.openings === b.options.openings);

// The clipped box shows the spread and the inner half of the gutter on each side (room for a note mark beside the
// right page), never beyond the area: the next spread's first column starts a whole gutter away, so it never shows.
const clipFrom = g => Math.max(0,g.left - Math.floor(g.gap / 2) + 1);
const clipTo = g => Math.min(g.width,g.left + g.articleWidth + Math.floor(g.gap / 2) - 1);
const asPart = out => ({blocks:out.blocks, anchors:out.anchors && typeof out.anchors === 'object' ? out.anchors : {}});
// The parts of a chapter already fetched (a neighbour fetched ahead of time), in order, so it draws in the first frame.
function cachedParts(api, book, idx) {
  const meta = book.spine[idx]?.parts ?? [], out = [];
  let digest = null;
  for (let k = 0; k < Math.max(1,meta.length); k++) { const hit = partNow(api,book.id,idx,k); if (!hit || !Array.isArray(hit.blocks)) break; out.push(asPart(hit)); digest = hit.digest ?? digest }
  return {parts:out, digest};
}

const Chapter = memo(function Chapter({api, ctx, book, idx, target, n, prefs, lang, dir, scroller, head, placed, turned, go, edge, write, reading, version, changed, offer, announce, canAsk, onAsk, onSend, onChat, asking,
  paged, narrowed, pager, fraction, lastArea, colors = false, color = 'amber', setColor = null, onHead = null}) {
  const spine = book.spine[idx], meta = spine.parts ?? [];
  const [first] = useState(() => cachedParts(api,book,idx));
  const [parts,setParts] = useState(first.parts), [phase,setPhase] = useState(spine.available ? (first.parts.length ? 'ready' : 'loading') : 'unavailable'), [problem,setProblem] = useState(null);
  const partsTotal = Math.max(1,meta.length);
  const [want,setWant] = useState(() => (paged || target.end ? partsTotal : target.offset !== undefined || target.block !== undefined ? partFor(meta,target) + 1 : 1));
  const [open,setOpen] = useState(null), [retry,setRetry] = useState(0);
  const [items,setItems] = useState([]), [active,setActive] = useState(null), [ranges,setRanges] = useState(() => new Map()), [painted,setPainted] = useState(0);
  const [article,setArticle] = useState(null), [page,setPage] = useState(null);
  const sentinel = useRef(null), placedFor = useRef(null), markers = useRef(null), digest = useRef(first.digest), stopMark = useRef(null);
  const [painter] = useState(() => ({}));   // this chapter's highlights in the document's registry (anchors.mjs paint)
  // Pages: the area they fill, the layout made from it, the spread shown and how many pages the chapter takes.
  const [box,setBox] = useState(null), [clip,setClip] = useState(null), [area,setArea] = useState(() => lastArea.current);
  const [spread,setSpread] = useState(0), [columns,setColumns] = useState(1), [reflow,setReflow] = useState(0);
  const keptFor = useRef(null);
  const anchor = useRef(null), arrived = useRef(Boolean(target.turned)), shown = useRef(0), waiting = useRef(0), [ready,setReady] = useState(null);
  shown.current = spread;
  const geometry = useMemo(() => (paged && area ? pageGeometry({...area, size:sizePx(prefs), em:widthEm(prefs), spread:prefs.spread, narrowed}) : null),
    [paged,area?.width,area?.height,prefs.size,prefs.width,prefs.spread,narrowed]);
  const spreads = geometry ? Math.max(1,Math.ceil(columns / geometry.pages)) : 1;
  // Keys keep working across a chapter change: focus goes to the text, unless the reader is in a drawer or elsewhere.
  const focusText = () => {
    const now = document.activeElement;
    const mine = now?.closest?.('.bk-reader');
    // Focus left on a tab the app has put behind this one counts as none.
    if (!now || now === document.body || !onScreen(now) || (mine && mine === article?.closest('.bk-reader') && !now.closest('.bk-drawer') && !now.closest('.bk-find') && !now.closest('.bk-turn'))) article?.focus({preventScroll:true});
  };
  const Image = useMemo(() => makeBookImage(api,book.id),[api,book.id]);
  const fetchPart = useCallback((spineIdx, k) => partOf(api,book.id,spineIdx,k),[api,book.id]);
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = 0 },[]);
  // Keys keep working across a chapter change: focus goes to the new chapter's text as soon as it is there.
  useLayoutEffect(() => { if (article && !target.keepFocus) focusText() },[article]);
  // A jump inside this chapter: the parts up to the target are asked for, and the target is placed again. Pages
  // need the whole chapter (to know how many there are), so they ask for every part.
  useEffect(() => {
    if (paged || target.end) setWant(partsTotal);
    else if (target.offset !== undefined || target.block !== undefined) setWant(k => Math.max(k,partFor(meta,target) + 1));
  },[n,paged]);
  // Parts load one after another until `want` are in.
  useEffect(() => {
    if (!spine.available || parts.length >= Math.min(want,Math.max(1,meta.length))) { if (spine.available && parts.length) setPhase('ready'); return }
    let live = true;
    setPhase(parts.length ? 'more' : 'loading');
    fetchPart(idx,parts.length).then(out => {
      if (!live) return;
      if (!Array.isArray(out?.blocks)) throw new Error('no blocks');
      if (typeof out.digest === 'string') digest.current = out.digest;
      setParts(old => [...old,asPart(out)]);
    }).catch(failure => {
      if (!live) return;
      setProblem(failure);
      setPhase(failure?.code === 'chapter_unavailable' ? 'unavailable' : parts.length ? 'more-error' : 'error');
    });
    return () => { live = false };
  },[want,parts.length,retry]);
  // The chapters either side, fetched ahead so a turn into them draws at once.
  useEffect(() => {
    if (phase !== 'ready') return;
    const later = setTimeout(() => {
      for (const step of [1,-1]) { const k = nextTurnable(book.spine,idx,step); if (k !== null) void prefetch(api,book,k) }
    },120);
    return () => clearTimeout(later);
  },[phase]);
  // This chapter's highlights (the backend re-anchors them first if the chapter's text changed). A failure leaves the
  // text as it is: highlights are added to reading, never in its way.
  useEffect(() => {
    if (!spine.available) return;
    let live = true;
    api.get(`/books/${book.id}/highlights`,{spine:idx}).then(out => { if (live) setItems((out?.items ?? []).filter(item => item.anchorState !== 'orphaned' && item.spineIdx === idx)) },() => {});
    return () => { live = false };
  },[version]);
  const anchors = parts[0]?.anchors ?? {};
  // An anchor target (an internal link) becomes a block once the anchors are known.
  useEffect(() => {
    if (target.anchor === undefined || !parts.length) return;
    const block = Object.prototype.hasOwnProperty.call(anchors,target.anchor) ? anchors[target.anchor] : null;
    if (typeof block === 'number') setWant(k => Math.max(k,partFor(meta,{block}) + 1));
  },[parts.length,n]);
  const all = useMemo(() => parts.flatMap(part => part.blocks),[parts]);
  const verses = useVerses(book,idx,all);
  const hidden = useMemo(() => noteTargets(all,spine.href,anchors),[all]);
  // The chapter's opening paragraphs (drop capitals, typeset.mjs): the same map while its content is the same.
  const openingsKept = useRef(null);
  const openings = useMemo(() => { const next = prefs.dropcaps ? openingsOf(all) : new Map(); if (!sameOpenings(openingsKept.current,next)) openingsKept.current = next; return openingsKept.current },[all,prefs.dropcaps]);
  // The handlers below are stable (a part is not re-drawn for them) and read the latest state from here.
  const latest = useRef(null);
  latest.current = {open, all, anchors, items};
  // Pages: show the spread holding a node (a footnote opened below the page, a highlight's card, a link's target).
  const revealRef = useRef(null);
  revealRef.current = node => {
    if (!paged || !geometry || !article || !node?.isConnected) return false;
    const column = columnOfNode(article,node,geometry);
    if (column === null) return false;
    const next = Math.min(spreads - 1,spreadOfColumn(column,geometry));
    if (next !== shown.current) {
      shown.current = next;
      setSpread(next);
      anchor.current = firstOffsetIn(article,next,geometry);
      turned({spineIdx:idx, ...anchor.current});
    }
    return true;
  };
  const reveal = useCallback(node => revealRef.current(node),[]);
  // Footnotes: the marker opens its note under its paragraph; the note's own blocks stay out of the running text.
  const onNote = useCallback(async (to, leaf, element) => {
    const {open, all, anchors} = latest.current;
    if (open && open.leaf === leaf && open.to.spine === to.spine && open.to.id === to.id) { setOpen(null); return }
    markers.current = element;
    setOpen({leaf, to, phase:'loading'});
    try {
      const where = book.spine.findIndex(item => item.href === to.spine);
      if (where < 0) throw new Error('not in this book');
      let blocks = where === idx ? all : null, noteAnchors = where === idx ? anchors : null;
      if (!noteAnchors) noteAnchors = (await fetchPart(where,0)).anchors ?? {};
      const block = to.id && Object.prototype.hasOwnProperty.call(noteAnchors,to.id) ? noteAnchors[to.id] : null;
      if (typeof block !== 'number') throw new Error('no such note');
      let found = blocks ? noteFor(blocks,block) : null;
      if (!found) found = noteFor((await fetchPart(where,partFor(book.spine[where].parts,{block}))).blocks,block);
      if (!found) throw new Error('no such note');
      setOpen({leaf, to, phase:'ready', blocks:found, href:to.spine});
    } catch { setOpen({leaf, to, phase:'failed'}) }
  },[]);
  const onInternal = useCallback(({spine:href, id}) => {
    const {anchors} = latest.current;
    const where = book.spine.findIndex(item => item.href === href);
    if (where < 0) return;
    if (where === idx && id && typeof anchors[id] === 'number') {
      const block = anchors[id], leaf = article?.querySelector(`[data-i="${block}"]`);
      if (leaf && paged) { reveal(leaf); return }
      if (leaf) { leaf.scrollIntoView({block:'start'}); return }
      return go(idx,{block});
    }
    go(where,id ? {anchor:id} : {top:true});
  },[article,paged]);
  const onExternal = useCallback(url => { void ctx.os?.openExternal?.(url) },[]);
  const close = useCallback(() => { setOpen(null); queueMicrotask(() => markers.current?.isConnected && markers.current.focus()) },[]);
  // The open highlight card: under the leaf where its passage ends.
  const activeItem = active ? items.find(item => item.id === active.id) ?? null : null;
  const cardLeaf = useMemo(() => {
    if (!activeItem || !article) return null;
    const leaf = leafAtOffset(article,Math.max(activeItem.start,activeItem.end - 1));
    return leaf ? Number(leaf.dataset.i) : null;
  },[activeItem?.id,activeItem?.end,article,parts.length]);
  const closeCard = useCallback(() => {
    const from = active?.from;
    setActive(null);
    queueMicrotask(() => { if (from?.isConnected) from.focus(); else article?.focus({preventScroll:true}) });
  },[active,article]);
  const saveNote = useCallback(async (id, value) => {
    const out = await api.put(`/books/${book.id}/highlights/${id}`,{note:value});
    setItems(old => old.map(item => (item.id === id ? {...item, note:out.note, updatedAt:out.updatedAt} : item)));
    changed();
  },[]);
  const copyItem = async item => { await copyText(verses.copy(item.quote,item.start)); announce('Copied.') };
  // A highlight's colour changed in its card.
  const recolor = useCallback(async (item, next) => {
    try { const out = await api.put(`/books/${book.id}/highlights/${item.id}`,{color:next}); setItems(old => old.map(row => (row.id === item.id ? {...row, color:out.color ?? next, updatedAt:out.updatedAt} : row))); setColor?.(next); changed() }
    catch { offer({text:"Couldn't change the highlight's colour."}) }
  },[]);
  const removeItem = useCallback(item => void deleteHighlight(api,book.id,item,{changed, offer, announce, after:() => {
    setItems(old => old.filter(row => row.id !== item.id)); setActive(null); article?.focus({preventScroll:true});
  }}),[article]);
  // Ask about a passage: the chapter text around it is read now, from what is drawn, and the rail opens beside the text.
  const contextOf = (start, end) => (article ? {before:chapterSlice(article,Math.max(0,start - CONTEXT_BEFORE),start), after:chapterSlice(article,end,end + CONTEXT_AFTER)} : {before:'', after:''});
  const askAbout = useRef(null);
  askAbout.current = (raw, item = null, from = null) => {
    const leaf = article ? leafAtOffset(article,raw.start) : null;
    const where = verses.reference(raw.start,raw.end) ?? placeLabel(book,idx,leaf ? Number(leaf.dataset.i) : null);
    const passage = where && where !== raw.chapterTitle ? Object.freeze({...raw, chapterTitle:where}) : raw;
    const saved = item ?? latest.current.items.find(row => row.spineHref === passage.spineHref && row.start === passage.start && row.end === passage.end) ?? null;
    onAsk({passage, highlightId:saved?.id ?? null, turns:saved?.asks ?? [], context:contextOf(passage.start,passage.end), from, shown:verses.words(passage.quote,passage.start)});
  };
  const askItem = useCallback((item, from) => askAbout.current(passageOfItem(book,item,chapterTitle(book,idx)),item,from),[]);
  const card = activeItem && cardLeaf !== null ? h(HighlightCard,{key:`hl-${activeItem.id}`, item:activeItem, write, canAsk, focusNote:active.focusNote, onSave:saveNote, onCopy:copyItem, onDelete:removeItem, onClose:closeCard,
    onSend, onChat:onChat ? item => onChat({quote:item.quote, location:verses.reference(item.start,item.end) ?? (placeLabel(book,item.spineIdx,typeof item.blockIdx === 'number' ? item.blockIdx : null) || chapterTitle(book,idx)), last:lastAnswered(item.asks)}) : null,
    onAsk:askItem, reveal:paged ? reveal : null, onColor:colors ? recolor : null}) : null;
  const options = useMemo(() => ({Image, hidden, openings, onNote, onInternal, onExternal,
    noteOpen:(leaf, to) => Boolean(open && open.leaf === leaf && open.to.spine === to.spine && open.to.id === to.id),
    after:leaf => [open && open.leaf === leaf ? h(NoteOpen,{key:`note-${leaf}`, note:open, options:{Image, onInternal, onExternal}, onClose:close}) : null,
      card && cardLeaf === leaf ? card : null]}),[Image,hidden,openings,onNote,onInternal,onExternal,open,card,cardLeaf]);
  // Paint this chapter's highlights over what is drawn, after every change to the parts, the highlights or the card.
  // The passage being asked about is drawn as the open one; before its first question it is not a highlight yet,
  // so it is painted from its offsets alone (no mark in the margin).
  const asked = asking ? items.find(item => item.id === asking.highlightId || (item.spineHref === asking.passage.spineHref && item.start === asking.passage.start && item.end === asking.passage.end)) ?? null : null;
  useLayoutEffect(() => {
    if (!article) return;
    const shownItems = asking && !asked ? [...items,{id:'bk-asking', start:asking.passage.start, end:asking.passage.end}] : items;
    const ranges = paint(article,shownItems,active?.id ?? (asking ? asked?.id ?? 'bk-asking' : null),painter);
    ranges.delete('bk-asking');
    setRanges(ranges);
    setPainted(k => k + 1);
  },[article,parts,items,active?.id,open,cardLeaf,asking?.n,asked?.id]);
  useEffect(() => () => { unpaint(painter); stopMark.current?.() },[]);
  const markRange = range => { stopMark.current?.(); stopMark.current = markFor(article,range,reduced(),target.flash ? PAINT.flash : undefined) };

  // ---- the scrolling column: a place's leaf goes PLACE px under the header, and the reader is at the first leaf that
  // reaches below the reading line just under that. Opening at a saved place and leaving again without scrolling saves
  // the same place, so the position never drifts.
  const readingLine = () => (head.current?.getBoundingClientRect().bottom ?? 0) + PLACE + 8;
  const putAtTop = leaf => {
    const box = scroller.current;
    if (box) box.scrollTop += leaf.getBoundingClientRect().top - ((head.current?.getBoundingClientRect().bottom ?? box.getBoundingClientRect().top) + PLACE);
  };
  const lastWithText = () => !book.spine.slice(idx + 1).some(item => item.available && item.chars > 0);
  // Where the reader is: in pages, the first character of the spread (the anchor); scrolled, the first leaf at the
  // reading line. And whether the end of the book is on screen (a book that fits on one screen is not "finished" by
  // opening it: the reader must have scrolled or turned to it).
  reading.current = () => {
    if (!article?.isConnected || !parts.length) return null;
    if (paged) {
      if (!anchor.current) return null;
      const atEnd = spread >= spreads - 1 && (spread > 0 || arrived.current) && parts.length >= meta.length && lastWithText();
      return {spineIdx:idx, offset:anchor.current.offset, block:anchor.current.block, atEnd};
    }
    const box = scroller.current;
    if (!box) return null;
    const leaf = firstVisibleLeaf(article,readingLine());
    const atEnd = box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 8 && parts.length >= meta.length && lastWithText();
    return {spineIdx:idx, offset:leaf ? Number(leaf.dataset.o) : 0, block:leaf ? Number(leaf.dataset.i) : null, atEnd};
  };
  // The leaf a block or an anchor target names, once its part is in (undefined: not yet; null: none).
  const blockLeaf = () => {
    const block = target.block ?? (target.anchor !== undefined ? anchors[target.anchor] : undefined);
    if (typeof block !== 'number') return target.anchor !== undefined && parts.length ? null : undefined;
    if (parts.length < partFor(meta,{block}) + 1) return undefined;
    return article.querySelector(`[data-i="${block}"]`) ?? [...article.querySelectorAll('[data-leaf]')].filter(node => Number(node.dataset.i) <= block).at(-1) ?? null;
  };
  // Scrolling: once the target's part is in, put its leaf at the top (a search match: in view, marked for a moment),
  // once per jump; then the URL and the saved position name where the reader is.
  useLayoutEffect(() => {
    if (paged || placedFor.current === n || !parts.length || !article) return;
    if (target.top || target.end) { placedFor.current = n; if (target.end && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; placed(reading.current() ?? {spineIdx:idx, offset:0}); focusText(); return }
    let leaf = null;
    if (target.offset !== undefined) { if (parts.length < want && parts.length < meta.length) return; leaf = leafAtOffset(article,target.offset) }
    else {
      leaf = blockLeaf();
      if (leaf === undefined) return;
      if (leaf === null) { placedFor.current = n; placed({spineIdx:idx, offset:0}); return }
    }
    placedFor.current = n;
    if (leaf) putAtTop(leaf);
    const range = target.mark ? offsetsToRange(article,target.mark.start,target.mark.end) : null;
    if (range && scroller.current) {
      const box = scroller.current, rect = range.getBoundingClientRect(), top = box.getBoundingClientRect().top + (head.current?.offsetHeight ?? 0);
      box.scrollTop += rect.top - top - Math.max(48,(box.clientHeight - (head.current?.offsetHeight ?? 0)) / 3);
      markRange(range);
    }
    if (!target.keepFocus) focusText();
    const spot = {spineIdx:idx, offset:target.offset !== undefined ? (leaf ? Number(leaf.dataset.o) : target.offset) : leaf ? Number(leaf.dataset.o) : 0, block:leaf ? Number(leaf.dataset.i) : null};
    // A switch between pages and scrolling places the chapter again; the place is the same, so it is not saved at once.
    if (target.quiet) turned(spot); else placed(spot);
  },[paged,parts.length,n,article]);

  // ---- pages ---------------------------------------------------------------------------------------------------------
  // The area under the header: measured now and whenever it changes (the window, the app's sidebar, a panel, the search row).
  useLayoutEffect(() => {
    if (!box) return;
    const read = () => setArea(old => { const width = box.clientWidth, height = box.clientHeight; lastArea.current = {width, height}; return old && old.width === width && old.height === height ? old : {width, height} });
    read();
    if (typeof ResizeObserver !== 'function') return;
    // While the app's sidebar slides the width changes every frame: the pages are laid out once, when it stops.
    let timer = 0;
    const watch = new ResizeObserver(() => { clearTimeout(timer); const left = readingRoom(ctx.storage).settling(); if (left) timer = setTimeout(read,left); else read() });
    watch.observe(box);
    return () => { clearTimeout(timer); watch.disconnect() };
  },[box]);
  // Pictures arriving, a note or a card opening: the pages are counted again and the reader stays at its place.
  useEffect(() => {
    if (!paged || !article || typeof MutationObserver !== 'function') return;
    let frame = 0;
    const watch = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; setReflow(k => k + 1) }) });
    watch.observe(article,{subtree:true, childList:true, attributes:true, attributeFilter:['data-state']});
    return () => { cancelAnimationFrame(frame); watch.disconnect() };
  },[paged,article]);
  const complete = parts.length >= Math.max(1,meta.length) || phase === 'more-error';
  // A new target (opening, a jump, a turn into this chapter): the spread that holds it, and that place is saved.
  useLayoutEffect(() => {
    if (!paged || placedFor.current === n || !article || !geometry || !parts.length || !complete) return;
    const count = columnCount(article,sentinel.current,geometry), last = Math.max(0,Math.ceil(count / geometry.pages) - 1);
    setColumns(count);
    const spreadOf = cp => Math.min(last,spreadOfColumn(columnOfOffset(article,cp,geometry),geometry));
    let next = 0, at = {offset:0, block:null};
    if (target.end) { next = last; at = firstOffsetIn(article,next,geometry) }
    else if (target.mark) { next = spreadOf(target.mark.start); at = {offset:target.mark.start, block:null} }
    else if (target.offset !== undefined) { next = spreadOf(target.offset); at = {offset:target.offset, block:null} }
    else if (target.block !== undefined || target.anchor !== undefined) {
      const leaf = blockLeaf();
      if (leaf === undefined) return;
      if (leaf) { next = Math.min(last,spreadOfColumn(columnOfNode(article,leaf,geometry) ?? 0,geometry)); at = {offset:Number(leaf.dataset.o), block:Number(leaf.dataset.i)} }
    } else at = firstOffsetIn(article,0,geometry);
    if (at.block === null) at.block = Number(leafAtOffset(article,at.offset)?.dataset.i ?? NaN) || 0;
    placedFor.current = n;
    anchor.current = at;
    shown.current = next;
    setSpread(next);
    setReady(n);
    const range = target.mark ? offsetsToRange(article,target.mark.start,target.mark.end) : null;
    if (range) markRange(range);
    if (!target.keepFocus) focusText();
    const spot = {spineIdx:idx, ...at};
    if (target.quiet) turned(spot); else placed(spot);
    // A key pressed while the chapter was still being laid out turns now (a fast reader is never ignored).
    if (waiting.current) { const steps = waiting.current; waiting.current = 0; requestAnimationFrame(() => { for (let k = 0; k < Math.abs(steps); k++) turnRef.current(Math.sign(steps)) }) }
  },[paged,parts.length,n,article,geometry,complete]);
  // The layout changed (the window, the text size or width, a panel, a picture, a note): count the pages again and show
  // the one holding the anchor, the first character the reader was shown (so a resize never loses the place).
  useLayoutEffect(() => {
    if (!paged || placedFor.current !== n || !article || !geometry || !anchor.current) return;
    // The Ask panel opened: the pages are laid out again around the passage asked about, not around where the book opened.
    if (asking && keptFor.current !== asking.n) { keptFor.current = asking.n; anchor.current = {offset:asking.passage.start, block:Number(leafAtOffset(article,asking.passage.start)?.dataset.i ?? NaN) || 0} }
    const count = columnCount(article,sentinel.current,geometry), last = Math.max(0,Math.ceil(count / geometry.pages) - 1);
    setColumns(count);
    setSpread(Math.min(last,spreadOfColumn(columnOfOffset(article,anchor.current.offset,geometry),geometry)));
  },[paged,geometry,reflow,parts.length,open?.phase,cardLeaf]);
  // A footnote opened, or a highlight's card: shown, even when it falls on the next page.
  useLayoutEffect(() => {
    if (!paged || !article) return;
    if (open?.phase === 'ready' || open?.phase === 'failed') reveal(article.querySelector('.bk-noteopen'));
  },[paged,open?.phase]);
  useLayoutEffect(() => {
    if (paged && article && cardLeaf !== null) reveal(article.querySelector('.bk-hlcard'));
  },[paged,cardLeaf,active?.id]);
  // Turning: a spread at a time; past either end, into the next or the previous chapter.
  const turnTo = step => {
    if (!geometry || !article || placedFor.current !== n) { waiting.current += step; return }
    const next = shown.current + step;
    if (next < 0 || next >= spreads) { edge(idx,step); return }
    arrived.current = true;
    shown.current = next;          // a second key before the next frame turns on from here, not from the old spread
    setSpread(next);
    anchor.current = firstOffsetIn(article,next,geometry);
    if (document.getSelection()?.isCollapsed !== false) focusText();
    turned({spineIdx:idx, ...anchor.current});
  };
  const turnRef = useRef(turnTo);
  turnRef.current = turnTo;
  useEffect(() => {
    if (!paged) return;
    const mine = {turn:step => turnRef.current(step)};
    pager.current = mine;
    return () => { if (pager.current === mine) pager.current = null };
  },[paged]);
  // One wheel or trackpad gesture, one page. The pages never scroll, so nothing else wants the wheel here.
  useEffect(() => {
    if (!paged || !box) return;
    const turner = createWheelTurner();
    const wheel = event => {
      if (event.ctrlKey) return;
      event.preventDefault();
      const step = turner(event);
      if (step) turnRef.current(dir === 'rtl' && Math.abs(event.deltaX) > Math.abs(event.deltaY) ? -step : step);
    };
    box.addEventListener('wheel',wheel,{passive:false});
    return () => box.removeEventListener('wheel',wheel);
  },[paged,box,dir]);
  // The browser scrolls the clipped pages to show something that takes focus (a Tab to a link on another page): undo
  // that, and turn to the page holding it instead.
  const unscroll = event => {
    const node = event.currentTarget;
    if (!node.scrollLeft && !node.scrollTop) return;
    node.scrollLeft = 0; node.scrollTop = 0;
    const focused = document.activeElement;
    if (article?.contains(focused)) reveal(focused);
  };

  // Nearing the end of what is loaded asks for the next part (the scrolling column).
  useEffect(() => {
    const node = sentinel.current;
    if (paged || !node || phase !== 'ready' || parts.length >= meta.length || typeof IntersectionObserver !== 'function') return;
    const watch = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setWant(k => Math.max(k,parts.length + 1)) },{root:scroller.current, rootMargin:'0px 0px 1800px 0px'});
    watch.observe(node);
    return () => watch.disconnect();
  },[paged,phase,parts.length]);
  // A highlight chosen in the drawer opens once its chapter and highlights are in.
  useEffect(() => { if (target.open && items.some(item => item.id === target.open) && placedFor.current === n) setActive({id:target.open, focusNote:false}) },[items,n,parts.length,spread]);
  // Ask chosen in the drawer: the rail opens on that highlight once its chapter and highlights are in, once per jump.
  const askedFor = useRef(null);
  useEffect(() => {
    if (!target.ask || askedFor.current === n || placedFor.current !== n) return;
    const item = items.find(row => row.id === target.ask);
    if (item) { askedFor.current = n; askItem(item,null) }
  },[items,n,parts.length,spread]);
  // Selecting text: highlight it, highlight it and write a note, copy it, or ask about it.
  const actions = useMemo(() => selectionActions(canAsk ? [{id:'ask', icon:'ask', label:'Ask about this passage', key:'a', needsWrite:true,
    run:passage => askAbout.current(passage)}] : [],write),[write,canAsk]);
  const onAction = useCallback(async (action, picked) => {
    const passage = passageOf(article,book,idx,digest.current,picked);
    const collapse = () => document.getSelection()?.removeAllRanges();
    if (action.id === 'copy') { await copyText(verses.copy(passage.quote,passage.start)); collapse(); announce('Copied.'); return }
    if (action.id === 'highlight' || action.id === 'note') {
      try {
        // In the colour chosen on a dot, else the last one used (books.colors.v1; an older backend gets none).
        const tint = colors ? cleanColor(action.color ?? color) : undefined;
        let made = await api.post(`/books/${book.id}/highlights`,{spineHref:passage.spineHref, start:passage.start, end:passage.end, quote:passage.quote, digest:passage.digest ?? undefined, style:'mark', color:tint});
        if (tint && made.duplicate && cleanColor(made.color) !== tint) made = await api.put(`/books/${book.id}/highlights/${made.id}`,{color:tint});
        if (action.color) setColor?.(action.color);
        setItems(old => [...old.filter(item => item.id !== made.id),made].sort((a, b) => a.start - b.start || a.end - b.end));
        collapse();
        changed();
        if (action.id === 'note') setActive({id:made.id, focusNote:true, from:null});
        else { announce('Highlighted.'); article?.focus({preventScroll:true}) }
      } catch (problem) {
        offer({text:problem?.code === 'stale_chapter' || problem?.code === 'invalid_input' || problem?.code === 'read_only' ? problem.message : "Couldn't save the highlight."});
      }
      return;
    }
    collapse();
    action.run?.(passage);
  },[article,write,verses,color,colors]);
  // A click on highlighted text (not a selection, not a link or a button) opens that highlight.
  const click = event => {
    if (event.button !== 0 || !article || event.target.closest?.('a,button,textarea,input,.bk-hlcard,.bk-noteopen')) return;
    if (!document.getSelection()?.isCollapsed) return;
    const cp = offsetAtPoint(article,event.clientX,event.clientY);
    const hit = cp === null ? null : hitsAt(latest.current.items,cp)[0];
    if (hit) setActive({id:hit.id, focusNote:false, from:null});
  };
  const title = chapterTitle(book,idx);
  const warning = book.warnings?.find?.(row => row?.spineIdx === idx)?.message;
  const empty = phase === 'ready' && parts.every(part => !part.blocks.length);
  const prev = idx > 0 ? idx - 1 : null, next = idx + 1 < book.spine.length ? idx + 1 : null;
  const holds = k => Boolean(cardLeaf !== null && (inPart(meta[k],cardLeaf) || meta.length < 2));
  const rtl = dir === 'rtl';
  const g = geometry;
  // The scrolling column's measure as drawn (pages know theirs): justified text needs a line long enough for it.
  const [column,setColumn] = useState(0);
  useLayoutEffect(() => {
    if (paged || !article) return;
    const read = () => setColumn(article.clientWidth);
    read();
    if (typeof ResizeObserver !== 'function') return;
    const watch = new ResizeObserver(read);
    watch.observe(article);
    return () => watch.disconnect();
  },[paged,article]);
  // The measure in px, so the foot of the chapter lines up with the text column whatever its own type size; in pages,
  // the columns: one column one page, `pages` of them in the spread, the spread shown by moving them sideways.
  const textStyle = {'--bk-size':`${sizePx(prefs)}px`, '--bk-measure':`${widthEm(prefs) * sizePx(prefs)}px`,
    ...(g ? {'--bk-col-h':`${g.columnHeight}px`, width:`${g.articleWidth}px`, height:`${g.columnHeight}px`, columnCount:g.pages, columnGap:`${g.gap}px`,
      [rtl ? 'right' : 'left']:`${rtl ? clipTo(g) - g.left - g.articleWidth : g.left - clipFrom(g)}px`, transform:`translateX(${(rtl ? 1 : -1) * spread * g.spreadPitch}px)`} : {})};
  const text = h('article',{className:`bk-text${prefs.italics ? ' bk--italics' : ''}${prefs.breaks ? '' : ' bk--runon'} ${typesetClasses(prefs,g ? g.measure : column,sizePx(prefs))}`, ref:setArticle, tabIndex:-1, 'aria-label':title, 'data-spine':spine.href, 'data-spine-idx':idx, lang, dir, onClick:click,
    style:textStyle, 'data-spread':paged ? spread : undefined, 'data-spreads':paged ? spreads : undefined, 'data-pages':g ? g.pages : undefined, 'data-placed':paged && ready === n ? '' : undefined},
    phase === 'loading' && !parts.length && stateLine('Opening the chapter…'),
    phase === 'error' && stateLine("Couldn't open this chapter.",{alert:true, children:h('button',{type:'button', className:'wb-btn', onClick:() => setRetry(k => k + 1)},'Retry')}),
    phase === 'unavailable' && stateLine(warning || (problem?.code === 'chapter_unavailable' && problem.message) || "This chapter couldn't be read when the book was imported.",{'data-chapter-unavailable':''}),
    empty && stateLine('This chapter has no text.',{'data-chapter-empty':''}),
    ...parts.map((part, k) => h(Part,{key:k, blocks:part.blocks, options, start:meta[k]?.start ?? null, end:typeof meta[k]?.start === 'number' ? meta[k].start + meta[k].chars : null,
      openNote:open && (inPart(meta[k],open.leaf) || meta.length < 2) ? open : null, openCard:holds(k) ? card : null})),
    phase === 'more' && stateLine('Loading the rest of the chapter…'),
    phase === 'more-error' && stateLine("The rest of this chapter didn't load.",{alert:true, children:h('button',{type:'button', className:'wb-btn', onClick:() => setRetry(k => k + 1)},'Retry')}),
    h('div',{ref:sentinel, className:'bk-sentinel', 'aria-hidden':'true'}));
  const marks = h(Marks,{article, page, ranges, items, version:painted * 1000 + spread, dir, frame:paged ? clip : null, geometry:g,
    onOpen:(id, from) => setActive(old => (old?.id === id ? null : {id, focusNote:false, from}))});
  const selection = h(SelectionBar,{article, page, view:paged ? clip : scroller.current, head:paged ? null : head.current, paged, spread, write, actions, onAction, announce,
    colors:colors && write ? {value:color, onPick:(next, picked) => onAction({id:'highlight', icon:'highlight', label:'Highlight', color:next},picked)} : null});
  // Verse numbers select their verse; the running head names the verses shown (versing.mjs).
  useVerseNumbers({article, verses, view:paged ? clip : scroller.current, paged, spread, scroller, reveal});
  useVerseHead({article, verses, paged, geometry:g, spread, spreads, placed:!paged || ready === n, scroller, head, onHead:words => onHead?.(idx,words)});
  if (!paged) return h('div',{className:'bk-page', ref:setPage},
    text, marks, selection,
    h('nav',{className:'bk-foot', 'aria-label':'Chapters', dir},
      prev !== null ? h('button',{type:'button', className:'bk-step bk-step--prev', 'aria-label':`Previous chapter: ${chapterTitle(book,prev)}`, title:'Previous chapter ( [ )', onClick:() => go(prev)},ICONS.previous(),h('span',{dir:'auto'},chapterTitle(book,prev))) : h('span',null),
      next !== null ? h('button',{type:'button', className:'bk-step bk-step--next', 'aria-label':`Next chapter: ${chapterTitle(book,next)}`, title:'Next chapter ( ] )', onClick:() => go(next)},h('span',{dir:'auto'},chapterTitle(book,next)),ICONS.next())
        : h('span',{className:'bk-foot__end'},'The end of the book.')));
  // Pages: the clipped spread, the chevrons at its outer edges (shown on hover and focus), and a quiet line under it.
  const atStart = spread === 0 && nextTurnable(book.spine,idx,-1) === null, atLast = spread >= spreads - 1 && nextTurnable(book.spine,idx,1) === null;
  const clipBox = g ? {top:`${g.padTop}px`, height:`${g.columnHeight}px`, left:`${clipFrom(g)}px`, width:`${clipTo(g) - clipFrom(g)}px`} : {visibility:'hidden'};
  const chevron = (step, side) => h(IconButton,{icon:step < 0 ? 'previous' : 'next', className:'bk-turn', label:step < 0 ? 'Previous page' : 'Next page', 'data-turn':step < 0 ? 'previous' : 'next',
    disabled:step < 0 ? atStart : atLast, style:g ? {[side]:`${Math.max(4,g.left - 46)}px`} : undefined, onClick:() => turnTo(step)});
  const foot = g ? {marginInlineStart:`${g.left}px`, width:`${g.articleWidth}px`} : undefined;
  return h('div',{className:'bk-page bk-page--pages', ref:setPage},
    h('div',{className:'bk-pages', ref:setBox, 'data-pages-area':''},
      h('div',{className:'bk-clip', ref:setClip, style:clipBox, onScroll:unscroll},text),
      chevron(rtl ? 1 : -1,'left'), chevron(rtl ? -1 : 1,'right')),
    marks, selection,
    // The page count and the book's progress hairline (foot.mjs); the place is named once, in the header.
    h(PageFoot,{style:foot, dir, pages:g ? pagesLabel(spread,columns,g.pages) : '', fraction}));
});

function NoteOpen({note, options, onClose}) {
  const box = useRef(null);
  useEffect(() => { if (note.phase === 'ready') box.current?.focus({preventScroll:true}) },[note.phase]);
  return h('aside',{className:'bk-noteopen', ref:box, tabIndex:-1, role:'note', 'aria-label':'Footnote', 'data-spine':note.href ?? undefined, 'data-skip-note':'',
    onKeyDown:event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() } }},
    h(IconButton,{icon:'close', label:'Close footnote', className:'bk-noteopen__x', onClick:onClose}),
    note.phase === 'loading' ? h('p',{className:'bk-state'},'Opening the footnote…')
      : note.phase === 'failed' ? h('p',{className:'bk-state'},"This footnote couldn't be found in the book.")
      : renderBlocks(note.blocks.flatMap(block => (block?.t === 'note' && Array.isArray(block.c) ? block.c : [block])),h,options));
}
