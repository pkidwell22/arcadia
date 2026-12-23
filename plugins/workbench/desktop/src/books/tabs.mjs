// Book tabs (CONTRACT.md 7.6): an open book is a top-level tab beside the chat tabs, one tab per book, opened through
// the app's host.openWorkspace. Each tab keeps its place in memory (createTabLocation): the window's address is never
// read or written for it, so the page under the tabs stays where it was. An app without openWorkspace keeps the
// /books route, which reads and writes the hash as before. No React here, so the unit tests import it directly.
import { bookReturnPath, isBookId, parseAt, parseMark } from './route.mjs';

export const TAB_PREFIX = 'workbench:book:';
export const tabId = bookId => `${TAB_PREFIX}${bookId}`;
// openWorkspace files the tab's pane as `plugin-workspace:<id>`; host.paneVisibility and host.revealPane take that.
export const tabPaneId = bookId => `plugin-workspace:${tabId(bookId)}`;
export const TABS_KEY = 'books.tabs';
export const TAB_TITLE = 'Book';
const MAX_REMEMBERED = 24;
export const canTab = host => typeof host?.openWorkspace === 'function';

// The place a link names: `at`, `mark` (only with `at`) and `q`, each left out unless it is shaped like one.
export function placeOf(spec = {}) {
  const at = typeof spec.at === 'string' ? parseAt(spec.at) : spec.at && Number.isSafeInteger(spec.at.spine) && spec.at.spine >= 0 && Number.isSafeInteger(spec.at.offset) && spec.at.offset >= 0 ? {spine:spec.at.spine, offset:spec.at.offset} : null;
  const out = {at};
  const mark = at ? (typeof spec.mark === 'string' ? parseMark(spec.mark) : spec.mark && Number.isSafeInteger(spec.mark.start) && Number.isSafeInteger(spec.mark.end) && spec.mark.start >= 0 && spec.mark.start < spec.mark.end ? {start:spec.mark.start, end:spec.mark.end} : null) : null;
  if (mark) out.mark = mark;
  const q = typeof spec.q === 'string' ? spec.q.trim().slice(0,200) : '';
  if (q) out.q = q;
  return out;
}
export const namesPlace = spec => { const place = placeOf(spec); return Boolean(place.at || place.q) };

// One tab's address. get() is {view:'book', book, at, mark?, q?, n}: the shape parseBooksRoute gives, with `n`, which
// changes only when a link sets the place from outside (the reader goes there). write() is the reader saying where it
// moved: kept (last()), and nothing it reads changes, so it never moves the reader.
export function createTabLocation(bookId, spec = {}) {
  let state = {view:'book', book:bookId, ...placeOf(spec), n:1}, last = null;
  const listeners = new Set();
  return {
    get:() => state,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
    go(next) { state = {view:'book', book:bookId, ...placeOf(next), n:state.n + 1}; [...listeners].forEach(fn => fn()) },
    write(at) { last = at ? {spine:at.spine, offset:at.offset} : null; return null },
    last:() => last
  };
}

// The tabs open now, per owner (connection and profile, api.mjs ownerKey), in this device's plugin storage:
// {byOwner:{<owner>:[{id, title}]}}. Only what a restart after a reload needs; the reading place is the backend's.
function readRemembered(storage) {
  try { const raw = storage?.get?.(TABS_KEY,null); return raw && typeof raw.byOwner === 'object' && raw.byOwner ? {...raw.byOwner} : {} } catch { return {} }
}
function writeRemembered(storage, all) {
  try { storage?.set?.(TABS_KEY,Object.keys(all).length ? {byOwner:all} : null) } catch { /* storage unavailable */ }
}
const cleanRows = rows => (Array.isArray(rows) ? rows : []).filter(row => row && isBookId(row.id)).map(row => ({id:row.id, title:typeof row.title === 'string' && row.title.trim() ? row.title.slice(0,300) : TAB_TITLE}));

// host: the plugin SDK host. owner(): the ownerKey of the connection and profile in use now. render(tab): the tab's
// React element for {bookId, paneId, owner, location, front, named}. title(bookId): the book's title, asked when a
// link opens a book whose title it does not carry (a rejection opens the tab as "Book").
export function createBookTabs({host, storage = null, owner, render, title = async () => null}) {
  const open = new Map();   // bookId → {bookId, paneId, owner, title, location, render, close}
  const pendingTitles = new Map();
  let disposing = false, disposed = false, staged = null;
  const remember = entry => {
    const all = readRemembered(storage), rows = cleanRows(all[entry.owner]).filter(row => row.id !== entry.bookId);
    all[entry.owner] = [...rows,{id:entry.bookId, title:entry.title}].slice(-MAX_REMEMBERED);
    writeRemembered(storage,all);
  };
  const forget = entry => {
    const all = readRemembered(storage), rows = cleanRows(all[entry.owner]).filter(row => row.id !== entry.bookId);
    if (rows.length) all[entry.owner] = rows; else delete all[entry.owner];
    writeRemembered(storage,all);
  };
  const visible = paneId => { try { return typeof host.paneVisibility === 'function' ? host.paneVisibility(paneId).get() === true : null } catch { return null } };
  // openWorkspace fronts the tab it opens (or the one already there with that id) and refreshes its title.
  function show(entry) {
    entry.close = host.openWorkspace(tabId(entry.bookId),{title:entry.title, render:entry.render, minWidth:'20rem', onClose:() => closed(entry)});
  }
  function closed(entry) {
    if (open.get(entry.bookId) !== entry) return;
    open.delete(entry.bookId);
    if (!disposing) forget(entry);
  }
  function create(bookId, name, spec) {
    const entry = {bookId, paneId:tabPaneId(bookId), owner:owner(), back:bookReturnPath(spec.from), title:name || TAB_TITLE, location:createTabLocation(bookId,spec), close:null};
    const tab = {bookId, paneId:entry.paneId, owner:entry.owner, location:entry.location, front:() => front(bookId), back:() => entry.back,
      // The reader knows the book's title: a tab opened without it takes it, while it is the tab on screen (opening it
      // again is what renames it, and that fronts it).
      named:text => { if (typeof text === 'string' && text.trim() && entry.title === TAB_TITLE && open.get(bookId) === entry && visible(entry.paneId) !== false) { entry.title = text.slice(0,300); show(entry); remember(entry) } }};
    entry.render = () => render(tab);
    open.set(bookId,entry);
    show(entry);
    remember(entry);
    return entry;
  }
  function front(bookId) {
    const entry = open.get(bookId);
    if (!entry) return false;
    if (typeof host.revealPane === 'function') host.revealPane(entry.paneId); else show(entry);
    return true;
  }
  return {
    // Without tabs the route claims its origin on mount. Keep searches out of URLs and persisted tab data.
    stageRoute({book, from}) { staged = {book, owner:owner(), back:bookReturnPath(from)} },
    routeBack(book) { return staged && staged.book === book && staged.owner === owner() ? staged.back : null },
    clearRoute() { staged = null },
    supported:() => canTab(host),
    isOpen:bookId => open.has(bookId),
    openIds:() => [...open.keys()],
    // Open the book's tab, or front the one already open; a link that names a place takes that tab there.
    async open(spec = {}) {
      const bookId = spec.book;
      if (disposed || !canTab(host) || !isBookId(bookId)) return false;
      // An older title lookup must not undo a newer open of the same book.
      pendingTitles.delete(bookId);
      let name = typeof spec.title === 'string' && spec.title.trim() ? spec.title : null;
      if (!name && !open.has(bookId)) {
        const request = {owner:owner()};
        pendingTitles.set(bookId,request);
        try { name = await title(bookId) } catch { name = null }
        if (pendingTitles.get(bookId) !== request) return false;
        pendingTitles.delete(bookId);
        if (disposed || request.owner !== owner()) return false;
      }
      const had = open.get(bookId);
      if (had) {
        if (had.owner !== owner()) return false;
        had.back = bookReturnPath(spec.from);
        front(bookId);
        if (namesPlace(spec)) had.location.go(spec);
      } else create(bookId,name,spec);
      return true;
    },
    front,
    // After a reload the app does not reopen plugin tabs. The only door, openWorkspace, fronts what it opens, so a
    // remembered tab comes back only when its pane still holds the front slot of its zone (it was the tab on screen):
    // opening it then changes no tab. The others are forgotten; opening the book again opens its tab.
    restore() {
      if (disposed || !canTab(host) || typeof host.paneVisibility !== 'function') return [];
      const me = owner(), all = readRemembered(storage), rows = cleanRows(all[me]), back = [];
      for (const row of rows) {
        if (open.has(row.id) || visible(tabPaneId(row.id)) !== true) continue;
        create(row.id,row.title,{});
        back.push(row.id);
      }
      const kept = rows.filter(row => open.has(row.id));
      if (kept.length) all[me] = kept; else delete all[me];
      writeRemembered(storage,all);
      return back;
    },
    // The plugin is unloaded: every tab closes and unregisters; the list stays for the next start.
    dispose() {
      disposed = true; disposing = true; staged = null; pendingTitles.clear();
      for (const entry of [...open.values()]) { try { entry.close?.() } catch { /* already gone */ } }
      open.clear();
    }
  };
}
