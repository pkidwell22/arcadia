// The Ask rail's model control (ask-models.mjs has the rules): the chosen model's name beside Send, opening the main
// chat's picker above the composer: providers down the side, a search, the starred models first, then each provider's,
// which fold. Stars, folds and the Edit models list are the chat's own (modelPrefs).
import { Fragment, createElement as h, memo, useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import { FAVORITES, arrangeModels, forgetModels, groupModels, keptModels, loadModels, modelPrefs, monogram, pickModel } from './ask-models.mjs';
import { ICONS } from './icons.mjs';

// The name the chat input shows for a model (the theme's), else its id. The id stays in the tooltip.
const modelName = id => { try { return globalThis.pmModelLabel?.(id) || id } catch { return id } };
const chevron = h('svg',{viewBox:'0 0 12 12', 'aria-hidden':'true', focusable:'false'},
  h('path',{d:'M3 4.75 6 7.75l3-3', fill:'none', stroke:'currentColor', strokeWidth:1.4, strokeLinecap:'round', strokeLinejoin:'round'}));
const star = full => h('svg',{viewBox:'0 0 24 24', 'aria-hidden':'true', focusable:'false'},h('path',{d:'M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.6l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z', fill:full ? 'currentColor' : 'none', stroke:'currentColor', strokeWidth:1.6, strokeLinejoin:'round'}));
const same = (row, other) => Boolean(row && other && row.provider === other.provider && row.model === other.model);

// The models a rail can ask and the one it will ask: the main model each time a rail opens. Another choice holds for
// that rail until it closes or `reset` (a new conversation); it is never stored. The list shown at once is the last one
// read; it is read again on every opening, so a main model changed in Settings is the one used.
export function useAskModel(api, choosing) {
  const [models,setModels] = useState(null), [chosen,setChosen] = useState(null), chosenRef = useRef(null), picked = useRef(null), live = useRef(false);
  chosenRef.current = chosen;
  const show = useCallback(list => { if (live.current) { setModels(list); setChosen(pickModel(list,picked.current)) } },[]);
  useEffect(() => {
    if (!choosing) return;
    live.current = true;
    let settled = false;
    keptModels(api)?.then(list => { if (!settled) show(list) },() => {});
    loadModels(api,{fresh:true}).then(list => { settled = true; show(list) },() => { settled = true; if (live.current) { setModels(null); setChosen(null) } });
    return () => { live.current = false };
  },[choosing,api]);
  const choose = useCallback(row => { picked.current = row; setChosen(row) },[]);
  const reset = useCallback(() => { picked.current = null; setChosen(now => (now ? pickModel(modelsRef.current,null) : now)) },[]);
  const modelsRef = useRef(null); modelsRef.current = models;
  const relist = useCallback(() => { if (!api) return; forgetModels(); loadModels(api,{fresh:true}).then(show,() => {}) },[api]);
  return {models, chosen, chosenRef, choose, reset, relist};
}

// data-slot="model-picker-columns" and the toolbar of named buttons are the main chat's own hooks: the theme's provider
// logos (and anything it later does to that picker) reach this one too. Focus stays in the search: the arrows, Home and
// End move the marked row, Return or a click chooses, Escape or a click elsewhere closes.
export const ModelPicker = memo(function ModelPicker({list, chosen, onChoose, disabled = false}) {
  const [open,setOpen] = useState(false), [query,setQuery] = useState(''), [only,setOnly] = useState(null), [at,setAt] = useState(0);
  const [place,setPlace] = useState(null), button = useRef(null), panel = useRef(null), search = useRef(null), rows = useRef(null), id = useId();
  const providers = useMemo(() => groupModels(list.models),[list.models]);
  const [turn,redraw] = useReducer(n => n + 1,0);
  const prefs = useMemo(() => modelPrefs(providers),[providers,turn,open]);
  const groups = useMemo(() => arrangeModels(providers,{query, only, name:modelName, prefs, chosen}),[providers,query,only,prefs,chosen]);
  const flat = useMemo(() => groups.flatMap(group => (group.folded ? [] : group.models)),[groups]);
  useEffect(() => (open ? prefs.subscribe?.(redraw) : undefined),[open,prefs.subscribe]);
  const marked = Math.min(at,flat.length - 1), option = index => `${id}-o${index}`;
  // In the page's top layer (the popover API), so no panel cuts it off: at the composer's width, on the side of it with
  // more room, as tall as the window leaves it.
  const measure = () => { const box = button.current.closest('[data-model-anchor],.wb-ask__box,.wb-ask__row').getBoundingClientRect(), above = box.top - 16, below = innerHeight - box.bottom - 16, down = above < 240 && below > above;
    setPlace({left:box.left, width:box.width, maxHeight:Math.max(140,Math.min(416,down ? below : above)), ...(down ? {top:box.bottom + 8} : {bottom:innerHeight - box.top + 8})}) };
  const show = () => { setQuery(''); setOnly(null); measure(); setOpen(true);
    const rows = arrangeModels(providers,{name:modelName, prefs:modelPrefs(providers), chosen}).flatMap(group => (group.folded ? [] : group.models)); setAt(Math.max(0,rows.findIndex(row => row.used))) };
  const press = key => { setOnly(now => (now === key ? null : key)); setAt(0) };
  const railKey = (key, label, face) => h('button',{type:'button', key, className:'wb-ask__railkey', 'aria-label':label, 'aria-pressed':only === key, title:label, tabIndex:-1, onMouseDown:event => event.preventDefault(), onClick:() => press(key)},face);
  const close = (focus = true) => { setOpen(false); if (focus) button.current?.focus() };
  useEffect(() => {
    if (!open) return;
    panel.current?.showPopover?.();
    search.current?.focus();
    const away = event => { if (!panel.current?.contains(event.target) && !button.current?.contains(event.target)) close(false) };
    document.addEventListener('pointerdown',away,true); window.addEventListener('resize',measure);
    return () => { document.removeEventListener('pointerdown',away,true); window.removeEventListener('resize',measure) };
  },[open]);
  useEffect(() => { if (open) rows.current?.querySelector('[data-marked]')?.scrollIntoView({block:'nearest'}) },[open,marked,groups]);
  useEffect(() => { if (disabled && open) close(false) },[disabled]);
  // Chosen: the list closes and the rail puts focus back in the composer.
  const choose = row => { setOpen(false); onChoose(row) };
  const keys = event => {
    const go = index => { event.preventDefault(); if (flat.length) setAt((index + flat.length) % flat.length) };
    if (event.key === 'ArrowDown') go(marked + 1);
    else if (event.key === 'ArrowUp') go(marked - 1);
    else if (event.key === 'Home' && !query) go(0);
    else if (event.key === 'End' && !query) go(flat.length - 1);
    else if (event.key === 'Enter' && !event.nativeEvent?.isComposing && event.target === search.current) { event.preventDefault(); const row = flat[marked]; if (row) choose(list.models.find(other => same(other,row)) ?? row) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
  };
  const leave = event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== button.current) close(false) };
  let index = -1;
  return h('div',{className:'wb-ask__pick'},
    h('button',{type:'button', ref:button, className:'wb-ask__model', 'data-ask-model':chosen ? `${chosen.provider}/${chosen.model}` : '', disabled,
      'aria-label':`Model ${chosen?.model ?? ''}`.trim(), 'aria-haspopup':'dialog', 'aria-expanded':open, 'aria-controls':open ? id : undefined,
      title:chosen ? `Answered by ${chosen.model} (${chosen.providerName}). Choose the model` : 'Choose the model',
      onClick:() => (open ? close(false) : show()),
      onKeyDown:event => { if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !open) { event.preventDefault(); show() } }},
      h('span',{className:'wb-ask__model-name'},chosen ? modelName(chosen.model) : 'Model'),chevron),
    open && h('div',{className:'wb-ask__models', id, role:'dialog', 'aria-label':'Model', ref:panel, onKeyDown:keys, onBlur:leave, 'data-ask-models':'', popover:'manual', style:place, 'data-slot':'model-picker-columns'},
      h('div',{className:'wb-ask__rail', role:'toolbar', 'aria-label':'Providers', 'aria-orientation':'vertical'},
        railKey(FAVORITES,'Favorites',star(only === FAVORITES)), h('span',{className:'wb-ask__railrule', 'aria-hidden':true}),
        providers.map(group => railKey(group.provider,group.providerName,monogram(group.providerName)))),
      h('div',{className:'wb-ask__catalog'},
        h('label',{className:'wb-ask__find'},ICONS.search(),
          h('input',{ref:search, type:'text', role:'combobox', 'aria-label':'Search models', placeholder:'Search models', spellCheck:false, autoComplete:'off', value:query,
            'aria-expanded':true, 'aria-controls':`${id}-l`, 'aria-activedescendant':flat.length ? option(marked) : undefined, onChange:event => { setQuery(event.target.value); setAt(0) }})),
        h('div',{className:'wb-ask__list', id:`${id}-l`, role:'listbox', 'aria-label':'Models', ref:rows},
          groups.map(group => h('div',{role:'group', key:group.key, 'aria-labelledby':`${id}-${group.key}`, className:'wb-ask__group', 'data-ask-section':group.key},
            group.favorites || query || only ? h('div',{className:'wb-ask__provider', id:`${id}-${group.key}`, role:'presentation'},group.label)
              : h('button',{type:'button', className:'wb-ask__provider wb-ask__fold', id:`${id}-${group.key}`, 'aria-expanded':!group.folded, onMouseDown:event => event.preventDefault(),
                  onClick:() => { prefs.fold(group.key); redraw() }},h('span',null,group.label),chevron),
            !group.folded && group.models.map((row, at) => { const mine = index += 1, on = row.used; return h(Fragment,{key:`${row.provider}/${row.model}`},
              group.favorites && new Set(group.models.map(x => x.provider)).size > 1 && group.models[at - 1]?.provider !== row.provider && h('div',{className:'wb-ask__from', role:'presentation'},row.providerName),
              h('div',{role:'option', id:option(mine), 'aria-selected':on, 'data-marked':mine === marked ? '' : undefined,
              className:'wb-ask__option', 'data-ask-option':`${row.provider}/${row.model}`, title:row.model, onMouseDown:event => event.preventDefault(), onMouseMove:() => { if (mine !== marked) setAt(mine) }, onClick:() => choose(list.models.find(other => same(other,row)) ?? row)},
              prefs.canStar && h('button',{type:'button', className:'wb-ask__star', tabIndex:-1, 'aria-label':`${row.starred ? 'Remove from favorites' : 'Add to favorites'}: ${modelName(row.model)}`, 'aria-pressed':row.starred,
                onMouseDown:event => event.preventDefault(), onClick:event => { event.stopPropagation(); prefs.star(row.provider,row.model,row.siblings); redraw() }},star(row.starred)),
              h('span',{className:'wb-ask__option-name'},modelName(row.model)),same(row,list.default) && h('span',{className:'wb-ask__main'},'Main'),on ? ICONS.done() : null)) }))),
          !groups.length && h('p',{className:'wb-ask__none'},only === FAVORITES && !query ? 'No favorites yet. Star a model to keep it here.' : 'No models match.')))));
});
