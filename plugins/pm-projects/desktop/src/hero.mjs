// The top of a project's page: its name as large as the page allows, and a figure from one of the owner's paintings
// standing in front of it. The figures' own darkness is the page's black (plugins/_shared/fragments), so nothing frames them.
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { above, fit } from '../../../_shared/letters.mjs';
import { FRAGMENTS, LIST } from '../../../_shared/fragments.mjs';
import { chooseFigure, figureOf } from './figures.mjs';

export function Hero({ctx, project, children, picker}) {
  const root = useRef(null), [width,setWidth] = useState(0), [chosen,setChosen] = useState(() => figureOf(ctx.storage,project,LIST)), [picking,setPicking] = useState(false), figure = FRAGMENTS[chosen], more = globalThis.hermesPaintings?.suggest;
  useLayoutEffect(() => { const node = root.current, read = () => setWidth(Math.round(node.clientWidth)); read(); const seen = new ResizeObserver(read); seen.observe(node); return () => seen.disconnect() },[]);
  useEffect(() => { if (!picking) return; const away = e => { if (!root.current?.querySelector('.pj-figures')?.contains(e.target)) setPicking(false) }; document.addEventListener('pointerdown',away,true); return () => document.removeEventListener('pointerdown',away,true) },[picking]);
  const f = width ? fit(project.name,width,figure) : null, scale = f ? f.height / 560 * 1247 : 0;
  const choose = name => { chooseFigure(ctx.storage,project,name); setChosen(name); setPicking(false); window.dispatchEvent(new CustomEvent('hermes-project-figure',{detail:project.id})) };
  const letters = f && {fontSize:f.size, left:`calc(var(--pj-pad) - ${(f.size * .035).toFixed(1)}px)`};
  const place = figure && f && {left:`${figure.x * 100}%`, width:figure.w * scale};
  return h('header',{ref:root, className:'pj-hero', style:f ? {height:f.height} : undefined, 'data-figure':chosen ?? undefined},
    figure?.pool && f && h('div',{className:'pj-pool', 'aria-hidden':true},
      h('span',{className:'pj-letters', style:{...letters, top:-(1 - f.base) * f.size}},f.lines.at(-1)),h('img',{src:figure.poolSrc, alt:'', style:place})),
    h('h1',{'aria-label':project.name},f && f.lines.map((line,i) => h('span',{key:line + i, className:'pj-letters', 'aria-hidden':true, style:{...letters, top:f.tops[i], clipPath:above(f.tops[i],f.size,f.height)}},line))),
    place && h('img',{key:chosen, className:'pj-figure', 'data-hangs':figure.hangs ? '' : undefined, src:figure.src, alt:'', draggable:false, style:place}),
    h('i',{className:'pj-line'}),h('div',{className:'pj-hero__note'},children),
    h('div',{className:'pj-figures', onKeyDown:e => { if (e.key === 'Escape') { e.stopPropagation(); setPicking(false) } }},picker({label:'Change the figure', 'aria-expanded':picking, onClick:() => setPicking(p => !p)}),
      picking && h('div',{className:'pj-figures__list', role:'group', 'aria-label':'Figures', style:f ? {maxHeight:Math.max(160,f.height - 58)} : undefined},Object.entries(FRAGMENTS).map(([name,x]) => h('button',{key:name, type:'button', 'aria-pressed':chosen === name, onClick:() => choose(name)},h('b',null,x.title),h('span',null,x.by))),
        h('button',{type:'button', 'aria-pressed':!chosen, onClick:() => choose(null)},h('b',null,'Only the name')),
        more && h('button',{type:'button', onClick:() => { setPicking(false); window.dispatchEvent(new CustomEvent('pj-draft',{detail:{id:project.id, text:more(project)}})) }},h('b',null,'Suggest another painting'),h('span',null,'Hermes looks through the library')))));
}

// All projects, as a wall of names. Pointing at one brings its figure out in front of them.
export function Wall({ctx, rows, open}) {
  const [at,setAt] = useState(null), root = useRef(null), row = (rows ?? []).find(r => r.id === at?.id), figure = FRAGMENTS[row && figureOf(ctx.storage,row,LIST)];
  const setOn = (id, target) => {
    if (!id) return setAt(null);
    // Standing on the name that is pointed at, so it can still be read, and inside the wall.
    const wall = root.current, middle = target.parentElement.offsetTop + target.offsetHeight / 2, pick = FRAGMENTS[figureOf(ctx.storage,(rows ?? []).find(r => r.id === id),LIST)];
    const ratio = pick?.tall ?? .72, stage = wall.lastElementChild.clientWidth, width = Math.min(stage,Math.min(stage * .74,430) / ratio), tall = width * ratio;
    setAt({id, width:Math.round(width), top:Math.round(Math.max(-120,Math.min(middle - tall * .97,wall.clientHeight - tall)))});
  };
  return h('div',{ref:root, className:'pj-wall', onPointerLeave:() => setOn(null)},h('ul',null,(rows ?? []).map(p => h('li',{key:p.id},h('button',{type:'button', className:'pj-wall__name', onPointerEnter:e => setOn(p.id,e.currentTarget), onFocus:e => setOn(p.id,e.currentTarget), onBlur:() => setOn(null), onClick:() => open(p)},p.name)))),
    h('div',{className:'pj-wall__stage', 'aria-hidden':true},figure && h('img',{key:at.id, className:'pj-figure', 'data-hangs':figure.hangs ? '' : undefined, src:figure.src, alt:'', style:{top:at.top, width:at.width}})));
}
