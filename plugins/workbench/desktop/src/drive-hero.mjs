// The top of Artifacts: its name as large as the page allows, and a woman over her open book in front of it: Friedrich von
// Amerling, The Young Eastern Woman.
// The figure's own darkness is the page's black, so nothing frames it.
import { createElement as h, useLayoutEffect, useRef, useState } from 'react';
import reader from '../../../_shared/fragments/amerling.webp';
import { above, measure } from '../../../_shared/letters.mjs';

// The top of a Space or a folder: its name as large as the page allows, standing on the same line. No figure: she is Artifacts'.
// A name too long for that keeps the ordinary title, over as many lines as it needs.
export function FolderHero({name, note}) {
  const root = useRef(null), [width,setWidth] = useState(0);
  useLayoutEffect(() => { const node = root.current, read = () => { const pad = getComputedStyle(node); setWidth(node.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight)) }; read(); const seen = new ResizeObserver(read); seen.observe(node); return () => seen.disconnect() },[]);
  const {width:letters, up, down, hang, lead} = width ? measure(name) : {width:1, up:80, down:20, hang:0, lead:0};
  const size = Math.min(210,width * .17,width * .96 / (letters / 100)), large = width > 0 && size >= 58;
  const hangs = hang && hang * size + 1, tall = Math.ceil(size * .86 + hangs);   // a hanging letter ends on the line, not over what is under it
  const box = (100 - up - down) / 200 + up / 100, top = tall - hangs - box * size;      // box: from the top of a line's box to where its letters stand
  return h('header',{ref:root, className:'wb-hero wb-hero--folder', 'data-large':large ? '' : undefined, style:large ? {height:tall} : undefined},
    h('h1',{className:`wb__title${large ? ' wb-hero__name' : ''}`, tabIndex:-1, 'data-focus-home':'', style:large ? {fontSize:size, top, clipPath:above(top,size,tall), marginLeft:-size * lead} : undefined},name),
    note && h('p',{className:'wb-sr'},note),
    h('i',{className:'wb-hero__line'}));
}

export function DriveHero({name, note}) {
  const root = useRef(null), [width,setWidth] = useState(0), tall = .985 * 1350 / 1244;   // the figure's width for each px of the stage's height
  useLayoutEffect(() => { const node = root.current, read = () => setWidth(Math.round(node.clientWidth)); read(); const seen = new ResizeObserver(read); seen.observe(node); return () => seen.disconnect() },[]);
  const height = Math.round(Math.max(170,Math.min(430,width * .365))), {width:letters, up, down, lead} = width ? measure(name) : {width:1, up:80, down:20, lead:0};
  const size = Math.min(height * .74,width * .6 / (letters / 100)), base = (100 - up - down) / 200 + up / 100, top = height - base * size;
  // Her book lies over the last letter; in a narrow window she keeps to the page's edge.
  const lean = Math.min(letters / 100 * size - size * .24,width * .93 - height * tall);
  return h('header',{ref:root, className:'wb-hero', style:width ? {height} : undefined},
    h('div',{className:'wb__note wb-hero__note'},note),
    h('h1',{className:'wb__title wb-hero__name', tabIndex:-1, 'data-focus-home':'', style:{fontSize:size, top, clipPath:above(top,size,height), marginLeft:-size * lead}},name),
    width > 0 && h('img',{className:'wb-hero__figure', src:reader, alt:'', draggable:false, style:{height:height * .985, marginLeft:lean}}),
    h('i',{className:'wb-hero__line'}));
}
