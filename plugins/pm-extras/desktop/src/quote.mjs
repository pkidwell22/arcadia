// Highlight words in a chat, and a small button by them, or ⌘L (Ctrl+L), puts them in that chat's message box as a quote.
// The words are kept as they looked: bold, code and lists. Files and the terminal have Hermes's own button for this.
import { readPassage } from './passage.mjs';
const THREAD = '[data-slot="aui_thread-viewport"]', EDITABLE = 'input,textarea,[contenteditable]:not([contenteditable="false"])', GAP = 6, EDGE = 8, MOST = 8000;
const elementOf = node => node instanceof Element ? node : node.parentElement;

export const quoted = text => text.trim().split('\n').map(line => line ? `> ${line}` : '>').join('\n');
// The quote goes under what is written already, with a clear line below it for what comes next.
export const under = (draft, text) => `${draft?.trim() ? draft.trimEnd() + '\n\n' : ''}${quoted(text)}\n\n\n`;   // the message box takes the last line break for its own
// Which chat a message box belongs to, as Hermes's plugin tools name it: a chat in a tile by its id, the main one by the page's address.
export function chatOf(target, hash) {
  if (target?.startsWith('tile:')) return target.slice(5);
  const path = String(hash || '').replace(/^#\/?/,'').split(/[?/]/)[0];
  return target === 'main' && path ? decodeURIComponent(path) : null;
}
export function placeButton(first, last, box, area, size) {
  if (last.bottom <= area.top || first.top >= area.bottom) return null;
  const above = first.top - size.height - GAP, below = last.bottom + GAP, highest = area.top + EDGE, lowest = area.bottom - size.height - EDGE;
  const top = above >= highest ? above : below <= lowest ? below : highest, left = box.left + box.width / 2 - size.width / 2;
  return {left:Math.round(Math.max(area.left + EDGE,Math.min(left,area.right - size.width - EDGE))), top:Math.round(Math.max(highest,Math.min(top,Math.max(highest,lowest))))};
}
function highlight() {
  const selection = getSelection(); if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0), within = elementOf(range.commonAncestorContainer), area = within?.closest(THREAD), surface = area?.closest('[data-composer-target]');
  // A chat that is only being watched has no message box, so it offers nothing.
  if (!surface || within.closest(EDITABLE) || !surface.querySelector('[data-slot="composer-rich-input"]')) return null;
  const text = readPassage(selection).trim(); if (!text) return null;
  return {area, range, chat:chatOf(surface.dataset.composerTarget,location.hash), text:text.length > MOST ? text.slice(0,MOST).replace(/\s+\S*$/,'') + '…' : text};
}

export function installQuotes(composer, notify) {
  const button = document.createElement('button'), key = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘L' : 'Ctrl+L', hint = document.createElement('kbd');
  button.type = 'button'; button.className = 'ax-quote'; hint.textContent = key; button.append('Add to chat',hint);
  let now = null, pressed = false, frame = 0, busy = false, seen = null;
  const put = () => {
    if (!now?.area.isConnected) return hide();
    const lines = [...now.range.getClientRects()].filter(r => r.width > 0 && r.height > 0); if (!lines.length) return hide();
    const a = now.area.getBoundingClientRect(), area = {left:Math.max(0,a.left), top:Math.max(0,a.top), right:Math.min(innerWidth,a.right), bottom:Math.min(innerHeight,a.bottom)};
    const at = placeButton(lines.reduce((x,r) => r.top < x.top ? r : x),lines.reduce((x,r) => r.bottom > x.bottom ? r : x),now.range.getBoundingClientRect(),area,{width:button.offsetWidth, height:button.offsetHeight});
    button.style.visibility = at ? 'visible' : 'hidden'; if (at) button.style.transform = `translate(${at.left}px,${at.top}px)`;
  };
  const follow = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(put) };
  const hide = () => { now = null; button.remove(); seen?.disconnect(); seen = null; window.removeEventListener('scroll',follow,true); window.removeEventListener('resize',follow) };
  // Read once the highlight is finished, never while it is being drawn.
  const read = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => {
    const next = pressed ? null : highlight(); if (!next) { if (now) hide(); return }
    if (!now) { window.addEventListener('scroll',follow,{capture:true, passive:true}); window.addEventListener('resize',follow) }
    seen?.disconnect(); now = next; button.style.visibility = 'hidden'; if (!button.isConnected) document.body.append(button);
    seen = new ResizeObserver(follow); seen.observe(now.area); if (now.area.firstElementChild) seen.observe(now.area.firstElementChild); put();
  }) };
  const add = async what => {
    if (busy || !what) return; busy = true;
    try {
      const done = await composer.setDraft(what.chat,under(await composer.getDraft(what.chat),what.text));
      // The highlight is let go only once the message box has the words, so nothing is lost if it can't take them.
      if (!done) { notify?.({kind:'warning', message:'That chat\'s message box did not take the quote. Click in it and try again.'}); return }
      const s = getSelection(); if (s?.rangeCount && what.area.contains(s.getRangeAt(0).commonAncestorContainer)) s.removeAllRanges();
      hide(); composer.focus?.(what.chat);
    } finally { busy = false }
  };
  const down = e => { if (button.contains(e.target)) return; pressed = e.button === 0; read() }, up = () => { pressed = false; read() }, changed = () => { if (!pressed) read() };
  const chord = e => { if (e.defaultPrevented || e.key?.toLowerCase() !== 'l' || !(e.metaKey || e.ctrlKey) || e.metaKey === e.ctrlKey || e.shiftKey || e.altKey) return; const what = highlight(); if (!what) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) void add(what) };
  button.addEventListener('mousedown',e => e.preventDefault());   // a press would clear the highlight before the click lands
  button.addEventListener('click',() => void add(now));
  window.addEventListener('pointerdown',down,true); for (const t of ['pointerup','pointercancel']) window.addEventListener(t,up,true); window.addEventListener('blur',up); document.addEventListener('selectionchange',changed); window.addEventListener('keydown',chord,true);
  return () => { cancelAnimationFrame(frame); hide(); window.removeEventListener('pointerdown',down,true); for (const t of ['pointerup','pointercancel']) window.removeEventListener(t,up,true); window.removeEventListener('blur',up); document.removeEventListener('selectionchange',changed); window.removeEventListener('keydown',chord,true) };
}
