// "Usage left": one row for each signed-in provider that has a plan or a balance, or an API key with spend this month, at the foot of the chat's model picker
// and under Audio in the right sidebar (pm-session-details hosts that one through window.__hermesPlanUsageV1).
// The numbers come from this plugin's Python half (usage.py). There is no timer: the picker asks when it opens; the sidebar
// when the section comes into view, when the window is returned to, and when a reply ends while the section is on screen.
// Both also ask when Hermes' connection opens (a request before that fails at once), and after a failed read a few more times.
import { createElement as h, useEffect, useRef } from 'react';
import { host } from '@hermes/plugin-sdk';

const BRIDGE = '__hermesPlanUsageV1', READY = 'hermes:plan-usage:v1', SURFACE = '[data-model-picker-surface="true"]', COLUMNS = '[data-slot="model-picker-columns"]';
const LOW = 20, OUT = 5, FRESH_MS = 60_000, OLD_MS = 15 * 60_000, HOUR = 3_600_000;
const RETRY_MS = [2_000,5_000,15_000,40_000];          // after a failed read, and then no more

const css = `
.pm-usage { order:99; flex:none; margin-top:auto; padding:9px 10px 10px; border-top:1px solid var(--ui-stroke-tertiary); font-size:12px; line-height:16px; color:var(--ui-text-secondary); cursor:default; }
.pm-usage-list { font-variant-numeric:tabular-nums; } .pm-usage-list .pm-usage__row { padding:3px 0 9px; } .pm-usage-list .pm-usage__row:last-child { padding-bottom:3px; } .pm-usage-list .pm-usage__bar { bottom:4px; }
.pm-usage-list .pm-usage__row:not(:has(.pm-usage__bar)) { padding-bottom:3px; } .pm-usage-list p { margin:2px 0 0; font-size:var(--pm-type-note,12px); color:color-mix(in srgb,var(--ui-text-primary) 55%,transparent); }
.pm-usage__title { margin:0 0 5px; font-size:12px; font-weight:400; color:color-mix(in srgb,var(--ui-text-primary) 55%,transparent); }
.pm-usage__row { position:relative; display:flex; align-items:baseline; gap:8px; padding:3px 0 6px; }
.pm-usage__name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--ui-text-primary); }
.pm-usage__when { flex:none; color:color-mix(in srgb,var(--ui-text-primary) 55%,transparent); }
.pm-usage__left { flex:none; min-width:32px; text-align:right; color:var(--ui-text-primary); font-variant-numeric:tabular-nums; }
.pm-usage__bar { position:absolute; inset:auto 0 2px; height:2px; border-radius:1px; overflow:hidden; background:color-mix(in srgb,currentColor 14%,transparent); }
.pm-usage__bar i { display:block; height:100%; border-radius:inherit; background:var(--ui-text-secondary); }
.pm-usage__row[data-level="low"] .pm-usage__left { color:var(--ui-yellow); } .pm-usage__row[data-level="low"] i { background:var(--ui-yellow); }
.pm-usage__row[data-level="out"] .pm-usage__left { color:var(--ui-red); } .pm-usage__row[data-level="out"] i { background:var(--ui-red); }
.pm-usage__row[data-level="failed"] :is(.pm-usage__name,.pm-usage__left) { color:color-mix(in srgb,var(--ui-text-primary) 55%,transparent); }`;

export const percent = left => left > 0 && left < 1 ? '<1%' : `${left > 99 && left < 100 ? 99 : Math.round(left)}%`;
export const dollars = value => value.toLocaleString('en-US',{style:'currency', currency:'USD', maximumFractionDigits:value >= 1000 ? 0 : 2});
export function when(iso, now = Date.now()) {
  const at = Date.parse(iso ?? ''), away = at - now;
  if (!(away > 0)) return '';
  if (away < HOUR) return `${Math.max(1,Math.round(away / 60_000))}m`;
  if (away < 24 * HOUR) return `${Math.round(away / HOUR)}h`;
  return new Date(at).toLocaleDateString('en-US',away < 6.5 * 24 * HOUR ? {weekday:'short'} : {month:'short', day:'numeric'});
}
const about = value => '~' + (value >= 10 ? '$' + Math.round(value).toLocaleString('en-US') : dollars(value));
const exact = iso => new Date(iso).toLocaleString('en-US',{weekday:'short', month:'short', day:'numeric', hour:'numeric', minute:'2-digit'});

// What one row says. A window whose reset has passed is no longer true, so it is dropped.
export function describe(p, now = Date.now()) {
  const windows = (p.windows ?? []).filter(w => !w.resets_at || Date.parse(w.resets_at) > now), first = windows[0];
  if (!p.failed && p.spent > 0) return {name:p.name, left:about(p.spent), when:`${new Date(now).toLocaleDateString('en-US',{month:'short'})} spend`, bar:null, level:'ok',
    tip:[`About ${dollars(p.spent)} spent through Hermes this month, from token counts and list prices. Not a balance.`,...(p.notes ?? [])].join('\n')};
  if (p.failed || (!first && p.money == null)) return {name:p.name, left:'–', when:'', bar:null, level:'failed', tip:`${p.name} could not be read just now`};
  const tip = [...windows.map(w => `${w.label}: ${percent(w.left)} left${w.resets_at ? `, resets ${exact(w.resets_at)}` : ''}`), ...(p.notes ?? [])].join('\n');
  if (!first) return {name:p.name, left:dollars(p.money), when:'', bar:null, level:p.money < 1 ? 'out' : p.money < 5 ? 'low' : 'ok', tip};
  return {name:p.name, left:percent(first.left), when:when(first.resets_at,now), bar:first.left, level:first.left <= OUT ? 'out' : first.left <= LOW ? 'low' : 'ok', tip};
}

const make = (tag, name, text) => { const el = document.createElement(tag); el.className = name; if (text) el.textContent = text; return el };
const rowsOf = answer => (answer?.providers ?? []).map(p => {
  const d = describe(p), row = make('div','pm-usage__row'); row.dataset.level = d.level; row.dataset.provider = p.id; row.title = d.tip;
  row.append(make('span','pm-usage__name',d.name)); if (d.when) row.append(make('span','pm-usage__when',d.when)); row.append(make('span','pm-usage__left',d.left));
  if (d.bar != null) { const bar = make('span','pm-usage__bar'), fill = document.createElement('i'); bar.setAttribute('aria-hidden','true'); fill.style.width = `${d.bar}%`; bar.append(fill); row.append(bar) }
  return row;
});

// The last answer for each profile and gateway, shared by both places, so opening one also brings the other up to date.
export function makeStore(ask, place = () => 'one') {
  const seen = new Map(), asking = new Map(), listeners = new Set(), viewers = new Set(); let tries = 0, timer = 0;
  const wanted = () => [...viewers].some(fn => fn());
  const calm = () => { clearTimeout(timer); timer = 0; tries = 0 };
  const later = () => { clearTimeout(timer); timer = tries < RETRY_MS.length && wanted() ? setTimeout(() => { timer = 0; if (wanted()) void read() },RETRY_MS[tries++]) : 0 };
  const last = () => { const kept = seen.get(place()); return kept && Date.now() - kept.at < OLD_MS ? kept : null };
  const read = () => {
    const key = place();
    if (!asking.has(key)) asking.set(key,Promise.resolve().then(ask).then(answer => { seen.set(key,{answer, at:Date.now()}); calm() },later).finally(() => { asking.delete(key); listeners.forEach(fn => fn()) }));
    return asking.get(key);
  };
  const refresh = (within = 0) => { const kept = last(); if (kept && Date.now() - kept.at < within) return Promise.resolve(); calm(); return read() };
  return {
    last, refresh,
    listen(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    view(fn) { viewers.add(fn); return () => viewers.delete(fn) },          // says whether its place is on screen; with none, nothing is tried again
    trying:() => timer !== 0 || asking.has(place()),
    connected() { if (wanted()) void refresh(FRESH_MS) },
    stop() { viewers.clear(); calm() }
  };
}

export function installPicker(store) {
  const open = new Map();                               // pickers on screen
  const paint = box => { const rows = rowsOf(store.last()?.answer); box.replaceChildren(make('p','pm-usage__title','Usage left'),...rows); box.hidden = !rows.length };
  const attach = surface => {
    const side = surface.querySelector(COLUMNS)?.lastElementChild;
    if (!side || side.querySelector(':scope > .pm-usage')) return;
    // It stays in place, hidden, when there is nothing to show: taking it out would look like a new menu to the watcher below, and ask for ever.
    const box = make('section','pm-usage'); box.setAttribute('role','group'); box.setAttribute('aria-label','Usage left');
    paint(box); side.append(box); void store.refresh();
  };
  const look = () => {
    for (const [surface, watch] of open) if (!surface.isConnected) { watch.disconnect(); open.delete(surface) }
    for (const surface of document.querySelectorAll(SURFACE)) if (!open.has(surface)) {
      // The columns can arrive after the menu itself, and the app may replace them while it is open.
      const watch = new MutationObserver(() => { if (!surface.querySelector('.pm-usage')) attach(surface) });
      open.set(surface,watch); attach(surface); watch.observe(surface,{childList:true, subtree:true});
    }
  };
  const unlisten = store.listen(() => document.querySelectorAll('.pm-usage').forEach(paint)), unview = store.view(() => [...open.keys()].some(surface => surface.isConnected));
  // Menus are added straight to the page's body, so nothing below it needs watching until one is open.
  const body = new MutationObserver(look); body.observe(document.body,{childList:true}); look();
  return () => { unlisten(); unview(); body.disconnect(); for (const watch of open.values()) watch.disconnect(); document.querySelectorAll('.pm-usage').forEach(el => el.remove()) };
}

// The sidebar's section body. The sidebar draws the heading and folds it.
export function makeSection(store, onReply) {
  return function UsageSection() {
    const ref = useRef(null);
    useEffect(() => {
      const list = ref.current; let shown = false, tried = false; const visible = () => shown && document.visibilityState !== 'hidden';
      // Rows that arrive while the section is open ease in: its height runs from what it was to what they need.
      const paint = () => {
        const kept = store.last(), rows = rowsOf(kept?.answer), was = list.childElementCount, before = list.getBoundingClientRect().height;
        list.replaceChildren(...(rows.length ? rows : [make('p','',kept ? 'No signed-in provider reports its usage.' : tried && !store.trying() ? 'Usage could not be read.' : 'Checking…')]));
        const after = list.getBoundingClientRect().height;
        if (before > 0 && was !== list.childElementCount && Math.abs(after - before) > 2 && !list.closest('[data-pm-fold]') && !matchMedia('(prefers-reduced-motion: reduce)').matches)
          list.animate([before,after].map(h => ({height:`${h}px`, overflowY:'clip'})),{duration:280, easing:'cubic-bezier(.32,.72,0,1)'});
      };
      const refresh = () => { if (visible()) { void store.refresh(FRESH_MS); paint() } };
      const unlisten = store.listen(() => { tried = true; paint() }), unreply = onReply(refresh), unview = store.view(visible);
      const view = new IntersectionObserver(entries => { const now = entries.at(-1).isIntersecting; if (now !== shown) { shown = now; refresh() } });
      // Folded away it still asks once as it first appears, and when the pointer or the focus comes to its heading:
      // the numbers are there when it opens.
      const head = list.closest('.pd-section')?.querySelector('.pd-sec-head'), ahead = () => { void store.refresh(FRESH_MS) };
      head?.addEventListener('pointerenter',ahead); head?.addEventListener('focus',ahead);
      if (head?.getAttribute('aria-expanded') === 'false' && !store.last()) ahead();
      paint(); view.observe(list); window.addEventListener('focus',refresh);
      return () => { head?.removeEventListener('pointerenter',ahead); head?.removeEventListener('focus',ahead); view.disconnect(); unlisten(); unreply(); unview(); window.removeEventListener('focus',refresh) };
    },[]);
    return h('div',{ref, className:'pm-usage-list', role:'group', 'aria-label':'Usage left'});
  };
}

export default {
  id:'pm-plan-usage',
  name:'Plan usage',
  register(ctx) {
    const place = () => `${host.state.connectionId?.get() || 'local'}:${host.state.profile.get()}`;
    const store = makeStore(() => host.request('plugin.pm-plan-usage.read'),place), replies = new Set();
    const style = document.createElement('style'); style.textContent = css; document.head.append(style);
    const stop = installPicker(store), bridge = {Section:makeSection(store,fn => { replies.add(fn); return () => replies.delete(fn) })}, tell = () => window.dispatchEvent(new Event(READY));
    const offline = host.state.gateway?.listen(state => { if (state === 'open') store.connected() });
    ctx.onEvent('message.complete',() => replies.forEach(fn => fn()));
    window[BRIDGE] = bridge; tell();
    ctx.onDispose(() => { stop(); offline?.(); store.stop(); if (window[BRIDGE] === bridge) { delete window[BRIDGE]; tell() } style.remove() });
  }
};
