// Unified Artifacts workspace: folders, Docs, Interactive Canvas, Decks, Sheets, Books and uploaded Files.
// Includes the Space workspace banner (instructions, pinned AI context, New chat in this folder), drag-and-drop
// external uploads (EPUBs to Books, everything else to artifacts) and drag-and-drop internal moves.
import { createElement as h, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNodeActions } from './node-actions.mjs';
import { CAP } from './caps.mjs';
import { DriveHero, FolderHero } from './drive-hero.mjs';
import { FILE_LIMIT, importBook } from './books/importing.mjs';
import { canContinueInChat, canDraftInChat, continueInChat, draftInChat } from './chat.mjs';
import { CreateDialog, RestoreDialog, TrashDialog } from './dialogs.mjs';
import { arrayBufferToBase64, bytesLabel, createDriveApi, fileToBase64 } from './drive-api.mjs';
import { Bookcase } from './books/bookcase.mjs';
import { withMarks } from './books/helpers.mjs';
import { BookResults } from './books/library.mjs';
import { progressText } from './books/position.mjs';
import { ICONS, IconButton } from './icons.mjs';
import { SiteGrid, createThumbPool } from './site-grid.mjs';
import { DOCS_KIND, SITES_KIND, filterByKind, isSite, serverKind, splitCounts } from './sites.mjs';
import { FolderThumb, ItemThumb, MAX_CARDS } from './card-thumb.mjs';
import { KIND_PILLS, dateShown, itemIconName, itemKindLabel, sortsFor } from './drive-kinds.mjs';
export { itemIconName, itemKindLabel };
import { buildDriveRoute, buildRoute } from './route.mjs';
import { onNews } from './drive-news.mjs';
import { isVideo } from './video-state.mjs';
import { Dialog, Menu, fmtDate, plural, useApp } from './ui.mjs';
import { HomePick } from './home-pick.mjs';

const DRAG_MIME = 'application/x-hermes-drive-item';
let activeDrag = null;

const VIEW_TABS = [
  {id:'all', label:'All Artifacts'},
  {id:'recent', label:'Recent'},
  {id:'starred', label:'Starred'},
  {id:'trash', label:'Trash'}
];

// How far a book has been read; nothing for one not started.
const readSoFar = item => { const text = item.kind === 'book' && item.progress > 0 ? progressText(item.progress) : null; return text && /%$/.test(text) ? `${text} read` : text };

function isEpubFile(file) {
  const name = String(file?.name ?? '').toLowerCase();
  return name.endsWith('.epub') || file?.type === 'application/epub+zip';
}

// A film is taken from where it lies on this Mac, whatever its length; only the app can say where that is.
function filmPath(app, file) {
  const local = (app.host?.state?.connectionId?.get?.() ?? 'local') === 'local';
  if (!local || !app.caps.has('drive.videos.v1') || !isVideo({kind:'file', filename:file.name})) return null;
  try { return window.hermesDesktop?.getPathForFile?.(file) || null } catch { return null }
}

function encodeTextBase64(text) {
  return arrayBufferToBase64(new TextEncoder().encode(String(text ?? '')));
}

function buildBreadcrumb(folders, currentId) {
  if (!currentId) return [];
  const map = new Map((folders ?? []).map(f => [f.id,f]));
  const chain = [];
  let cursor = map.get(currentId) ?? null;
  const seen = new Set();
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? map.get(cursor.parentId) ?? null : null;
  }
  return chain;
}

function flattenFolders(folders = []) {
  const byParent = new Map();
  for (const row of folders) {
    const key = row.parentId ?? '';
    if (!byParent.has(key)) byParent.set(key,[]);
    byParent.get(key).push(row);
  }
  const out = [];
  const walk = (parentKey, depth) => {
    for (const row of byParent.get(parentKey) ?? []) {
      out.push({...row, depth});
      walk(row.id,depth + 1);
    }
  };
  walk('',0);
  return out;
}

// ---- Space / Folder Workspace Banner -----------------------------------------------------------------------
// What a folder adds to its chats, on the folder's page.
function SpaceWorkspaceBanner({folderId, title, initialInstructions = null, initialPinned = null, onChanged}) {
  const app = useApp(), drive = useMemo(() => createDriveApi(app.api),[app.api]);
  const [instructions,setInstructions] = useState(initialInstructions ?? '');
  const [draft,setDraft] = useState(initialInstructions ?? '');
  const [pinned,setPinned] = useState(Array.isArray(initialPinned) ? initialPinned : []);
  const [editing,setEditing] = useState(false);
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState(null);
  const [loaded,setLoaded] = useState(initialInstructions !== null && Array.isArray(initialPinned));

  useEffect(() => {
    if (initialInstructions !== null) { setInstructions(initialInstructions); if (!editing) setDraft(initialInstructions) }
    if (Array.isArray(initialPinned)) setPinned(initialPinned);
    if (initialInstructions !== null && Array.isArray(initialPinned)) setLoaded(true);
  },[folderId,initialInstructions,initialPinned]);

  useEffect(() => {
    if (!folderId || (initialInstructions !== null && Array.isArray(initialPinned))) return;
    if (!app.can('drive.v1') && !app.can('drive.spaces.v1')) return;
    let live = true;
    drive.spaceContext(folderId).then(out => {
      if (!live || !out) return;
      const text = typeof out.instructions === 'string' ? out.instructions : '';
      setInstructions(text);
      setDraft(text);
      setPinned(Array.isArray(out.pinnedItems) ? out.pinnedItems : []);
      setLoaded(true);
    },() => {
      if (!live) return;
      drive.getInstructions(folderId).then(out => {
        if (!live || !out) return;
        const text = typeof out.instructions === 'string' ? out.instructions : '';
        setInstructions(text); setDraft(text); setLoaded(true);
      },() => { if (live) setLoaded(true) });
    });
    return () => { live = false };
  },[folderId,drive]);

  if (!app.can('drive.v1') && !app.can('drive.spaces.v1') && !loaded) return null;

  async function saveInstructions() {
    if (saving || app.readOnly) return;
    setSaving(true); setNotice(null);
    try {
      const out = await drive.setInstructions(folderId,draft);
      const next = typeof out?.instructions === 'string' ? out.instructions : draft;
      setInstructions(next); setDraft(next); setEditing(false);
      setNotice({tone:'status', text:'Space instructions saved.'});
      onChanged?.();
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setNotice({tone:'alert', text:problem?.message || "Couldn't save space instructions."});
    } finally { setSaving(false) }
  }

  async function unpinItem(item) {
    if (app.readOnly) return;
    setNotice(null);
    try {
      await drive.contextPin({kind:item.kind, id:item.id, pinned:false});
      setPinned(rows => rows.filter(r => !(r.kind === item.kind && r.id === item.id)));
      onChanged?.();
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setNotice({tone:'alert', text:problem?.message || "Couldn't unpin that item."});
    }
  }

  async function newChatInFolder() {
    setNotice(null);
    if (!canContinueInChat(app.host)) {
      setNotice({tone:'alert', text:'Starting a chat with folder context is not available in this window.'});
      return;
    }
    const out = await continueInChat(app.host,{
      subject:{kind:'space', id:folderId, revision:'v1', title:title || 'Folder', label:'Folder context'}
    });
    if (!out.ok) setNotice({tone:'alert', text:"Couldn't attach this folder to a new chat."});
  }

  const firstLine = instructions.trim().split('\n')[0] || '';
  const summary = firstLine.length > 140 ? `${firstLine.slice(0,139)}…` : firstLine;

  return h('section',{className:'wb-space-banner', 'aria-label':'Folder workspace', 'data-space-banner':folderId},
    h('div',{className:'wb-space-banner__row'},
      h('span',{className:'wb-space-banner__label'},'Instructions'),
      h('p',{className:'wb-space-banner__summary', 'data-none':summary ? undefined : ''},editing ? '' : summary || 'None yet. They go with every chat started here.'),
      !app.readOnly && !editing && h(IconButton,{icon:instructions.trim() ? 'edit' : 'add', label:instructions.trim() ? 'Edit instructions' : 'Add instructions', onClick:() => { setDraft(instructions); setEditing(true); setNotice(null) }})),
    editing && h('div',{className:'wb-space-banner__editor'},
      h('label',{className:'wb-sr', htmlFor:`wb-space-inst-${folderId}`},'Space instructions'),
      h('textarea',{id:`wb-space-inst-${folderId}`, className:'wb-space-banner__textarea', rows:4, value:draft, maxLength:8000,
        placeholder:'Describe the background, tone, or rules for chats in this folder…',
        onChange:event => setDraft(event.target.value)}),
      h('div',{className:'wb-ask__row'},
        h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:saving, onClick:() => void saveInstructions()},saving ? 'Saving…' : 'Save instructions'),
        h('button',{type:'button', className:'wb-btn', disabled:saving, onClick:() => { setDraft(instructions); setEditing(false) }},'Cancel'))),
    h('div',{className:'wb-space-banner__row wb-space-banner__pins'},
      h('span',{className:'wb-space-banner__label'},'Context'),
      pinned.length > 0
        ? h('ul',{className:'wb-pin-strip', 'data-pinned-context':''},pinned.map(item => h('li',{key:`${item.kind}:${item.id}`, className:'wb-pin-chip'},
            h('span',{className:'wb-pin-chip__icon', 'aria-hidden':'true'},ICONS[itemIconName(item)]()),
            h('span',{className:'wb-pin-chip__title'},item.title),
            !app.readOnly && h('button',{type:'button', className:'wb-pin-chip__rm', 'aria-label':`Unpin ${item.title} from context`, title:'Unpin from Space context', onClick:() => void unpinItem(item)},ICONS.close()))))
        : h('p',{className:'wb-space-banner__summary', 'data-none':''},'Nothing pinned. Pin an item from its menu to send it with new chats.')),
    h('div',{className:'wb-space-banner__row'},
      h('button',{type:'button', className:'wb-space-banner__chat', 'data-new-folder-chat':'', onClick:() => void newChatInFolder()},h('span',{className:'wb-space-banner__label'},'New chat'),h('span',{className:'wb-space-banner__summary', 'data-none':''},'With these instructions and this context'),ICONS.chevronRight())),
    notice && h('p',{className:'wb-ask__note', role:notice.tone === 'alert' ? 'alert' : 'status'},notice.text));
}

export function trashedFolders(rows, q = '') {
  const word = String(q ?? '').trim().toLowerCase();
  return (Array.isArray(rows) ? rows : []).filter(row => (row?.kind === 'space' || row?.kind === 'folder') && (!word || String(row.title).toLowerCase().includes(word)))
    .map(row => ({kind:row.kind, id:row.id, title:row.title, updatedAt:row.trashedAt, trashed:true, breadcrumb:row.breadcrumb ?? []}));
}

// A book is the one thing that can be deleted for good, and only from the Trash.
function DeleteBookDialog({book, onClose, onDone}) {
  const app = useApp(), [busy,setBusy] = useState(false), [error,setError] = useState(null), [marks,setMarks] = useState('');
  // Artifacts' list does not say how many highlights go with it; the library's does.
  useEffect(() => { let live = true; app.api.get('/books',{view:'trash'}).then(out => { const full = out?.items?.find(row => row.id === book.id); if (live && full) setMarks(withMarks(full)) },() => {}); return () => { live = false } },[]);
  async function remove() {
    if (busy) return;
    setBusy(true); setError(null);
    try { await app.api.del(`/books/${encodeURIComponent(book.id)}`); onDone() }
    catch (problem) { if (problem?.unreachable) { app.setDown(problem); return } setBusy(false); setError(problem?.message || "Couldn't delete it.") }
  }
  return h(Dialog,{title:`Delete “${book.title}”?`, onClose},
    h('p',{className:'wb-dialog__text'},`This removes the book, its file and its pictures${marks} from this computer. It can’t be undone.`),
    error && h('p',{className:'wb-dialog__warn', role:'alert'},error),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', 'data-autofocus':'', onClick:onClose},'Keep'),
      h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:busy, onClick:() => void remove()},busy ? 'Deleting…' : 'Delete')));
}

// ---- Move to Folder dialog (works for pages, canvas, books, files) -----------------------------------------
function MoveToFolderDialog({item, folders, onClose, onMoved}) {
  const app = useApp(), drive = useMemo(() => createDriveApi(app.api),[app.api]);
  const [selected,setSelected] = useState(item.folderId ?? '');
  const [busy,setBusy] = useState(false), [error,setError] = useState(null);
  const flat = useMemo(() => flattenFolders(folders).filter(f => f.id !== item.id),[folders,item.id]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await drive.place({kind:item.kind, id:item.id, folderId:selected || null});
      onMoved(selected || null);
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setError(problem?.message || "Couldn't move this item.");
      setBusy(false);
    }
  }
  return h(Dialog,{title:`Move “${item.title}”`, onClose},
    h('form',{onSubmit:submit},
      h('p',{className:'wb-dialog__text'},'Choose a folder in Artifacts for this item.'),
      h('ul',{className:'wb-pick', role:'radiogroup', 'aria-label':'Destination folder'},
        h('li',{key:'root'},h('button',{type:'button', className:'wb-pick__row', 'aria-pressed':selected === '', onClick:() => setSelected('')},
          h('span',null,'Artifacts (top level)'),h('span',{className:'wb-pick__kind'},'Root'))),
        flat.map(f => h('li',{key:f.id},h('button',{type:'button', className:'wb-pick__row', 'aria-pressed':selected === f.id,
          style:{paddingLeft:`${8 + f.depth * 18}px`}, onClick:() => setSelected(f.id)},
          h('span',null,f.title),h('span',{className:'wb-pick__kind'},f.kind === 'space' ? 'Space' : 'Folder'))))),
      error && h('p',{className:'wb-dialog__warn', role:'alert'},error),
      h('div',{className:'wb-dialog__acts'},
        h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'),
        h('button',{type:'submit', className:'wb-btn wb-btn--go', disabled:busy},busy ? 'Moving…' : 'Move here'))));
}

// ---- Artifacts Home --------------------------------------------------------------------------------------------
export function DriveHome({route}) {
  const app = useApp(), {api} = app, drive = useMemo(() => createDriveApi(api),[api]);
  const [layout,setLayout] = useState(() => { const saved = app.ctx.storage?.get?.('drive.layout','list'); return saved === 'grid' || saved === 'shelf' ? saved : 'list' });
  const sorts = useMemo(() => sortsFor(app.caps),[app.caps]);
  const [sort,setSort] = useState(() => {
    const saved = app.ctx.storage?.get?.('drive.sort','modified');
    return sorts.some(o => o.id === saved) ? saved : 'modified';
  });
  const [searchText,setSearchText] = useState(route.q ?? '');
  const [turn,setTurn] = useState(0);
  const [state,setState] = useState(() => {
    const cached = drive.peekItems?.({folder:route.folder, kind:serverKind(route.kind), view:route.driveView, q:route.q, sort});
    if (cached) {
      const items = Array.isArray(cached.items) ? cached.items : [];
      const folders = Array.isArray(cached.folders) ? cached.folders : [];
      return {phase:'ready', items, folders, folder:cached.folder ?? null, counts:cached.counts ?? {all:items.length}, error:null};
    }
    return {phase:'loading', items:[], folders:[], folder:null, counts:{all:0, page:0, canvas:0, book:0, file:0}};
  });
  const [tree,setTree] = useState(() => {
    const cached = drive.peekTree?.();
    return cached ? {folders:cached.folders ?? [], starred:cached.starred ?? []} : {folders:[], starred:[]};
  });
  const [knownCounts,setKnownCounts] = useState(null);
  const [notice,setNotice] = useState(null);
  const [uploading,setUploading] = useState(null);
  const [dropZone,setDropZone] = useState(null); // 'root' | folderId | null
  const [dialog,setDialog] = useState(null);
  const fileInput = useRef(null);
  // Which pictures are drawn, on cards, rows and folders: those near the visible part of the page (site-grid.mjs).
  const [cardPool,setCardPool] = useState(null);
  useLayoutEffect(() => {
    const pool = createThumbPool({max:MAX_CARDS, root:fileInput.current?.closest('.wb__scroll') ?? null});
    setCardPool(pool);
    return () => { pool.stop(); setCardPool(null) };
  },[]);

  useEffect(() => setSearchText(route.q ?? ''),[route.q]);
  useEffect(() => {
    if (route.createNew && !app.readOnly) {
      setDialog({type:'create', kind:route.folder ? 'folder' : 'space'});
      app.go(buildDriveRoute({folder:route.folder, view:route.driveView, kind:route.kind, q:route.q}),{force:true});
    }
  },[route.createNew]);

  const reload = useCallback(() => {
    drive.invalidate?.();
    setTurn(n => n + 1);
  },[drive]);

  // Something was saved elsewhere: by Hermes, by a film or site open beside this, or by another program while this was out of sight.
  // The list is read again where it stands; not under a drag, a dialog or an upload, and a failed look changes nothing.
  const quiet = useRef(false), calm = useRef(false);
  calm.current = state.phase === 'ready' && !dialog && !uploading;
  useEffect(() => {
    const page = fileInput.current?.closest('.wb__scroll') ?? null;
    const look = () => {
      if (!calm.current || activeDrag || document.hidden || page?.checkVisibility?.({visibilityProperty:true}) === false) return;
      quiet.current = true;
      setTurn(n => n + 1);
    };
    let first = true;
    const stop = onNews(look), seen = typeof IntersectionObserver === 'function' ? new IntersectionObserver(rows => { if (!first && rows.some(row => row.isIntersecting)) look(); first = false }) : null;
    if (page) seen?.observe(page);
    window.addEventListener('focus',look);
    return () => { stop(); seen?.disconnect(); window.removeEventListener('focus',look) };
  },[]);

  useEffect(() => {
    let live = true;
    drive.tree().then(out => { if (live && out) setTree({folders:out.folders ?? [], starred:out.starred ?? []}) },() => {});
    return () => { live = false };
  },[drive,turn]);

  useEffect(() => {
    let live = true;
    const quietly = quiet.current;
    quiet.current = false;
    // Sites and Files both read the backend's files; the list is split below (sites.mjs filterByKind).
    const query = {folder:route.folder, kind:serverKind(route.kind), view:route.driveView, q:route.q, sort};
    const cached = drive.peekItems?.(query);
    if (cached) {
      const items = Array.isArray(cached.items) ? cached.items : [];
      const folders = Array.isArray(cached.folders) ? cached.folders : [];
      const counts = cached.counts ?? {all:items.length};
      setState({phase:'ready', items, folders, folder:cached.folder ?? null, counts, error:null});
    } else if (!quietly) {
      setState(prev => ({...prev, phase:'loading', error:null}));
    }
    // Artifacts' Trash leaves folders out; the store's own Trash has them.
    const goneFolders = route.driveView === 'trash' && route.kind === 'all' ? api.get('/trash').then(out => trashedFolders(out?.items,route.q),() => []) : Promise.resolve([]);
    Promise.all([drive.items(query),goneFolders]).then(([out,gone]) => {
      if (!live) return;
      const items = [...gone,...(Array.isArray(out?.items) ? out.items : [])];
      const folders = Array.isArray(out?.folders) ? out.folders : [];
      const counts = out?.counts ?? {all:items.length};
      setState({phase:'ready', items, folders, folder:out?.folder ?? null, counts, error:null});
      if (route.kind === 'all') {
        const computed = {...counts};
        if (computed.html === undefined) computed.html = items.filter(i => i.kind === 'canvas' && (!i.subtype || i.subtype === 'html' || i.subtype === 'interactive')).length;
        if (computed.slides === undefined) computed.slides = items.filter(i => i.kind === 'canvas' && (i.subtype === 'slides' || i.subtype === 'deck')).length;
        if (computed.sheet === undefined) computed.sheet = items.filter(i => i.kind === 'canvas' && (i.subtype === 'sheet' || i.subtype === 'spreadsheet')).length;
        computed.site = items.filter(isSite).length;
        computed.video = items.filter(isVideo).length;
        setKnownCounts(computed);
      }
    },problem => {
      if (!live || quietly) return;
      if (problem?.unreachable) { app.setDown(problem); return }
      setState(prev => ({...prev, phase:'error', error:problem}));
    });
    return () => { live = false };
  },[drive,route.folder,route.kind,route.driveView,route.q,sort,turn]);

  const pickLayout = next => { setLayout(next); app.ctx.storage?.set?.('drive.layout',next) };
  const pickSort = next => { setSort(next); app.ctx.storage?.set?.('drive.sort',next) };

  const currentRoute = buildDriveRoute({folder:route.folder, view:route.driveView, kind:route.kind, q:route.q});
  const shown = useMemo(() => filterByKind(state.items,route.kind),[state.items,route.kind]);
  const sitesView = route.kind === SITES_KIND && route.driveView !== 'trash';
  const shelfBooks = useMemo(() => state.items.filter(item => item.kind === 'book'),[state.items]);
  const shelved = layout === 'shelf' && route.kind === 'book' && route.driveView !== 'trash' && shelfBooks.length > 0;
  const crumbs = useMemo(() => buildBreadcrumb(tree.folders,route.folder),[tree.folders,route.folder]);
  const currentFolderNode = useMemo(() => {
    if (!route.folder) return null;
    const match = state.folder ?? tree.folders.find(f => f.id === route.folder);
    if (!match) return {id:route.folder, kind:route.folder.startsWith('sp_') ? 'space' : 'folder', title:'Folder', breadcrumb:crumbs.slice(0,-1)};
    return {...match, breadcrumb:crumbs.slice(0,-1)};
  },[route.folder,state.folder,tree.folders,crumbs]);

  const prefetchItem = item => {
    if (!item) return;
    if (item.kind === 'space' || item.kind === 'folder') {
      drive.prefetchItems?.({folder:item.id, kind:'all', view:'all', q:'', sort});
    } else if (item.kind === 'file') {
      drive.prefetchFile?.(item.id);
    }
  };

  const openItem = item => {
    if (item.kind === 'space' || item.kind === 'folder') { if (!item.trashed) app.go(buildDriveRoute({folder:item.id})); return }
    if (item.kind === 'page') { app.go(buildRoute({page:item.id})); return }
    if (item.kind === 'canvas') {
      if (app.can(CAP.driveDates) && !app.readOnly) void drive.opened(item);
      if (item.publication) {
        if (typeof globalThis.hermesCatalogue?.openPublication === 'function') {
          globalThis.hermesCatalogue.openPublication(item.id, item.title);
          return;
        }
        app.go('/artifact-library');
        return;
      }
      app.go(`/artifact-view?id=${encodeURIComponent(item.id)}&from=${encodeURIComponent(currentRoute)}`);
      return;
    }
    if (item.kind === 'book') { app.showBook({book:item.id, title:item.title, from:currentRoute}); return }
    if (item.kind === 'file') { app.go(buildDriveRoute({file:item.id})); return }
  };

  async function toggleStar(item) {
    if (app.readOnly) return;
    setNotice(null);
    try {
      // A document has a star of its own in the documents plugin, which the sidebar also lists. That one first:
      // the sidebar draws again when Artifacts' changes.
      if (item.kind === 'canvas' && await globalThis.hermesCatalogue?.setStarred?.(item.id,!item.starred) === false) throw new Error("Couldn't update star.");
      await drive.star({kind:item.kind, id:item.id, starred:!item.starred});
      reload();
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      else setNotice({tone:'alert', text:problem?.message || "Couldn't update star."});
    }
  }

  async function togglePinContext(item) {
    if (app.readOnly) return;
    setNotice(null);
    try {
      await drive.contextPin({kind:item.kind, id:item.id, pinned:!item.pinnedContext});
      setNotice({tone:'status', text:item.pinnedContext ? `Unpinned “${item.title}” from Space context.` : `Pinned “${item.title}” to Space context.`});
      reload();
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      else setNotice({tone:'alert', text:problem?.message || "Couldn't update Space context pin."});
    }
  }

  async function openInChat(item) {
    setNotice(null);
    if (!canContinueInChat(app.host)) { setNotice({tone:'alert', text:'Opening in chat is not available in this window.'}); return }
    let subject = null;
    try {
      if (item.kind === 'page') {
        let revId = typeof item.revision === 'string' && /^rev_[0-9a-f]{32}$/.test(item.revision) ? item.revision : null;
        let label = 'v1';
        if (!revId) {
          const node = await api.node(item.id);
          revId = node?.head ?? node?.revision?.revisionId ?? null;
          label = node?.revision?.sequence ? `v${node.revision.sequence}` : 'v1';
        }
        if (revId) subject = {kind:'page', id:item.id, revision:revId, title:item.title, label};
      } else if (item.kind === 'canvas') {
        const ver = Number(item.headVersion ?? item.revision ?? 1) || 1;
        subject = {kind:'canvas', id:item.id, revision:`canvas:v${ver}`, title:item.title, label:`v${ver}`};
      } else if (item.kind === 'file') {
        const ver = Number(item.headVersion ?? item.revision ?? 1) || 1;
        subject = {kind:'file', id:item.id, revision:`v${ver}`, title:item.title, label:`v${ver}`};
      } else if (item.kind === 'book') {
        subject = {kind:'book', id:item.id, revision:'v1', title:item.title, label:'Book'};
      } else if (item.kind === 'space' || item.kind === 'folder') {
        subject = {kind:'space', id:item.id, revision:'v1', title:item.title, label:'Folder context'};
      }
      if (!subject) { setNotice({tone:'alert', text:`Couldn't attach “${item.title}” to a chat.`}); return }
      const out = await continueInChat(app.host,{subject});
      if (!out.ok) setNotice({tone:'alert', text:`Couldn't attach “${item.title}” to a new chat.`});
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      else setNotice({tone:'alert', text:`Couldn't prepare “${item.title}” for chat.`});
    }
  }

  async function forkItem(item) {
    if (app.readOnly) return;
    setNotice(null);
    try {
      if (item.kind === 'page') {
        const node = await api.node(item.id);
        const receipt = await api.command('create_page',{
          title:`${item.title} (copy)`.slice(0,100),
          parentId:item.folderId ?? route.folder ?? null,
          markdown:node?.revision?.markdown ?? '',
          refs:node?.revision?.refs ?? []
        });
        setNotice({tone:'status', text:`Created a copy of “${item.title}”.`});
        reload();
        if (receipt?.nodeId) app.go(buildRoute({page:receipt.nodeId}));
      } else if (item.kind === 'file' && item.editable !== false) {
        const data = await drive.getFile(item.id);
        const text = typeof data?.text === 'string' ? data.text : '';
        const origName = data?.file?.filename || `${item.title}.txt`;
        const dot = origName.lastIndexOf('.');
        const copyName = dot > 0 ? `${origName.slice(0,dot)}-copy${origName.slice(dot)}` : `${origName}-copy`;
        const uploaded = await drive.uploadFile({
          filename:copyName,
          title:`${item.title} (copy)`.slice(0,100),
          mime:data?.file?.mime || item.mime || 'text/plain',
          contentBase64:encodeTextBase64(text),
          folderId:item.folderId ?? route.folder ?? null
        });
        setNotice({tone:'status', text:`Created a copy of “${item.title}”.`});
        reload();
        if (uploaded?.file?.id) app.go(buildDriveRoute({file:uploaded.file.id}));
      }
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      else setNotice({tone:'alert', text:problem?.message || "Couldn't make a copy."});
    }
  }

  async function trashItem(item) {
    if (app.readOnly) return;
    setNotice(null);
    try {
      if (item.kind === 'page') {
        const node = await api.node(item.id);
        setDialog({type:'trash-node', node});
        return;
      }
      if (item.kind === 'file') await drive.trashFile(item.id);
      else if (item.kind === 'book') await api.post(`/books/${encodeURIComponent(item.id)}/trash`,{});
      else if (item.kind === 'canvas') await api.post('/docfiles/trash',{path:item.id});
      setNotice({tone:'status', text:`“${item.title}” was moved to Trash.`});
      reload();
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      else setNotice({tone:'alert', text:problem?.message || "Couldn't move it to Trash."});
    }
  }

  async function restoreItem(item) {
    if (app.readOnly) return;
    // A document of the documents plugin is put back by that plugin, on its own page.
    if (item.kind === 'canvas') { app.go('/artifact-library'); return }
    setNotice(null);
    try {
      if (item.kind === 'file') await drive.restoreFile(item.id);
      else if (item.kind === 'book') await api.post(`/books/${encodeURIComponent(item.id)}/restore`,{});
      else if (item.kind === 'page' || item.kind === 'space' || item.kind === 'folder') await api.command('restore_node',{nodeId:item.id});
      setNotice({tone:'status', text:`“${item.title}” was restored.`});
      reload();
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      // Its old place is gone or in the Trash too: nothing moved; ask where it should go.
      else if (problem?.code === 'needs_destination') setDialog({type:'restore', item, reason:problem.detail?.reason});
      else setNotice({tone:'alert', text:problem?.message || "Couldn't restore it."});
    }
  }

  async function handleFilesUpload(fileList, targetFolderId = route.folder) {
    if (app.readOnly) return;
    const files = [...(fileList ?? [])];
    if (!files.length) return;
    setNotice(null);
    const limit = Number.isSafeInteger(app.bookLimits?.fileBytes) ? app.bookLimits.fileBytes : FILE_LIMIT;
    let okCount = 0;
    const errors = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploading({name:file.name || 'file', index:i + 1, total:files.length});
      try {
        if (isEpubFile(file)) {
          const out = await importBook(api,file,{limit});
          if (!out.ok) { errors.push(`${file.name}: ${out.text || 'import failed'}`); continue }
          if (targetFolderId && out.book?.id) {
            try { await drive.place({kind:'book', id:out.book.id, folderId:targetFolderId}) } catch { /* placed in library */ }
          }
          okCount += 1;
        } else if (filmPath(app,file)) {
          await drive.addVideo({path:filmPath(app,file), folderId:targetFolderId ?? null});
          okCount += 1;
        } else {
          const contentBase64 = await fileToBase64(file);
          await drive.uploadFile({
            filename:file.name || 'upload.bin',
            mime:file.type || undefined,
            contentBase64,
            folderId:targetFolderId ?? null
          });
          okCount += 1;
        }
      } catch (problem) {
        if (problem?.unreachable) { setUploading(null); app.setDown(problem); return }
        errors.push(`${file.name}: ${problem?.message || 'upload failed'}`);
      }
    }
    setUploading(null);
    if (okCount > 0) reload();
    if (errors.length) setNotice({tone:'alert', text:`${okCount ? `Uploaded ${plural(okCount,'file')}. ` : ''}Failed: ${errors.join('; ')}`});
    else if (okCount > 0) setNotice({tone:'status', text:`Uploaded ${plural(okCount,'file')}.`});
  }

  async function handleInternalMove(payload, targetFolderId) {
    if (app.readOnly || !payload || !payload.id || !payload.kind) return;
    if (payload.id === targetFolderId) return;
    setNotice(null);
    try {
      await drive.place({kind:payload.kind, id:payload.id, folderId:targetFolderId ?? null});
      setNotice({tone:'status', text:`Moved “${payload.title || 'item'}”.`});
      reload();
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem);
      else setNotice({tone:'alert', text:problem?.message || "Couldn't move that item."});
    }
  }

  const readDragItem = event => {
    try {
      const raw = event.dataTransfer?.getData?.(DRAG_MIME);
      if (raw) return JSON.parse(raw);
    } catch { /* fall back to activeDrag */ }
    return activeDrag;
  };
  const hasExternalFiles = event => [...(event.dataTransfer?.types ?? [])].includes('Files');
  const hasInternalItem = event => Boolean(activeDrag) || [...(event.dataTransfer?.types ?? [])].includes(DRAG_MIME);

  const dropHandlersFor = (targetKey, targetFolderId) => (app.readOnly ? {} : {
    onDragOver:event => {
      if (!hasExternalFiles(event) && !hasInternalItem(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = hasExternalFiles(event) ? 'copy' : 'move';
      if (dropZone !== targetKey) setDropZone(targetKey);
    },
    onDragLeave:event => {
      if (!event.currentTarget.contains(event.relatedTarget) && dropZone === targetKey) setDropZone(null);
    },
    onDrop:event => {
      if (!hasExternalFiles(event) && !hasInternalItem(event)) return;
      event.preventDefault();
      event.stopPropagation();
      setDropZone(null);
      if (hasExternalFiles(event) && event.dataTransfer.files?.length) {
        void handleFilesUpload(event.dataTransfer.files,targetFolderId);
      } else {
        const dragged = readDragItem(event);
        activeDrag = null;
        if (dragged) void handleInternalMove(dragged,targetFolderId);
      }
    }
  });

  const dragPropsFor = item => (app.readOnly ? {} : {
    draggable:true,
    onDragStart:event => {
      const payload = {kind:item.kind, id:item.id, title:item.title};
      activeDrag = payload;
      try { event.dataTransfer.setData(DRAG_MIME,JSON.stringify(payload)); event.dataTransfer.effectAllowed = 'move' } catch { /* synthetic */ }
    },
    onDragEnd:() => { activeDrag = null; setDropZone(null) }
  });

  function startNewCanvasInChat() {
    if (!canContinueInChat(app.host)) { app.go('/artifact-library'); return }
    try {
      app.host.newChat();
      setTimeout(() => {
        try {
          app.host.composer?.insertText?.('new','Create an interactive canvas: ',{mode:'inline'});
          app.host.composer?.focus?.('new');
        } catch { /* focus optional */ }
      },120);
    } catch { /* ignore */ }
  }

  // A folder's own actions, on its card and on its page.
  const folderActs = useNodeActions((what, node, place) => {
    setNotice({tone:'status', text:what === 'trash' ? `“${node.title}” was moved to Trash.` : what === 'move' ? `Moved “${node.title}”.` : `Renamed “${node.title}”.`});
    reload();
    if (what === 'trash' && node.id === route.folder) app.go(buildDriveRoute({folder:node.breadcrumb?.at(-1)?.id}),{force:true});
  });

  const newMenuItems = [
    ...(canDraftInChat(app.host) ? [{label:'New site with Hermes', icon:'site', onSelect:() => void draftInChat(app.host,'Make a site in my Artifacts: ',{mode:'inline'})}] : []),
    {label:'New Doc', icon:'doc', onSelect:() => setDialog({type:'create', kind:'page'})},
    {label:route.folder ? 'New Folder' : 'New Space / Folder', icon:'folder', onSelect:() => setDialog({type:'create', kind:route.folder ? 'folder' : 'space'})},
    {label:'Upload file / PDF / EPUB', icon:'upload', onSelect:() => fileInput.current?.click()},
    // Made and drawn by the documents plugin: without it there is nothing to make one with.
    ...(app.caps.has(CAP.savePreview) ? [{label:'New Canvas in chat', icon:'canvas', onSelect:startNewCanvasInChat}] : [])
  ];

  const menuFor = item => {
    if (route.driveView === 'trash') {
      return [
        {label:'Restore', icon:'restore', onSelect:() => void restoreItem(item)},
        item.kind === 'book' && {label:'Delete for good…', icon:'trash', onSelect:() => setDialog({type:'delete-book', item})}
      ].filter(Boolean);
    }
    const canFork = item.kind === 'page' || (item.kind === 'file' && item.editable !== false);
    return [
      {label:'Open', icon:'open', onSelect:() => openItem(item)},
      {label:item.starred ? 'Unstar' : 'Star', icon:item.starred ? 'starred' : 'star', onSelect:() => void toggleStar(item)},
      {label:item.pinnedContext ? 'Unpin from Space context' : 'Pin to Space context', icon:item.pinnedContext ? 'pinned' : 'pin', onSelect:() => void togglePinContext(item)},
      {label:'Move to folder…', icon:'move', onSelect:() => setDialog({type:'move', item})},
      canContinueInChat(app.host) && {label:'Open in chat', icon:'toChat', onSelect:() => void openInChat(item)},
      canFork && {label:'Make a copy', icon:'fork', onSelect:() => void forkItem(item)},
      {label:'Move to Trash', icon:'trash', onSelect:() => void trashItem(item)}
    ].filter(Boolean);
  };

  const countForPill = pillId => {
    const raw = route.kind === 'all' ? state.counts : (knownCounts ?? state.counts);
    if (!raw) return null;
    // Sites are counted from the list where it holds every file, else from the last All read; Files leave them out.
    const src = splitCounts(raw,state.items,route.kind,knownCounts?.site ?? null,knownCounts?.video ?? null);
    if (pillId === 'all') return typeof src.all === 'number' ? src.all : null;
    if (pillId === DOCS_KIND) return (src.page ?? 0) + (src.html ?? src.canvas ?? 0);
    if (typeof src[pillId] === 'number') return src[pillId];
    return null;
  };

  const submitSearch = event => {
    event.preventDefault();
    app.go(buildDriveRoute({folder:route.folder, view:route.driveView, kind:route.kind, q:searchText.trim()}));
  };

  // In the Trash it is the day a thing was put there, whatever the order.
  const when = item => { const {word, at} = dateShown(item,route.driveView === 'trash' ? 'modified' : sort); return at ? `${word} ${fmtDate(at)}`.trim() : null };
  const renderItemMeta = item => {
    const parts = [itemKindLabel(item),readSoFar(item)].filter(Boolean);
    if (typeof item.sizeBytes === 'number' && item.sizeBytes > 0) parts.push(bytesLabel(item.sizeBytes));
    if (item.headVersion) parts.push(`v${item.headVersion}`);
    if (when(item)) parts.push(when(item));
    return parts.join(' · ');
  };
  // Under a card there is less room: what it is and when it changed come first, and the version is left to the list.
  const cardMeta = item => [item.pinnedContext ? 'Pinned' : null, itemKindLabel(item), readSoFar(item), when(item), item.sizeBytes > 0 ? bytesLabel(item.sizeBytes) : null].filter(Boolean).join(' · ');

  const showFolders = route.driveView !== 'trash' && state.folders.length > 0 && !route.q;
  const searchBooks = Boolean(route.q) && !route.folder && route.driveView !== 'trash' && (route.kind === 'all' || route.kind === 'book') && app.can('books.read.v1');
  const headingTitle = crumbs.length ? crumbs.at(-1).title : 'Artifacts';

  const top = !route.folder && !route.q;   // Artifacts itself, not a folder or a search
  const inFolder = Boolean(route.folder) && crumbs.length > 0;
  const loadFolder = id => drive.items({folder:id, kind:'all', view:'all', q:'', sort:'modified'});
  return h('div',{className:'wb__inner wb-drive', 'data-hero':top ? '' : undefined, 'data-folder-page':inFolder ? '' : undefined, 'data-drive-view':route.driveView, 'data-drop-target':dropZone === 'root' ? 'over' : undefined, ...dropHandlersFor('root',route.folder)},
    h('input',{ref:fileInput, type:'file', multiple:true, hidden:true, tabIndex:-1, 'aria-hidden':'true', 'data-drive-upload':'',
      onChange:event => { const picked = event.target.files; if (picked?.length) void handleFilesUpload(picked,route.folder); event.target.value = '' }}),

    // Breadcrumbs (when inside a folder, each crumb is also an internal drop target)
    crumbs.length > 0 && h('nav',{'aria-label':'Breadcrumb', className:'wb-drive__crumbs'},
      h('ol',{className:'wb-crumbs'},
        h('li',{key:'drive-root', 'data-drop-target':dropZone === 'crumb-root' ? 'over' : undefined, ...dropHandlersFor('crumb-root',null)},
          h('button',{type:'button', onPointerDown:() => drive.prefetchItems?.({folder:null, kind:serverKind(route.kind), view:route.driveView, q:'', sort}), onClick:() => app.go(buildDriveRoute({view:route.driveView, kind:route.kind}))},'Artifacts')),
        crumbs.slice(0,-1).map(crumb => h('li',{key:crumb.id, 'data-drop-target':dropZone === `crumb-${crumb.id}` ? 'over' : undefined, ...dropHandlersFor(`crumb-${crumb.id}`,crumb.id)},
          h('button',{type:'button', onPointerDown:() => drive.prefetchItems?.({folder:crumb.id, kind:'all', view:'all', q:'', sort}), onClick:() => app.go(buildDriveRoute({folder:crumb.id}))},crumb.title))),
        h('li',{key:'here', 'aria-current':'page'},h('span',null,crumbs.at(-1).title)))),

    // Top title + toolbar row (no redundant top-level tab bar above the pills)
    top && h(DriveHero,{name:headingTitle, note:app.home ? h(HomePick,{home:app.home, fallback:'Private to this profile'}) : 'Private to this profile'}),
    inFolder && h(FolderHero,{name:headingTitle, note:'Private to this profile'}),
    h('div',{className:'wb__top wb-drive__top'},
      !top && !inFolder && h('div',{className:'wb-drive__heading'},
        h('h1',{className:'wb__title', tabIndex:-1, 'data-focus-home':''},headingTitle),
        h('p',{className:'wb__note'},'Private to this profile')),
      h('div',{className:'wb__tools wb-drive__tools'},
        h('form',{role:'search', className:'wb__find', onSubmit:submitSearch},
          h('span',{className:'wb__findicon', 'aria-hidden':'true'},ICONS.search()),
          h('input',{className:'wb__search', type:'search', 'aria-label':'Search Artifacts', placeholder:route.folder ? 'Search this folder' : 'Search Artifacts', maxLength:200,
            value:searchText, onChange:event => setSearchText(event.target.value)})),
        h('label',{className:'wb-drive__sort'},
          h('span',{className:'wb-sr'},'Sort by'),
          h('select',{className:'wb-drive__select', 'aria-label':'Sort by', value:sort, onChange:event => pickSort(event.target.value)},
            h('button',{type:'button'},h('selectedcontent')),
            sorts.map(opt => h('option',{key:opt.id, value:opt.id},opt.label)))),
        // Sites always show as cards with their pages on them, so the list and grid choice is not offered there.
        !sitesView && h('div',{className:'wb-drive__layout', role:'group', 'aria-label':'Layout'},
          h(IconButton,{icon:'list', label:'List view', 'aria-pressed':layout === 'list', onClick:() => pickLayout('list')}),
          h(IconButton,{icon:'grid', label:'Grid view', 'aria-pressed':layout === 'grid', onClick:() => pickLayout('grid')}),
          // The bookcase is for books: it is offered on the Books filter, and a saved choice of it shows as a list elsewhere.
          route.kind === 'book' && h(IconButton,{icon:'shelf', label:'Bookcase view', 'data-shelf-toggle':'', 'aria-pressed':layout === 'shelf', onClick:() => pickLayout('shelf')})),
        !app.readOnly && h(Menu,{className:'wb-btn wb-btn--go wb-drive__new', label:'+ New', ariaLabel:'New item', align:'end', items:newMenuItems}),
        inFolder && !app.readOnly && h(Menu,{className:'bk-icon', ariaLabel:`More actions for ${headingTitle}`, align:'end', items:folderActs.items({id:route.folder, kind:currentFolderNode?.kind})},ICONS.more()))),

    // Artifacts view + Type filter pills
    h('div',{className:'wb-pills', role:'toolbar', 'aria-label':'Filter Artifacts', 'data-drive-pills':''},
      !route.folder && h('div',{className:'wb-pills__views', role:'group', 'aria-label':'View'},
        VIEW_TABS.map(t => h('button',{key:t.id, type:'button', className:'wb-pill',
          'aria-pressed':route.driveView === t.id,
          onPointerDown:() => drive.prefetchItems?.({folder:null, kind:serverKind(route.kind), view:t.id, q:route.q, sort}),
          onClick:() => app.go(buildDriveRoute({view:t.id, kind:route.kind, q:route.q}))},t.label))),
      !route.folder && route.driveView !== 'trash' && h('span',{className:'wb-pills__sep', 'aria-hidden':'true'}),
      route.driveView !== 'trash' && KIND_PILLS.map(pill => {
        const count = countForPill(pill.id);
        if (pill.quiet && !(count > 0) && route.kind !== pill.id) return null;
        return h('button',{key:pill.id, type:'button', className:'wb-pill', 'aria-pressed':route.kind === pill.id, 'data-kind-pill':pill.id, 'data-empty':count === 0 ? '' : undefined,
          onPointerDown:() => drive.prefetchItems?.({folder:route.folder, kind:serverKind(pill.id), view:route.driveView, q:route.q, sort}),
          onClick:() => app.go(buildDriveRoute({folder:route.folder, view:route.driveView, kind:pill.id, q:route.q}))},
          h('span',null,pill.label),
          count !== null && h('span',{className:'wb-pill__count'},String(count)));
      })),

    // Space workspace banner when inside a folder
    route.folder && h(SpaceWorkspaceBanner,{
      folderId:route.folder,
      title:currentFolderNode?.title ?? headingTitle,
      initialInstructions:state.folder ? (state.folder.instructions ?? '') : null,
      initialPinned:state.folder ? (state.folder.pinnedContextItems ?? []) : null,
      onChanged:reload
    }),

    // Upload / Drop / Notice feedback
    uploading && h('div',{className:'wb-banner', role:'status', 'data-drive-uploading':''},
      h('p',{className:'wb-banner__text'},`Uploading “${uploading.name}” (${uploading.index} of ${uploading.total})…`)),
    dropZone === 'root' && h('div',{className:'wb-banner', role:'status'},
      h('p',{className:'wb-banner__text'},'Drop files here to upload into this folder (EPUBs import automatically into Books).')),
    notice && h('p',{className:'wb-state', role:notice.tone === 'alert' ? 'alert' : 'status', 'data-drive-notice':''},notice.text),

    // Loading / Error
    state.phase === 'loading' && h('p',{className:'wb-state', role:'status'},'Loading Artifacts…'),
    state.phase === 'error' && h('p',{className:'wb-state', role:'alert'},
      h('span',null,state.error?.message || "Couldn't load Artifacts."),
      h('button',{type:'button', className:'wb-btn', onClick:reload},'Retry')),

    // Folders section
    state.phase === 'ready' && showFolders && h('section',{className:'wb-sec', 'aria-label':'Folders', 'data-drive-folders':''},
      h('div',{className:'wb-sec__head'},
        h('h2',{className:'wb-sec__title'},'Folders'),
        h('span',{className:'wb-sec__meta'},plural(state.folders.length,'folder'))),
      h('ul',{className:'wb-site-grid wb-folder-grid'},state.folders.map(f => h('li',{key:f.id, className:'wb-site-card wb-folder-card', 'data-folder-id':f.id,
        'data-drop-target':dropZone === `folder-${f.id}` ? 'over' : undefined, ...dropHandlersFor(`folder-${f.id}`,f.id)},
        h('button',{type:'button', className:'wb-site-card__open wb-folder-card__open',
          onPointerDown:() => drive.prefetchItems?.({folder:f.id, kind:'all', view:'all', q:'', sort}),
          onClick:() => app.go(buildDriveRoute({folder:f.id}))},
          h(FolderThumb,{pool:cardPool, folder:f, load:loadFolder}),
          h('span',{className:'wb-site-card__text wb-folder-card__body'},
            h('span',{className:'wb-site-card__title wb-folder-card__title'},f.title),
            h('span',{className:'wb-site-card__meta wb-folder-card__meta'},
              [plural(f.itemCount ?? 0,'item'),f.hasInstructions ? 'Instructions' : null,f.pinnedContextCount ? `${f.pinnedContextCount} pinned` : null].filter(Boolean).join(' · ')))),
        !app.readOnly && h('div',{className:'wb-site-card__tools'},h(Menu,{className:'bk-icon', ariaLabel:`More actions for ${f.title}`, align:'end', items:folderActs.items(f)},ICONS.more())))))),

    // Items section (List or Grid)
    state.phase === 'ready' && !(searchBooks && route.kind === 'book') && h('section',{className:'wb-sec', 'aria-label':'Items', 'data-drive-items':''},
      h('div',{className:'wb-sec__head'},
        h('h2',{className:'wb-sec__title'},route.q ? `Results for “${route.q}”` : route.driveView === 'trash' ? 'Trash' : route.driveView === 'starred' ? 'Starred' : route.driveView === 'recent' ? 'Recent' : sitesView ? 'Sites' : 'Files'),
        h('span',{className:'wb-sec__meta'},plural(shown.length,sitesView ? 'site' : 'item'))),
      shown.length === 0 && sitesView && !route.q
        ? h('p',{className:'wb-state', role:'status', 'data-drive-empty':'sites'},'Sites are HTML pages saved to Artifacts, for example by asking a chat to build one.')
      : shown.length === 0
        ? h('p',{className:'wb-state', role:'status', 'data-drive-empty':''},
            h('span',null,route.q ? `Nothing matches “${route.q}”.` : route.driveView === 'starred' ? 'No starred items yet.' : route.driveView === 'trash' ? 'Trash is empty.' : 'Nothing here yet. Drag files onto this page or create a new document.'),
            !app.readOnly && route.driveView !== 'trash' && h('button',{type:'button', className:'wb-btn', onClick:() => fileInput.current?.click()},'Upload file'))
        : sitesView
          ? h(SiteGrid,{items:shown, when, onOpen:openItem, onPrefetch:prefetchItem, onStar:item => void toggleStar(item), menuFor, canStar:!app.readOnly, canMenu:!app.readOnly})
        : shelved
          ? h(Bookcase,{books:shelfBooks, onOpen:openItem, onStar:item => void toggleStar(item), canStar:!app.readOnly && route.driveView !== 'trash'})
        : layout === 'grid'
          ? h('ul',{className:'wb-site-grid wb-drive-grid', 'data-layout':'grid'},shown.map(item => h('li',{key:`${item.kind}:${item.id}`, className:'wb-site-card wb-drive-card', 'data-drive-item':item.id, 'data-item-kind':item.kind, ...dragPropsFor(item)},
              h('button',{type:'button', className:'wb-site-card__open wb-drive-card__open', onPointerDown:() => prefetchItem(item), onClick:() => openItem(item)},
                h(ItemThumb,{pool:cardPool, item}),
                h('span',{className:'wb-site-card__text'},
                  h('span',{className:'wb-site-card__title'},item.title),
                  h('span',{className:'wb-site-card__meta', title:item.pinnedContext ? 'Pinned to Space context' : undefined},cardMeta(item)))),
              !app.readOnly && h('div',{className:'wb-site-card__tools'},
                route.driveView !== 'trash' && h(IconButton,{icon:item.starred ? 'starred' : 'star', label:item.starred ? `Unstar ${item.title}` : `Star ${item.title}`, 'aria-pressed':Boolean(item.starred), onClick:() => void toggleStar(item)}),
                h(Menu,{className:'bk-icon', ariaLabel:`More actions for ${item.title}`, align:'end', items:menuFor(item)},ICONS.more())))))
          : h('ul',{className:'wb-list', 'data-layout':'list'},shown.map(item => h('li',{key:`${item.kind}:${item.id}`, className:'wb-row wb-drive-row', 'data-drive-item':item.id, 'data-item-kind':item.kind, ...dragPropsFor(item)},
              h('div',{className:'wb-row__main wb-drive-row__main'},
                h('span',{className:'wb-drive-row__picture', 'aria-hidden':'true'},h(ItemThumb,{pool:cardPool, item})),
                h('div',{className:'wb-drive-row__text'},
                  h('button',{type:'button', className:'wb-row__open', onPointerDown:() => prefetchItem(item), onClick:() => openItem(item)},item.title),
                  (item.authors?.length || item.pinnedContext) && h('span',{className:'wb-row__sub'},
                    [Array.isArray(item.authors) ? item.authors.join(', ') : item.authors, item.pinnedContext ? 'Pinned to Space context' : null].filter(Boolean).join(' · ')))),
              h('span',{className:'wb-row__meta'},renderItemMeta(item)),
              h('span',{className:'wb-row__tools'},
                !app.readOnly && route.driveView !== 'trash' && h(IconButton,{icon:item.starred ? 'starred' : 'star', label:item.starred ? `Unstar ${item.title}` : `Star ${item.title}`, 'aria-pressed':Boolean(item.starred), onClick:() => void toggleStar(item)}),
                !app.readOnly && h(Menu,{className:'bk-icon', ariaLabel:`More actions for ${item.title}`, align:'end', items:menuFor(item)},ICONS.more())))))),

    // Inside the books: a group for each, with the passages, each opening the book at its place.
    searchBooks && state.phase === 'ready' && h(BookResults,{q:route.q, from:currentRoute, starred:route.driveView === 'starred', compact:route.kind !== 'book', limit:route.kind === 'book' ? 20 : 5, key:`${route.driveView}:${route.kind}:${route.q}`}),

    // Dialogs
    folderActs.element,
    dialog?.type === 'restore' && h(RestoreDialog,{node:dialog.item, reason:dialog.reason, onClose:() => setDialog(null),
      onDone:() => { setDialog(null); setNotice({tone:'status', text:`“${dialog.item.title}” was restored.`}); reload() }}),
    dialog?.type === 'delete-book' && h(DeleteBookDialog,{book:dialog.item, onClose:() => setDialog(null),
      onDone:() => { setDialog(null); setNotice({tone:'status', text:`“${dialog.item.title}” was deleted.`}); reload() }}),
    dialog?.type === 'create' && h(CreateDialog,{kind:dialog.kind, parent:dialog.kind === 'space' ? null : currentFolderNode, onClose:() => setDialog(null),
      onCreated:node => { setDialog(null); if (node.kind === 'page') app.created(node); else { reload(); app.go(buildDriveRoute({folder:node.id})) } }}),
    dialog?.type === 'move' && h(MoveToFolderDialog,{item:dialog.item, folders:tree.folders, onClose:() => setDialog(null),
      onMoved:() => { setDialog(null); setNotice({tone:'status', text:`Moved “${dialog.item.title}”.`}); reload() }}),
    dialog?.type === 'trash-node' && h(TrashDialog,{node:dialog.node, onClose:() => setDialog(null),
      onDone:() => { setDialog(null); setNotice({tone:'status', text:`“${dialog.node.title}” was moved to Trash.`}); reload() }}));
}
