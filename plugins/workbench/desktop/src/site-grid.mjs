// Artifacts' Sites filter: each site as a card with a live thumbnail of the page on top, then its title, when it changed
// and its size. A thumbnail is the real document in the same sealed frame as the site view (sites.mjs siteFrameProps),
// laid out at THUMB_WIDTH and scaled down to the card, with no pointer, no focus and hidden from assistive tech.
// Frames are costly and a page may animate forever, so a pool keeps only the few nearest the visible part of the list
// mounted (MAX_LIVE), mounts them as they come near and unmounts them when they are far off-screen. Where the app keeps
// pictures (use-kept.mjs), a page is drawn like this once a version, and is its picture from then on.
import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { bytesLabel, createDriveApi } from './drive-api.mjs';
import { CAP } from './caps.mjs';
import { ICONS, IconButton } from './icons.mjs';
import { SITE_HOME, pageColor, serveSite } from './site-broker.mjs';
import { SiteFrame } from './site-frame.mjs';
import { THUMB_HEIGHT, THUMB_WIDTH, siteFrameProps, thumbScale } from './sites.mjs';
import { Menu, fmtDate, useApp } from './ui.mjs';
import { useKept } from './use-kept.mjs';

export const MAX_LIVE = 6;
const NEAR = '320px 0px';

// One pool per list. watch(el, set) → stop. set(true|false) says whether that card may mount its frame now.
export function createThumbPool({max = MAX_LIVE, root = null, margin = NEAR} = {}) {
  const entries = new Map();
  let io = null, frame = 0;
  const distance = el => {
    const box = el.getBoundingClientRect();
    const view = root?.getBoundingClientRect?.() ?? {top:0, bottom:globalThis.innerHeight ?? 0};
    const mid = (view.top + view.bottom) / 2;
    return Math.abs((box.top + box.bottom) / 2 - mid);
  };
  const rank = () => {
    frame = 0;
    const near = [...entries].filter(([,entry]) => entry.near).sort(([a],[b]) => distance(a) - distance(b));
    const keep = new Set(near.slice(0,max).map(([el]) => el));
    // Off first, then on, so no more than `max` are ever asked to be live together.
    for (const [el,entry] of entries) if (entry.live && !keep.has(el)) { entry.live = false; entry.set(false) }
    for (const [el,entry] of entries) if (!entry.live && keep.has(el)) { entry.live = true; entry.set(true) }
  };
  const later = () => { if (!frame) frame = (globalThis.requestAnimationFrame ?? (fn => setTimeout(fn,16)))(rank) };
  const ensure = () => {
    if (io || typeof IntersectionObserver !== 'function') return;
    io = new IntersectionObserver(rows => {
      for (const row of rows) { const entry = entries.get(row.target); if (entry) entry.near = row.isIntersecting }
      later();
    },{root, rootMargin:margin});
    // Scrolling within the near band moves no card across the margin, but changes which are nearest.
    (root ?? globalThis).addEventListener?.('scroll',later,{passive:true});
  };
  return {
    max,
    watch(el, set) {
      ensure();
      const entry = {near:!io, live:false, set};
      entries.set(el,entry);
      io?.observe(el);
      later();
      return () => { io?.unobserve(el); entries.delete(el); if (entry.live) later() };
    },
    live:() => [...entries.values()].filter(entry => entry.live).length,
    stop() { if (io) (root ?? globalThis).removeEventListener?.('scroll',later); io?.disconnect(); io = null; entries.clear() }
  };
}

export function SiteThumb({pool, item, className = ''}) {
  const app = useApp(), drive = useMemo(() => createDriveApi(app.api),[app.api]);
  const box = useRef(null), page = useRef(null);
  const folders = Boolean(app.caps?.has(CAP.driveSites));
  const [folder,setFolder] = useState(folders ? undefined : null);   // undefined: not known yet
  const [near,setLive] = useState(false), [text,setText] = useState(null), [loaded,setLoaded] = useState(false);
  const kept = useKept(item,box,loaded), live = near && kept.draw;
  useEffect(() => (pool && box.current ? pool.watch(box.current,setLive) : undefined),[pool]);
  // Scale the laid-out page to the card's width, and keep it scaled as the card changes size.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => el.style.setProperty('--wb-thumb-scale',String(Math.max(thumbScale(el.clientWidth),el.clientHeight / THUMB_HEIGHT || 0)));
    fit();
    if (typeof ResizeObserver !== 'function') return;
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  },[]);
  // The page's text is read when the card first may show it, and kept while the card is mounted.
  useEffect(() => {
    if (!live || text !== null) return;
    const cached = drive.peekFile?.(item.id);
    if (typeof cached?.text === 'string') { setText(cached.text); return }
    let alive = true;
    drive.getFile(item.id).then(out => { if (alive) setText(typeof out?.text === 'string' ? out.text : '') },() => { if (alive) setText('') });
    return () => { alive = false };
  },[live,item.id,item.headVersion]);
  useEffect(() => { if (!live) setLoaded(false) },[live]);
  // A folder site's card is its real first page, with its own files. It can read them and do nothing else.
  useEffect(() => {
    if (!live || folder !== undefined) return;
    let alive = true;
    drive.site(item.id).then(out => { if (alive) setFolder(out) },() => { if (alive) setFolder(null) });
    return () => { alive = false };
  },[live,folder]);
  const ready = live && text !== null && folder !== undefined;
  useLayoutEffect(() => (ready && folder ? serveSite(() => page.current,{drive, fileId:item.id}) : undefined),[ready,folder,item.headVersion]);
  const color = pageColor(text);
  const frame = ready && text.trim()
    ? h(SiteFrame,{...siteFrameProps(text,`Preview of ${item.title}`,folder ? {path:SITE_HOME, search:'', hash:'', readOnly:true} : null), frameRef:page, style:color ? {background:color} : undefined, key:`${item.id}:${item.headVersion ?? 1}`, className:'wb-site-thumb__frame',
        tabIndex:-1, 'aria-hidden':'true', loading:'eager', width:THUMB_WIDTH, height:THUMB_HEIGHT, 'data-site-thumb-frame':item.id, onLoad:() => setLoaded(true)})
    : null;
  return h('div',{ref:box, className:`wb-site-thumb ${className}`.trim(), 'data-site-thumb':item.id, 'data-live':live ? '' : undefined, 'data-loaded':frame && loaded ? '' : undefined},
    h('span',{className:'wb-site-thumb__glyph', 'aria-hidden':'true'},ICONS.site()),
    kept.picture,
    frame);
}

export function SiteGrid({items, when = item => (item.updatedAt ? fmtDate(item.updatedAt) : null), onOpen, onPrefetch, onStar, menuFor, canStar, canMenu}) {
  const list = useRef(null);
  const [pool,setPool] = useState(null);
  useLayoutEffect(() => {
    const next = createThumbPool({root:list.current?.closest('.wb__scroll') ?? null});
    setPool(next);
    return () => next.stop();
  },[]);
  return h('ul',{ref:list, className:'wb-site-grid', 'data-layout':'sites'},items.map(item => h('li',{key:item.id, className:'wb-site-card', 'data-drive-item':item.id, 'data-item-kind':'site'},
    h('button',{type:'button', className:'wb-site-card__open', onPointerDown:() => onPrefetch?.(item), onClick:() => onOpen(item)},
      pool && h(SiteThumb,{pool, item}),
      h('span',{className:'wb-site-card__text'},
        h('span',{className:'wb-site-card__title'},item.title),
        h('span',{className:'wb-site-card__meta'},[when(item),bytesLabel(item.sizeBytes)].filter(Boolean).join(' · ')))),
    (canStar || canMenu) && h('div',{className:'wb-site-card__tools'},
      canStar && h(IconButton,{icon:item.starred ? 'starred' : 'star', label:item.starred ? `Unstar ${item.title}` : `Star ${item.title}`, 'aria-pressed':Boolean(item.starred), onClick:() => onStar(item)}),
      canMenu && h(Menu,{className:'bk-icon', ariaLabel:`More actions for ${item.title}`, align:'end', items:menuFor(item)},ICONS.more())))));
}
