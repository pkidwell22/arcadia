// The picture on an artifact's card in a reply: the thing itself, in the message, as the sidebars' hover previews show it.
// Drawn by the documents plugin (globalThis.hermesCatalogue.mountCardPicture) for its own cards and for the site and film
// cards of Artifacts; without that plugin a card is the one row it was. The frame has its size from the first moment, so
// nothing in the chat moves when the picture comes. Under it stand the card's words, as on the Artifacts page.
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';

const READY = 'hermes:catalogue-ready';
const mounter = () => (typeof globalThis.hermesCatalogue?.mountCardPicture === 'function' ? globalThis.hermesCatalogue.mountCardPicture : null);

// The card carries data-pictured while it has a picture; card: the class of the card.
export const pictureCss = card => `
.${card}[data-pictured]{flex-direction:column;align-items:stretch;gap:10px;width:min(100%,560px);max-width:none;min-width:0;margin:14px 0 6px;padding:0;border:0}
.${card}[data-pictured]:focus-visible{outline-offset:5px;border-radius:calc(14px * var(--pm-corner-k,1.2))}
.${card}[data-pictured]>span:last-child{min-height:2.55em;padding:0 2px}
.pm-reply-picture{--frame:color-mix(in srgb,var(--ui-text-primary,CanvasText) 14%,transparent);position:relative;display:grid;place-items:center;box-sizing:border-box;width:100%;aspect-ratio:460/282;overflow:hidden;border:1px solid var(--frame);border-radius:calc(14px * var(--pm-corner-k,1.2));corner-shape:var(--pm-corner-shape,round);background:color-mix(in srgb,var(--ui-text-primary,CanvasText) 4%,transparent)}
button:hover>.pm-reply-picture{--frame:color-mix(in srgb,var(--ui-text-primary,CanvasText) 32%,transparent)}
/* The app pictures the page only while nothing lies over it, and asks the pointer: the icon under it must not answer. */
.pm-reply-picture>svg{width:26px;height:26px;pointer-events:none}
.pm-reply-picture__page{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.pm-reply-picture__page[data-painted]{background:#000}`;

// mark: {kind:'file'|'canvas', id, version?, meta?, now?}, or null for a card that shows nothing. meta: a document's manifest,
// where the card has it. now: what it is redrawn for.
// → {pictured, frame(glyph)}. waiting: the card is still being read, so only its place is kept.
export function useReplyPicture(mark, waiting = false) {
  const holder = useRef(null), [mount,setMount] = useState(() => mounter()), [none,setNone] = useState(null);
  const name = mark ? `${mark.kind}:${mark.id}@${mark.version ?? ''}|${mark.now ?? ''}` : null;
  useEffect(() => {
    const again = () => setMount(() => mounter());
    again();
    globalThis.addEventListener?.(READY,again);
    return () => globalThis.removeEventListener?.(READY,again);
  },[]);
  const pictured = Boolean(mount && (waiting || name && none !== name));
  useLayoutEffect(() => {
    if (!pictured || !name || !holder.current) return undefined;
    let stop = null;
    try { stop = mount(holder.current,mark,() => setNone(name)) } catch { /* its icon stays */ }
    return () => { try { stop?.() } catch { /* the plugin that drew it has gone */ } };
  },[mount,pictured,name]);
  return {pictured, frame:glyph => h('span',{key:'picture', className:'pm-reply-picture', 'aria-hidden':'true'},glyph,h('span',{ref:holder, className:'pm-reply-picture__page', inert:true}))};
}
