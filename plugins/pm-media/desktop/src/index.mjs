// The Media page, /media: radio, podcasts, news and music under one large name. hermes-rss drew this page until its
// 0.0.7 dropped it (2026-12-13), and the sidebar's Media row led nowhere. Only the frame is made here: what it holds, and
// the one player, belong to pm-radio-podcasts, reached over its window bridge (version 1), so opening or leaving the page
// never starts or stops anything. RSS Reader keeps its own page, /rss.
// The woman is Dante Gabriel Rossetti's, A Christmas Carol (plugins/pm-projects/desktop/figures/make.py).
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { host } from '@hermes/plugin-sdk';
import musician from '../../../_shared/rossetti.webp';
import { above, measure } from '../../../_shared/letters.mjs';
import { TABS, routeOf, tabOf } from './route.mjs';
import { css } from './style.mjs';

const BRIDGE = '__hermesMediaAudioV1', CHANGED = 'hermes:media-audio:v1';
const bridgeNow = () => { const b = window[BRIDGE]; return b?.version === 1 && b.LibraryView ? b : null };

function Hero() {
  const root = useRef(null), [width,setWidth] = useState(0), shape = 1100 / 1334;
  useLayoutEffect(() => { const node = root.current, read = () => setWidth(Math.round(node.clientWidth)); read(); const seen = new ResizeObserver(read); seen.observe(node); document.fonts?.ready.then(read); return () => seen.disconnect() },[]);
  const height = Math.round(Math.max(180,Math.min(430,width * .365))), {width:letters, up, down} = width ? measure('Media') : {width:1, up:80, down:20};
  const size = Math.min(height * .74,width * .6 / (letters / 100)), base = (100 - up - down) / 200 + up / 100, top = height - base * size, tall = height * .97;
  const lean = Math.min(letters / 100 * size - size * .17,width * .95 - tall * shape);   // her instrument lies over the last letter
  return h('header',{ref:root, className:'md-hero', style:width ? {height} : undefined},
    h('h1',{className:'md-hero__name', style:{fontSize:size, top, clipPath:above(top,size,height), marginLeft:-size * .03}},'Media'),
    width > 0 && h('img',{className:'md-hero__figure', src:musician, alt:'', draggable:false, style:{height:tall, marginLeft:lean}}),
    h('i',{className:'md-hero__line'}));
}

function Page() {
  const [audio,setAudio] = useState(bridgeNow), [tab,setTab] = useState(() => tabOf(location.hash)), row = useRef(null);
  useEffect(() => { const read = () => setAudio(() => bridgeNow()); read(); addEventListener(CHANGED,read); return () => removeEventListener(CHANGED,read) },[]);
  useEffect(() => {
    const read = () => { const next = tabOf(location.hash); if (next === 'articles') host.navigate('/rss'); else if (next) setTab(next) };
    read(); addEventListener('hashchange',read); return () => removeEventListener('hashchange',read);
  },[]);
  const go = next => { setTab(next); host.navigate(routeOf(next)) };
  const keys = event => {
    const at = TABS.findIndex(t => t[0] === tab), to = {ArrowRight:(at + 1) % TABS.length, ArrowLeft:(at + TABS.length - 1) % TABS.length, Home:0, End:TABS.length - 1}[event.key];
    if (to === undefined) return;
    event.preventDefault(); go(TABS[to][0]); row.current.children[to].focus();
  };
  return h('main',{className:'md hermes-media', 'aria-label':'Media', 'data-media-scroll':''},h('style',null,css),h('div',{className:'md-in'},h(Hero),
    h('div',{ref:row, className:'md-tabs', role:'tablist', 'aria-label':'Media', onKeyDown:keys},TABS.map(([id,name]) => h('button',{key:id, type:'button', role:'tab', id:'md-tab-' + id, 'aria-controls':'md-panel', 'aria-selected':tab === id, tabIndex:tab === id ? 0 : -1, onClick:() => go(id)},name))),
    h('div',{className:'md-body', id:'md-panel', role:'tabpanel', 'aria-labelledby':'md-tab-' + tab},
      !audio ? h('p',{className:'md-none', role:'status'},'Radio + Podcasts is turned off, or older than this page. Turn it on under Plugins.')
        : tab === 'music' ? h(audio.MusicView) : h(audio.LibraryView,{view:tab, onView:go}))));
}

export default {
  id:'pm-media',
  name:'Media',
  register(ctx) {
    ctx.register({id:'media', area:'routes', title:'Media', data:{path:'/media'}, render:() => h(Page)});
    ctx.register({id:'open-media', area:'palette', data:{id:'open-media', label:'Open Media', keywords:['radio','podcasts','news','music','listen'], run:() => host.navigate('/media')}});
  }
};
export { Page };
