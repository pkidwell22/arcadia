// Rest the pointer on a chat in the sidebar and the last thing asked in it, with its answer, appears beside the list.
// It costs next to nothing: one read of the chat's last messages, asked only once the pointer has come to rest, and kept
// for a short while. Sweeping over the list asks nothing. The card is a picture of a chat: it takes no pointer and no focus.
import { ago } from './words.mjs';
export const OPEN = 260, SWAP = 70, CLOSE = 90, STALE = 320, READ = 110, KEEP = 20000, CARD = {edge:12, gap:12, width:460, height:358};

// Beside the row, level with it, inside the window and clear of the message box; null when there is no room.
export function place(row, side, view, floor = view.height) {
  const left = side.left > view.width - side.right, from = Math.round(left ? side.left - CARD.gap : side.right + CARD.gap), room = left ? from - CARD.edge : view.width - from - CARD.edge, width = Math.min(CARD.width,room);
  const low = floor - 2 * CARD.edge >= CARD.height ? floor : view.height, height = Math.min(Math.round(width * CARD.height / CARD.width),low - 2 * CARD.edge);
  if (room < 280 || height < 180) return null;
  return {height, width, left, x:left ? from - width : from, y:Math.round(Math.max(CARD.edge,Math.min((row.top + row.bottom) / 2 - height / 2,low - CARD.edge - height)))};
}
const INLINE = /(`+)(.+?)\1|\*\*(.+?)\*\*|__(.+?)__|!?\[([^\]]*)\]\([^)]*\)|(?<![\w*])\*(?!\s)([^*]+?)\*(?!\w)/g;
const make = (tag, ...inside) => { const e = document.createElement(tag); e.append(...inside); return e };
function inline(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(INLINE)) { const [whole,,code,bold,strong,link,slanted] = m; out.push(text.slice(at,m.index)); at = m.index + whole.length; out.push(code !== undefined ? make('code',code) : bold ?? strong ? make('b',...inline(bold ?? strong)) : link ?? slanted ?? '') }
  return [...out,text.slice(at)].filter(x => x !== '');
}
// What Markdown means, small: bold, code, headings, lists. Built as elements, so nothing in a chat can become markup.
export function words(text) {
  const box = make('div'); let lines = [], code = null;
  const flush = () => { if (lines.length) box.append(make('p',...inline(lines.join('\n')))); lines = [] };
  for (const line of text.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) { if (code) { if (code.length) box.append(make('pre',code.join('\n'))); code = null } else { flush(); code = [] } continue }
    if (code) { code.push(line); continue }
    const head = /^\s*#{1,6}\s+(.*)$/.exec(line), item = /^(\s*)(?:[-*+]|(\d+[.)]))\s+(.*)$/.exec(line);
    if (!line.trim() || /^\s*(?:[-*_]\s*){3,}$/.test(line) || /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)) flush();
    else if (head) { flush(); box.append(make('h6',...inline(head[1]))) }
    else if (item) { flush(); const row = make('div',make('span',item[2] ?? '•'),make('span',...inline(item[3]))); row.dataset.item = ''; row.style.marginInlineStart = `${Math.min(item[1].length,6) * .5}em`; box.append(row) }
    else if (/^\s*\|.*\|\s*$/.test(line)) { flush(); box.append(make('p',...inline(line.trim().slice(1,-1).split('|').map(c => c.trim()).join(' · ')))) }
    else lines.push(line.replace(/^\s*>\s?/,''));
  }
  flush(); if (code?.length) box.append(make('pre',code.join('\n')));
  return box;
}

// Which chat a row is: by the mark this plugin leaves in it, or in the redesigned sidebar by the row's own key,
// [connection, profile, chat]. A chat of another computer isn't here to be read.
export function chatIn(row) {
  const mark = row.querySelector('[data-ax-chat]'); if (mark) return mark.dataset.axChat;
  try { const [connection,,id] = JSON.parse(row.dataset.sessionKey); return !connection || connection === 'local' ? id : null } catch { return null }
}
// `read(id)` answers {title, model, messages, at, said}.
export function installPreviews(read) {
  const card = make('div'); card.className = 'ax-peek'; card.setAttribute('aria-hidden','true'); document.body.append(card);
  const kept = new Map(); let wanted = null, turn = 0, timers = [], closing = 0, open = false, listening = null;
  const show = on => { open = on; card.toggleAttribute('data-open',on); document.documentElement.toggleAttribute('data-ax-peek',on) };
  const clear = () => { turn++; timers.forEach(clearTimeout); timers = []; clearTimeout(closing) };
  const close = () => { clear(); wanted = null; listening?.abort(); listening = null; show(false) };
  const after = ms => new Promise(done => timers.push(setTimeout(done,ms)));
  const listen = () => {
    if (listening) return; listening = new AbortController(); const {signal} = listening;
    document.addEventListener('pointerdown',close,{capture:true, signal}); document.addEventListener('wheel',close,{capture:true, passive:true, signal});
    document.addEventListener('keydown',e => { if (!/^(?:Tab|Shift|Meta|Control|Alt)$/.test(e.key)) close() },{capture:true, signal});
    for (const type of ['blur','resize','hashchange']) window.addEventListener(type,close,{signal});
  };
  const ask = id => { const had = kept.get(id); if (had && Date.now() - had.at < KEEP) return had.chat; const chat = Promise.resolve(read(id)).catch(() => null); kept.delete(id); kept.set(id,{at:Date.now(), chat}); if (kept.size > 60) kept.delete(kept.keys().next().value); return chat };
  const draw = (chat, box) => {
    const facts = [chat.at && ago(chat.at),chat.model && String(chat.model).split('/').at(-1),chat.messages && `${chat.messages} ${chat.messages === 1 ? 'message' : 'messages'}`].filter(Boolean).join(' · ');
    const stage = make('div',...chat.said.map(m => { const e = make('div',words(m.text)); e.dataset.role = m.role; return e }));
    card.replaceChildren(make('header',make('strong',chat.title || 'Untitled chat'),make('span',facts)),stage);
    Object.assign(card.style,{width:box.width + 'px', height:box.height + 'px'}); for (const [k,v] of [['--ax-side',box.left ? -1 : 1],['--ax-x',box.x + 'px'],['--ax-y',box.y + 'px']]) card.style.setProperty(k,v);
    // From the last question down, with what came before it only where there is room.
    const asked = [...stage.querySelectorAll('[data-role=user]')].at(-1); stage.scrollTop = asked ? asked.offsetTop - 15 : 0;
    stage.toggleAttribute('data-cut',[...stage.children].some(e => e.offsetTop < stage.scrollTop && e.offsetTop + e.offsetHeight > stage.scrollTop + 1));
    stage.toggleAttribute('data-more',stage.scrollHeight - stage.scrollTop - stage.clientHeight > 4);
  };
  const aim = async (id, row) => {
    clearTimeout(closing); if (wanted === row) return;
    clear(); wanted = row; listen(); const mine = turn, here = () => mine === turn && row.isConnected;
    if (open) timers.push(setTimeout(() => mine === turn && show(false),STALE));   // the last chat never stands in for this one for long
    const [chat] = await Promise.all([after(READ).then(() => here() ? ask(id) : null),after(open ? SWAP : OPEN)]);
    if (!here()) return;
    timers.forEach(clearTimeout); timers = [];
    const side = row.closest('[data-tour="sessions-sidebar"]') ?? row, box = document.querySelector('[data-slot="composer-surface"]'), floor = box?.getClientRects().length ? box.getBoundingClientRect().top : undefined;
    const at = chat?.said?.length ? place(row.getBoundingClientRect(),side.getBoundingClientRect(),{width:innerWidth, height:innerHeight},floor) : null;
    if (at) { draw(chat,at); show(true) } else show(false);
  };
  const leave = () => { if (!open) { if (wanted) close(); return } clearTimeout(closing); closing = setTimeout(close,CLOSE) };
  const over = event => {
    if (event.pointerType === 'touch') return;
    const row = event.target?.closest?.('.row-hover:has([data-ax-chat]),[data-session-key]'), id = row && chatIn(row);
    if (id && row.closest('[data-tour="sessions-sidebar"]')) void aim(id,row); else if (wanted) leave();
  };
  document.addEventListener('pointerover',over,{passive:true}); document.documentElement.addEventListener('pointerleave',leave);
  return () => { close(); document.removeEventListener('pointerover',over); document.documentElement.removeEventListener('pointerleave',leave); card.remove() };
}
