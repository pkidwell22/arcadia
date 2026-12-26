// Hermes Desktop plugin `workbench`: Artifacts at /drive and a doc at /spaces?page=…, plus the Ask and
// UniversalPropose rails shared with the artifact viewer through globalThis.hermesWorkbench (see ../CONTRACT.md).
import { createSiteAudio } from './site-audio.mjs';
import { createSiteShows } from './site-shows.mjs';
import { host as appHost, PALETTE_AREA } from '@hermes/plugin-sdk';
import * as sdk from '@hermes/plugin-sdk';
import { createElement as h, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { UNAVAILABLE, createApi, ownerKey, ownerOk, readError } from './api.mjs';
import { AskRail } from './ask-rail.mjs';
import { bookLimits, downloadExport, driveLimits, negotiate, readOnlyText } from './caps.mjs';
import { COVERS_EVENT, readChosen, writeChosen } from './books/covers.mjs';
import { readingRoom } from './books/reading-room.mjs';
import { createDocFiles } from './docfiles.mjs';
import { WORK_REFS_AREA, allWorkRefResolvers, attachRef, canContinueInChat } from './chat.mjs';
import { SaveHost, chatSaveActions, closeSave, hasModal } from './chat-save-ui.mjs';
import { MESSAGE_ACTIONS_AREA, PREVIEW_ACTIONS_AREA } from './chat-save.mjs';
import { createDriveApi } from './drive-api.mjs';
import { coversFrom } from './books/covers.mjs';
import { DriveFileView } from './drive-file.mjs';
import { DriveHome } from './drive-home.mjs';
import { listenForNews, onNews } from './drive-news.mjs';
import { REFRESH_FILE, parseRefresh } from './site-refresh.mjs';
import { isSite } from './sites.mjs';
import { keptPictures } from '../../../_shared/kept-pictures.mjs';
import { createDrivePanel } from './drive-panel.mjs';
import { createHoverPictures } from './hover-picture.mjs';
import { PageView } from './page.mjs';
import { PanelTab, panelLead } from './panel-tab.mjs';
import { SiteTab } from './site-view.mjs';
import { createSiteTabs } from './site-tabs.mjs';
import { registerSiteCard } from './site-card.mjs';
import { offerNavRow } from './nav-row.mjs';
import { UniversalProposeRail } from './propose-rail.mjs';
import { DRIVE_ROUTE, ROUTE, buildDriveRoute, movedTo, parseRoute, routeForNode } from './route.mjs';
import { css, retainStyle } from './style.mjs';
import { App } from './ui.mjs';
import { offerToBrowser } from './browser-library.mjs';
import { CAN_READ } from './books/library.mjs';
import { BookTab, BooksRoute } from './books/reader.mjs';
import { BOOKS_ROUTE, BOOKS_TAB, buildBooksRoute } from './books/route.mjs';
import { createBookTabs } from './books/tabs.mjs';
import { createHomeLink, homeHost, homeRest } from '../../../_shared/home-link.mjs';
import { awayText } from './home-pick.mjs';

// Artifacts' link to its home computer, and the app's host as seen through it. Everything here takes its store from
// `host`; `appHost` is for what belongs to a chat of this computer.
const link = createHomeLink(), host = homeHost(appHost,link);

// A doc just made opens ready to type. It is made on /drive and opens on /spaces, which the app draws as two pages.
const intent = {current:null};

function useHashRoute() {
  const [hash,setHash] = useState(() => window.location.hash);
  useEffect(() => { const sync = () => setHash(window.location.hash); window.addEventListener('hashchange',sync); sync(); return () => window.removeEventListener('hashchange',sync) },[]);
  return useMemo(() => parseRoute(hash),[hash]);
}

// A store this backend may only read (newer schema, failed check): everything stays readable, nothing can be
// changed, and the whole store can be exported. The reason comes from the backend as a code.
function ReadOnly({api, reason}) {
  const [state,setState] = useState(null);
  const run = async () => {
    setState('busy');
    try { await downloadExport(api); setState('done') } catch { setState('failed') }
  };
  return h('div',{className:'wb__inner'},h('div',{className:'wb-banner', role:'status', 'data-read-only':reason ?? ''},
    h('p',{className:'wb-banner__text'},readOnlyText(reason),state === 'done' ? ' The export was saved.' : state === 'failed' ? " The export didn't finish. Try again." : ''),
    h('button',{type:'button', className:'wb-btn', disabled:state === 'busy', onClick:() => void run()},state === 'busy' ? 'Exporting…' : 'Export docs')));
}

function Unavailable({onRetry, checking, problem}) {
  const home = link.get();
  return h('div',{className:'wb__inner'},h('h1',{className:'wb__title'},'Artifacts'),
    h('p',{className:'wb-state wb-state--big', role:'alert', 'data-unavailable':''},h('span',null,home ? awayText(home,problem) : `${UNAVAILABLE}.`),
      h('button',{type:'button', className:'wb-btn', disabled:checking, onClick:onRetry},checking ? 'Checking…' : 'Retry'),
      home && h('button',{type:'button', className:'wb-btn', onClick:() => link.set(null)},'Use this Mac’s')));
}

// Everything below the owner check. It is remounted when the owner changes, so no Page text, draft,
// list or pending answer from one owner can be shown to another.
function Workbench({ctx, api, route, tabs, siteTabs, panel}) {
  const [offer,setOffer] = useState(null), [down,setDown] = useState(null), [attempt,setAttempt] = useState(0), [checking,setChecking] = useState(true);
  const caps = offer?.caps ?? null;
  const guard = useRef(null);
  useEffect(() => {
    let live = true;
    setChecking(true);
    if (!api.ownerOk()) { setDown(readError(null)); setChecking(false); return }
    api.get('/capabilities',{include:'drive'}).then(out => {
      if (!live) return;
      const next = negotiate(out);
      // No Pages capability at all: the same honest state as no backend. Never an older answer, never a guess.
      if (next.mode === 'none' && !next.caps.has('drive.v1')) setDown(readError(null)); else { setOffer({...next, bookLimits:bookLimits(out), driveLimits:driveLimits(out)}); setDown(null) }
      setChecking(false);
    },problem => { if (live) { setDown(problem); setChecking(false) } });
    return () => { live = false };
  },[attempt]);
  const app = useMemo(() => ({
    ctx, host, api, siteTabs, panel, home:{link, appHost}, caps:caps ?? new Set(), routeFor:routeForNode, bookLimits:offer?.bookLimits ?? null, driveLimits:offer?.driveLimits ?? null,
    // Read-only: the store is shown and exported, and no control that would write is drawn.
    readOnly:offer ? offer.mode !== 'write' : true, can:name => Boolean(caps?.has(name)),
    setDown:problem => { guard.current = null; setDown(problem) },
    setLeaveGuard:fn => { guard.current = fn },
    // In-app navigation saves an open editor first; `force` is for moves the editor itself asked for.
    async go(path, options = {}) {
      if (!options.force && guard.current && !(await guard.current())) return;
      if (options.book) tabs.stageRoute(options.book);
      host.navigate(path);
    },
    // A book opens in its own tab beside the chat tabs, and this page stays as it is; an app without tabs goes to
    // the reader's route. spec: {book, title?, at?, mark?, q?, from?}.
    showBook(spec) { if (tabs.supported()) void tabs.open(spec); else void this.go(buildBooksRoute(spec),{book:spec}) },
    created(node) { if (node.kind === 'page') intent.current = {edit:node.id}; this.go(routeForNode(node),{force:true}) },
    takeIntent(id) { const hit = intent.current?.edit === id; if (hit) intent.current = null; return hit }
  }),[ctx,api,offer,tabs,siteTabs,panel]);
  let view = null;
  if (down) view = h(Unavailable,{checking, problem:down, onRetry:() => { setOffer(null); setAttempt(n => n + 1) }});
  else if (!caps) view = h('div',{className:'wb__inner'},h('p',{className:'wb-state wb-state--big', role:'status'},'Opening Artifacts…'));
  else if (route.view === 'drive') view = h(DriveHome,{route});
  else if (route.view === 'drive-file') view = h(DriveFileView,{fileId:route.file, rev:route.rev, key:route.file});
  else if (route.view === 'page') view = h(PageView,{pageId:route.page, rev:route.rev, key:route.page});
  else if (route.view === 'unavailable') view = h('div',{className:'wb__inner'},h('h1',{className:'wb__title'},'Artifacts'),
    h('p',{className:'wb-state wb-state--big', role:'alert'},h('span',null,'This link is unavailable.'),h('button',{type:'button', className:'wb-btn', onClick:() => host.navigate(DRIVE_ROUTE)},'Open Artifacts')));
  return h(App.Provider,{value:app},h('div',{className:'wb__scroll'},!down && offer?.mode === 'read' && h(ReadOnly,{api, reason:offer.reason}),view));
}

function DriveRoute({ctx, api, tabs, siteTabs, panel, label = 'Artifacts'}) {
  const route = useHashRoute(), moved = movedTo(route), [epoch,setEpoch] = useState(() => api.epoch()), rootRef = useRef(null), [inlineStyle,setInlineStyle] = useState(false);
  useLayoutEffect(() => {
    const node = rootRef.current, doc = node?.ownerDocument;
    if (!node || !doc?.head || node.getRootNode?.() !== doc) { setInlineStyle(true); return }
    return retainStyle(doc);
  },[]);
  useEffect(() => api.onOwnerChange(setEpoch),[api]);
  // An old link to a Spaces screen: Artifacts takes its place in the history, so Back never comes here again.
  useEffect(() => { if (moved) { try { window.location.replace('#' + moved) } catch { host.navigate(moved) } } },[moved]);
  return h('section',{ref:rootRef, className:'wb', 'aria-label':label, 'data-owner-ok':ownerOk(host)},inlineStyle && h('style',null,css),!moved && h(Workbench,{key:epoch, ctx, api, route, tabs, siteTabs, panel}));
}

export default {
  id:'workbench',
  name:'Artifacts',
  register(ctx) {
    const api = createApi({rest:homeRest('workbench',(path, options) => ctx.rest(path,options),link)},host,{link});
    coversFrom(api);
    const driveApi = createDriveApi(api);
    // Book tabs (books/tabs.mjs): a book opens in its own top-level tab, through host.openWorkspace where the app has it.
    const tabs = createBookTabs({host, storage:ctx.storage, owner:() => ownerKey(api.owner()), render:tab => h(BookTab,{ctx, api, host, tab}),
      title:async bookId => (await api.get(`/books/${bookId}`))?.title ?? null});
    // Site tabs (site-tabs.mjs): a site opens in its own top-level tab the same way, where the app has openWorkspace.
    const onFront = item => void driveApi.opened(item);
    const siteTabs = createSiteTabs({host, onFront, owner:() => ownerKey(api.owner()), render:tab => h(SiteTab,{ctx, api, host, tab, extra:tab.extra ??= () => ({place:'tab', panel, closeTab:() => siteTabs.close(tab.fileId)})})});
    // The side panel (drive-panel.mjs): a site or a doc beside the chat, in the Browser's column.
    const panel = createDrivePanel({host, onFront, owner:() => ownerKey(api.owner()), lead:panelLead, render:tab => h(PanelTab,{ctx, api, host, tab, panel, siteTabs, showBook:spec => { if (tabs.supported()) void tabs.open(spec); else host.navigate(buildBooksRoute(spec)) }})});
    const stopNews = listenForNews(host), stopNav = offerNavRow(ctx,{path:DRIVE_ROUTE});
    // A card in a chat points at what that chat made, which lies on the chat's own computer. While Artifacts is linked to
    // a home elsewhere the cards read and open it there, with a set of their own; without a link the two are one.
    let chatSet = null;
    const chatSide = () => {
      if (chatSet) return chatSet;
      const api = createApi(ctx,appHost), drive = createDriveApi(api), owner = () => ownerKey(api.owner());
      const siteTabs = createSiteTabs({host:appHost, owner, render:tab => h(SiteTab,{ctx, api, host:appHost, tab, extra:tab.extra ??= () => ({place:'tab', panel, closeTab:() => siteTabs.close(tab.fileId)})})});
      const panel = createDrivePanel({host:appHost, owner, lead:panelLead, render:tab => h(PanelTab,{ctx, api, host:appHost, tab, panel, siteTabs, showBook:() => {}})});
      return chatSet = {api, drive, siteTabs, panel, host:appHost};
    };
    ctx.onDispose?.(() => retainStyle.dispose());
    ctx.onDispose?.(() => { chatSet?.siteTabs.dispose(); chatSet?.panel.dispose(); chatSet?.api.dispose() });
    registerSiteCard(ctx,{link, deps:() => link.get() ? chatSide() : {api, drive:driveApi, siteTabs, panel, host}});
    ctx.register({id:'drive', area:'routes', title:'Artifacts', data:{path:DRIVE_ROUTE}, render:() => h(DriveRoute,{ctx, api, tabs, siteTabs, panel, label:'Artifacts'})});
    ctx.register({id:'spaces', area:'routes', title:'Doc', data:{path:ROUTE}, render:() => h(DriveRoute,{ctx, api, tabs, siteTabs, panel, label:'Doc'})});
    // The book reader's route: an app without tabs reads there; with tabs, an old link to it opens the book's tab.
    ctx.register({id:'books', area:'routes', title:'Books', data:{path:BOOKS_ROUTE}, render:() => h(BooksRoute,{ctx, api, host, tabs})});
    const command = (id, label, path, keywords) => ctx.register({id, area:PALETTE_AREA, data:{id, label, keywords, run:() => host.navigate(path)}});
    command('open-drive','Open Artifacts',DRIVE_ROUTE,['arcadia','meadows','drive','files','documents','spaces','library']);
    command('new-drive-folder','New folder in Artifacts',buildDriveRoute({new:true}),['drive','folder','space','new']);
    command('upload-drive-file','Upload file to Artifacts',DRIVE_ROUTE,['drive','upload','file','pdf','epub']);
    command('open-videos','Videos',buildDriveRoute({kind:'video'}),['videos','video','films','film','movies']);
    command('open-sites','Sites',buildDriveRoute({kind:'site'}),['sites','site','html','web','pages','drive']);
    command('open-pages','Open Docs',buildDriveRoute({kind:'page'}),['docs','pages','notes','writing']);
    command('open-drive-trash','Open Artifacts Trash',buildDriveRoute({view:'trash'}),['drive','trash','restore']);
    // Continue in chat: an app whose composer takes `@work:` references asks here for a Page, Space, File or Book
    // when such a message is sent. An app without that composer is not told anything.
    if (canContinueInChat(host)) {
      for (const entry of allWorkRefResolvers(api)) {
        try { ctx.register({id:entry.id, area:WORK_REFS_AREA, data:entry.resolver}) } catch { /* unknown area */ }
      }
    }
    // Save from chat (CONTRACT.md, section 5): one action per area, registered only while the backend offers
    // it to the default profile of this connection (local or remote), plus the host its dialogs draw from. Read
    // again when the owner changes.
    // An app without the two areas (read through the namespace, so an older SDK still loads this) gets nothing.
    const chatActions = sdk.CHAT_ACTION_AREAS?.previewActions === PREVIEW_ACTIONS_AREA && sdk.CHAT_ACTION_AREAS?.messageActions === MESSAGE_ACTIONS_AREA && hasModal();
    let saves = [], asked = 0, booksCommand = null, restored = false;
    const dropSaves = () => { saves.splice(0).forEach(stop => { try { stop?.() } catch { /* already gone */ } }); closeSave() };
    const dropBooks = () => { try { booksCommand?.() } catch { /* already gone */ } booksCommand = null };
    // One read of GET /capabilities when the plugin loads and at each owner change: the chat save actions, and
    // "Open Books" in the palette only while books.read.v1 is offered.
    const offerSaves = async () => {
      const mine = ++asked;
      dropSaves(); dropBooks();
      if (!api.ownerOk()) return;
      let caps;
      try { caps = negotiate(await api.get('/capabilities',{include:'drive'})).caps } catch { return }
      if (mine !== asked || !api.ownerOk()) return;
      if (caps.has(CAN_READ)) booksCommand = command('open-books','Open Books',BOOKS_TAB,['books','epub','reader','library']);
      // Once, when the plugin starts: the book tab that was on screen before a reload comes back (tabs.mjs restore).
      if (!restored) { restored = true; if (caps.has(CAN_READ)) tabs.restore() }
      const actions = chatActions ? chatSaveActions(api,caps) : [];
      if (!actions.length) return;
      try {
        saves = [...actions.map(item => ctx.register(item)),ctx.register({id:'chat-save-host', area:'composer.underside', render:() => h(SaveHost,{api})})];
      } catch { dropSaves() }
    };
    offerSaves();
    const stopWatching = api.onOwnerChange(() => { offerSaves() });
    const offered = async () => { try { return negotiate(await api.get('/capabilities',{include:'drive'})).caps } catch { return new Set() } };
    // The catalogue's viewer mounts the same rails. They check what this connection offers when they open and
    // again at Send, so a backend without context.ask.v1 shows "not available" instead of sending.
    const SharedAskRail = props => h(AskRail,{...props, capabilities:offered, api});
    const SharedUniversalProposeRail = props => h(UniversalProposeRail,{...props, capabilities:offered, api});
    const showBook = spec => { if (tabs.supported()) void tabs.open(spec); else host.navigate(buildBooksRoute(spec)) };
    const pictures = createHoverPictures({api, drive:driveApi, files:ctx.files, storage:ctx.storage});
    // The pictures the app keeps of all this (_shared/kept-pictures.mjs): which versions are current, asked again once
    // something may have been saved, and whether a site has fetched newer data since it was pictured.
    const stopKept = [
      keptPictures.onDoubt(() => driveApi.items({view:'all', kind:'all'})),
      onNews(() => keptPictures.doubt()),
      keptPictures.onOld(async (item, at) => isSite(item) && (parseRefresh((await driveApi.siteRead(item.id,REFRESH_FILE))?.text)?.at ?? 0) * 1000 > at)
    ];
    // Its own things in the app's Browser: cards on the start page, titles in the address field (browser-library.mjs).
    const stopLibrary = offerToBrowser(ctx,{api, drive:driveApi, pictures, host, title:'Artifacts', openBeside:spec => panel.open(spec), showBook});
    const shows = createSiteShows({drive:driveApi, audio:fileId => createSiteAudio({drive:driveApi, fileId, owner:() => JSON.stringify([host.state?.connectionId?.get() || 'local',host.state?.profile?.get()])})});
    const handshake = {
      v:1,
      // Whose store all of this is: the home computer chosen on this device, else the window's connection.
      owner:() => api.owner(),
      capabilities:async () => [...(await offered())].sort(),
      AskRail:SharedAskRail,
      UniversalProposeRail:SharedUniversalProposeRail,
      linkedPages:async canvasId => { try { const out = await api.get(`/canvas/${encodeURIComponent(canvasId)}/pages`); return Array.isArray(out?.items) ? out.items : [] } catch { return [] } },
      // The Documents data folder of this connection's host (CONTRACT.md section 8). Always present; reads are
      // offered with docfiles.read.v1, writeText/rename/trash with docfiles.write.v1.
      docFiles:createDocFiles(api),
      // Which painting each book wears on the bookcase (the plugin preference `books.covers`). The Paintings site
      // uses this to offer "Use as a book cover" and to show the paintings in use. Ids only; no pictures cross here.
      bookCovers:{
        event:COVERS_EVENT,
        books:async () => { try { const out = await api.get('/books'); return (Array.isArray(out?.items) ? out.items : []).map(book => ({id:book.id, title:book.title, authors:book.authors ?? []})) } catch { return [] } },
        chosen:() => readChosen(ctx.storage),
        set:(bookId, coverId) => writeChosen(ctx.storage,{...readChosen(ctx.storage), [bookId]:coverId})
      },
      // Sites whose sounds are a show, for Radio + Podcasts (site-shows.mjs).
      shows:{list:shows.list, picture:shows.picture, play:shows.play},
      drive:{
        tree:driveApi.tree,
        items:driveApi.items,
        place:driveApi.place,
        star:driveApi.star,
        contextPin:driveApi.contextPin,
        spaceContext:driveApi.spaceContext,
        commitCanvas:driveApi.commitCanvas,
        uploadFile:driveApi.uploadFile,
        getInstructions:driveApi.getInstructions,
        setInstructions:driveApi.setInstructions,
        getFile:driveApi.getFile,
        // For the sidebar's hover previews: an image's bytes, and a Page's text.
        getFileContentJson:driveApi.getFileContentJson,
        // A row of the sidebar opens beside the chat. False: there is no room or no such thing, so open its page.
        openBeside:({kind, id, title} = {}) => panel.open({kind, id, title}),
        // What the message box is handed for a row of `items`, or null (chat.mjs).
        attachRef,
        getPage:nodeId => api.node(nodeId),
        // And a site or a book drawn as Artifacts draws it (hover-picture.mjs).
        picture:pictures,
        updateFile:driveApi.updateFile
      }
    };
    globalThis.hermesWorkbench = handshake;
    // The sidebar's Artifacts list draws from this: say it is here, so the list is right at once instead of at its next look.
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hermes:drive-changed'));
    const stopRoom = readingRoom(ctx.storage).recover();
    ctx.onDispose?.(() => { stopRoom?.(); readingRoom(ctx.storage).dispose() });
    ctx.onDispose?.(() => { shows.dispose(); if (globalThis.hermesWorkbench === handshake) delete globalThis.hermesWorkbench; asked += 1; stopWatching(); dropSaves(); dropBooks(); tabs.dispose(); siteTabs.dispose(); stopNews(); stopKept.forEach(stop => stop()); stopNav(); stopLibrary(); panel.dispose(); api.dispose() });
  }
};
