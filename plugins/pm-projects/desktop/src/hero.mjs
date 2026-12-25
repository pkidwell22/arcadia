// The top of a project's page: its name as large as the page allows, and a figure from one of the owner's paintings
// standing in front of it. The figures' own darkness is the page's black (figures/make.py), so nothing frames them.
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import angel from '../figures/angel.webp';
import arcadia from '../figures/arcadia.webp';
import ermine from '../figures/ermine.webp';
import jerome from '../figures/jerome.webp';
import june from '../figures/june.webp';
import magdalen from '../figures/magdalen.webp';
import narcissus from '../figures/narcissus.webp';
import pool from '../figures/narcissus-pool.webp';
import pearl from '../figures/pearl.webp';
import vigee from '../figures/vigee.webp';
import { above, fit } from '../../../_shared/letters.mjs';
import { HOME } from './logic.mjs';

// `x` and `w` are shares of the stage's width; a figure stands on the line, or hangs from the top of the page. `tall` is
// its height for its width (.72 when it is not given). `room` is
// the widest a one-line name may be, for a figure that would hide the middle of a wider one.
export const FIGURES = {
  pearl:{title:'Girl with a Pearl Earring', by:'Johannes Vermeer', src:pearl, x:.69, w:.272, tall:1.62, room:.72},
  ermine:{title:'Lady with an Ermine', by:'Leonardo da Vinci', src:ermine, x:.675, w:.303, tall:1.45, room:.7},
  june:{title:'Flaming June', by:'Frederic Leighton', src:june, x:.533, w:.452, tall:.81, room:.52},
  vigee:{title:'Self-Portrait in a Straw Hat', by:'Élisabeth Vigée Le Brun', src:vigee, x:.655, w:.33, tall:1.33, room:.7},
  arcadia:{title:'Et in Arcadia ego', by:'Nicolas Poussin', src:arcadia, x:.8, w:.158, tall:2.73, room:.76},
  magdalen:{title:'The Penitent Magdalen', by:'Georges de La Tour', src:magdalen, x:.45, w:.545, room:.5},
  narcissus:{title:'Narcissus', by:'Caravaggio', src:narcissus, pool, x:.234, w:.6175},
  jerome:{title:'Saint Jerome Writing', by:'Caravaggio', src:jerome, x:.497, w:.49},
  angel:{title:'The Angel of Saint Matthew', by:'Caravaggio', src:angel, x:.476, w:.515, hangs:true}
};
const OWN = {[HOME]:'magdalen'};
const key = project => `figure.${project.id}`;
export function figureOf(ctx, project) {
  const chosen = ctx.storage.get(key(project),null);
  return chosen === 'none' ? null : FIGURES[chosen] ? chosen : OWN[project.id] ?? OWN[project.name.trim().toLowerCase()] ?? null;
}
export const chooseFigure = (ctx, project, name) => ctx.storage.set(key(project),name ?? 'none');

export function Hero({ctx, project, children, picker}) {
  const root = useRef(null), [width,setWidth] = useState(0), [chosen,setChosen] = useState(() => figureOf(ctx,project)), [picking,setPicking] = useState(false), figure = FIGURES[chosen];
  useLayoutEffect(() => { const node = root.current, read = () => setWidth(Math.round(node.clientWidth)); read(); const seen = new ResizeObserver(read); seen.observe(node); return () => seen.disconnect() },[]);
  useEffect(() => { if (!picking) return; const away = e => { if (!root.current?.querySelector('.pj-figures')?.contains(e.target)) setPicking(false) }; document.addEventListener('pointerdown',away,true); return () => document.removeEventListener('pointerdown',away,true) },[picking]);
  const f = width ? fit(project.name,width,figure) : null, scale = f ? f.height / 560 * 1247 : 0;
  const choose = name => { chooseFigure(ctx,project,name); setChosen(name); setPicking(false) };
  const letters = f && {fontSize:f.size, left:`calc(var(--pj-pad) - ${(f.size * .035).toFixed(1)}px)`};
  const place = figure && f && {left:`${figure.x * 100}%`, width:figure.w * scale};
  return h('header',{ref:root, className:'pj-hero', style:f ? {height:f.height} : undefined, 'data-figure':chosen ?? undefined},
    figure?.pool && f && h('div',{className:'pj-pool', 'aria-hidden':true},
      h('span',{className:'pj-letters', style:{...letters, top:-(1 - f.base) * f.size}},f.lines.at(-1)),h('img',{src:figure.pool, alt:'', style:place})),
    h('h1',{'aria-label':project.name},f && f.lines.map((line,i) => h('span',{key:line + i, className:'pj-letters', 'aria-hidden':true, style:{...letters, top:f.tops[i], clipPath:above(f.tops[i],f.size,f.height)}},line))),
    place && h('img',{key:chosen, className:'pj-figure', 'data-hangs':figure.hangs ? '' : undefined, src:figure.src, alt:'', draggable:false, style:place}),
    h('i',{className:'pj-line'}),h('div',{className:'pj-hero__note'},children),
    h('div',{className:'pj-figures', onKeyDown:e => { if (e.key === 'Escape') { e.stopPropagation(); setPicking(false) } }},picker({label:'Change the figure', 'aria-expanded':picking, onClick:() => setPicking(p => !p)}),
      picking && h('div',{className:'pj-figures__list', role:'group', 'aria-label':'Figures', style:f ? {maxHeight:Math.max(160,f.height - 58)} : undefined},Object.entries(FIGURES).map(([name,x]) => h('button',{key:name, type:'button', 'aria-pressed':chosen === name, onClick:() => choose(name)},h('b',null,x.title),h('span',null,x.by))),
        h('button',{type:'button', 'aria-pressed':!chosen, onClick:() => choose(null)},h('b',null,'Only the name')))));
}

// All projects, as a wall of names. Pointing at one brings its figure out in front of them.
export function Wall({ctx, rows, open}) {
  const [at,setAt] = useState(null), root = useRef(null), row = (rows ?? []).find(r => r.id === at?.id), figure = FIGURES[row && figureOf(ctx,row)];
  const setOn = (id, target) => {
    if (!id) return setAt(null);
    // Standing on the name that is pointed at, so it can still be read, and inside the wall.
    const wall = root.current, middle = target.parentElement.offsetTop + target.offsetHeight / 2, pick = FIGURES[figureOf(ctx,(rows ?? []).find(r => r.id === id))];
    const ratio = pick?.tall ?? .72, stage = wall.lastElementChild.clientWidth, width = Math.min(stage,Math.min(stage * .74,430) / ratio), tall = width * ratio;
    setAt({id, width:Math.round(width), top:Math.round(Math.max(-120,Math.min(middle - tall * .97,wall.clientHeight - tall)))});
  };
  return h('div',{ref:root, className:'pj-wall', onPointerLeave:() => setOn(null)},h('ul',null,(rows ?? []).map(p => h('li',{key:p.id},h('button',{type:'button', onPointerEnter:e => setOn(p.id,e.currentTarget), onFocus:e => setOn(p.id,e.currentTarget), onBlur:() => setOn(null), onClick:() => open(p)},p.name)))),
    h('div',{className:'pj-wall__stage', 'aria-hidden':true},figure && h('img',{key:at.id, className:'pj-figure', 'data-hangs':figure.hangs ? '' : undefined, src:figure.src, alt:'', style:{top:at.top, width:at.width}})));
}
