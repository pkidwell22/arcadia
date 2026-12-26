import { createElement, useLayoutEffect, useRef, useState } from 'react';
import * as sdk from '@hermes/plugin-sdk';

// Its ink plates are the selected Layered depth comparison.
// Keep the native chat splash, label, and Wing as an immediate fallback until paint.
const ASSET = /* PREVIEW_ASSET */;
const ID = 'pm-girl-splash';
const SELECTOR = '[data-slot="aui_intro"] .brand-wing';
const KNOCK = 'KNOCK_URL';
const READY = 'data-pm-girl-ready';
const STYLE = `
${SELECTOR}[${READY}] > span { visibility: hidden !important; }
${SELECTOR} > canvas[data-pm-girl-canvas] {
  position: absolute; inset: 0 auto 0 50%; width: auto; height: 100%;
  max-width: 100%; aspect-ratio: 1; translate: -50% 0; rotate: none;
  mask: none; -webkit-mask: none; opacity: 1; background: none;
  mix-blend-mode: normal; pointer-events: none; visibility: hidden;
}
${SELECTOR}[${READY}] > canvas[data-pm-girl-canvas] { visibility: visible; }
${SELECTOR}[${READY}] + p { display: none !important; }
[data-slot="aui_intro"] [data-pm-girl-greeting] {
  position: relative; z-index: 0; margin: 0 auto; max-width: 100%;
  font-family: 'Michelangelus', Georgia, 'Times New Roman', serif; font-weight: 400;
  text-align: center; color: var(--ui-text-primary, var(--foreground, inherit));
}
[data-pm-girl-greeting] > [data-pm-kicker] {
  display: block; font-size: clamp(17px, calc(var(--pm-mast, 160px) * .16), 27px);
  line-height: 1.2; letter-spacing: -.01em;
}
[data-pm-girl-greeting] > [data-pm-mast] {
  /* The cut-out below is a mask, and a mask ends at this box: below, the padding holds the tails of g and y (the portrait's
     margin takes it back), and at the right what the letter spacing leaves out. */
  display: block; width: max-content; padding: 0 .055em .26em 0; margin: .04em auto 0; white-space: nowrap;
  font-size: var(--pm-mast, 160px); line-height: .8; letter-spacing: -.055em;
}
/* The words stay anchored; only her ink layers follow the cursor. She stands in front of the name: the name is
   cut by her silhouette, so any background shows through. */
[data-pm-girl-greeting][data-pm-knock] > [data-pm-mast] {
  -webkit-mask: url(${KNOCK}) no-repeat, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: url(${KNOCK}) no-repeat exclude, linear-gradient(#000 0 0);
  -webkit-mask-size: var(--pm-kw) var(--pm-kh), 100% 100%;
  mask-size: var(--pm-kw) var(--pm-kh), 100% 100%;
  -webkit-mask-position: var(--pm-kx) var(--pm-ky), 0 0;
  mask-position: var(--pm-kx) var(--pm-ky), 0 0;
}
${SELECTOR}[${READY}] { position: relative; z-index: 1; margin-top: calc(var(--pm-mast, 160px) * -.73) !important; }
/* A project's new chat: its painting fragment (pm-projects) stands where she does. The painting's own dark is the page's
   black, so it needs no cut in the name. */
${SELECTOR}[${READY}][data-pm-figured] > canvas[data-pm-girl-canvas] { visibility: hidden; }
${SELECTOR}[${READY}][data-pm-figured] > img[data-pm-fragment] {
  position: absolute; inset: auto auto 0 50%; height: 100%; width: auto; max-width: var(--pm-fragment-wide, 100%); aspect-ratio: auto;
  object-fit: contain; object-position: 50% 100%; translate: -50% 0; rotate: none; mask: none; -webkit-mask: none;
  opacity: 1; background: none; mix-blend-mode: normal; transition: none; pointer-events: none; user-select: none;
}
/* One who sits, sits on the name: at its right end, over the tops of the letters, with the greeting at the left. */
[data-pm-girl-greeting][data-pm-seated] { translate: 0 var(--pm-seat-down, 0px); }
[data-pm-girl-greeting][data-pm-seated] > [data-pm-kicker] { width: var(--pm-seat-name, auto); max-width: 100%; margin: 0 auto; text-align: left; }
${SELECTOR}[${READY}][data-pm-figured] > img[data-pm-fragment][data-seated] {
  inset: var(--pm-seat-top, 0) auto auto var(--pm-seat-left, 0); height: var(--pm-seat-h, auto); width: var(--pm-seat-w, auto); max-width: none; translate: none;
}
${SELECTOR}[${READY}][data-pm-wait] > :is(canvas[data-pm-girl-canvas], img[data-pm-fragment]) { visibility: hidden; }
${SELECTOR}[${READY}][data-pm-figured] > img[data-pm-fragment][data-hangs] { -webkit-mask: linear-gradient(transparent, #000 17%); mask: linear-gradient(transparent, #000 17%); }
[data-pm-chat-greeting][hidden] { display: none; }
@media (prefers-reduced-motion: no-preference) {
  [data-pm-girl-greeting][data-pm-enter] + ${SELECTOR} > img[data-pm-fragment] { animation: pm-girl-settle .24s cubic-bezier(.22,1,.36,1) both; }
  [data-pm-girl-greeting][data-pm-enter] > [data-pm-mast] { animation: pm-girl-rise .24s cubic-bezier(.22,1,.36,1) both; }
  [data-pm-girl-greeting][data-pm-enter] > [data-pm-kicker] { animation: pm-girl-rise .24s cubic-bezier(.22,1,.36,1) both; }
  [data-pm-girl-greeting][data-pm-enter] + ${SELECTOR} > canvas[data-pm-girl-canvas] { animation: pm-girl-settle .24s cubic-bezier(.22,1,.36,1) both; }
}
@keyframes pm-girl-rise { from { opacity: 0; translate: 0 8px; } }
@keyframes pm-girl-settle { from { opacity: 0; } }
`;
const colors = {blue:ASSET.blue,green:[108,154,23],red:[204,32,15]};
const masks = ['full','faceInk','movingInk','fringe','faceFringe','outerFringe'];
const sprites = [['full','blue'],['faceInk','blue'],['movingInk','blue'],
  ...['fringe','faceFringe','outerFringe'].flatMap(key=>[[key,'green'],[key,'red']])];
const clamp = (v,min,max) => Math.max(min,Math.min(max,v));
function canvas() { return document.createElement('canvas'); }
const OWNER = '';   // the name until one is chosen in Settings
const LONGEST = 40;
const tidy = name => typeof name === 'string' ? name.trim().slice(0,LONGEST).trim() : OWNER;
function greeting(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 12) return 'Good morning,';
  if (hour >= 12 && hour < 17) return 'Good afternoon,';
  if (hour >= 17 && hour < 21) return 'Good evening,';
  return 'Good to see you,';
}
function setVar(el, key, value) {
  if (el.style.getPropertyValue(key) !== value) el.style.setProperty(key, value);
}

function prepare(art, size, images) {
  art.node.width = art.work.width = size;
  art.node.height = art.work.height = size;
  const scale = size * .88 / ASSET.h;
  for (const [mask,color] of sprites) {
    const key = `${mask}:${color}`;
    const sprite = art.inks[key] ??= canvas();
    sprite.width = Math.round((ASSET.w + 2 * ASSET.edge) * scale);
    sprite.height = Math.round((ASSET.h + 2 * ASSET.edge) * scale);
    const ctx = sprite.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(images[mask],0,0,sprite.width,sprite.height);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = `rgb(${colors[color].join(',')})`;
    ctx.fillRect(0,0,sprite.width,sprite.height);
  }
}
function paint(art, ctx, mask, color, x=0, y=0, opacity=1) {
  const sprite = art.inks[`${mask}:${color}`];
  const size = ctx.canvas.width;
  ctx.globalAlpha = opacity;
  ctx.drawImage(sprite,(size - sprite.width)/2 + x*size,(size - sprite.height)/2 + y*size);
  ctx.globalAlpha = 1;
}
function plate(art, mask, color, dx, dy) {
  const green = color === 'green';
  paint(art,art.buffer,mask,color,(green ? .0056 : -.0080)+dx,(green ? .0057 : -.0037)+dy,green ? .44 : .42);
}
function draw(art) {
  const { ctx, buffer, work, depthX: x, depthY: y, inputX: ix, inputY: iy } = art;
  const size = art.node.width;
  if (!art.inks['full:blue']) return;
  const neutral = Math.abs(ix)+Math.abs(iy)+Math.abs(x)+Math.abs(y)<.0005;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0,0,size,size);
  if (neutral) paint(art,ctx,'full','blue');
  else {
    ctx.globalCompositeOperation = 'lighter';
    paint(art,ctx,'faceInk','blue');
    paint(art,ctx,'movingInk','blue',x*.009,y*.008);
  }
  for (const [color,sign] of [['green',1],['red',-1]]) {
    buffer.clearRect(0,0,size,size);
    buffer.globalCompositeOperation = 'lighter';
    if (neutral) plate(art,'fringe',color,0,0);
    else {
      plate(art,'faceFringe',color,sign*ix*.0018,sign*iy*.0018);
      plate(art,'outerFringe',color,sign*x*.016,sign*y*.014);
    }
    ctx.globalCompositeOperation = 'screen';
    ctx.drawImage(work,0,0);
  }
  ctx.globalCompositeOperation = 'source-over';
}

function Settings({ first, rename }) {
  const [name, setName] = useState(first);
  return createElement(sdk.ListRow,{
    title:'Your name',description:'Shown large under the greeting on the new chat page. Leave it empty for the greeting alone.',
    action:createElement(sdk.Input,{value:name,maxLength:LONGEST,'aria-label':'Your name',placeholder:'No name',
      onChange:event=>{ setName(event.target.value); rename(event.target.value); }})
  });
}

// A new chat beside others exists before its first message, and the app leaves its empty page to plugins (chat.empty). It
// gets the same greeting as a fresh one: the app's own markup for that, which the code below dresses. Where another
// plugin draws the page itself (a bot's face) it stands down. The theme's headline steps aside by itself.
function ChatGreeting() {
  const ref = useRef(null), [alone,setAlone] = useState(true);
  useLayoutEffect(() => {
    const me = ref.current, place = me?.parentElement;
    if (!place) return;
    const look = () => setAlone(![...place.children].some(other=>other!==me && !other.hasAttribute('data-t3-empty-hero')));
    const seen = new MutationObserver(look);
    look(); seen.observe(place,{childList:true});
    return () => seen.disconnect();
  },[]);
  return createElement('div',{ref,'data-slot':'aui_intro','data-pm-chat-greeting':'',hidden:!alone,className:'pointer-events-none flex w-full min-w-0 flex-col items-center justify-center px-0.5 py-6 text-center text-muted-foreground sm:px-6 lg:px-8'},createElement('div',{className:'w-full min-w-0'},
    createElement('div',{className:'brand-wing mb-3',role:'img','aria-label':'Hermes Agent'},createElement('span'),createElement('span'),createElement('span'))));
}

export default {
  id: ID,
  name: 'New chat greeting',
  description: 'A greeting by time of day with the layered Hermes girl in front of it. Your name is in its settings. Disable to restore the original splash.',
  register(ctx) {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const mounted = new Map();
    let images = null, decoding = false, decodeFailed = false, disposed = false;
    let raf = 0, last = 0;
    let scanDeferred = false;
    let pointerQueued = false, pointerX = 0, pointerY = 0;
    let interactionBound = false;
    let name = tidy(ctx.storage?.get('name', OWNER) ?? OWNER);
    const css = document.createElement('style');
    css.textContent = STYLE;
    document.head.append(css);

    function kick() {
      if (!raf && !disposed && !motion.matches && !document.hidden) raf = requestAnimationFrame(tick);
    }
    function tick(now) {
      raf = 0;
      if (disposed || motion.matches || document.hidden) { last = 0; return; }
      if (pointerQueued) applyMove();
      const dt = last ? clamp(now-last,1,42) : 16.7;
      const ease = 1-Math.exp(-dt/92);
      let settling = false;
      for (const art of mounted.values()) {
        if (!art.visible || !art.dirty) continue;
        if (art.release) {
          art.release.at ??= now;
          const t = clamp((now-art.release.at)/600,0,1), rest = (1-t)**3;
          art.inputX = art.release.x*rest; art.inputY = art.release.y*rest;
          if (t===1) art.release = null;
        }
        art.depthX += (art.inputX-art.depthX)*ease;
        art.depthY += (art.inputY-art.depthY)*ease;
        if (!art.release && Math.abs(art.inputX-art.depthX)+Math.abs(art.inputY-art.depthY)<.0015) {
          art.depthX = art.inputX; art.depthY = art.inputY; art.dirty = false;
        }
        draw(art);
        settling ||= art.dirty;
      }
      last = settling ? now : 0;
      if (settling) kick();
    }
    function reset(art) {
      art.inputX=art.inputY=art.depthX=art.depthY=0;
      art.release=null; art.dirty=false;
      draw(art);
    }
    function releaseAll() {
      stopPointer();
      for (const art of mounted.values()) {
        if (!art.visible || art.release || (!art.inputX && !art.inputY)) continue;
        art.release = { x:art.inputX,y:art.inputY,at:null }; art.dirty = true;
      }
      if ([...mounted.values()].some(art=>art.visible&&art.dirty)) kick();
    }
    function stopPointer() { pointerQueued=false; }
    function applyMove() {
      pointerQueued=false;
      for (const art of mounted.values()) {
        if (!art.visible || art.figure) continue;
        const box = art.node.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const x = clamp(2*(pointerX-box.left)/box.width-1,-1,1);
        const y = clamp(2*(pointerY-box.top)/box.height-1,-1,1);
        if (x===art.inputX && y===art.inputY && !art.release) continue;
        art.inputX=x; art.inputY=y; art.release=null; art.dirty=true;
      }
    }
    function onMove(e) {
      if (motion.matches || document.hidden || e.pointerType==='touch' || !images) return;
      pointerX=e.clientX; pointerY=e.clientY; pointerQueued=true;
      kick();
    }
    function syncInteraction() {
      const want = mounted.size > 0 && !disposed;
      if (want === interactionBound) return;
      interactionBound = want;
      if (want) {
        window.addEventListener('pointermove',onMove,{passive:true});
        window.addEventListener('resize',onResize,{passive:true});
        window.addEventListener('blur',releaseAll);
        document.documentElement.addEventListener('pointerleave',releaseAll);
        motion.addEventListener('change',syncMotion);
      } else {
        window.removeEventListener('pointermove',onMove);
        window.removeEventListener('resize',onResize);
        window.removeEventListener('blur',releaseAll);
        document.documentElement.removeEventListener('pointerleave',releaseAll);
        motion.removeEventListener('change',syncMotion);
        stopPointer();
        if (raf) cancelAnimationFrame(raf);
        raf=last=0;
      }
    }
    function syncMotion() {
      if (!document.hidden) for (const art of mounted.values()) { words(art); relayout(art); }
      if (!motion.matches && !document.hidden) return;
      if (raf) cancelAnimationFrame(raf);
      raf=last=0;
      stopPointer();
      for (const art of mounted.values()) reset(art);
    }
    function words(art) {
      // With no name the greeting itself is the large line.
      const [small, large] = name ? [greeting(), name] : ['', greeting().replace(/,$/,'')];
      if (art.kicker.textContent !== small) art.kicker.textContent = small;
      if (art.mast.textContent !== large) art.mast.textContent = large;
    }
    // Size the name to the column, cap it by the portrait, and point the cut-out at her.
    function layout(art) {
      const host = art.wing.parentElement;
      if (!host || !art.heading.isConnected || !art.wing.clientHeight) return;
      const { heading, mast, node } = art;
      setVar(heading, '--pm-mast', '100px');
      const natural = mast.getBoundingClientRect().width;
      if (!natural) return;
      const wide = 100 * host.clientWidth * .92 / natural;   // a long name is smaller, never wider than the chat
      const size = Math.max(Math.min(56, wide * 1.08), Math.min(wide, art.wing.clientHeight * .54, 210));
      setVar(heading, '--pm-mast', `${size.toFixed(1)}px`);
      setVar(art.wing, '--pm-mast', `${size.toFixed(1)}px`);
      const seat = art.figure?.seat || 0;
      heading.toggleAttribute('data-pm-seated',seat > 0); art.img?.toggleAttribute('data-seated',seat > 0);
      if (art.waiting) { heading.removeAttribute('data-pm-knock'); return; }
      if (seat) {
        // As wide as leaves the greeting free, and no higher than the name is long. The whole stands where the others do.
        setVar(heading, '--pm-seat-down', '0px'); setVar(heading, '--pm-seat-name', 'max-content');
        const said = art.kicker.getBoundingClientRect().width; setVar(heading, '--pm-seat-name', `${mast.getBoundingClientRect().width.toFixed(1)}px`);
        const m = mast.getBoundingClientRect(), at = art.wing.getBoundingClientRect(), tall = art.figure.tall, letters = m.height * .755;
        const w = Math.max(m.width * .3, Math.min(m.width * .68, m.width * .74 / tall, tall > .9 ? (m.width * 1.05 - said - 10) / .82 : m.width * 1.05 - said - 18)), h = w * tall;
        const over = letters * seat, first = art.kicker.getBoundingClientRect().top;
        const down = (first + at.bottom) / 2 - (m.top + over - h + m.top + letters) / 2;
        setVar(heading, '--pm-seat-down', `${down.toFixed(1)}px`);
        setVar(art.wing, '--pm-seat-w', `${w.toFixed(1)}px`); setVar(art.wing, '--pm-seat-h', `${h.toFixed(1)}px`);
        setVar(art.wing, '--pm-seat-left', `${(m.left + m.width * 1.05 - w - at.left).toFixed(1)}px`);
        setVar(art.wing, '--pm-seat-top', `${(m.top + down + over - h - at.top).toFixed(1)}px`);
        heading.removeAttribute('data-pm-knock'); return;
      }
      if (art.figure) {
        // A wide one is kept narrower than the name, so it stands lower and the name can be read; a very wide one is let
        // grow until it just reaches the letters. They fill the first .755 of the name's box, the rest holds its tails.
        const m = mast.getBoundingClientRect(), reach = art.wing.getBoundingClientRect().bottom - m.top - m.height * .755 * .88;
        setVar(art.wing, '--pm-fragment-wide', `${Math.max(m.width * .82, reach / art.figure.tall).toFixed(1)}px`);
        heading.removeAttribute('data-pm-knock'); return;
      }
      const m = mast.getBoundingClientRect(), c = node.getBoundingClientRect();
      const left = m.left, top = m.top;
      const kh = c.height * .88, kw = kh * ASSET.w / ASSET.h;
      setVar(heading, '--pm-kw', `${kw.toFixed(2)}px`);
      setVar(heading, '--pm-kh', `${kh.toFixed(2)}px`);
      setVar(heading, '--pm-kx', `${(c.left + (c.width - kw) / 2 - left).toFixed(2)}px`);
      setVar(heading, '--pm-ky', `${(c.top + (c.height - kh) / 2 - top).toFixed(2)}px`);
      heading.setAttribute('data-pm-knock', '');
    }
    // The greeting's size follows the chat's width, and the app holds that width while a sidebar slides:
    // it would change size in one step, at the slide's end or its start. So the size it will have is
    // worked out when the slide begins, and the greeting is scaled towards it on the slide's own timing.
    // The real layout takes over when the app lets go of the width.
    const still = {s:1,y:0};
    const near = (a,b) => Math.abs(a.s-b.s) < .004 && Math.abs(a.y-b.y) < .5;
    const between = (shown,box) => ({s:shown.w/box.w,y:shown.y-box.y});
    const frame = ({s,y}) => ({transform:`translateY(${y}px) scale(${s})`});
    // Lay out and measure without the glide. An important value outranks an animation, which runs on.
    function settled(art) {
      const host = art.wing.parentElement;
      host.style.setProperty('transform','none','important');
      layout(art);
      const mast = art.mast.getBoundingClientRect(), top = host.getBoundingClientRect().top;
      host.style.removeProperty('transform');
      return mast.width ? {w:mast.width,y:mast.top+mast.height/2,at:mast.top+mast.height/2-top} : null;
    }
    // What is on the screen: the last layout and where the glide has brought it.
    function shown(art) {
      if (!art.glide) return art.box;
      const now = getComputedStyle(art.wing.parentElement).transform;
      const m = now === 'none' ? new DOMMatrix() : new DOMMatrix(now);
      return {w:art.box.w*m.a,y:art.box.y+m.f};
    }
    function stopGlide(art) {
      art.glide?.cancel(); art.glide = null;
      art.wing.parentElement?.style.removeProperty('transform-origin');
    }
    function glide(art, from, to, timing) {
      stopGlide(art);
      if (near(from,still) && near(to,still)) return;
      const host = art.wing.parentElement;
      host.style.setProperty('transform-origin',`50% ${art.box.at.toFixed(2)}px`);
      const run = art.glide = host.animate([frame(from),frame(to)],{fill:'both',...timing});
      run.onfinish = ()=>{
        if (near(to,still)) { if (art.glide === run) stopGlide(art); }
        // The app lets go of the width in this same frame or the next; whatever happens, end on the real layout.
        else requestAnimationFrame(()=>requestAnimationFrame(()=>{ if (art.glide === run) { stopGlide(art); resize(art); } }));
      };
    }
    function relayout(art) {
      // The app can lay the chat out for its new width in the frame a slide starts, before the slide's own
      // event comes: that is the slide's beginning, not a change of size.
      const track = art.box && !motion.matches && performance.now() > art.sliding && [...art.wing.closest('[data-tree-split]')?.children || []].find(child=>child.getAnimations().some(leads));
      if (track) { slide(track); return; }
      const before = art.box && shown(art), box = settled(art);
      if (!box) return;
      const changed = !art.box || Math.abs(art.box.w-box.w) > .5 || Math.abs(art.box.y-box.y) > .5;
      art.box = box;
      if (!changed || !before) return;
      const from = between(before,box);
      if (motion.matches || performance.now() > art.sliding || near(from,still)) stopGlide(art);
      else glide(art,from,still,{duration:240,easing:'cubic-bezier(.22,1,.36,1)'});
    }
    const leads = move=>move.transitionProperty === 'flex-basis' && move.playState === 'running';
    // A sidebar's track starts to move.
    function onSlide(event) {
      if (event.propertyName === 'flex-basis') slide(event.target);
    }
    function slide(track) {
      const row = track?.parentElement;
      if (motion.matches || document.hidden || !row?.matches?.('[data-tree-split]')) return;
      const moves = [...row.children].flatMap(child=>child.getAnimations()).filter(move=>move.transitionProperty && move.playState === 'running');
      const lead = moves.find(move=>move.transitionProperty === 'flex-basis' && move.effect.target === track);
      if (!lead) return;
      for (const art of mounted.values()) {
        if (!art.box || !row.contains(art.wing)) continue;
        const timing = lead.effect.getTiming(), before = shown(art), times = moves.map(move=>move.currentTime);
        const box = settled(art);
        if (!box) continue;
        // The slide's end, for one measurement: every track at its last width and the app's hold off.
        const thread = art.wing.closest('[data-slot="aui_thread-content"]'), held = thread?.getAttribute('style');
        for (const move of moves) move.currentTime = move.effect.getComputedTiming().endTime;
        for (const key of ['width','max-width','min-width','flex']) thread?.style.removeProperty(key);
        const end = settled(art);
        if (held != null) thread.setAttribute('style',held);
        moves.forEach((move,i)=>{ move.currentTime = times[i]; });
        settled(art);
        art.box = box; art.sliding = performance.now() + Number(timing.duration) + 250;
        if (end) {
          glide(art,between(before,box),between(end,box),{duration:timing.duration,easing:timing.easing});
          // The slide's own start time: a position alone would hold it back until the next frame.
          if (art.glide) { if (lead.startTime == null) art.glide.currentTime = lead.currentTime; else art.glide.startTime = lead.startTime; }
        }
      }
    }
    function resize(art) {
      if (!art.node.clientHeight || !art.node.clientWidth || !images) return;
      const size = Math.round(Math.min(art.node.clientHeight,art.node.clientWidth)*Math.min(3,devicePixelRatio||1));
      if (art.node.width!==size || !art.inks['full:blue']) {
        prepare(art,size,images);
        draw(art);
      }
      if (!art.heading.isConnected) {
        words(art);
        art.wing.before(art.heading);
        // Once per app load, reloads of this plugin included: later new sessions are simply there.
        if (!motion.matches && !globalThis.pmGirlEntered) art.heading.setAttribute('data-pm-enter', '');
        globalThis.pmGirlEntered = true;
      }
      art.wing.setAttribute(READY,'');
      relayout(art);
    }
    // Whose fragment stands there: the chat's surface says which project it is in (none: Home), pm-projects which fragment
    // that has. The girl is Home's, and there where pm-projects is not. An unmodified Hermes says no project, only the main
    // chat's folder, and pm-projects knows whose that is; a new chat beside it keeps the girl.
    const folder = typeof sdk.BROWSER_LIBRARY_AREA === 'string' ? null : sdk.host?.state?.cwd;
    function dress(art) {
      const main = folder && !art.wing.closest('[data-pm-chat-greeting]');
      const project = art.surface?.getAttribute('data-chat-project') || (main && globalThis.hermesProjectOf?.(folder.get())) || 'home';
      const known = globalThis.hermesProjectFigure ? globalThis.hermesProjectFigure(project) : null, waiting = known === undefined, figure = known || null;
      if (art.figure?.src === figure?.src && Boolean(art.waiting) === waiting) return false;
      art.figure = figure; art.waiting = waiting;
      art.wing.toggleAttribute('data-pm-wait',waiting);
      art.wing.toggleAttribute('data-pm-figured',Boolean(figure));
      if (!figure) { art.img?.remove(); art.img = null; return true; }
      if (!art.img) {
        art.img = new Image(); art.img.alt = ''; art.img.draggable = false; art.img.decoding = 'sync';
        art.img.setAttribute('data-pm-fragment',''); art.wing.append(art.img);
      }
      art.img.toggleAttribute('data-hangs',figure.hangs); art.img.src = figure.src;
      return true;
    }
    function dressAll() { for (const art of mounted.values()) if (dress(art)) relayout(art); }
    const surfaces = new MutationObserver(dressAll);
    window.addEventListener('hermes-project-figure',dressAll);
    const leaveFolder = folder?.listen?.(dressAll);
    if (sdk.CHAT_EMPTY_AREA) ctx.register({id:'chat-greeting',area:sdk.CHAT_EMPTY_AREA,data:{render:()=>createElement(ChatGreeting)}});
    const hosts = new Map();
    const sizes = new ResizeObserver(entries=>{
      const affected = new Set();
      for (const entry of entries) {
        const art=mounted.get(entry.target);
        if (art) affected.add(art);
        else for (const other of hosts.get(entry.target) || []) affected.add(other);
      }
      for (const art of affected) resize(art);
    });
    const visibility = new IntersectionObserver(entries=>{
      for (const entry of entries) {
        const art=mounted.get(entry.target);
        if (!art) continue;
        art.visible=entry.isIntersecting;
        if (!art.visible) reset(art);
      }
    });
    function eligible(wing) {
      if (!wing || !wing.isConnected || !wing.matches(SELECTOR)) return false;
      const children = wing.children;
      if (children.length !== 3) return false;
      for (let i=0; i<3; i++) if (children[i].tagName !== 'SPAN') return false;
      return true;
    }
    function loadImages() {
      return Promise.all(masks.map(async key=>{
        const image = new Image(); image.src = ASSET[key]; await image.decode(); return [key,image];
      }));
    }
    function startDecode() {
      if (images || decoding || decodeFailed || disposed || document.hidden) return;
      decoding = true;
      loadImages().then(entries=>{
        decoding = false;
        if (disposed) return;
        images = Object.fromEntries(entries);
        scan();
        document.fonts?.ready.then(()=>{ if (!disposed) onResize(); });
      }).catch(error=>{
        decoding = false;
        if (disposed) return;
        decodeFailed = true;
        scanDeferred = false;
        dom.disconnect();
        console.warn(`[${ID}] Original wing kept:`, error);
      });
    }
    function scan() {
      if (disposed || decodeFailed) return;
      if (document.hidden) { scanDeferred = true; return; }
      scanDeferred = false;
      for (const wing of document.querySelectorAll(SELECTOR)) {
        consider(wing);
      }
    }
    function consider(wing) {
      if (mounted.has(wing) || !eligible(wing)) return;
      if (document.hidden) scanDeferred = true;
      else if (images) add(wing);
      else startDecode();
    }
    function add(wing) {
      // Fail open if the host stops shipping the three native plates.
      const node=canvas(), work=canvas();
      node.setAttribute('data-pm-girl-canvas',''); node.setAttribute('aria-hidden','true');
      const render=node.getContext('2d'), buffer=work.getContext('2d');
      if (!render || !buffer) return;
      const heading=document.createElement('h1');
      heading.setAttribute('data-pm-girl-greeting','');
      const kicker=document.createElement('span'), mast=document.createElement('span');
      kicker.setAttribute('data-pm-kicker','');mast.setAttribute('data-pm-mast','');
      heading.append(kicker,' ',mast);
      const art={wing,heading,kicker,mast,host:wing.parentElement,surface:wing.closest('[data-chat-surface]'),figure:null,img:null,node,work,ctx:render,buffer,inks:{},visible:false,dirty:false,box:null,glide:null,sliding:0,
        inputX:0,inputY:0,depthX:0,depthY:0,release:null};
      node.addEventListener('contextlost',()=>remove(wing));
      mounted.set(wing,art);
      wing.append(node);
      if (art.surface) surfaces.observe(art.surface,{attributes:true,attributeFilter:['data-chat-project']});
      dress(art);
      sizes.observe(wing); visibility.observe(wing);
      if (art.host) {
        let group=hosts.get(art.host);
        if (!group) { group=new Set(); hosts.set(art.host,group); sizes.observe(art.host); }
        group.add(art);
      }
      syncInteraction();
      resize(art);
    }
    function remove(wing) {
      const art=mounted.get(wing);
      if (!art) return;
      mounted.delete(wing);
      stopGlide(art);
      sizes.unobserve(wing);visibility.unobserve(wing);
      if (art.host) {
        const group=hosts.get(art.host);
        if (group) {
          group.delete(art);
          if (!group.size) { hosts.delete(art.host); sizes.unobserve(art.host); }
        }
      }
      wing.removeAttribute(READY);
      wing.style.removeProperty('--pm-mast'); wing.style.removeProperty('--pm-fragment-wide');
      art.heading.remove();
      art.node.remove();
      art.img?.remove();
      wing.removeAttribute('data-pm-figured'); wing.removeAttribute('data-pm-wait'); for (const key of ['w','h','left','top']) wing.style.removeProperty(`--pm-seat-${key}`);
      syncInteraction();
    }
    const dom = new MutationObserver(records=>{
      if (disposed || decodeFailed) return;
      let removed=false;
      for (const record of records) {
        if (mounted.size && record.removedNodes.length) removed=true;
        if (!record.addedNodes.length) continue;
        // Also catch hosts assembled in stages, with the three spans last.
        if (record.target.classList?.contains('brand-wing')) consider(record.target);
        for (const node of record.addedNodes) {
          if (node.nodeType!==1 || !node.firstElementChild) continue;
          if (node.classList.contains('brand-wing')) consider(node);
          else if (!node.hasAttribute('data-pm-girl-greeting')) {
            for (const wing of node.getElementsByClassName('brand-wing')) consider(wing);
          }
        }
      }
      if (removed) for (const wing of mounted.keys()) if (!wing.isConnected) remove(wing);
    });
    function onResize() { for (const art of mounted.values()) resize(art); }
    function onVisibility() {
      if (!document.hidden && scanDeferred) scan();
      syncMotion();
    }
    const root = document.body || document.documentElement;
    if (root) dom.observe(root,{childList:true,subtree:true});
    document.addEventListener('visibilitychange',onVisibility);
    document.addEventListener('transitionrun',onSlide);
    scan();
    function rename(next) {
      name = tidy(next);
      ctx.storage?.set('name', name);
      for (const art of mounted.values()) { words(art); relayout(art); }
    }
    ctx.registerSettingsPage?.({id:'settings',title:'New chat greeting',icon:'person',render:()=>createElement(Settings,{first:name,rename})});
    ctx.onDispose(()=>{
      disposed=true;
      if (raf) cancelAnimationFrame(raf);
      raf=last=0; scanDeferred=false;
      dom.disconnect();surfaces.disconnect();window.removeEventListener('hermes-project-figure',dressAll);leaveFolder?.();sizes.disconnect();visibility.disconnect();
      document.removeEventListener('visibilitychange',onVisibility);
      document.removeEventListener('transitionrun',onSlide);
      for (const wing of [...mounted.keys()]) remove(wing);
      syncInteraction();
      css.remove();
    });
  }
};
