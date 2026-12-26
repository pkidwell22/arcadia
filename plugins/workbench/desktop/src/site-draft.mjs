// The draft of a site: what Hermes has changed in its working folder and not published yet, shown over the published page
// while it works. The app only looks, at the moments it already looks for a new version (drive-news.mjs): Hermes is told
// nothing and waits for nothing. The published page stays loaded underneath, so Before only uncovers it, and what is typed
// in it is never lost. A draft is loaded out of sight first and shown once it has drawn without an error (site-script.mjs
// says so), so a half-finished step leaves the last good page where it is.
import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SITE_HOME, pageColor, serveSite } from './site-broker.mjs';
import { NOT_SAVED, createDrafts, readAddress } from './site-draft-state.mjs';
import { SiteFrame } from './site-frame.mjs';
import { siteFrameProps } from './sites.mjs';

const refuse = () => Promise.reject(Object.assign(Error(NOT_SAVED),{code:'read_only'}));

export function useDrafts({drive, fileId, start, inUse}) {
  const [,redraw] = useState(0), latest = useRef(null);
  latest.current = {start, inUse};
  const drafts = useMemo(() => createDrafts({read:path => drive.siteRead(fileId,path,true), start:() => latest.current.start(), inUse:() => latest.current.inUse(), changed:() => redraw(n => n + 1)}),[drive,fileId]);
  useEffect(() => () => drafts.stop(),[drafts]);
  return drafts;
}

// actions: what a click in a draft may do besides moving about in it, {ask, open}.
export function DraftLayers({drafts, drive, fileId, title, frameStyle, viewport, actions}) {
  const frames = useRef(new Map());
  const lent = useMemo(() => ({
    ...drive, siteRead:(id, path) => drive.siteRead(id,path,true),
    // Nothing of a draft is kept. Said aloud only when the person did something, not when the page saves by itself.
    siteSave() { if (globalThis.navigator?.userActivation?.isActive !== false) drafts.refused(); return refuse() }
  }),[drive,drafts]);
  // Who had the keyboard in the last draft has it in the next one.
  const shown = drafts.now.shown, had = useRef(false);
  const focused = [...frames.current.values()].includes(document.activeElement);
  if (focused) had.current = true; else if (document.activeElement !== document.body) had.current = false;
  useLayoutEffect(() => {
    const frame = shown && frames.current.get(shown.key);
    if (!frame) return;
    frame.contentWindow?.postMessage({hermesPlaceTo:shown.y},'*');
    if (had.current) frame.focus();
  },[shown?.key]);
  return drafts.layers().map(layer => h(Layer,{key:layer.key, layer, drafts, drive:lent, fileId, title, frameStyle, viewport, actions,
    seen:layer === drafts.now.gone || layer === shown && !drafts.now.before,
    keep:node => { if (node) frames.current.set(layer.key,node); else frames.current.delete(layer.key) }}));
}

function Layer({layer, seen, drafts, drive, fileId, title, frameStyle, viewport, actions, keep}) {
  const frameRef = useRef(null), color = pageColor(layer.text), does = useRef(actions);
  does.current = actions;
  // Made once: the page moves on by itself, and a new address or place must not load it again.
  const props = useMemo(() => siteFrameProps(layer.text,`Draft of ${title}`,{path:layer.path, search:layer.search, hash:layer.hash, kept:layer.kept, readOnly:false, draft:true},layer.y),[]);
  useLayoutEffect(() => {
    keep(frameRef.current);
    const stop = serveSite(() => frameRef.current,{drive, fileId, actions:{
      go:page => drafts.go(page), back:() => drafts.back(), ask:text => does.current.ask(text), open:url => does.current.open(url)}});
    const hear = event => {
      if (!event.source || event.source !== frameRef.current?.contentWindow) return;
      const {hermesDraft, hermesPlace, hermesAddress} = event.data ?? {};
      if (hermesDraft !== undefined) drafts.settled(layer.key,hermesDraft === 'ready');
      if (Number.isFinite(hermesPlace)) layer.y = hermesPlace;
      if (hermesAddress !== undefined) layer.hash = readAddress(hermesAddress);
    };
    window.addEventListener('message',hear);
    return () => { window.removeEventListener('message',hear); stop(); keep(null) };
  },[]);
  return h('div',{className:'wb-site__layer', 'data-viewport':viewport, 'data-seen':seen ? '' : undefined, inert:!seen, 'aria-hidden':seen ? undefined : 'true'},
    h(SiteFrame,{...props, frameRef, className:'wb-site__frame', style:color ? {...frameStyle, background:color} : frameStyle, 'data-site-frame':'draft', 'data-page':layer.path ?? SITE_HOME}));
}
