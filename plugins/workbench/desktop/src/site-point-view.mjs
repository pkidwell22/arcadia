// The host's side of Point (site-point.mjs): the outline over the part under the pointer, and the small box that says what
// should change. Drawn over the site's frame, never in it.
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconButton } from './icons.mjs';
import { pointName, readPoint } from './site-point.mjs';

// on: whether Point is on. frame(): the site's iframe. frameId: changes with the document in it.
export function usePoint({on, frame, frameId, stop}) {
  const [point,setPoint] = useState(null), picked = useRef(false), ended = useRef(stop);
  ended.current = stop;
  picked.current = point?.at === 'picked';
  const say = word => frame()?.contentWindow?.postMessage({hermesPointing:word},'*');
  useEffect(() => {
    if (!on) return undefined;
    const el = frame();
    const hear = event => {
      if (!event.source || event.source !== frame()?.contentWindow || !event.data || !('hermesPoint' in event.data)) return;
      if (event.data.hermesPoint === null) { ended.current(); return }
      const next = readPoint(event.data.hermesPoint);
      if (next && !(picked.current && next.at === 'over')) setPoint(next);
    };
    const start = () => { if (!picked.current) say('on') };   // a page that is still loading, or was drawn again
    window.addEventListener('message',hear);
    el?.addEventListener('load',start);
    start();
    return () => { window.removeEventListener('message',hear); el?.removeEventListener('load',start) };
  },[on,frameId]);
  useEffect(() => { if (on) return () => { say('off'); setPoint(null) } },[on]);
  return {point, wider:() => say('wider')};
}

export function PointLayer({point, wider, frame, onAdd, onStop}) {
  const layer = useRef(null), card = useRef(null), field = useRef(null), [note,setNote] = useState(''), [busy,setBusy] = useState(false), [spot,setSpot] = useState(null);
  const picked = point?.at === 'picked';
  useEffect(() => { if (picked) field.current?.focus() },[picked]);
  // The part's place in the frame, moved to the layer's own corner; the box goes under it, or over it, or where it fits.
  useLayoutEffect(() => {
    const el = frame(), host = layer.current;
    if (!point || !el || !host) { setSpot(null); return }
    const a = el.getBoundingClientRect(), b = host.getBoundingClientRect(), left = a.left - b.left + point.rect.left, top = a.top - b.top + point.rect.top;
    const x = Math.max(0,left), y = Math.max(0,top), right = Math.min(b.width,left + point.rect.width), bottom = Math.min(b.height,top + point.rect.height);
    const tall = card.current?.offsetHeight ?? 84, wide = card.current?.offsetWidth ?? 320, gap = 10;
    const under = bottom + gap + tall <= b.height - gap, over = y - gap - tall >= gap;
    setSpot({box:{left:x, top:y, width:Math.max(0,right - x), height:Math.max(0,bottom - y)}, card:{left:Math.max(gap,Math.min(x,b.width - wide - gap)), top:under ? bottom + gap : over ? y - gap - tall : Math.max(gap,b.height - tall - gap)}});
  },[point,note === '']);
  const add = async event => {
    event?.preventDefault();
    if (!note.trim() || busy) { field.current?.focus(); return }
    setBusy(true);
    if (!(await onAdd(point,note))) setBusy(false);
  };
  const key = event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onStop() }
    else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) void add(event);
  };
  return h('div',{ref:layer, className:'wb-point', 'data-point':picked ? 'picked' : 'on', onKeyDown:key},
    spot && h('span',{className:'wb-point__box', style:spot.box, 'aria-hidden':'true'}),
    picked ? h('form',{ref:card, className:'wb-point__card', 'aria-label':'What should change', style:spot?.card ?? {visibility:'hidden'}, onSubmit:add},
      h('p',{className:'wb-point__name'},h('span',null,pointName(point)),
        point.more && h(IconButton,{icon:'wider', label:'Take in more', title:'Take in more around it', 'data-point-wider':'', onClick:() => { wider(); field.current?.focus() }}),
        h(IconButton,{icon:'close', label:'Stop pointing', onClick:onStop})),
      h('div',{className:'wb-point__row'},
        h('textarea',{ref:field, rows:1, className:'wb-point__field', 'aria-label':'What should change', placeholder:'What should change?', value:note, maxLength:2000, onChange:event => setNote(event.target.value)}),
        h(IconButton,{icon:'toChat', label:'Add to the message', title:'Add to the message (nothing is sent)', disabled:busy || !note.trim(), 'data-point-add':'', onClick:add})))
      : h('p',{className:'wb-point__hint', role:'status'},'Click what should change. Esc stops.'));
}
