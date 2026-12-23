// Point: click a part of a site and say what should change. This file is what runs in the page, what is believed of
// what it answers, and the words that go into the message box. No React here, so the tests import it directly.
//   host → page  {hermesPointing:'on' | 'off' | 'wider'}
//   page → host  {hermesPoint:{at:'over' | 'picked', rect, word, text, path, more}} or {hermesPoint:null} (Escape)
// The page is not trusted: it is only listened to while Point is on, what it says is cut to short plain text, and that
// lands unsent in the message box.

// In the page, before anything of its own: while Point is on, no press reaches it. It draws nothing and changes
// nothing but the cursor; the outline is the host's.
function pagePoint() {
  let on = false, over = null, picked = null, frame = 0, style = null;
  const words = {A:'link', BUTTON:'button', IMG:'picture', PICTURE:'picture', SVG:'picture', VIDEO:'video', CANVAS:'drawing', INPUT:'field', TEXTAREA:'field', SELECT:'field', P:'text', LI:'list item', UL:'list', OL:'list', TABLE:'table', TD:'cell', TH:'cell', TR:'row', NAV:'menu', HEADER:'header', FOOTER:'footer', FORM:'form', FIGURE:'figure', BLOCKQUOTE:'quote', BODY:'whole page', MAIN:'main part'};
  const wordOf = el => { const tag = el.tagName.toUpperCase(); return /^H[1-6]$/.test(tag) ? 'heading' : words[tag] ?? (el.closest('svg') ? 'picture' : el.children.length ? 'section' : 'text') };
  const textOf = el => (el.getAttribute('aria-label') || el.getAttribute('alt') || el.innerText || el.textContent || el.getAttribute('placeholder') || el.getAttribute('title') || '').replace(/\s+/g,' ').trim().slice(0,200);
  // The shortest path that finds this one element: an id, else tags with a class that says something, else a count.
  const pathOf = el => {
    const only = path => { try { return document.querySelectorAll(path).length === 1 } catch { return false } };
    const step = node => {
      const tag = node.tagName.toLowerCase();
      if (node.id && /^[A-Za-z][\w-]{0,40}$/.test(node.id) && only(`#${node.id}`)) return `#${node.id}`;
      const name = [...node.classList].find(c => /^[A-Za-z][A-Za-z-]{2,30}$/.test(c)), own = name ? `${tag}.${name}` : tag, like = node.parentElement ? [...node.parentElement.children].filter(n => n.matches(own)) : [];
      return like.length > 1 ? `${tag}:nth-of-type(${[...node.parentElement.children].filter(n => n.tagName === node.tagName).indexOf(node) + 1})` : own;
    };
    const parts = [];
    for (let node = el; node && node !== document.documentElement && parts.length < 6; node = node.parentElement) {
      parts.unshift(step(node));
      if (only(parts.join(' > '))) break;
    }
    return parts.join(' > ');
  };
  const tell = (el, at) => {
    const box = el.getBoundingClientRect();
    parent.postMessage({hermesPoint:{at, rect:[box.left,box.top,box.width,box.height], word:wordOf(el), text:textOf(el), path:pathOf(el), more:Boolean(el.parentElement && el !== document.body)}},'*');
  };
  const under = event => { const el = event.composedPath?.()[0] ?? event.target; const node = el instanceof Element ? el : document.body; return node === document.documentElement ? document.body : node.closest('svg') ?? node };
  const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; const el = picked ?? over; if (on && el?.isConnected) tell(el,picked ? 'picked' : 'over') }) };
  const stop = event => { event.preventDefault(); event.stopImmediatePropagation() };
  const set = next => {
    on = next; picked = null; over = null;
    if (on && !style) { style = document.createElement('style'); style.textContent = '*{cursor:crosshair!important}'; document.documentElement.append(style) }
    if (!on) { style?.remove(); style = null }
  };
  window.addEventListener('message',event => {
    if (event.source !== parent) return;
    const ask = event.data?.hermesPointing;
    if (ask === 'on') set(true); else if (ask === 'off') set(false);
    else if (ask === 'wider' && on && picked?.parentElement && picked !== document.body) { event.stopImmediatePropagation(); const box = picked.getBoundingClientRect(); let next = picked.parentElement; for (let b = next.getBoundingClientRect(); next !== document.body && Math.abs(b.width - box.width) < 2 && Math.abs(b.height - box.height) < 2; b = next.getBoundingClientRect()) next = next.parentElement; picked = next === document.documentElement ? document.body : next; tell(picked,'picked') }
  });
  window.addEventListener('pointermove',event => { if (!on || picked) return; const el = under(event); if (el !== over) { over = el; later() } },true);
  for (const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','dblclick','auxclick','contextmenu','submit','dragstart']) window.addEventListener(type,event => { if (on) stop(event) },{capture:true, passive:false});
  window.addEventListener('click',event => { if (!on) return; stop(event); picked = under(event); tell(picked,'picked') },true);
  window.addEventListener('keydown',event => { if (!on) return; stop(event); if (event.key === 'Escape') parent.postMessage({hermesPoint:null},'*') },true);
  window.addEventListener('scroll',later,{capture:true, passive:true});
  window.addEventListener('resize',later);
}
export const POINT_TAG = `<script>(${pagePoint.toString()})()</script>`;

const plain = (value, most) => {
  const text = String(typeof value === 'string' ? value : '').replace(/[\p{C}\s]+/gu,' ').trim();
  const letters = Array.from(text);
  return letters.length > most ? `${letters.slice(0,most).join('').trimEnd()}…` : text;
};
const WORD = /^[a-z][a-z ]{1,20}$/, PATH = /^[\w#.:()> -]{1,300}$/;
// What the page said, as far as it is believed; null for anything else.
export function readPoint(raw) {
  if (!raw || typeof raw !== 'object' || !['over','picked'].includes(raw.at) || !Array.isArray(raw.rect) || raw.rect.length !== 4 || !raw.rect.every(Number.isFinite)) return null;
  const [left, top, width, height] = raw.rect;
  return {at:raw.at, rect:{left, top, width:Math.max(0,width), height:Math.max(0,height)}, word:WORD.test(raw.word) ? raw.word : 'part', text:plain(raw.text,70), path:PATH.test(raw.path) ? raw.path : '', more:raw.more === true};
}
export const pointName = point => `${point.word[0].toUpperCase()}${point.word.slice(1)}${point.text ? ` “${point.text}”` : ''}`;

// The words for the message box. lead: "Change my site …: " (site-view.mjs editRequest). The first point starts the
// request, the next ones of the same site add to it. where: {page, width}. draft: what the box holds now.
export function pointWords({lead, point, where, note, draft = ''}) {
  const head = lead.trim(), at = String(draft ?? '').lastIndexOf(head), said = at < 0 ? '' : draft.slice(at + head.length);
  const numbers = [...said.matchAll(/^\s*(\d+)\. /gm)].map(hit => Number(hit[1])), next = numbers.length ? Math.max(...numbers) + 1 : 1;
  const spot = [where.page,point.path,where.width ? `${Math.round(where.width)} px wide` : null].filter(Boolean).join(' · ');
  const line = `${next}. ${pointName(point)} [${spot}]: ${plain(note,2000)}`;
  return at >= 0 && numbers.length ? line : `${head}\n${line}`;
}
