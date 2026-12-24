// What the app's Browser can open by name (`browser.library`, app preview-library-sources.ts): everything in here that is
// a thing of its own, the starred first in the sidebar's order and then the last changed. The start page shows them all,
// or one kind at a time (`groups`, Artifacts' own), the first SHOWN with the pictures the sidebar's hover shows; the address
// field finds any of them by title. An app without that area gets nothing. The list is read when the plugin starts, when
// something here changes, and when a start page or the address field opens; nothing asks in between.
import { createElement as h, useEffect, useRef } from 'react';
import { KIND_PILLS, itemIconName, itemKindLabel, libraryOrder, pillOf } from './drive-kinds.mjs';
import { ICONS } from './icons.mjs';
import { OPENED_EVENT } from './drive-api.mjs';
import { buildDriveRoute, buildRoute } from './route.mjs';
import { DOCS_KIND, isSite } from './sites.mjs';
import { ownerKey } from './api.mjs';
import { readChosen } from './books/covers.mjs';
import { keptPictures } from '../../../_shared/kept-pictures.mjs';

export const BROWSER_LIBRARY_AREA = 'browser.library';
const SHOWN = 60, FRESH = 4000;

// One picture in a card's frame, drawn when the card is first seen and kept from then on, so choosing another kind and
// coming back loads nothing. Where the app keeps pictures (_shared/kept-pictures.mjs) the next start page shows that one
// and draws nothing. The kind's icon stands there until it has painted, and stays for what has no picture.
// from(): whose things these are; look(item): what else its picture depends on (a book's chosen cover).
export function LibraryPicture({item, pictures, from = () => null, look = () => ''}) {
  const box = useRef(null);
  useEffect(() => {
    const holder = box.current;
    let turn = 0, on = false, stop = null, watch = null;
    const size = () => ({width:holder.clientWidth, stage:holder.clientHeight});
    const painted = () => 'painted' in holder.dataset || Boolean(holder.querySelector('[data-painted]'));
    let unkeep = null;
    const still = picture => { const img = Object.assign(holder.ownerDocument.createElement('img'),{src:picture.url, alt:'', draggable:false}); img.dataset.kept = item.id; img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:0 0'; holder.append(img); return () => img.remove() };
    const clear = () => { unkeep?.(); unkeep = null; turn += 1; watch?.disconnect(); watch = null; try { stop?.() } catch { /* the plugin that drew it has gone */ } stop = null };
    const start = async () => {
      const mine = turn += 1, thing = {...item, look:look(item)}, key = keptPictures.keyOf(thing,from()), box = size();
      const kept = key ? await keptPictures.ready(thing,key,{width:box.width, height:box.stage}) : null;
      if (mine !== turn) return;
      if (kept) { stop = still(kept); holder.dataset.painted = ''; return }
      const own = await pictures({kind:item.kind, id:item.id}).catch(() => null);
      if (mine !== turn) return;
      if (key) {
        const drawn = new MutationObserver(() => {
          if (!('painted' in holder.dataset)) return;
          drawn.disconnect();
          // Its picture then stands where the thing was, which need not go on running.
          unkeep = keptPictures.keep(key,holder,picture => { const before = stop; watch?.disconnect(); watch = null; stop = still(picture); try { before?.() } catch { /* the plugin that drew it has gone */ } holder.dataset.painted = '' },item.kind !== 'canvas' && !isSite(item));
        });
        drawn.observe(holder,{attributes:true, attributeFilter:['data-painted']});
        unkeep = () => drawn.disconnect();
      }
      if (own) {
        const made = own.mount(holder,size(),ok => { if (ok && mine === turn) holder.dataset.painted = '' });
        stop = () => made.stop();
        if (made.fit) { watch = new ResizeObserver(() => { const next = size(); if (next.width > 0 && next.stage > 0) made.fit(next) }); watch.observe(holder) }
      } else stop = globalThis.hermesCatalogue?.mountPreview?.(holder,{id:item.id, kind:item.kind === 'canvas' && item.publication ? 'publication' : item.kind}) ?? null;
    };
    // A tab that is behind another is still laid out, but nothing of it is seen. One hidden before it had painted may have
    // been measured at no size, so it begins again when it is next seen.
    const seen = new IntersectionObserver(rows => {
      const now = rows.at(-1).isIntersecting && holder.checkVisibility({visibilityProperty:true});
      if (now === on || painted()) return;
      on = now;
      if (on) void start(); else clear();
    });
    seen.observe(holder);
    // The documents plugin may start after this page is open: it says when it can draw.
    const ready = () => { if (on && !painted()) { clear(); void start() } };
    window.addEventListener('hermes:catalogue-ready',ready);
    return () => { seen.disconnect(); window.removeEventListener('hermes:catalogue-ready',ready); clear(); delete holder.dataset.painted };
  },[item.id,item.headVersion,item.updatedAt]);
  return h('span',{'data-library-picture':item.id, style:{position:'absolute', inset:0, overflow:'hidden', pointerEvents:'none'}},
    h('span',{style:{position:'absolute', inset:0, display:'grid', placeItems:'center', opacity:.45}},h('span',{style:{display:'block', width:28, height:28, fill:'none', stroke:'currentColor', strokeWidth:1.3}},ICONS[itemIconName(item)]())),
    h('span',{ref:box, style:{position:'absolute', inset:0}}));
}

// For the app's own menu of orders, in its milliseconds. A backend that does not know when things were opened gives none,
// and the app then offers no order but this one.
const ms = seconds => (typeof seconds === 'number' && seconds > 0 ? Math.round(seconds * 1000) : undefined);
export const datesOf = item => ('openedAt' in item && 'createdAt' in item ? {created:ms(item.createdAt), updated:ms(item.updatedAt), opened:ms(item.openedAt)} : undefined);

// openBeside, showBook: as the sidebar opens them. title: what this place is called.
export function offerToBrowser(ctx, {api, drive, pictures, host, title, openBeside, showBook}) {
  let withdraw = null, said = '', read = 0, busy = null, again = false, gone = false, drawn = new Map();
  const open = item => {
    if (item.kind === 'canvas' && datesOf(item)) void drive.opened(item);
    if ((item.kind === 'file' || item.kind === 'page') && openBeside({kind:item.kind, id:item.id, title:item.title})) return true;
    if (item.kind === 'file') host.navigate(buildDriveRoute({file:item.id}));
    else if (item.kind === 'page') host.navigate(buildRoute({page:item.id}));
    else if (item.kind === 'book') showBook({book:item.id, title:item.title});
    else if (item.publication && typeof globalThis.hermesCatalogue?.openPublication === 'function') globalThis.hermesCatalogue.openPublication(item.id,item.title);
    else host.navigate(item.publication ? '/artifact-library' : `/artifact-view?id=${encodeURIComponent(item.id)}&from=${encodeURIComponent('/drive')}`);
    return false;
  };
  const from = () => ownerKey(api.owner?.()), look = item => (item.kind === 'book' ? String(readChosen(ctx.storage)[item.id] ?? '') : '');
  const drop = () => { try { withdraw?.() } catch { /* already gone */ } withdraw = null; said = '' };
  const load = async () => {
    if (gone) return;
    if (busy) { again = true; return }
    if (!api.ownerOk()) { drop(); return }
    const epoch = api.epoch();
    busy = Promise.all([drive.items({view:'all', kind:'all'}),drive.tree()]);
    const out = await busy.catch(() => null);
    busy = null; read = Date.now();
    if (gone || epoch !== api.epoch()) return;
    if (out) {
      const items = libraryOrder(out[0]?.items,out[1]?.starred), key = JSON.stringify(items.map(item => [item.kind,item.id,item.title,item.headVersion,item.updatedAt,item.createdAt,item.openedAt]));
      if (key !== said) {
        said = key;
        // The same picture of the same version keeps its function, so the app does not draw it again when another item changes.
        const kept = new Map(items.slice(0,SHOWN).map(item => { const id = `${item.kind}:${item.id}:${item.headVersion ?? ''}:${item.updatedAt ?? ''}`; return [id,drawn.get(id) ?? (() => h(LibraryPicture,{item, pictures, from, look}))] }));
        drawn = kept;
        const faces = [...kept.values()];
        const data = {title, refresh, order:'Starred first', groups:KIND_PILLS.filter(pill => pill.id !== 'all' && (!pill.quiet || pill.id === DOCS_KIND || items.some(item => pillOf(item) === pill.id))).map(({id, label}) => ({id, label})),
          more:{label:'Open Artifacts', run:() => host.navigate(buildDriveRoute({}))},
          items:items.map((item, at) => ({id:`${item.kind}:${item.id}`, title:item.title, detail:itemKindLabel(item), group:pillOf(item), dates:datesOf(item), open:() => open(item), ...(at < SHOWN ? {picture:faces[at]} : {})}))};
        try { withdraw = ctx.register({id:'browser-library', area:BROWSER_LIBRARY_AREA, title, data}) } catch { /* an app without the area */ }
      }
    }
    if (again) { again = false; void load() }
  };
  function refresh() { if (Date.now() - read > FRESH) void load() }
  const changed = () => void load(), opened = () => { read = 0 };   // the next start page asks again
  const stopOwner = api.onOwnerChange(() => { drop(); void load() });
  window.addEventListener('hermes:drive-changed',changed);
  window.addEventListener(OPENED_EVENT,opened);
  void load();
  return () => { gone = true; stopOwner?.(); window.removeEventListener('hermes:drive-changed',changed); window.removeEventListener(OPENED_EVENT,opened); drop() };
}
