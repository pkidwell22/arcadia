// The small control that appears when text is selected in the reader (CONTRACT.md 7.8). Selecting is the
// browser's own: nothing here intercepts the mouse or the keys while a selection is made. Once a selection in
// one chapter settles, a row of icons appears just above its first line (the line before it has been read), or,
// when there is no room there under the header, just below its last line; never over the selected text, and
// always inside the view (in pages, in clear space only: toolbar.mjs). Keys while it shows: H highlights, N highlights and opens a note, A asks about the
// passage, Escape dismisses it. A selection that leaves the chapter gets one line saying why nothing is offered.
//
// EXTENSION POINT (Ask on a selection): `selectionActions(extra, write)` (anchors.mjs) builds the row; an
// action is {id, icon, label, key?, needsWrite?, run(passage)}. Stage 5 appends {id:'ask', icon:'ask', label:'Ask
// about this passage', key:'a', run} where the Chapter in reader.mjs calls `selectionActions([], write)`, and `run`
// receives the frozen passage built by `passageOf` (anchors.mjs): {bookId, bookTitle, spineIdx, spineHref,
// chapterTitle, digest, start, end, quote, prefix, suffix} (offsets in code points of the chapter text; prefix and
// suffix up to 64 code points of the rendered chapter text around it).
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BAR_GAP, BAR_ROOM, MARGIN_GAP, placeRow, readSelection, wholeWords } from './anchors.mjs';
import { ICONS } from '../icons.mjs';
import { pageScene, placeClear } from './toolbar.mjs';
import { ColorDots } from './palette.mjs';
import { onScreen } from './helpers.mjs';

// Highlight colours (books.colors.v1): four dots after the icons; a dot highlights in its colour and makes it the one
// Highlight and H use from then on. `colors`: {value, onPick(color, state)}, or null (no colours on this connection).
const DOTS = 4 * 28 + 9;
// A dot highlights, so with the dots there the Highlight button would say the same thing twice. H still highlights.
const shownActions = (actions, colors) => actions.filter(action => ICONS[action.icon] && !(colors && action.id === 'highlight'));

// The free margin beside the text column (right in a left-to-right book, left in a right-to-left one), when the
// row fits there with room to spare; else null.
function marginFor(article, page, width) {
  if (!article || !page) return null;
  const column = article.getBoundingClientRect(), box = page.getBoundingClientRect(), pad = parseFloat(getComputedStyle(page).paddingInlineEnd) || 0;
  const rtl = getComputedStyle(article).direction === 'rtl';
  if (rtl) { const free = column.left - box.left - MARGIN_GAP - 16; return free >= width ? {x:column.left - MARGIN_GAP - width, width} : null }
  const free = box.right - pad - column.right - MARGIN_GAP - 16;
  return free >= width ? {x:column.right + MARGIN_GAP, width} : null;
}
// In pages (`paged`: `view` is the clipped spread) only the lines on the pages shown count, and the row goes only where
// it covers no line of text (toolbar.mjs: above or beside the selection, below it, or in the band above or below the
// text block). Scrolling, as before: the margin when wide, else above the selection's first line, else below its last.
function placeFor(range, page, view, head, article, width, paged = false) {
  // Pages: in clear space only, over no line of text (toolbar.mjs).
  if (paged && view) {
    const spot = placeClear({...pageScene(range,article,view,page,page.querySelector('[data-page-foot]')), width:Number.isFinite(width) ? width : 340, room:BAR_ROOM});
    const at = page.getBoundingClientRect();
    return spot && {top:spot.y - at.top, x:spot.x - at.left, where:spot.where};
  }
  const box = page.getBoundingClientRect(), bounds = view?.getBoundingClientRect() ?? {top:0, bottom:window.innerHeight, left:-Infinity, right:Infinity};
  const top = Math.max(bounds.top,head?.isConnected ? head.getBoundingClientRect().bottom : bounds.top);
  const rects = [...range.getClientRects()].filter(r => !paged || (r.left + r.width / 2 > bounds.left && r.left + r.width / 2 < bounds.right));
  const spot = placeRow(rects,top,bounds.bottom,BAR_ROOM,BAR_GAP,paged ? null : marginFor(article,page,width));
  return spot && {top:spot.y - box.top, x:spot.x - box.left, where:spot.where};
}

const keysSaid = actions => {
  const names = {h:'H to highlight it', n:'N to add a note', a:'A to ask about it'};
  const said = actions.map(action => names[action.key]).filter(Boolean);
  return said.length ? `Press ${said.length > 1 ? `${said.slice(0,-1).join(', ')}${said.length > 2 ? ',' : ''} or ${said.at(-1)}` : said[0]}.` : '';
};
export function SelectionBar({article, page, view, head, write, actions, onAction, announce, paged = false, spread = 0, colors = null}) {
  const [state,setState] = useState(null), bar = useRef(null), latest = useRef(null), [left,setLeft] = useState(null), handlers = useRef(null);
  latest.current = state;
  handlers.current = {...handlers.current, actions, onAction, announce, colors};
  useEffect(() => {
    if (!article) return;
    const doc = article.ownerDocument;
    let frame = 0, down = false, shown = false;
    const check = () => {
      frame = 0;
      if (down) return;
      const picked = readSelection(article);
      // The row's width: its icons (34 px each) and padding; a one-line message is wider and never goes in the margin.
      const width = picked?.kind === 'passage' ? shownActions(handlers.current.actions,handlers.current.colors).length * 34 + 8 + (handlers.current.colors ? DOTS : 0) : Infinity;
      const place = picked ? placeFor(picked.range,page,view,head,article,width,paged) : null;
      const next = picked && place ? {...picked, place} : null;
      setState(next);
      if (next && !shown) handlers.current.announce?.(next.kind === 'passage' ? (write ? `Text selected. ${keysSaid(handlers.current.actions)}` : 'Text selected.')
        : next.kind === 'cross' ? 'Highlights stay within one chapter.' : "That's longer than a highlight can be.");
      shown = Boolean(next);
    };
    const isField = node => /^(INPUT|TEXTAREA|SELECT)$/.test(node?.tagName ?? '') || Boolean(node?.isContentEditable);
    const later = () => { if (!frame) frame = requestAnimationFrame(check) };
    // Typing in an input or textarea fires selectionchange on every keystroke; skip it when no selection bar is open.
    const onSelectionChange = () => { if (!latest.current && isField(doc.activeElement)) return; later() };
    handlers.current.later = later;
    const press = event => { if (article.contains(event.target)) down = true };
    const release = () => {
      if (!down) return;
      down = false;
      const picked = doc.getSelection();
      if (picked?.rangeCount && !picked.isCollapsed && article.contains(picked.anchorNode) && article.contains(picked.focusNode)) {
        const range = picked.getRangeAt(0), whole = wholeWords(range);
        if (whole.startOffset !== range.startOffset || whole.endOffset !== range.endOffset) {
          const back = picked.focusNode === range.startContainer && picked.focusOffset === range.startOffset;
          if (back) picked.setBaseAndExtent(whole.endContainer,whole.endOffset,whole.startContainer,whole.startOffset);
          else picked.setBaseAndExtent(whole.startContainer,whole.startOffset,whole.endContainer,whole.endOffset);
        }
      }
      later();
    };
    doc.addEventListener('selectionchange',onSelectionChange);
    doc.addEventListener('pointerdown',press,true);
    doc.addEventListener('pointerup',release,true);
    // Keys while the row shows. Typing in a field, or with a modifier, is never taken.
    const keys = event => {
      const now = latest.current;
      if (!now || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || !onScreen(article)) return;
      if (isField(event.target)) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); doc.getSelection()?.removeAllRanges(); setState(null); return }
      if (now.kind !== 'passage') return;
      const action = handlers.current.actions.find(item => item.key && item.key === event.key.toLowerCase());
      if (action) { event.preventDefault(); event.stopPropagation(); handlers.current.onAction(action,now) }
    };
    doc.addEventListener('keydown',keys,true);
    // The pages laid out again under a selection (the window, the header's search row closing, a turn): placed again.
    const resized = typeof ResizeObserver === 'function' && view ? new ResizeObserver(later) : null;
    resized?.observe(view);
    const relaid = paged && typeof MutationObserver === 'function' ? new MutationObserver(later) : null;
    relaid?.observe(article,{attributes:true, attributeFilter:['style','data-spread']});
    return () => { cancelAnimationFrame(frame); resized?.disconnect(); relaid?.disconnect(); doc.removeEventListener('selectionchange',onSelectionChange); doc.removeEventListener('pointerdown',press,true); doc.removeEventListener('pointerup',release,true); doc.removeEventListener('keydown',keys,true) };
  },[article,page,view,head,write,paged]);
  // A page turned with a selection on it: the row follows the part of the selection now shown (or goes).
  useEffect(() => { if (paged) handlers.current.later?.() },[spread]);
  // Centred on the end of the selection, kept inside the page.
  useLayoutEffect(() => {
    if (!state || !bar.current || !page) { setLeft(null); return }
    const width = bar.current.offsetWidth, room = page.clientWidth;
    setLeft(Math.round(Math.max(8,Math.min(room - width - 8,state.place.x - width / 2))));
  },[state]);
  // Once shown, it glides to the next selection; it never flies in from the last one's place.
  const glides = useRef(false);
  useEffect(() => { if (left === null) { glides.current = false; return undefined } const id = requestAnimationFrame(() => { glides.current = true }); return () => cancelAnimationFrame(id) },[left === null]);
  if (!state) return null;
  const style = {top:`${Math.round(state.place.top)}px`, left:left === null ? `${Math.round(state.place.x)}px` : `${left}px`, visibility:left === null ? 'hidden' : 'visible'};
  if (state.kind !== 'passage') return h('div',{ref:bar, className:'bk-selbar bk-selbar--note', style, 'data-selbar':state.kind, 'data-place':state.place.where},
    h('p',{className:'bk-selbar__line'},state.kind === 'cross' ? 'Highlights stay within one chapter.' : "That's longer than a highlight can be."));
  return h('div',{ref:bar, className:'bk-selbar', role:'toolbar', 'aria-label':'Selected text', style, 'data-selbar':'passage', 'data-place':state.place.where, 'data-color':colors ? colors.value : undefined, 'data-glides':glides.current ? '' : undefined,
    onPointerDown:event => event.preventDefault()},      // keep the selection when a button is pressed
    colors && write ? h(ColorDots,{value:colors.value, label:'Highlight colour', name:color => `Highlight in ${color.label.toLowerCase()}`, onPick:color => colors.onPick(color,state)}) : null,
    ...shownActions(actions,colors && write).map(action => h('button',{key:action.id, type:'button', className:'bk-icon', 'data-action':action.id,
      'aria-label':action.key ? `${action.label} (${action.key.toUpperCase()})` : action.label, title:action.key ? `${action.label} (${action.key.toUpperCase()})` : action.label,
      'aria-keyshortcuts':action.key ? action.key.toUpperCase() : undefined, onClick:() => onAction(action,state)},ICONS[action.icon]())));
}
