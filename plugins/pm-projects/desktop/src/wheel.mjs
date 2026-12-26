// The painting wheel at the right of New project: every painting of the library on the rim of a circle that is mostly
// outside the window. Scrolling, dragging or the arrow keys turn it, and the one that comes to the front steps off the rim
// and stands on the line, as large as on the project's page. The pictures are moved by hand, without React, once a frame.
import { createElement as h, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { mod, nearest, offset, placeOf, scrolled, settleAt, turn, wheelOf } from './wheel-logic.mjs';

const HAND = 13, ITSELF = 4.5, LEAD = 4;   // it comes in turning from four paintings away
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** `api.current.show(id)` turns it there by itself. `front(id)`: this one is passing the front. `chosen(id, byHand)`: it
 *  will come to rest here. `width`, `height`: the stage's, to measure again when they change. It listens for scrolling on the whole page it lies in. */
export function Wheel({list, api, width, height, now, front, chosen, disabled}) {
  const root = useRef(null), grip = useRef(null), rim = useRef(null), pictures = useRef([]), box = useRef(null), says = useRef({}); says.current = {front, chosen, disabled};
  const s = useRef({at:0, speed:0, out:1, goal:0, rest:0, pull:ITSELF, shown:false, last:-1, frame:0, time:0, over:null, idle:0, held:null}).current, count = list.length;

  const draw = () => {
    if (!box.current || !s.shown) return;
    const {wheel, stage} = box.current;
    list.forEach((f,i) => {
      const node = pictures.current[i], d = offset(i,s.at,count), to = stage[i], p = placeOf(d,wheel,to,f.tall,s.out); if (!node) return;
      node.style.visibility = p.hidden ? 'hidden' : 'visible'; if (p.hidden) return;
      node.style.transform = `translate(${(p.x - to.width / 2).toFixed(2)}px,${(p.y - to.height / 2).toFixed(2)}px) rotate(${p.turn.toFixed(4)}rad) scale(${p.scale.toFixed(4)})`;
      node.style.filter = p.light > .995 ? 'none' : `brightness(${(s.over === i ? Math.max(p.light,.95) : p.light).toFixed(3)})`;
      node.style.zIndex = 40 - Math.round(Math.abs(d) * 2);
    });
    const first = mod(Math.round(s.at),count); if (first !== s.last) { s.last = first; says.current.front(list[first].id) }
  };
  const go = () => {
    if (calm()) { Object.assign(s,{at:Math.round(s.goal), speed:0, out:1}); return draw() }
    if (s.frame) return; s.time = performance.now(); root.current.dataset.turning = '';
    const tick = time => {
      if (!root.current) return;
      const next = s.held ? {...turn(s,s.goal,40,(time - s.time) / 1000), still:false} : turn(s,s.goal,s.pull,(time - s.time) / 1000); s.time = time; Object.assign(s,{at:next.at, speed:next.speed, out:next.out}); draw();
      if (next.still && !s.idle) { s.frame = 0; delete root.current.dataset.turning } else s.frame = requestAnimationFrame(tick);
    };
    s.frame = requestAnimationFrame(tick);
  };
  const rest = to => { clearTimeout(s.idle); s.idle = 0; s.goal = s.rest = to; says.current.chosen(list[mod(to,count)].id,true); go() };
  const push = by => { s.pull = HAND; s.goal += by; clearTimeout(s.idle); s.idle = setTimeout(() => rest(settleAt(s.goal,s.rest)),130); go() };
  const ready = () => s.shown && !says.current.disabled;

  useImperativeHandle(api,() => ({show(id) {
    const i = list.findIndex(f => f.id === id); if (i < 0) return;
    if (!s.shown) { s.shown = true; s.at = calm() ? i : i - LEAD; s.out = calm() ? 1 : 0; root.current.dataset.shown = '' }
    s.pull = ITSELF; s.goal = s.rest = nearest(i,Math.round(s.at),count); says.current.chosen(id,false); go();
  }}));

  // Where everything is. The page is measured, so the figure stands to the pixel where the project's page will have it.
  useLayoutEffect(() => {
    const place = root.current.parentElement, stage = place.querySelector('.pj-make__stage');
    const read = () => {
      const a = place.getBoundingClientRect(), b = stage.getBoundingClientRect(), left = b.left - a.left, top = b.top - a.top, scale = b.height / 560 * 1247;
      const wheel = wheelOf({wide:a.width, free:a.width - left - b.width, middle:top + b.height * .5});
      box.current = {wheel, stage:list.map(f => { const w = f.w * scale, t = w * f.tall; return {width:w, height:t, x:left + f.x * b.width + w / 2, y:f.hangs ? top + t / 2 : top + b.height - t / 2} })};
      box.current.stage.forEach((to,i) => { const n = pictures.current[i]; if (n) Object.assign(n.style,{width:to.width + 'px', height:to.height + 'px'}) });
      const inner = wheel.r - wheel.size * .68; Object.assign(rim.current.style,{width:2 * inner + 'px', height:2 * inner + 'px', left:wheel.x - inner + 'px', top:wheel.y - inner + 'px'});
      Object.assign(grip.current.style,{left:left + b.width + 8 + 'px', top:'84px', height:Math.max(0,2 * wheel.y - 168) + 'px'}); draw();
    };
    read(); const seen = new ResizeObserver(read); seen.observe(place); seen.observe(place.querySelector('form')); return () => seen.disconnect();
  },[width,height]);

  useEffect(() => {
    const place = root.current.parentElement, wheel = e => {
      if (e.ctrlKey || !ready()) return;
      const own = e.target.closest('textarea:not(.pj-make__name),ul'), scroller = place.closest('.pj');
      if (own && own.scrollHeight > own.clientHeight + 1) return;   // a long idea scrolls itself
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 1 && !e.target.closest('.pj-make__stage,.pj-wheel')) return;   // a low window: the page scrolls under the line
      e.preventDefault(); const by = scrolled(e); if (by) push(by);
    };
    place.addEventListener('wheel',wheel,{passive:false}); return () => { place.removeEventListener('wheel',wheel); cancelAnimationFrame(s.frame); clearTimeout(s.idle) };
  },[]);

  // Which place on the wheel a point is at, counted from the front.
  const placeAt = e => { const {wheel} = box.current, a = root.current.getBoundingClientRect(); return Math.atan2(e.clientY - a.top - wheel.y,wheel.x - (e.clientX - a.left)) / wheel.step };
  const point = e => { const i = e ? mod(Math.round(s.at) + Math.round(placeAt(e)),count) : null; if (i === s.over) return; s.over = i; grip.current.title = i === null ? '' : `${list[i].title}, ${list[i].by}`; draw() };
  const down = e => { if (e.button || !ready()) return; e.currentTarget.setPointerCapture(e.pointerId); clearTimeout(s.idle); s.idle = 0; s.goal = s.at; s.held = {from:placeAt(e), at:s.at, moved:false, seen:[[e.timeStamp,s.at]]} };
  const move = e => {
    if (!s.held) return ready() && point(e); const by = s.held.from - placeAt(e); if (!s.held.moved && Math.abs(by) < .08) return;
    s.held.moved = true; s.over = null; s.goal = s.held.at + by; s.held.seen = [...s.held.seen.filter(([t]) => e.timeStamp - t < 90),[e.timeStamp,s.goal]]; go();
  };
  const up = e => {
    const held = s.held; if (!held) return; s.held = null; s.pull = HAND;
    if (e.type === 'pointercancel' || !held.moved) return rest(Math.round(held.at) + (held.moved || e.type === 'pointercancel' ? 0 : Math.round(held.from)));
    const [[t,from]] = held.seen, rate = e.timeStamp - t > 8 ? (s.goal - from) / (e.timeStamp - t) * 1000 : 0; s.pull = Math.abs(rate) > 6 ? 6 : HAND;   // let go while it moves, it runs on
    rest(settleAt(s.goal + rate * .35,s.rest));
  };
  const key = e => { const by = {ArrowDown:1, ArrowRight:1, ArrowUp:-1, ArrowLeft:-1, PageDown:5, PageUp:-5}[e.key]; if (!by || !ready()) return; e.preventDefault(); s.pull = HAND; rest(s.rest + by) };
  const i = list.findIndex(f => f.id === now);
  return h('div',{ref:root, className:'pj-wheel'},h('i',{ref:rim, className:'pj-wheel__rim'}),
    list.map((f,n) => h('img',{key:f.id, ref:node => { pictures.current[n] = node }, className:'pj-wheel__one', 'data-one':f.id, 'data-hangs':f.hangs ? '' : undefined, src:f.src, alt:'', draggable:false, decoding:'async'})),
    h('div',{ref:grip, className:'pj-wheel__grip', role:'slider', tabIndex:0, 'aria-label':'Painting', 'aria-orientation':'vertical', 'aria-valuemin':1, 'aria-valuemax':count, 'aria-valuenow':i + 1, 'aria-valuetext':i < 0 ? '' : `${list[i].title}, ${list[i].by}`, 'aria-disabled':disabled || undefined,
      onPointerDown:down, onPointerMove:move, onPointerUp:up, onPointerCancel:up, onPointerLeave:() => !s.held && point(null), onKeyDown:key}));
}
