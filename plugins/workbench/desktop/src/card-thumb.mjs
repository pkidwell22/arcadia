// The picture on a card of Artifacts' grid: the document itself, drawn by the documents plugin (globalThis.hermesCatalogue
// .mountPreview: the sidebar's hover previews, in the same sealed frame). The kind's icon stands there until it has
// painted, and stays for what has no picture (a PDF, an unreadable file) or without that plugin. The same pool as the
// Sites grid keeps only the cards near the visible part of the list drawn.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { ICONS } from './icons.mjs';
import { itemIconName } from './drive-kinds.mjs';
import { useBookPicture } from './books/bookcase.mjs';
import { Cover } from './books/library.mjs';
import { spineTitle } from './books/shelves.mjs';
import { SiteThumb } from './site-grid.mjs';
import { isSite } from './sites.mjs';
import { createDriveApi } from './drive-api.mjs';
import { useApp } from './ui.mjs';
import { useKept } from './use-kept.mjs';
import { clock, isVideo } from './video-state.mjs';

// More than a tall, wide window shows at once.
export const MAX_CARDS = 24;
export const FOLDER_PICTURES = 4;
export const previewItem = item => (item?.id ? {id:item.id, kind:item.kind === 'canvas' && item.publication ? 'publication' : item.kind} : null);

// A folder shows what is in it: its last changed things, up to four, each as its own picture. The folder's own icon stands
// for one that is empty or cannot be read.
export function FolderThumb({pool, folder, load}) {
  const box = useRef(null), [live,setLive] = useState(false), [items,setItems] = useState(null);
  useEffect(() => (pool && box.current ? pool.watch(box.current,setLive) : undefined),[pool]);
  useEffect(() => {
    if (!live || !folder.itemCount) return undefined;
    let here = true;
    load(folder.id).then(out => { if (here) setItems((out?.items ?? []).slice(0,FOLDER_PICTURES)) },() => { if (here) setItems([]) });
    return () => { here = false };
  },[live,folder.id,folder.itemCount]);
  const some = items?.length ? items : null;
  return h('div',{ref:box, className:'wb-site-thumb wb-folder-card__thumb', 'data-folder-thumb':folder.id, 'data-count':some ? some.length : 0},
    some ? some.map(item => h(ItemThumb,{key:item.id, pool:STILL, item}))
      : h('span',{className:'wb-site-thumb__glyph', 'aria-hidden':'true'},ICONS.folder()));
}
// The pictures inside a folder's frame are drawn while the frame is: the frame is what the pool watches.
const STILL = {watch(_, set) { set(true); return () => set(false) }};

// The picture of anything in Artifacts, the same on a card, in a row and inside a folder: a site as on the Sites tab (its real
// page with its own files), a book as the painting it wears on the bookcase, and the rest as the documents plugin draws it.
export function ItemThumb({pool, item}) {
  if (isSite(item)) return h(SiteThumb,{pool, item, className:'wb-drive-card__thumb'});
  if (item.kind === 'book') return h(BookThumb,{item});
  if (isVideo(item)) return h(VideoThumb,{pool, item});
  return h(CardThumb,{pool, item});
}

// A book whose own cover was chosen, or that no painting suits, stands in the frame whole.
function BookThumb({item}) {
  const {kind, url, position} = useBookPicture(item);
  if (kind === 'own' || kind === 'type') return h('div',{className:'wb-site-thumb wb-drive-card__thumb', 'data-cover':''},h(Cover,{book:item}));
  return h('div',{className:'wb-site-thumb wb-drive-card__thumb', 'data-book-painting':url ? 'shown' : 'loading'},
    url && h('img',{src:url, alt:'', draggable:false, style:{objectPosition:position}}),
    // Its title as on the spine (without a subtitle), set into the painting like the Paintings card's.
    url && h('strong',{className:'wb-book-title', dir:'auto', 'aria-hidden':'true'},h('span',null,spineTitle(item.title))));
}

// A film is a still from it, with its length. Asked for once a version, when its card comes near the visible part.
const stills = new Map();
export function VideoThumb({pool, item}) {
  const app = useApp(), box = useRef(null), key = `${item.id}:${item.headVersion}`;
  const [live,setLive] = useState(false), [about,setAbout] = useState(() => stills.get(key) ?? null);
  useEffect(() => (pool && box.current ? pool.watch(box.current,setLive) : undefined),[pool]);
  useEffect(() => {
    if (stills.has(key)) { setAbout(stills.get(key)); return undefined }
    if (!live || !app?.caps?.has('drive.videos.v1')) return undefined;
    let here = true;
    createDriveApi(app.api).video(item.id).then(({poster, duration, empty}) => {
      stills.set(key,{poster, duration, empty});
      if (stills.size > 200) stills.delete(stills.keys().next().value);
      if (here) setAbout(stills.get(key));
    },() => {});
    return () => { here = false };
  },[live,key]);
  const still = about && !about.empty && about.poster;
  return h('div',{ref:box, className:'wb-site-thumb wb-drive-card__thumb', 'data-film':still ? 'shown' : ''},
    still ? h('img',{src:`data:image/jpeg;base64,${about.poster}`, alt:'', draggable:false}) : h('span',{className:'wb-site-thumb__glyph', 'aria-hidden':'true'},ICONS.film()),
    still && h('span',{className:'wb-film-length'},clock(about.duration)));
}

export function CardThumb({pool, item}) {
  const box = useRef(null), holder = useRef(null), [near,setLive] = useState(false), [ready,setReady] = useState(0), [painted,setPainted] = useState(false);
  const kept = useKept(item,box,painted,item.kind !== 'canvas'), live = near && kept.draw;
  useEffect(() => (pool && box.current ? pool.watch(box.current,setLive) : undefined),[pool]);
  // The documents plugin may start, or be reloaded, after this page is open: it says when it can draw.
  useEffect(() => { const again = () => setReady(n => n + 1); window.addEventListener('hermes:catalogue-ready',again); return () => window.removeEventListener('hermes:catalogue-ready',again) },[]);
  useEffect(() => {
    if (!live || !holder.current) return undefined;
    let stop = null;
    // It says that it is on the screen by marking its holder.
    const seen = new MutationObserver(() => setPainted('painted' in (holder.current?.dataset ?? {})));
    seen.observe(holder.current,{attributes:true, attributeFilter:['data-painted']});
    try { stop = globalThis.hermesCatalogue?.mountPreview?.(holder.current,previewItem(item)) ?? null } catch { /* the icon stays */ }
    return () => { seen.disconnect(); setPainted(false); try { stop?.() } catch { /* the plugin that drew it has gone */ } };
  },[live,item.id,item.kind,item.headVersion,item.updatedAt,ready]);
  return h('div',{ref:box, className:'wb-site-thumb wb-drive-card__thumb', 'data-card-thumb':item.id},
    h('span',{className:'wb-site-thumb__glyph wb-drive-card__glyph', 'aria-hidden':'true'},ICONS[itemIconName(item)]()),
    kept.picture,
    h('div',{ref:holder, className:'wb-drive-card__picture', 'aria-hidden':'true', inert:true}));
}
