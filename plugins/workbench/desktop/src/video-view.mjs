// A film in Artifacts (/drive?file=<fl_>): the player on the page's own background, what is being rendered under it, and its
// versions. The film streams from disk (video-state.mjs). It asks once a second only while a render runs and this is on
// screen; otherwise it looks when a Hermes tool starts or ends and when the window comes back.
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canDraftInChat, draftInChat, sayInChat } from './chat.mjs';
import { createDriveApi } from './drive-api.mjs';
import { newsArrived, onNews, onToolStart } from './drive-news.mjs';
import { IconButton } from './icons.mjs';
import { buildDriveRoute } from './route.mjs';
import { HistoryPanel } from './site-view.mjs';
import { revisionRows } from './sites.mjs';
import { fmtDate, useApp } from './ui.mjs';
import { LOOKS_AFTER_START, VIDEOS_KIND, clock, filmRequest, renderLine, sameMoment, swapNow, versionRows, videoSource } from './video-state.mjs';

const EVERY = 1000;
const jpeg = data => (data ? `data:image/jpeg;base64,${data}` : null);

// The render going on, its newest frame, and which version is the current one.
function useRender(drive, fileId, root) {
  const [now,setNow] = useState({render:null, head:null}), [frame,setFrame] = useState(null);
  const seen = useRef({busy:false, again:false, frame:null}), look = useRef(() => {});
  const running = now.render?.state === 'running';
  look.current = async () => {
    const s = seen.current;
    if (s.busy) { s.again = true; return }
    s.busy = true;
    try {
      const out = await drive.videoRender(fileId);
      if (s.gone) return;
      const render = out?.render ?? null;
      setNow({render, head:out?.headVersion ?? null});
      const mark = render?.frame ? `${render.id}/${render.frame}/${render.done}` : null;
      if (!render) { s.frame = null; setFrame(null) }
      else if (mark && mark !== s.frame) {
        const shown = await drive.videoFrame(fileId).catch(() => null);      // the only one may still be being written
        if (!s.gone && shown?.data) { s.frame = mark; setFrame({src:jpeg(shown.data), index:shown.index, render:render.id}) }
      }
    } catch { /* the next look tries again; the film itself is not affected */ }
    finally { s.busy = false; if (s.again && !s.gone) { s.again = false; void look.current() } }
  };
  const onScreen = () => !document.hidden && root.current?.checkVisibility?.({visibilityProperty:true}) !== false;
  useEffect(() => {
    const s = seen.current; s.gone = false;
    const ask = () => { if (onScreen()) void look.current() };
    let later = [];
    const started = () => { later.forEach(clearTimeout); later = LOOKS_AFTER_START.map(wait => setTimeout(ask,wait)) };
    ask();
    // A tool that ends at once may have left a render starting in the background: the looks after it are kept.
    const stops = [onNews(ask),onToolStart(started)];
    window.addEventListener('focus',ask); document.addEventListener('visibilitychange',ask);
    return () => { s.gone = true; later.forEach(clearTimeout); stops.forEach(stop => stop()); window.removeEventListener('focus',ask); document.removeEventListener('visibilitychange',ask) };
  },[drive,fileId]);
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => { if (onScreen()) void look.current() },EVERY);
    return () => clearInterval(timer);
  },[running]);
  return {render:now.render, head:now.head, frame:now.render && frame?.render === now.render.id ? frame : null, look:() => look.current()};
}

// onUnplayable: it is no film this app can play, and is better shown as the file it is.
export function VideoView({fileId, rev = null, file, revisions, reload, onUnplayable}) {
  const app = useApp(), drive = useMemo(() => createDriveApi(app.api),[app.api]);
  const inPanel = app.place === 'panel', headVersion = file.headVersion ?? 1, title = file.title || file.filename || 'Untitled film';
  const [shown,setShown] = useState(null);            // the version on the stage: its facts and where it plays from
  const [next,setNext] = useState(null);              // a newer one, waiting for a pause
  const [trouble,setTrouble] = useState(null), [notice,setNotice] = useState(null), [saving,setSaving] = useState(false);
  const [panel,setPanel] = useState(false), [frameUp,setFrameUp] = useState(false), [failedPlay,setFailedPlay] = useState(false);
  const [viewing,setViewing] = useState(() => (typeof rev === 'number' && rev !== headVersion ? rev : null));
  const root = useRef(null), player = useRef(null), moment = useRef(0), onward = useRef(false), held = useRef(null), earlier = useRef(false), lead = useRef(null), historyButton = useRef(null);
  const live = useRender(drive,fileId,root);

  const fetchVersion = useCallback(async version => {
    const about = await drive.video(fileId,version);
    const state = app.host?.state;
    return {...about, src:await videoSource(about.path,{connectionId:state?.connectionId?.get?.() ?? 'local', profile:state?.profile?.get?.() ?? 'default'})};
  },[drive,fileId]);

  const show = useCallback(about => {
    const el = player.current;
    moment.current = el && el.readyState ? el.currentTime : moment.current;
    onward.current = Boolean(el && !el.paused && !el.ended);      // a new source stops the player; it goes on if it was going
    // The frame on screen stays until the new version has drawn its own.
    const hold = held.current;
    if (el?.readyState >= 2 && hold) { hold.width = el.videoWidth; hold.height = el.videoHeight; hold.getContext('2d').drawImage(el,0,0); hold.hidden = false }
    setNext(null); setTrouble(null); setFailedPlay(false); setShown(about);
  },[]);

  // Which version should be on the stage: the one picked, else the current one, wherever the news of it came from.
  const wanted = viewing ?? Math.max(headVersion,live.head ?? 0), stage = useRef(null);
  stage.current = shown;
  useEffect(() => {
    if (stage.current?.version === wanted) { setNext(null); return undefined }
    let here = true;
    fetchVersion(wanted).then(about => {
      if (!here) return;
      const el = player.current, playing = Boolean(el && !el.paused && !el.ended);
      // Leaving an earlier version is done on purpose, so it does not wait for a pause.
      if (!stage.current || viewing !== null || earlier.current || swapNow({playing})) { earlier.current = viewing !== null; show(about) } else setNext(about);
    },problem => {
      if (!here) return;
      if (problem?.unreachable) { app.setDown(problem); return }
      if (problem?.code === 'invalid_input' && !stage.current) { onUnplayable?.(); return }
      setTrouble(problem?.code === 'missing_revision' ? 'This version is unavailable.' : problem?.message || "Couldn't open this film.");
    });
    return () => { here = false };
  },[wanted,viewing,fetchVersion]);
  // The list of versions and the name in the bar come from the file view; it is told when there is a newer one.
  useEffect(() => { if (live.head && live.head > headVersion) { reload(); newsArrived() } },[live.head,headVersion]);      // so are the lists beside it

  const line = renderLine(live.render), empty = Boolean(shown?.empty), frame = live.frame, up = Boolean(frame && (frameUp || empty));
  useEffect(() => { if (up) player.current?.pause() },[up]);
  useEffect(() => { if (!live.render) setFrameUp(false) },[live.render?.id]);

  const release = event => { if (held.current && !event.currentTarget.seeking) held.current.hidden = true };
  const closePanel = () => { setPanel(false); setViewing(null); queueMicrotask(() => historyButton.current?.focus()) };
  const back = () => app.go(buildDriveRoute({folder:file.folderId ?? null, kind:VIDEOS_KIND}));
  async function edit() {
    setNotice(null);
    player.current?.pause();
    const say = inPanel ? sayInChat : draftInChat;
    if (!(await say(app.host,filmRequest(title,fileId,empty ? 0 : player.current?.currentTime),{mode:'inline'}))) setNotice({tone:'alert', text:"Couldn't open a chat."});
  }
  async function restore() {
    setSaving(true); setNotice(null);
    try {
      const out = await drive.restoreFileVersion(fileId,{version:viewing, expectedVersion:headVersion});
      setNotice({tone:'status', text:`Version ${viewing} is current again, as version ${out?.version ?? headVersion + 1}.`});
      setViewing(null); reload(); live.look();
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setNotice({tone:'alert', text:problem?.message || "Couldn't restore that version."});
    } finally { setSaving(false) }
  }

  const past = viewing !== null && shown?.version === viewing;
  const meta = shown && [empty ? null : clock(shown.duration),`${shown.width} × ${shown.height}`,`v${shown.version}`].filter(Boolean).join(' · ');
  const canBeside = !inPanel && Boolean(app.panel?.supported?.());
  return h('div',{ref:root, className:'wb-site wb-film', 'data-video-view':fileId, 'data-head':headVersion, 'data-showing':shown?.version,
    onKeyDown:event => { if (event.key === 'Escape' && !event.defaultPrevented && panel && !document.fullscreenElement) { event.preventDefault(); closePanel() } }},
    h('div',{className:'wb-site__bar'},
      h('div',{className:'wb-site__lead'},
        !inPanel && h(IconButton,{icon:'back', label:'Back to Videos', 'data-video-back':'', onClick:back}),
        h('h1',{className:'wb-site__heading'},h('span',{className:'wb-site__title', tabIndex:-1, 'data-focus-home':''},title)),
        shown?.draft && !empty && h('span',{className:'wb-tag', 'data-video-draft':'', title:'A quick version. It goes when the final one is saved.'},'Draft'),
        meta && h('span',{className:'wb-site__meta', 'data-video-meta':''},meta)),
      h('div',{className:'wb-site__mid'}),
      h('div',{className:'wb-site__acts'},
        canDraftInChat(app.host) && h('button',{type:'button', className:'wb-btn wb-site__edit', 'aria-label':'Edit with Hermes', title:inPanel ? 'Say what to change, in this chat (nothing is sent)' : 'Say what to change in a new chat (nothing is sent)', 'data-video-edit':'', onClick:() => void edit()},
          'Edit',h('span',{className:'wb-site__edit-who'},' with Hermes')),
        canBeside && h(IconButton,{icon:'beside', label:'Open in the side panel', title:'Open beside the chat', 'data-video-beside':'', onClick:() => { player.current?.pause(); if (app.panel.open({kind:'file', id:fileId, title})) back() }}),
        inPanel && h(IconButton,{icon:'open', label:'Open full size', 'data-video-full':'', onClick:() => { player.current?.pause(); void app.go(buildDriveRoute({file:fileId})); app.panel?.close?.('file',fileId) }}),
        h(IconButton,{icon:'history', label:'History', ref:historyButton, 'aria-pressed':panel, 'data-video-history':'', onClick:() => { if (panel) closePanel(); else { setPanel(true); queueMicrotask(() => lead.current?.focus()) } }}))),

    past && h('div',{className:'wb-site__strip', role:'group', 'aria-label':'Older version', 'data-video-past':viewing},
      h('span',{className:'wb-site__strip-text'},`Viewing version ${viewing}. The current version is ${headVersion}.`),
      !app.readOnly && h('button',{type:'button', className:'wb-btn', disabled:saving, 'data-video-restore':'', onClick:() => void restore()},saving ? 'Restoring…' : 'Restore this version'),
      h('button',{type:'button', className:'wb-btn', onClick:() => setViewing(null)},'Back to current')),
    notice && h('p',{className:'wb-site__strip wb-site__note', role:notice.tone === 'alert' ? 'alert' : 'status', 'data-video-notice':''},notice.text),

    h('div',{className:'wb-site__body'},
      h('div',{className:'wb-film__main'},
        h('div',{className:'wb-film__stage', 'data-up':up ? 'frame' : 'film', style:shown ? {'--film':shown.width / shown.height} : undefined},
          shown && !empty && h('video',{ref:player, className:'wb-film__video', src:shown.src, poster:jpeg(shown.poster) ?? undefined, controls:true, playsInline:true, preload:'metadata', hidden:up, 'aria-label':title, 'data-video-player':'',
            onLoadedMetadata:event => { if (moment.current > 0) event.currentTarget.currentTime = sameMoment(moment.current,event.currentTarget.duration); if (onward.current) { onward.current = false; void event.currentTarget.play().catch(() => {}) } },
            onPause:() => { if (next) show(next) }, onEnded:() => { if (next) show(next) }, onLoadedData:release, onSeeked:release, onError:() => { if (held.current) held.current.hidden = true; setFailedPlay(true) }}),
          h('canvas',{ref:held, className:'wb-film__video wb-film__held', hidden:true, 'aria-hidden':'true'}),
          up && h('img',{className:'wb-film__video', src:frame.src, alt:`Frame ${frame.index}, just rendered`, draggable:false, 'data-video-frame':frame.index}),
          !up && empty && h('p',{className:'wb-site__state', role:'status'},line && !line.bad ? 'The first frame will show here.' : 'Nothing has been rendered yet.'),
          !up && trouble && !shown && h('p',{className:'wb-site__state', role:'alert'},trouble),
          !shown && !trouble && h('p',{className:'wb-site__state', role:'status'},'Opening film…'),
          failedPlay && !up && h('p',{className:'wb-film__fault', role:'alert', 'data-video-fault':''},"This film couldn't be played here.")),
        trouble && shown && h('p',{className:'wb-film__note', role:'alert'},trouble),
        next && h('div',{className:'wb-film__strip', role:'status', 'data-video-next':next.version},
          h('span',{className:'wb-film__words'},h('strong',null,next.draft ? `A draft of version ${next.version} is ready` : `Version ${next.version} is ready`),h('span',null,'It takes over when you pause.')),
          h('button',{type:'button', className:'wb-btn', 'data-video-show-next':'', onClick:() => show(next)},'Show it now')),
        line && h('div',{className:'wb-film__strip', 'data-video-render':live.render.state, 'data-bad':line.bad ? '' : undefined},
          frame && !empty && h('button',{type:'button', className:'wb-film__peek', 'aria-pressed':up, 'aria-label':up ? 'Back to the film' : 'Look at the newest frame', title:up ? 'Back to the film' : 'Look at the newest frame', 'data-video-peek':'', onClick:() => setFrameUp(on => !on)},
            h('img',{src:up ? jpeg(shown?.poster) ?? frame.src : frame.src, alt:'', draggable:false})),
          h('span',{className:'wb-film__words'},h('strong',{role:'status'},line.title),line.detail && h('span',{'data-video-count':''},line.detail)),
          line.share !== null && h('span',{className:'wb-film__line', role:'progressbar', 'aria-label':'Rendered', 'aria-valuemin':0, 'aria-valuemax':100, 'aria-valuenow':Math.round(line.share * 100)},
            h('span',{style:{transform:`scaleX(${line.share})`}})))),
      panel && h(HistoryPanel,{rows:versionRows(revisionRows(revisions,headVersion),revisions), viewing, onPick:setViewing, onClose:closePanel, lead})));
}
