// Highlights in the reader (CONTRACT.md 7.8): painted, marked in the margin, opened in place, listed in a drawer.
//
// Painting uses the CSS Custom Highlight API: each highlight is a DOM Range registered under a highlight name and
// tinted with ::highlight(). Nothing is wrapped and no node is split, so the text nodes the offset rule counts
// (offsets.mjs) are exactly the ones drawn from the tree, with or without highlights, and React keeps owning them.
// Ranges are built per rendered part from a sorted leaf index, so hundreds of highlights cost a binary search each.
// A highlight's text is only ever text: quotes and notes are text nodes and textarea values, never markup.
import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { IconButton } from '../icons.mjs';
import { parseMarkdown, renderMarkdown } from '../markdown.mjs';
import { NOTE_LIMIT, clip, cps, groupNotes, noteDate } from './anchors.mjs';
import { cleanColor } from './colors.mjs';
import { ColorDots, ColorMark } from './palette.mjs';

// The questions asked about a highlight's passage, oldest first: each question in bold, its answer upright
// beneath (Markdown drawn as elements, links inert here), folded after a few lines; in the card with Show more.
export const askedLine = ask => (ask.status === 'failed' ? `No answer: ${ask.error || "couldn't get an answer."}` : ask.status === 'stopped' ? 'Stopped before an answer came back.' : 'No answer was saved.');
function AskedItem({ask, fold}) {
  const [open,setOpen] = useState(false), [long,setLong] = useState(false), body = useRef(null);
  const answer = useMemo(() => (ask.status === 'done' && ask.answer ? renderMarkdown(parseMarkdown(ask.answer),h,{}) : null),[ask.answer,ask.status]);
  useLayoutEffect(() => { const node = body.current; if (node && fold && !open) setLong(node.scrollHeight > node.clientHeight + 1) },[answer,open]);
  return h('li',{className:'bk-asked__item', 'data-asked':ask.id, 'data-status':ask.status},
    h('p',{className:'bk-asked__q', dir:'auto'},ask.question),
    answer ? h('div',{className:'bk-asked__a wb-md', ref:body, dir:'auto', 'data-folded':!open ? '' : undefined, 'data-fold':fold ? 'card' : 'list'},answer)
      : h('p',{className:'bk-asked__none'},askedLine(ask)),
    fold && answer && (long || open) ? h('button',{type:'button', className:'bk-asked__more', 'aria-expanded':open, onClick:() => setOpen(on => !on)},open ? 'Show less' : 'Show more') : null);
}
export function AskedList({asks, fold = false}) {
  const rows = Array.isArray(asks) ? asks : [];
  return rows.length ? h('ol',{className:'bk-asked', 'aria-label':'Questions about this passage', 'data-asked-list':''},...rows.map(ask => h(AskedItem,{key:ask.id, ask, fold}))) : null;
}

// Margin marks: a small mark beside each highlight that has a note, and for every highlight a mark that shows only
// when it has keyboard focus, so each one can be reached and opened without a pointer. Positions are measured
// from the painted ranges and again whenever the text column changes size. In pages (`frame`, `geometry`), only the
// highlights on the pages shown (`frame`, the clipped spread) have marks, each beside its own page (in the gutter or the
// outer margin).
export function Marks({article, page, ranges, items, version, onOpen, dir, frame = null, geometry = null}) {
  const [spots,setSpots] = useState([]), [tick,setTick] = useState(0);
  useEffect(() => {
    if (!article || typeof ResizeObserver !== 'function') return;
    // The column (text size, measure) and the page around it (the window, a side rail): either moves the marks.
    const watch = new ResizeObserver(() => setTick(n => n + 1));
    watch.observe(article);
    if (page) watch.observe(page);
    return () => watch.disconnect();
  },[article,page]);
  useLayoutEffect(() => {
    if (!article || !page) { setSpots([]); return }
    const box = page.getBoundingClientRect(), column = article.getBoundingClientRect();
    const view = frame && geometry ? frame.getBoundingClientRect() : null;
    const seen = r => r.width > 0 && r.height > 0 && (!view || (r.left >= view.left - 1 && r.right <= view.right + 1 && r.top >= view.top - 1 && r.bottom <= view.bottom + 1));
    const out = [];
    for (const item of items) {
      const rect = (ranges.get(item.id) ?? []).flatMap(range => [...range.getClientRects()]).find(seen);
      if (!rect) continue;
      // In pages: beside the page the highlight is on (its column, counted from the article's start edge).
      let left = null;
      if (view) {
        const pitch = geometry.pitch, rtl = dir === 'rtl';
        const k = Math.floor(((rtl ? column.right - rect.right : rect.left - column.left) + 2) / pitch);
        left = rtl ? column.right - k * pitch - geometry.measure - box.left - 30 : column.left + k * pitch + geometry.measure - box.left + 8;
      }
      out.push({id:item.id, top:Math.round(rect.top - box.top + (rect.height - 22) / 2), note:Boolean(item.note), quote:item.quote, left});
    }
    out.sort((a, b) => a.top - b.top);
    for (let k = 1; k < out.length; k++) if (out[k].note && out[k - 1].note && out[k].top < out[k - 1].top + 22) out[k].top = out[k - 1].top + 22;
    const side = dir === 'rtl' ? Math.max(0,column.left - box.left - 30) : Math.min(box.width - 26,column.right - box.left + 8);
    setSpots(out.map(spot => ({...spot, left:Math.round(spot.left ?? side)})));
  },[article,page,ranges,version,tick,frame,geometry]);
  return h('div',{className:'bk-marks', 'data-marks':''},...spots.map(spot => h(IconButton,{key:spot.id, icon:'note',
    className:`bk-mark${spot.note ? '' : ' bk-mark--quiet'}`, 'data-mark':spot.id, style:{top:`${spot.top}px`, left:`${spot.left}px`},
    label:spot.note ? `Note on “${clip(spot.quote,48)}”` : `Highlight “${clip(spot.quote,48)}”`,
    onClick:event => onOpen(spot.id,event.currentTarget)})));
}

// A highlight opened in place, under the paragraph where it ends: its note (edited where it is, saved as you type),
// Copy, Delete, Close. Escape closes it and focus goes back to where it was opened from.
export function HighlightCard({item, write, canAsk = false, focusNote, onSave, onCopy, onDelete, onClose, onAsk, onSend = null, onChat = null, reveal = null, onColor = null}) {
  const [text,setText] = useState(item.note ?? ''), [state,setState] = useState('idle');
  const box = useRef(null), field = useRef(null), timer = useRef(null), last = useRef(item.note ?? ''), latest = useRef(text);
  latest.current = text;
  const over = cps(text) > NOTE_LIMIT;
  async function save() {
    clearTimeout(timer.current); timer.current = null;
    const value = latest.current;
    if (value === last.current || cps(value) > NOTE_LIMIT || !write) return;
    setState('saving');
    try { await onSave(item.id,value); last.current = value; setState(latest.current === value ? 'saved' : 'idle') }
    catch { setState('error') }
  }
  useEffect(() => {
    if (focusNote && write) field.current?.focus({preventScroll:true}); else box.current?.focus({preventScroll:true});
    // In pages the card is shown by turning to the page it is on; scrolled, by scrolling it into view.
    if (reveal) reveal(box.current); else box.current?.scrollIntoView?.({block:'nearest'});
    return () => { if (timer.current) { clearTimeout(timer.current); void save() } };
  },[]);
  const change = value => { setText(value); setState('idle'); clearTimeout(timer.current); timer.current = setTimeout(() => void save(),700) };
  const close = () => { void save(); onClose() };
  const size = field => { if (field) { field.style.height = 'auto'; field.style.height = `${field.scrollHeight}px` } };
  useLayoutEffect(() => size(field.current),[text]);
  const status = over ? `${cps(text).toLocaleString()} / ${NOTE_LIMIT.toLocaleString()} characters. A note can be at most ${NOTE_LIMIT.toLocaleString()}.`
    : state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved.' : state === 'error' ? "The note wasn't saved. It will be tried again when you type." : '';
  return h('aside',{className:'bk-hlcard', ref:box, tabIndex:-1, role:'group', 'aria-label':'Highlight', 'data-hlcard':item.id, 'data-skip':'',
    onKeyDown:event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() } }},
    h('div',{className:'bk-hlcard__acts'},
      // Its colour (books.colors.v1): a dot changes it.
      write && onColor ? h(ColorDots,{value:cleanColor(item.color), label:'Colour', className:'bk-hlcard__dots', name:color => `${color.label}${cleanColor(item.color) === color.id ? ' (this highlight’s colour)' : ''}`,
        onPick:color => { if (color !== cleanColor(item.color)) onColor(item,color) }}) : null,
      canAsk && h(IconButton,{icon:'ask', label:'Ask about this passage', 'data-card-ask':'', onClick:event => onAsk?.(item,event.currentTarget)}),
      onChat && h(IconButton,{icon:'toChat', label:'Continue in chat', title:'Continue in chat: put this passage in a new chat. Nothing is sent until you send it there.', 'data-card-chat':'', onClick:() => { void save(); onChat(item) }}),
      onSend && h(IconButton,{icon:'toPage', label:'Send to a doc', 'data-card-send':'', onClick:event => { void save(); onSend(item,event.currentTarget) }}),
      h(IconButton,{icon:'copy', label:'Copy the passage', onClick:() => onCopy(item)}),
      write && h(IconButton,{icon:'trash', label:'Delete highlight', onClick:() => { clearTimeout(timer.current); timer.current = null; onDelete(item) }}),
      h(IconButton,{icon:'close', label:'Close', onClick:close})),
    write ? h('textarea',{ref:field, className:'bk-hlcard__note', rows:1, value:text, placeholder:'Add a note', 'aria-label':'Note', spellCheck:true,
      'aria-invalid':over || undefined, onChange:event => change(event.target.value), onBlur:() => void save()})
      : item.note ? h('p',{className:'bk-hlcard__text'},item.note) : h('p',{className:'bk-hlcard__text bk-hlcard__text--none'},'No note.'),
    h('p',{className:'bk-hlcard__status', role:'status', 'data-note-status':state},status),
    h(AskedList,{asks:item.asks, fold:true}));
}

// The drawer's list: a heading per chapter, each highlight's passage (upright, a few lines), its note beneath and
// its date; choosing one goes to it. Highlights whose passage this edition no longer has come last, kept as they were.
export function NotesList({api, bookId, version, write, canAsk = false, where = null, onJump, onAsk, onDelete, onItems = null, onSend = null, colors = false, quoteOf = null}) {
  const [state,setState] = useState({phase:'loading', items:[]}), [turn,setTurn] = useState(0), [only,setOnly] = useState(null);
  useEffect(() => {
    let live = true;
    api.get(`/books/${bookId}/highlights`).then(out => { if (live) setState({phase:'ready', items:Array.isArray(out?.items) ? out.items : []}) },
      () => { if (live) setState(old => ({phase:'error', items:old.items})) });
    return () => { live = false };
  },[bookId,version,turn]);
  useEffect(() => { onItems?.(state.items) },[state.items]);
  if (state.phase === 'loading' && !state.items.length) return h('p',{className:'bk-state', role:'status'},'Opening the notes…');
  if (state.phase === 'error' && !state.items.length) return h('p',{className:'bk-state', role:'alert'},h('span',null,"Couldn't open the highlights."),h('button',{type:'button', className:'wb-btn', onClick:() => setTurn(n => n + 1)},'Retry'));
  if (!state.items.length) return h('p',{className:'bk-state bk-notes__empty', role:'status', 'data-notes-empty':''},'No highlights yet. Select a passage to keep it here.');
  // Colours (books.colors.v1): each row's colour as a small dot, and, once the book's highlights have more than one,
  // a row of dots that shows only one colour's (pressed again: all).
  const used = colors ? new Set(state.items.map(item => cleanColor(item.color))) : new Set();
  const shown = only && used.has(only) ? state.items.filter(item => cleanColor(item.color) === only) : state.items;
  const {chapters, lost} = groupNotes(shown);
  const row = (item, jump) => h('li',{key:item.id, className:'bk-notes__item', 'data-note-row':item.id},
    h('div',{className:'bk-notes__main'},
      jump ? h('button',{type:'button', className:'bk-notes__open', onClick:() => onJump(item)},
        h('span',{className:'bk-notes__quote', dir:'auto'},quoteOf ? quoteOf(item) : item.quote),
        item.note ? h('span',{className:'bk-notes__note', dir:'auto'},item.note) : null,
        h('span',{className:'bk-notes__date'},colors ? h(ColorMark,{color:cleanColor(item.color)}) : null,[where?.(item),noteDate(item.createdAt)].filter(Boolean).join(' · ')))
        : h('div',{className:'bk-notes__open bk-notes__open--lost'},
          h('span',{className:'bk-notes__quote', dir:'auto'},item.quote),
          item.note ? h('span',{className:'bk-notes__note', dir:'auto'},item.note) : null,
          h('span',{className:'bk-notes__date'},`${noteDate(item.createdAt)} · Not found in this edition`)),
      h(AskedList,{asks:item.asks})),
    jump && canAsk ? h(IconButton,{icon:'ask', label:`Ask about “${clip(item.quote,40)}”`, className:'bk-notes__ask', onClick:() => onAsk?.(item)}) : null,
    !jump && write ? h(IconButton,{icon:'trash', label:`Delete highlight “${clip(item.quote,40)}”`, className:'bk-notes__del', onClick:() => onDelete(item)}) : null);
  return h('div',{className:'bk-notes', 'data-notes':''},
    used.size > 1 ? h('div',{className:'bk-notes__filter', 'data-notes-filter':''},h('span',{className:'bk-notes__filterlabel'},'Show'),
      h(ColorDots,{value:only && used.has(only) ? only : null, label:'Show highlights of one colour', ids:used, name:color => (only === color.id ? `Show all highlights` : `Show only ${color.label.toLowerCase()} highlights`),
        onPick:color => setOnly(old => (old === color ? null : color))})) : null,
    ...chapters.map(group => h('section',{key:`c${group.spineIdx}`, className:'bk-notes__group', 'aria-label':group.title},
      h('div',{className:'bk-notes__chead'},h('h3',{className:'bk-notes__chapter', dir:'auto'},group.title),
        onSend ? h(IconButton,{icon:'toPage', label:`Send highlights from ${group.title} to a doc`, className:'bk-notes__send', 'data-send-chapter':group.spineIdx,
          onClick:event => onSend(group.items,group.title,event.currentTarget)}) : null),
      h('ol',{className:'bk-notes__list'},...group.items.map(item => row(item,true))))),
    lost.length ? h('section',{key:'lost', className:'bk-notes__group bk-notes__group--lost', 'aria-label':'Not found in this edition', 'data-notes-lost':''},
      h('h3',{className:'bk-notes__chapter'},'Not found in this edition'),
      h('p',{className:'bk-notes__why'},'The text of this edition no longer has these passages. They are kept here with their notes.'),
      h('ol',{className:'bk-notes__list'},...lost.map(item => row(item,false)))) : null);
}
