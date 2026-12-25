// Small accessible parts shared by every Artifacts view: menu, dialog, list states, a paged list hook.
import { createContext, createElement as h, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ICONS } from './icons.mjs';

export const App = createContext(null);
export const useApp = () => useContext(App);

const KIND = {space:'Space', folder:'Folder', page:'Doc'};
export const kindLabel = kind => KIND[kind] ?? 'Item';
export function fmtDate(seconds, withTime = false) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '';
  const date = new Date(seconds * 1000), now = new Date();
  const day = date.toDateString() === now.toDateString() ? 'today'
    : new Intl.DateTimeFormat(undefined,{day:'numeric', month:'short', ...(date.getFullYear() === now.getFullYear() ? {} : {year:'numeric'})}).format(date);
  return withTime || day === 'today' ? `${day}, ${new Intl.DateTimeFormat(undefined,{hour:'numeric', minute:'2-digit'}).format(date)}` : day;
}
export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

// The stable heading of the current view: where focus goes when the control that had it has left the page.
// A book tab the app keeps mounted behind another tab is hidden, not removed: its heading is passed over.
export const focusHome = () => { const marks = [...document.querySelectorAll('.wb [data-focus-home]')].filter(el => (typeof el.checkVisibility === 'function' ? el.checkVisibility({visibilityProperty:true}) : true)); marks.at(-1)?.focus() };
// Focus goes back to whatever opened a menu or dialog; if that control has gone, to the view's heading.
function useReturnFocus(fallback) {
  const opener = useRef(null);
  useLayoutEffect(() => {
    opener.current = document.activeElement;
    return () => {
      const target = opener.current?.isConnected ? opener.current : fallback?.current;
      // Wait for the closing render: the opener may have been inert or about to be replaced.
      queueMicrotask(() => {
        // Something already moved focus on purpose (a view's heading after its row left): leave it there.
        const active = document.activeElement;
        if (active && active !== document.body && active.isConnected) return;
        if (target?.isConnected && target !== document.body) target.focus?.(); else focusHome();
      });
    };
  },[]);
}

// A row may carry an icon beside its word (`item.icon`, a name from ICONS); the word is always there.
export function Menu({label, ariaLabel, title, items, align = 'start', className = 'wb-btn', children}) {
  const [open,setOpen] = useState(false), box = useRef(null), button = useRef(null), list = useRef(null);
  const close = useCallback((refocus = true) => { setOpen(false); if (refocus) button.current?.focus() },[]);
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector('[role=menuitem]:not(:disabled)')?.focus();
    const outside = event => { if (!box.current?.contains(event.target)) setOpen(false) };
    document.addEventListener('pointerdown',outside,true);
    return () => document.removeEventListener('pointerdown',outside,true);
  },[open]);
  const key = event => {
    const rows = [...(list.current?.querySelectorAll('[role=menuitem]:not(:disabled)') ?? [])], at = rows.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
    else if (event.key === 'ArrowDown') { event.preventDefault(); rows[(at + 1) % rows.length]?.focus() }
    else if (event.key === 'ArrowUp') { event.preventDefault(); rows[(at - 1 + rows.length) % rows.length]?.focus() }
    else if (event.key === 'Home') { event.preventDefault(); rows[0]?.focus() }
    else if (event.key === 'End') { event.preventDefault(); rows.at(-1)?.focus() }
    else if (event.key === 'Tab') setOpen(false);
  };
  const shown = items.filter(Boolean);
  return h('span',{className:'wb-menu', ref:box},
    h('button',{type:'button', ref:button, className, 'aria-haspopup':'menu', 'aria-expanded':open, 'aria-label':ariaLabel, title:title ?? (/(^|\s)(wb|bk)-icon(\s|$)/.test(className) ? ariaLabel : undefined),
      onClick:() => setOpen(value => !value), onKeyDown:event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true) } else if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false) } }},children ?? label),
    open && h('ul',{className:'wb-menu__list', role:'menu', ref:list, 'data-align':align, 'aria-label':ariaLabel ?? label, onKeyDown:key},
      shown.map(item => h('li',{key:item.label, role:'none'},h('button',{type:'button', role:'menuitem', className:'wb-menu__item', disabled:item.disabled, 'data-on':item.on === undefined ? undefined : String(item.on), 'aria-current':item.on || undefined,
        onClick:() => { setOpen(false); button.current?.focus(); item.onSelect() }},item.icon ? ICONS[item.icon]() : null,item.label)))));
}

// A modal inside the page: a veil covers the page, Tab stays inside, Escape closes it, focus returns to the opener.
export function Dialog({title, onClose, wide = false, children, fallbackFocus}) {
  const panel = useRef(null), id = useId();
  useReturnFocus(fallbackFocus);
  useEffect(() => {
    const first = panel.current?.querySelector('[data-autofocus]') ?? panel.current?.querySelector('input,textarea,select,button');
    first?.focus();
  },[]);
  const key = event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
    if (event.key !== 'Tab') return;
    const stops = [...panel.current.querySelectorAll('button,input,textarea,select,[tabindex]')].filter(node => !node.disabled && node.tabIndex >= 0 && node.offsetParent !== null);
    if (!stops.length) return;
    const first = stops[0], last = stops.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  };
  return h('div',{className:'wb-veil', onKeyDown:key, onPointerDown:event => { if (event.target === event.currentTarget) onClose() }},
    h('div',{className:`wb-dialog${wide ? ' wb-dialog--wide' : ''}`, role:'dialog', 'aria-modal':'true', 'aria-labelledby':id, ref:panel},
      h('h2',{className:'wb-dialog__title', id},title),children));
}

// One independently loaded list. `fetchPage(cursor)` answers {items, nextCursor, scopeComplete}. The list
// never infers completeness from a row count: only the server's scopeComplete says the scope was read.
export function useList(fetchPage, deps) {
  const app = useApp();
  const blank = {phase:'loading', items:[], cursor:null, complete:false, extra:null, error:null};
  const box = useRef(blank), run = useRef(0), [,paint] = useState(0);
  const put = next => { box.current = next; paint(n => n + 1) };
  const load = useCallback(async more => {
    const turn = ++run.current, before = box.current;
    put(more ? {...before, phase:'more'} : blank);
    try {
      const page = await fetchPage(more ? before.cursor : null);
      if (turn !== run.current) return;
      put({phase:'ready', items:more ? [...before.items,...page.items] : page.items, cursor:page.nextCursor ?? null,
        complete:page.scopeComplete !== false && !page.nextCursor, extra:page, error:null});
    } catch (error) {
      if (turn !== run.current) return;
      if (error?.unreachable) { app?.setDown(error); return }
      // The tree changed under a cursor: start again from the top rather than mix two snapshots.
      if (more && error?.code === 'stale_tree') { load(false); return }
      put({...box.current, phase:more ? 'more-error' : 'error', error});
    }
  },deps);
  useEffect(() => { load(false); return () => { run.current += 1 } },[load]);
  return {...box.current, reload:() => load(false), more:() => load(true)};
}

// What a list says about itself: loading, failed (Retry), empty only when the scope was fully read, and
// "More results haven't loaded" while it was not.
export function ListState({list, empty, emptyAction, noun = 'results'}) {
  if (list.phase === 'loading') return h('p',{className:'wb-state', role:'status'},'Loading…');
  if (list.phase === 'error') return h('p',{className:'wb-state', role:'alert'},h('span',null,list.error?.message && list.error.code !== 'invalid_input' ? `Couldn't load this list. ${list.error.message}` : "Couldn't load this list."),
    h('button',{type:'button', className:'wb-btn', onClick:list.reload},'Retry'));
  if (!list.items.length && list.complete) return h('p',{className:'wb-state', role:'status'},h('span',null,empty),emptyAction ?? null);
  if (!list.complete) return h('p',{className:'wb-state', role:'status'},
    h('span',null,list.phase === 'more' ? 'Loading more…' : list.phase === 'more-error' ? "More results haven't loaded. The last try failed." : "More results haven't loaded."),
    list.phase !== 'more' && h('button',{type:'button', className:'wb-btn', onClick:list.more},list.phase === 'more-error' ? 'Retry' : `Load more ${noun}`));
  return null;
}

export function Crumbs({trail, current}) {
  const app = useApp();
  return h('nav',{'aria-label':'Breadcrumb'},h('ol',{className:'wb-crumbs'},
    h('li',{key:'root'},h('button',{type:'button', onClick:() => app.go('/drive')},'Artifacts')),
    ...(trail ?? []).map(node => h('li',{key:node.id},h('button',{type:'button', onClick:() => app.go(app.routeFor(node))},node.title))),
    current ? h('li',{key:'here', 'aria-current':'page'},h('span',null,current)) : null));
}
export const pathText = (trail, last) => ['Top level',...(trail ?? []).map(node => node.title),...(last ? [last] : [])].join(' / ');

// One doc or folder in a list.
export function Row({node, sub, meta, actions, tools}) {
  const app = useApp();
  return h('li',{className:'wb-row', 'data-node':node.id},
    h('div',{className:'wb-row__main'},
      h('button',{type:'button', className:'wb-row__open', onClick:() => app.go(app.routeFor(node))},node.title),
      sub ? h('span',{className:'wb-row__sub'},sub) : null),
    h('span',{className:'wb-row__meta'},h('span',{className:'wb-row__kind'},kindLabel(node.kind)),meta ? ` · ${meta}` : ''),
    h('span',{className:'wb-row__tools'},tools ?? null,
      actions && !app.readOnly && h(Menu,{className:'bk-icon', ariaLabel:`More actions for ${node.title}`, align:'end', items:actions(node)},ICONS.more())));
}
