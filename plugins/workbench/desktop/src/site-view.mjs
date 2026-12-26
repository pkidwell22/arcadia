// A site: an HTML file in Artifacts, opened as the page it is (/drive?file=<fl_> for an HTML file, or its own tab).
// Mostly the site: one slim bar (back, the title, renamed in place, Preview / Code, the width it is shown at, and the
// actions), and the page filling everything under it edge to edge. Code is the file's text beside a live preview that
// follows the typing. History lists the file's versions, shows one in the frame and restores it as a new version.
// Every frame is the sealed one of sites.mjs (siteFrameProps): scripts only, no network, nothing added.
import { createElement as h, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ownerKey, ownerOk } from './api.mjs';
import { CAP, negotiate } from './caps.mjs';
import { canContinueInChat, canDraftInChat, continueInChat, draftInChat, sayInChat } from './chat.mjs';
import { createDriveApi } from './drive-api.mjs';
import { useOpened } from './use-opened.mjs';
import { onNews } from './drive-news.mjs';
import { ICONS, IconButton } from './icons.mjs';
import { buildDriveRoute, routeForNode } from './route.mjs';
import { createSiteAudio } from './site-audio.mjs';
import { SITE_HOME, ownPlace, pageColor, serveSite } from './site-broker.mjs';
import { DraftLayers, useDrafts } from './site-draft.mjs';
import { NOT_SAVED, readAddress } from './site-draft-state.mjs';
import { LivePanel, NOTHING } from './site-live.mjs';
import { loadIndex } from './books/covers.mjs';
import { SiteFrame } from './site-frame.mjs';
import { pointWords } from './site-point.mjs';
import { PointLayer, usePoint } from './site-point-view.mjs';
import { REFRESH_FILE, nextLook, parseRefresh, refreshLine } from './site-refresh.mjs';
import { SITE_LABEL, VIEWPORTS, isViewport, revisionRows, siteFileName, siteFrameProps, viewportWidth } from './sites.mjs';
import { css, retainStyle } from './style.mjs';
import { App, Dialog, fmtDate, useApp } from './ui.mjs';

const VIEWPORT_KEY = 'sites.viewport';
export const PREVIEW_DELAY = 300;
export const editRequest = (title, name) => `Change my site “${title}” in Artifacts (${name}): `;

// The file, its text and its versions: from the cache at once when there is one, then from the backend.
function useSiteFile(drive, fileId, seed, app) {
  const [turn,setTurn] = useState(0);
  const [load,setLoad] = useState(() => {
    if (seed?.phase === 'ready') return seed;
    const cached = drive.peekFile?.(fileId);
    return cached?.file ? {phase:'ready', file:cached.file, text:typeof cached.text === 'string' ? cached.text : '', revisions:Array.isArray(cached.revisions) ? cached.revisions : []} : {phase:'loading'};
  });
  const seeded = useRef(seed?.phase === 'ready');
  // The Artifacts file view that hands this over may still be finishing its own read; its newer answer is taken.
  useEffect(() => { if (seed?.phase === 'ready') setLoad(seed) },[seed]);
  useEffect(() => {
    if (seeded.current) { seeded.current = false; return }
    let live = true;
    drive.getFile(fileId).then(out => {
      if (!live) return;
      if (!out?.file) { setLoad({phase:'missing'}); return }
      setLoad({phase:'ready', file:out.file, text:typeof out.text === 'string' ? out.text : '', revisions:Array.isArray(out.revisions) ? out.revisions : []});
    },problem => {
      if (!live) return;
      if (problem?.unreachable) { app.setDown(problem); return }
      setLoad(problem?.status === 404 || problem?.code === 'unavailable' ? {phase:'missing'} : {phase:'error', problem});
    });
    return () => { live = false };
  },[drive,fileId,turn]);
  return [load,useCallback(() => setTurn(n => n + 1),[]),setLoad];
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text],{type:'text/html;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url; link.download = name; link.rel = 'noopener'; link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),15_000);
}

function Segmented({label, options, value, onPick, data}) {
  return h('div',{className:'wb-seg', role:'group', 'aria-label':label, [data]:''},
    options.map(option => h('button',{key:option.id, type:'button', className:'wb-seg__opt', 'aria-pressed':value === option.id, title:option.title ?? option.label,
      'data-option':option.id, onClick:() => onPick(option.id)},option.label)));
}

// The title, renamed in place: a button that turns into a field. Enter or leaving the field saves, Escape keeps the old.
function SiteTitle({title, canRename, onRename}) {
  const [editing,setEditing] = useState(false), [draft,setDraft] = useState(title);
  const field = useRef(null), button = useRef(null), done = useRef(false);
  useLayoutEffect(() => { if (editing) { field.current?.focus(); field.current?.select() } },[editing]);
  const finish = save => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    const next = draft.trim();
    if (save && next && next !== title) onRename(next);
    queueMicrotask(() => button.current?.focus());
  };
  if (!canRename) return h('h1',{className:'wb-site__title', tabIndex:-1, 'data-focus-home':'', title},title);
  if (editing) return h('input',{ref:field, className:'wb-site__title wb-site__title--field', value:draft, maxLength:100, 'aria-label':'Site title', 'data-site-title-field':'',
    onChange:event => setDraft(event.target.value),
    onKeyDown:event => {
      if (event.key === 'Enter') { event.preventDefault(); finish(true) }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false) }
    },
    onBlur:() => finish(true)});
  return h('h1',{className:'wb-site__heading'},
    h('button',{ref:button, type:'button', className:'wb-site__title', title:`${title} (rename)`, 'data-focus-home':'', 'data-site-title':'',
      onClick:() => { done.current = false; setDraft(title); setEditing(true) }},title));
}

export function HistoryPanel({rows, viewing, onPick, onClose, lead}) {
  return h('aside',{className:'wb-site__hist', 'aria-label':'History', 'data-site-history':''},
    h('div',{className:'wb-site__hist-head'},
      h('h2',{className:'wb-site__hist-title', tabIndex:-1, ref:lead},'History'),
      h(IconButton,{icon:'close', label:'Close History', onClick:onClose})),
    rows.length
      ? h('ol',{className:'wb-site__hist-list'},rows.map(row => h('li',{key:row.version},
          h('button',{type:'button', className:'wb-site__hist-row', 'data-site-ver':row.version, 'aria-current':(viewing ? viewing === row.version : row.current) ? 'true' : undefined,
            onClick:() => onPick(row.current ? null : row.version)},
            h('span',{className:'wb-site__hist-ver'},`Version ${row.version}`,row.current && h('span',{className:'wb-site__hist-tag'},'Current')),
            h('span',{className:'wb-site__hist-meta'},[row.createdAt ? fmtDate(row.createdAt,true) : null,row.size,row.restoredFrom ? `Restored from version ${row.restoredFrom}` : row.reason].filter(Boolean).join(' · '))))))
      : h('p',{className:'wb-site__hist-empty'},'No versions yet.'));
}

// When the site's data was fetched, for a site that stays current. Read when the site opens, when the window comes back,
// and once its next refresh is due; nothing asks in between. shown: the data the page on screen was drawn from.
// What the Paintings site may do with the bookcase: read which books there are and what they wear, and dress one.
const bookCovers = {
  async books() {
    const covers = globalThis.hermesWorkbench?.bookCovers, chosen = covers?.chosen() ?? {};
    return (await covers?.books() ?? []).map(({id, title, authors}) => ({id, title, authors, cover:chosen[id] ?? null}));
  },
  async cover({book, painting}) {
    const covers = globalThis.hermesWorkbench?.bookCovers;
    if (!(await covers?.books() ?? []).some(one => one.id === book)) throw Object.assign(Error('No such book.'),{code:'unavailable'});
    covers.set(book,painting);
  }
};
function useRefresh(drive, fileId, folder, broker, frameId) {
  const [status,setStatus] = useState(null), [shown,setShown] = useState(null);
  const latest = useRef(null), look = useRef(null), tries = useRef(0);
  look.current = async () => {
    const out = await drive.siteRead(fileId,REFRESH_FILE).then(value => parseRefresh(value?.text),() => undefined);
    if (out === undefined && latest.current) return;    // not reachable just now: what is known stays
    const newer = out && latest.current && out.at > latest.current.at;
    tries.current = !out || !latest.current || out.tried > latest.current.tried ? 0 : tries.current + 1;
    latest.current = out ?? null;
    if (newer && broker.current?.refreshed()) setShown(out.at);
    setStatus(out ? {...out} : null);
  };
  useEffect(() => {
    latest.current = null; setStatus(null);
    if (!folder) return;
    void look.current().then(() => setShown(latest.current?.at ?? null));
    const back = () => { if (latest.current && !document.hidden) void look.current() };
    window.addEventListener('focus',back); document.addEventListener('visibilitychange',back);
    return () => { window.removeEventListener('focus',back); document.removeEventListener('visibilitychange',back) };
  },[drive,fileId,folder]);
  useEffect(() => { setShown(latest.current?.at ?? null) },[frameId]);   // a page drawn again reads what is there now
  useEffect(() => {
    const wait = status && nextLook(status,Date.now() / 1000,tries.current);
    if (!wait) return;
    const timer = setTimeout(() => { if (!document.hidden) void look.current() },wait);
    return () => clearTimeout(timer);
  },[status]);
  return status && {...refreshLine(status,Date.now() / 1000,shown ?? status.at), newer:shown !== null && status.at > shown};
}

export function SiteView({fileId, rev = null, seed = null, inTab:ownTab = false}) {
  const app = useApp(), drive = useMemo(() => createDriveApi(app.api),[app.api]);
  const inPanel = app.place === 'panel', inTab = ownTab || inPanel, say = inPanel ? sayInChat : draftInChat;   // beside a chat, that chat is the one meant
  const [load,reload,setLoad] = useSiteFile(drive,fileId,seed,app);
  const [mode,setMode] = useState('preview');
  const [viewport,setViewportState] = useState(() => { const saved = app.ctx?.storage?.get?.(VIEWPORT_KEY,'full'); return isViewport(saved) ? saved : 'full' });
  const [frameKey,setFrameKey] = useState(0);
  const [draft,setDraft] = useState(null);
  const [previewText,setPreviewText] = useState(null);
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState(null);
  const [panel,setPanel] = useState(false);
  const [viewing,setViewing] = useState(() => (typeof rev === 'number' ? rev : null));
  const [past,setPast] = useState(null);
  const [confirm,setConfirm] = useState(null);
  // The folder this page belongs to: undefined until known, null for a page that stands alone.
  const folders = Boolean(app.caps?.has(CAP.driveSites));
  const [folder,setFolder] = useState(folders ? undefined : null);
  const [trail,setTrail] = useState([]);   // the folder's pages opened from the first one: [{path, search, hash, text}]
  const [live,setLive] = useState(NOTHING);   // what the site asks to read of the owner's accounts, and whether that is allowed
  const [liveOpen,setLiveOpen] = useState(false), [deciding,setDeciding] = useState(false), [leaving,setLeaving] = useState(null);
  const frameRef = useRef(null), nonces = useRef({id:null, nonce:null});
  const pointButton = useRef(null), historyButton = useRef(null), panelLead = useRef(null), editor = useRef(null);

  const file = load.phase === 'ready' ? load.file : null;
  useOpened(app,drive,file);
  const headText = load.phase === 'ready' ? load.text : '';
  const headVersion = file?.headVersion ?? 1;
  const title = file ? (file.title || file.filename || 'Untitled site') : 'Site';
  const canWrite = Boolean(file && !app.readOnly && file.editable !== false);
  const dirty = draft !== null && draft !== headText;
  const codeText = draft ?? headText;
  const dirtyRef = useRef(false), [said,setSaid] = useState('');
  dirtyRef.current = dirty;

  // A version named by the link or picked in History, other than the current one, is shown from its own text.
  const pastVersion = viewing !== null && viewing !== headVersion ? viewing : null;
  useEffect(() => {
    if (pastVersion === null) { setPast(null); return }
    let live = true;
    setPast({phase:'loading', version:pastVersion});
    drive.getFileRevision(fileId,pastVersion).then(out => {
      if (live) setPast({phase:'ready', version:pastVersion, text:typeof out?.text === 'string' ? out.text : '', createdAt:out?.createdAt ?? null});
    },problem => {
      if (!live) return;
      if (problem?.unreachable) { app.setDown(problem); return }
      setPast({phase:'missing', version:pastVersion});
    });
    return () => { live = false };
  },[drive,fileId,pastVersion]);

  useEffect(() => {
    if (!folders) return;
    let live = true;
    // What it asks for is known before it is shown: the frame depends on it. If that cannot be told, it is not shown.
    drive.site(fileId).then(async out => {
      const covers = out?.name === 'paintings' && (await loadIndex(app.ctx?.files)).length > 0;
      const asks = out && app.caps?.has(CAP.driveSitesLive) ? await drive.siteLive(fileId) : NOTHING;
      if (!live) return;
      setLive(asks); setLiveOpen(asks.asks.length > 0 && !asks.allowed); setFolder(out && {...out, covers});
    }).catch(() => { if (live) setFolder(null) });
    return () => { live = false };
  },[drive,fileId,folders]);
  const at = trail.at(-1) ?? null;
  const goTo = useRef(null);
  goTo.current = async page => {
    if (page.path === SITE_HOME) { Object.assign(place.current,{y:0, hash:''}); setTrail([]); setFrameKey(n => n + 1); return }
    try {
      const out = await drive.siteRead(fileId,page.path);
      setNotice(null);
      setTrail(list => [...list,{...page, text:out.text ?? ''}].slice(-50));
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setNotice({tone:'alert', text:`Couldn't open ${page.path}.`});
    }
  };
  // Where the page is scrolled to, and the tab it shows. A new version of it opens there; another page of the site opens at its top.
  const place = useRef(null), placeOf = `${trail.length}:${pastVersion}`;
  if (place.current?.at !== placeOf) place.current = {at:placeOf, y:0, hash:''};
  // One broker for each document shown: the frame's key (below) changes with everything that remounts it.
  const frameId = `${mode === 'code' ? 'code' : 'view'}:${frameKey}:${trail.length}:${mode === 'code' ? previewText : past?.version ?? `head${headVersion}`}`;
  const broker = useRef(null);
  useLayoutEffect(() => {
    if (!folder) return;
    return broker.current = serveSite(() => frameRef.current,{drive, fileId, actions:{
      go:page => void goTo.current(page), back:() => setTrail(list => list.slice(0,-1)),
      audio:createSiteAudio({drive, fileId, owner:() => JSON.stringify([app.host.state?.connectionId?.get() || 'local',app.host.state?.profile?.get()])}),
      ask:text => say(app.host,text), ...(live.asks.length ? {live:true} : {}), ...(folder.covers ? bookCovers : {}),
      open:url => { if (live.asks.length && !ownPlace(url)) setLeaving(url); else void app.ctx?.os?.openExternal?.(url) }}});
  },[drive,fileId,folder,frameId,live]);
  // The nonce of a site that reads accounts lasts as long as the document it is for.
  if (live.asks.length && nonces.current.id !== frameId) nonces.current = {id:frameId, nonce:crypto.randomUUID()};
  async function decide(allow) {
    setDeciding(true); setNotice(null);
    try {
      const out = await drive.siteLiveDecide(fileId,live.hash,allow);
      setLive(out); setLiveOpen(out.asks.length > 0 && !out.allowed && allow);
      setFrameKey(n => n + 1);     // the page starts again with what it may now read, or without it
      if (!allow) setNotice({tone:'status', text:'This site can no longer read your accounts.'});
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      if (problem?.code === 'stale_base') void drive.siteLive(fileId).then(out => { setLive(out); setFrameKey(n => n + 1) },() => {});
      setNotice({tone:'alert', text:problem?.message || "Couldn't save that."});
    } finally { setDeciding(false) }
  }

  const refreshed = useRefresh(drive,fileId,folder,broker,frameId);

  // The draft Hermes is working on (site-draft.mjs), over the published page. That page is not covered while it is in use.
  const follows = Boolean(folder && app.caps?.has(CAP.driveSitesDraft)), isPointing = useRef(false), release = useRef(null);
  const typed = useRef(false), looks = useRef(0), [held,setHeld] = useState(false);     // typed: words typed in the published page still stand there
  const drafts = useDrafts({drive, fileId, start:() => ({path:at?.path ?? SITE_HOME, search:at?.search ?? '', hash:place.current.hash || at?.hash || '', y:place.current.y}),
    inUse:() => isPointing.current || typed.current || Boolean(frameRef.current) && document.activeElement === frameRef.current});
  const onPage = mode === 'preview' && pastVersion === null, drafting = onPage && Boolean(drafts.now.shown), beforeNow = drafting && drafts.now.before;
  useEffect(() => {
    release.current = null; drafts.forget();
    if (!follows) return;
    let live = true;
    drive.siteDraft(fileId).then(out => { if (live && release.current === null) { release.current = out.release; drafts.take(out) } },() => {});
    return () => { live = false };
  },[drafts,follows]);
  // Covered, the published page is out of the keyboard's reach. Set on the element: the web view's frame takes no such prop back.
  useLayoutEffect(() => { if (frameRef.current) frameRef.current.inert = drafting && !beforeNow });
  useLayoutEffect(() => { typed.current = false; setHeld(false) },[frameId]);
  // Back from Code or an older version: what Hermes did meanwhile is looked at now.
  const wasOnPage = useRef(onPage);
  useEffect(() => { if (onPage && !wasOnPage.current) void look.current?.(); wasOnPage.current = onPage },[onPage]);
  const hold = on => {
    if (on && drafts.now.shown) frameRef.current?.contentWindow?.postMessage({hermesPlaceTo:drafts.now.shown.y},'*');
    drafts.hold(on);
  };
  const holdKey = on => event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); if (!event.repeat) hold(on) } };

  // Point (site-point.mjs): only at the current version as it is shown, and not at a site that reads accounts, whose
  // frame lets nothing in or out and whose words may be someone's mail.
  const [pointing,setPointing] = useState(false), canPoint = mode === 'preview' && pastVersion === null && live.asks.length === 0 && canDraftInChat(app.host) && !drafting;
  const stopPoint = () => { setPointing(false); queueMicrotask(() => pointButton.current?.focus()) };
  const pointed = usePoint({on:pointing && canPoint, frame:() => frameRef.current, frameId, stop:stopPoint});
  useEffect(() => { if (!canPoint) setPointing(false) },[canPoint]);
  isPointing.current = pointing;
  async function addPoint(point, note) {
    const draft = inPanel ? await Promise.resolve(app.host.composer.getDraft?.(null)).catch(() => null) : null;
    const words = pointWords({lead:editRequest(title,folder?.name ?? fileId), point, note, draft, where:{page:folder ? at?.path ?? SITE_HOME : null, width:frameRef.current?.clientWidth}});
    if (!(await say(app.host,words))) { setNotice({tone:'alert', text:"Couldn't reach the message box. Your words are still here."}); return false }
    setPointing(false);
    return true;
  }

  const startAt = useMemo(() => ({...place.current}),[frameId]);
  useEffect(() => {
    const hear = event => {
      if (!event.source || event.source !== frameRef.current?.contentWindow) return;
      if (Number.isFinite(event.data?.hermesPlace)) place.current.y = event.data.hermesPlace;
      if (typeof event.data?.hermesTyped === 'boolean') typed.current = event.data.hermesTyped;
      if (event.data?.hermesAddress !== undefined) place.current.hash = readAddress(event.data.hermesAddress);
    };
    window.addEventListener('message',hear);
    return () => window.removeEventListener('message',hear);
  },[]);

  // Hermes may have saved a new version: it takes the place of the one on screen, never of unsaved typing. A release can also
  // change only the files beside the page: its version is the same then, and the page is loaded again. Words typed in the page are not
  // reloaded away: then the new version is offered (anyway: it was asked for). Else there may be a draft. Only the newest look counts.
  const look = useRef(null), root = useRef(null);
  look.current = async (anyway = false) => {
    if (!file || saving || document.hidden || !root.current?.checkVisibility?.({visibilityProperty:true})) return;
    const mine = looks.current += 1;
    const [out,work] = await Promise.all([drive.getFile(fileId).catch(() => null),follows ? drive.siteDraft(fileId).catch(() => null) : null]);
    if (mine !== looks.current) return;
    const next = out?.file?.headVersion, newer = next > headVersion && typeof out.text === 'string';
    const released = Boolean(work) && release.current !== null && work.release !== release.current;
    if (!newer && !released) { if (work) { release.current = work.release; if (onPage) drafts.take(work) } return }
    if (!newer && dirtyRef.current) return;      // the page's own text is the same, so what is typed can still be saved
    if (dirtyRef.current) { setNotice({tone:'alert', text:`Version ${next} was saved while you were typing. Your text is still here: copy it, reload, and save again.`}); return }
    let pages = null;
    if (at) { const page = await drive.siteRead(fileId,at.path).catch(() => null); pages = page ? list => [...list.slice(0,-1),{...at, text:page.text ?? ''}] : () => [] }
    if (dirtyRef.current || mine !== looks.current) return;
    if (typed.current && onPage && !anyway) { drafts.drop(); setHeld(true); return }
    // It opens where the draft of it was.
    const drawn = drafts.now.shown;
    if (drawn && drawn.path === (at?.path ?? SITE_HOME)) Object.assign(place.current,{y:drawn.y, hash:drawn.hash});
    if (work) release.current = work.release;
    drafts.published(work);
    if (pages) setTrail(pages);
    if (newer) setLoad({phase:'ready', file:out.file, text:out.text, revisions:Array.isArray(out.revisions) ? out.revisions : []});
    else setFrameKey(n => n + 1);
    setSaid(newer ? `Updated to version ${next}.` : 'Updated.');
  };
  useEffect(() => {
    const now = () => look.current(), back = () => { if (!document.hidden) void look.current() };
    let first = true;
    const stop = onNews(now), seen = typeof IntersectionObserver === 'function' ? new IntersectionObserver(rows => { if (!first && rows.some(row => row.isIntersecting)) back(); first = false }) : null;
    if (root.current) seen?.observe(root.current);       // brought to the front again after something was saved behind it
    window.addEventListener('focus',back);
    return () => { stop(); seen?.disconnect(); window.removeEventListener('focus',back) };
  },[drive,fileId,Boolean(file) && folder !== undefined]);
  useEffect(() => { if (drafting) setSaid('Showing the draft Hermes is working on.') },[drafting]);

  // The saved text came back as the draft: nothing is unsaved any more.
  useEffect(() => { setDraft(value => (value !== null && value === headText ? null : value)) },[headText]);
  // The code preview follows the typing a moment after it stops, so the editor keeps its focus and place.
  useEffect(() => {
    if (mode !== 'code') return;
    const timer = setTimeout(() => setPreviewText(codeText),PREVIEW_DELAY);
    return () => clearTimeout(timer);
  },[codeText,mode]);
  useEffect(() => { if (mode === 'code') setPreviewText(codeText) },[mode]);
  // A status line clears itself; an alert stays until the next action.
  useEffect(() => {
    if (notice?.tone !== 'status') return;
    const timer = setTimeout(() => setNotice(null),5000);
    return () => clearTimeout(timer);
  },[notice]);

  const save = useCallback(async () => {
    if (!dirty || saving || !canWrite) return !dirty;
    setSaving(true); setNotice(null);
    try {
      const out = await drive.updateFile(fileId,{expectedVersion:headVersion, title, text:draft, reason:'edit'});
      const next = out?.file?.headVersion ?? out?.version ?? headVersion + 1;
      setNotice({tone:'status', text:`Saved as version ${next}.`});
      reload();
      return true;
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return false }
      setNotice({tone:'alert', text:problem?.code === 'stale_base' ? 'A newer version was saved elsewhere. Your text is still here: copy it, reload, and save again.' : problem?.message || "Couldn't save the site."});
      return false;
    } finally { setSaving(false) }
  },[dirty,saving,canWrite,drive,fileId,headVersion,title,draft]);
  // Moving elsewhere in Spaces saves the code first; a failed save keeps the view here with the text.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!dirty || !app.setLeaveGuard) return;
    app.setLeaveGuard(() => saveRef.current());
    return () => app.setLeaveGuard(null);
  },[dirty]);

  async function rename(next) {
    if (!canWrite) return;
    setNotice(null);
    try {
      await drive.updateFile(fileId,{expectedVersion:headVersion, title:next, text:headText, reason:'edit'});
      setNotice({tone:'status', text:`Renamed to “${next}”.`});
      reload();
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setNotice({tone:'alert', text:problem?.code === 'stale_base' ? 'A newer version was saved elsewhere. Reload, then rename it.' : problem?.message || "Couldn't rename the site."});
    }
  }

  async function restore(version) {
    setConfirm(null);
    if (!canWrite) return;
    setSaving(true); setNotice(null);
    try {
      const out = await drive.restoreFileVersion(fileId,{version, expectedVersion:headVersion});
      const next = out?.headVersion ?? out?.file?.headVersion ?? headVersion + 1;
      setViewing(null);
      setNotice({tone:'status', text:`Restored version ${version} as version ${next}.`});
      reload();
      // The strip that held Restore is gone: focus goes to the History list, where the new version shows.
      setTimeout(() => (panelLead.current ?? historyButton.current)?.focus(),0);
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setNotice({tone:'alert', text:problem?.code === 'stale_base' ? 'A newer version was saved elsewhere. Reload, then restore it.' : problem?.message || "Couldn't restore that version."});
    } finally { setSaving(false) }
  }

  async function sendToChat() {
    setNotice(null);
    const out = await continueInChat(app.host,{subject:{kind:'file', id:fileId, revision:`v${headVersion}`, title, label:`v${headVersion}`}});
    if (!out.ok) setNotice({tone:'alert', text:"Couldn't attach this site to a new chat."});
  }

  // A chat that knows which site is meant: skills/meadows-sites opens it by this name. The change itself is typed by hand.
  async function editWithHermes() {
    setNotice(null);
    if (!(await say(app.host,editRequest(title,folder?.name ?? fileId),{mode:'inline'}))) setNotice({tone:'alert', text:"Couldn't open a new chat."});
  }

  const pickMode = next => {
    if (next === mode) return;
    if (next === 'code') setViewing(null);
    setTrail([]);
    setMode(next);
    if (next === 'code') queueMicrotask(() => editor.current?.focus());
  };
  const pickViewport = next => { setViewportState(next); try { app.ctx?.storage?.set?.(VIEWPORT_KEY,next) } catch { /* storage unavailable */ } };
  const openPanel = () => {
    setPanel(open => !open);
    if (!panel) queueMicrotask(() => panelLead.current?.focus());
  };
  const closePanel = () => { setPanel(false); setViewing(null); queueMicrotask(() => historyButton.current?.focus()) };
  const pickVersion = version => { setTrail([]); setViewing(version); if (version !== null) setMode('preview') };
  const back = () => app.go(buildDriveRoute({folder:file?.folderId ?? null, kind:'site'}));

  const key = event => {
    if (event.defaultPrevented) return;
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's' && (mode === 'code' || dirty)) { event.preventDefault(); void save(); return }
    if (event.key !== 'Escape' || confirm) return;
    if (pointing) { event.preventDefault(); stopPoint(); return }
    if (panel) { event.preventDefault(); closePanel(); return }
    // Back to Preview, unless there is unsaved typing in the editor: Escape there never risks the work.
    if (mode === 'code' && !dirty) { event.preventDefault(); setMode('preview') }
  };

  if (load.phase === 'loading' || (file && folder === undefined)) return h('div',{className:'wb-site', 'data-site-view':fileId},h('p',{className:'wb-site__state', role:'status'},'Opening site…'));
  if (!file) return h('div',{className:'wb-site', 'data-site-view':fileId},
    h('p',{className:'wb-site__state', role:'alert'},
      h('span',null,load.phase === 'missing' ? 'This site is unavailable.' : "Couldn't open this site."),
      load.phase === 'error' && h('button',{type:'button', className:'wb-btn', onClick:reload},'Retry'),
      !inTab && h('button',{type:'button', className:'wb-btn', onClick:back},'Open Sites')));

  const width = viewportWidth(viewport);
  const showing = past?.phase === 'ready' ? past.text : codeText;
  const frameStyle = width ? {width:`${width}px`} : undefined;
  // A folder site is remounted for each document, so each gets its own port; a page alone keeps its frame.
  const frame = (text, which, frameTitle) => (String(text ?? '').trim()
    ? h(SiteFrame,{...siteFrameProps(text,frameTitle,folder ? {path:at?.path ?? SITE_HOME, search:at?.search ?? '', ...(which === 'view' && startAt.hash ? {hash:startAt.hash, kept:true} : {hash:at?.hash ?? ''}), readOnly:false, ...(live.asks.length ? {nonce:nonces.current.nonce} : {})} : null,which === 'view' ? startAt.y : null), frameRef,
        key:folder ? frameId : `${which}:${frameKey}:${which === 'view' ? (past?.version ?? 'head') : ''}`, className:'wb-site__frame',
        style:pageColor(text) ? {...frameStyle, background:pageColor(text)} : frameStyle, 'data-site-frame':which})
    : h('p',{className:'wb-site__state'},'This site is empty.'));
  const stage = (children, which) => h('div',{className:'wb-site__stage', 'data-viewport':viewport, 'data-stage':which},children);
  const canTab = !inTab && Boolean(app.siteTabs?.supported?.()), canBeside = !inPanel && Boolean(app.panel?.supported?.());
  const beside = async () => { if (dirty && !(await save())) return; if (app.panel.open({kind:'file', id:fileId, title})) { if (ownTab) app.closeTab?.(); else back() } };
  const canChat = canContinueInChat(app.host);
  const status = [SITE_LABEL,`v${past?.phase === 'ready' ? past.version : headVersion}`,saving ? 'Saving…' : dirty ? 'Unsaved' : null].filter(Boolean).join(' · ');

  let body;
  if (pastVersion !== null && past?.phase !== 'ready') {
    body = h('p',{className:'wb-site__state', role:past?.phase === 'missing' ? 'alert' : 'status'},past?.phase === 'missing' ? 'This version is unavailable.' : 'Opening this version…');
  } else if (mode === 'code') {
    body = h('div',{className:'wb-site__split', 'data-site-code':''},
      h('label',{className:'wb-sr', htmlFor:`wb-site-code-${fileId}`},`HTML of ${title}`),
      h('textarea',{id:`wb-site-code-${fileId}`, ref:editor, className:'wb-site__code', value:codeText, readOnly:!canWrite, spellCheck:false, autoCapitalize:'off', autoCorrect:'off',
        'data-site-editor':'', onChange:event => setDraft(event.target.value)}),
      stage(frame(previewText ?? codeText,'code',`Preview of ${title}`),'code'));
  } else {
    body = stage([frame(at ? at.text : showing,'view',title),
      pastVersion === null && h(DraftLayers,{key:'drafts', drafts, drive, fileId, title, frameStyle, viewport,
        actions:{ask:text => say(app.host,text), open:url => void app.ctx?.os?.openExternal?.(url)}})],'view');
  }

  return h('div',{ref:root, className:'wb-site', 'data-site-view':fileId, 'data-head':headVersion, 'data-mode':mode, 'data-viewport':viewport, 'data-in-tab':inTab ? '' : undefined, onKeyDown:key},
    h('p',{className:'wb-sr', role:'status', 'data-site-said':''},said),
    h('div',{className:'wb-site__bar', 'data-site-bar':''},
      h('div',{className:'wb-site__lead'},
        !inTab && h(IconButton,{icon:'back', label:'Back to Sites', 'data-site-back':'', onClick:back}),
        h(SiteTitle,{key:title, title, canRename:canWrite && !dirty, onRename:next => void rename(next)}),
        drafting ? h('span',{className:'wb-site__draft', 'data-site-draft':'', title:'Hermes is still working on it. Nothing done here is saved until it is published.'},beforeNow ? 'Before' : 'Draft')
        : h('span',{className:'wb-site__meta', 'data-site-status':'', 'data-current':refreshed && !dirty && !saving && past?.phase !== 'ready' ? '' : undefined,
          title:refreshed?.title},refreshed && !dirty && !saving && past?.phase !== 'ready' ? h('span',{'data-site-refreshed':refreshed.bad ? 'bad' : 'ok'},refreshed.text) : status),
        onPage && held && h('button',{type:'button', className:'wb-btn wb-site__offer', 'data-site-show-new':'', title:'It takes the place of this page, and of what is typed in it', onClick:() => void look.current(true)},'Show new version'),
        onPage && !held && drafts.now.waiting && h('button',{type:'button', className:'wb-btn wb-site__offer', 'data-site-show-draft':'', onClick:() => drafts.show()},'Show draft'),
        !drafting && refreshed?.newer && h('button',{type:'button', className:'wb-btn wb-site__newer', 'data-site-newer':'', onClick:() => setFrameKey(n => n + 1)},'Show new data')),
      h('div',{className:'wb-site__mid'},
        h(Segmented,{label:'Show', data:'data-site-mode', value:mode, onPick:pickMode, options:[{id:'preview', label:'Preview'},{id:'code', label:'Code'}]}),
        h(Segmented,{label:'Width', data:'data-site-width', value:viewport, onPick:pickViewport,
          options:VIEWPORTS.map(row => ({id:row.id, label:row.label, title:row.width ? `${row.label}, ${row.width} px wide` : 'Full width'}))})),
      h('div',{className:'wb-site__acts'},
        (drafting ? drafts.now.shown.trail.length > 0 : at) && h(IconButton,{icon:'back', label:'Previous page', title:'Previous page of this site', 'data-site-page-back':'', onClick:() => (drafting ? drafts.back() : setTrail(list => list.slice(0,-1)))}),
        dirty && canWrite && h('button',{type:'button', className:'wb-btn wb-site__discard', disabled:saving, onClick:() => setDraft(null)},'Discard'),
        dirty && canWrite && h('button',{type:'button', className:'wb-btn wb-btn--go wb-site__save', disabled:saving, 'data-site-save':'', onClick:() => void save()},saving ? 'Saving…' : 'Save'),
        !dirty && canDraftInChat(app.host) && h('button',{type:'button', className:'wb-btn wb-site__edit', title:inPanel ? 'Say what to change, in this chat (nothing is sent)' : 'Say what to change in a new chat (nothing is sent)', 'data-site-edit':'', 'aria-label':'Edit with Hermes', onClick:() => void editWithHermes()},'Edit',h('span',{className:'wb-site__edit-who'},' with Hermes')),
        drafting && h(IconButton,{icon:'before', label:'Hold to see it before', 'data-site-before':'', 'aria-pressed':beforeNow,
          onPointerDown:event => { event.currentTarget.setPointerCapture(event.pointerId); hold(true) }, onPointerUp:() => hold(false), onPointerCancel:() => hold(false), onBlur:() => hold(false),
          onKeyDown:holdKey(true), onKeyUp:holdKey(false), onContextMenu:event => event.preventDefault()}),
        canPoint && h(IconButton,{icon:'point', label:'Point', title:'Point at what should change', ref:pointButton, 'aria-pressed':pointing, 'data-site-point':'', onClick:() => setPointing(on => !on)}),
        live.asks.length > 0 && h(IconButton,{icon:'link', label:live.allowed ? 'What this site can read' : 'This site asks to read your accounts', 'aria-pressed':liveOpen, 'data-site-live-toggle':'', onClick:() => setLiveOpen(open => !open)}),
        h(IconButton,{icon:'retry', label:'Reload', title:'Reload the page', 'data-site-reload':'', onClick:() => { drafts.drop(); setFrameKey(n => n + 1) }}),
        canTab && h(IconButton,{icon:'open', label:'Open in tab', title:'Open in its own tab', className:'wb-site__act--tab', 'data-site-tab':'', onClick:() => app.siteTabs.open({file:fileId, title})}),
        canBeside && h(IconButton,{icon:'beside', label:'Open in the side panel', title:'Open beside the chat', 'data-site-beside':'', onClick:() => void beside()}),
        inPanel && app.openFull && h(IconButton,{icon:'open', label:'Open full size', title:'Open full size', 'data-site-full':'', onClick:async () => { if (!dirty || await save()) app.openFull(title) }}),
        h(IconButton,{icon:'history', label:'History', ref:historyButton, 'aria-pressed':panel, 'data-site-history-toggle':'', onClick:openPanel}),
        h(IconButton,{icon:'download', label:'Download', title:'Download the HTML file', className:'wb-site__act--download', 'data-site-download':'', onClick:() => download(siteFileName(file),past?.phase === 'ready' ? past.text : headText)}),
        canChat && h(IconButton,{icon:'toChat', label:'Send to chat', title:'Attach to a new chat (nothing is sent)', className:'wb-site__act--chat', 'data-site-chat':'', onClick:() => void sendToChat()}))),

    past?.phase === 'ready' && h('div',{className:'wb-site__strip', role:'group', 'aria-label':'Older version', 'data-site-past':past.version},
      h('span',{className:'wb-site__strip-text'},`Viewing version ${past.version}${past.createdAt ? ` from ${fmtDate(past.createdAt,true)}` : ''}. The current version is ${headVersion}.`),
      canWrite && h('button',{type:'button', className:'wb-btn', disabled:saving, 'data-site-restore':'', onClick:() => setConfirm({version:past.version})},'Restore this version'),
      h('button',{type:'button', className:'wb-btn', onClick:() => setViewing(null)},'Back to current')),
    // The same, where the bar has no room for it.
    (refreshed?.bad || refreshed?.newer) && past?.phase !== 'ready' && h('div',{className:'wb-site__strip wb-site__stale', 'data-site-stale':'', title:refreshed.title},
      h('span',null,refreshed.text),refreshed.newer && h('button',{type:'button', className:'wb-btn', onClick:() => setFrameKey(n => n + 1)},'Show new data')),
    drafting && drafts.now.refused && h('div',{className:'wb-site__strip', role:'status', 'data-site-not-saved':''},h('span',null,NOT_SAVED),
      h('button',{type:'button', className:'wb-btn', onClick:() => drafts.leave()},'Show published')),
    notice && h('p',{className:'wb-site__strip wb-site__note', role:notice.tone === 'alert' ? 'alert' : 'status', 'data-site-notice':''},notice.text),

    liveOpen && live.asks.length > 0 && h(LivePanel,{title, live, busy:deciding || app.readOnly, onAllow:() => void decide(true), onStop:() => void decide(false), onLater:() => setLiveOpen(false),
      openLink:url => void app.ctx?.os?.openExternal?.(url)}),

    h('div',{className:'wb-site__body'},
      body,
      pointing && canPoint && h(PointLayer,{...pointed, frame:() => frameRef.current, onAdd:addPoint, onStop:stopPoint}),
      panel && h(HistoryPanel,{rows:revisionRows(load.revisions,headVersion), viewing:past?.version ?? null, onPick:pickVersion, onClose:closePanel, lead:panelLead})),

    leaving && h(Dialog,{title:'Open this address?', onClose:() => setLeaving(null)},
      h('p',{className:'wb-dialog__text'},'This site can read your accounts, and an address can carry something it read. Open it only if you expected it.'),
      h('p',{className:'wb-dialog__text wb-site__address', 'data-site-address':''},leaving),
      h('div',{className:'wb-dialog__acts'},
        h('button',{type:'button', className:'wb-btn', 'data-autofocus':'', onClick:() => setLeaving(null)},'Cancel'),
        h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-site-leave':'', onClick:() => { const url = leaving; setLeaving(null); void app.ctx?.os?.openExternal?.(url) }},'Open'))),
    confirm && h(Dialog,{title:`Restore version ${confirm.version}?`, onClose:() => setConfirm(null)},
      h('p',{className:'wb-dialog__text'},`Version ${confirm.version} will be saved again as version ${headVersion + 1}. Nothing is lost: the current version stays in History.`),
      h('div',{className:'wb-dialog__acts'},
        h('button',{type:'button', className:'wb-btn', onClick:() => setConfirm(null)},'Cancel'),
        h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-autofocus':'', 'data-site-restore-confirm':'', onClick:() => void restore(confirm.version)},'Restore'))));
}

// A site in its own tab (site-tabs.mjs). It asks the backend what it offers, as Spaces does, and draws the same view
// without the back control or "Open in tab". A tab opened on one connection says so on another.
// extra: what the view is given besides (the side panel's own controls). view: what it draws, a site when left out.
export function SiteTab({ctx, api, host, tab, extra = null, view = null, label = 'Site'}) {
  const root = useRef(null), [inline,setInline] = useState(false), [epoch,setEpoch] = useState(() => api.epoch());
  useLayoutEffect(() => {
    const node = root.current, doc = node?.ownerDocument;
    if (!node || !doc?.head || node.getRootNode?.() !== doc) { setInline(true); return }
    return retainStyle(doc);
  },[]);
  useEffect(() => api.onOwnerChange(setEpoch),[api]);
  const elsewhere = api.ownerOk() && ownerKey(api.owner()) !== tab.owner;
  return h('section',{ref:root, className:'wb', 'aria-label':label, 'data-owner-ok':ownerOk(host), 'data-site-tab-pane':tab.fileId ?? tab.pageId},inline && h('style',null,css),
    elsewhere ? h('p',{className:'wb-site__state'},`This ${label.toLowerCase()} is in the Artifacts of another connection.`)
      : h(SiteTabGate,{key:epoch, ctx, api, host, fileId:tab.fileId, extra, view, label}));
}

function SiteTabGate({ctx, api, host, fileId, extra, view, label}) {
  const [offer,setOffer] = useState(null), [down,setDown] = useState(false), [attempt,setAttempt] = useState(0);
  const guard = useRef(null);
  useEffect(() => {
    let live = true;
    setDown(false);
    if (!api.ownerOk()) { setDown(true); return }
    api.get('/capabilities',{include:'drive'}).then(out => { if (live) setOffer(negotiate(out)) },() => { if (live) setDown(true) });
    return () => { live = false };
  },[attempt]);
  const app = useMemo(() => ({
    ctx, host, api, caps:offer?.caps ?? new Set(), routeFor:routeForNode, readOnly:offer ? offer.mode !== 'write' : true, can:name => Boolean(offer?.caps?.has(name)),
    setDown:() => setDown(true), setLeaveGuard:fn => { guard.current = fn },
    async go(path, options = {}) { if (!options.force && guard.current && !(await guard.current())) return; host.navigate(path) },
    showBook() {}, created() {}, takeIntent:() => false, siteTabs:null, ...extra?.({go:path => host.navigate(path), guard})
  }),[ctx,host,api,offer,extra]);
  if (down) return h('p',{className:'wb-site__state', role:'alert'},h('span',null,`This ${label.toLowerCase()} isn't available on this connection.`),
    h('button',{type:'button', className:'wb-btn', onClick:() => setAttempt(n => n + 1)},'Retry'));
  if (!offer) return h('p',{className:'wb-site__state', role:'status'},`Opening ${label.toLowerCase()}…`);
  return h(App.Provider,{value:app},h('div',{className:'wb__scroll'},view ? view() : h(SiteView,{fileId, inTab:true})));
}
