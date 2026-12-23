// The Page picker for Send to a Page (sharing.mjs): New Page, or one of the recently edited Pages, found by typing.
// A small panel over the reader with visible rounded corners (the theme's corner factor); Escape or Close cancels
// and focus goes back to the control that opened it. What happens on send is told by the reader's quiet line.
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { newOperationId } from '../api.mjs';
import { IconButton } from '../icons.mjs';
import { sendToPage, sentText } from './sharing.mjs';

const RECENT = 30, SHOWN = 8;
const count = groups => groups.reduce((n, group) => n + group.items.length,0);

export function PagePicker({api, book, groups, scope, from, onClose, onSent}) {
  const [pages,setPages] = useState({phase:'loading', items:[]}), [q,setQ] = useState(''), [busy,setBusy] = useState(false), [problem,setProblem] = useState(null);
  const box = useRef(null), field = useRef(null), ops = useRef({}), total = count(groups);
  useEffect(() => {
    let live = true;
    api.get('/pages',{order:'edited', limit:RECENT}).then(out => { if (live) setPages({phase:'ready', items:Array.isArray(out?.items) ? out.items : []}) },
      () => { if (live) setPages({phase:'error', items:[]}) });
    field.current?.focus();
    return () => { live = false };
  },[]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return pages.items.filter(page => words.every(word => String(page.title ?? '').toLowerCase().includes(word))).slice(0,SHOWN);
  },[pages,q]);
  const close = () => { onClose(); queueMicrotask(() => from?.isConnected && from.focus()) };
  // One operation ID per destination, kept for a retry of the same send.
  const opFor = key => (ops.current[key] ??= {id:newOperationId(), retry:newOperationId()});
  async function send(target) {
    if (busy) return;
    setBusy(true); setProblem(null);
    const op = opFor(target);
    const out = await sendToPage(api,{target, book, groups, operationId:op.id, retryId:op.retry});
    setBusy(false);
    if (!out.ok) { setProblem(out.message); return }
    ops.current[target] = null;
    onSent({pageId:out.pageId, text:sentText(out)});
    queueMicrotask(() => from?.isConnected && from.focus());
  }
  const keys = event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
  };
  return h('div',{className:'bk-pick', role:'dialog', 'aria-label':'Send to a doc', 'data-page-picker':'', ref:box, onKeyDown:keys},
    h('div',{className:'bk-pick__head'},
      h('h2',{className:'bk-pick__title'},'Send to a doc'),
      h(IconButton,{icon:'close', label:'Close', onClick:close})),
    h('p',{className:'bk-pick__what', 'data-pick-what':''},`${total === 1 ? '1 highlight' : `${total.toLocaleString()} highlights`}${scope ? ` from ${scope}` : ''}, with notes and answered questions.`),
    h('button',{type:'button', className:'bk-pick__new', 'data-pick-new':'', disabled:busy, onClick:() => void send('new')},'New Doc'),
    h('label',{className:'bk-pick__label', htmlFor:'bk-pick-q'},'Or add to a doc'),
    h('input',{id:'bk-pick-q', ref:field, className:'bk-pick__field', type:'search', value:q, placeholder:'Find a recent doc', autoComplete:'off', spellCheck:false,
      onChange:event => setQ(event.target.value), onKeyDown:event => { if (event.key === 'Enter' && shown[0]) { event.preventDefault(); void send(shown[0].id) } }}),
    pages.phase === 'loading' ? h('p',{className:'bk-pick__line', role:'status'},'Reading your docs…')
      : pages.phase === 'error' ? h('p',{className:'bk-pick__line', role:'alert'},'Couldn’t read your docs. New Doc still works.')
      : !shown.length ? h('p',{className:'bk-pick__line', role:'status'},pages.items.length ? 'No recent doc has that in its title.' : 'No docs yet.')
      : h('ul',{className:'bk-pick__list', 'aria-label':'Recent Docs'},...shown.map(page => h('li',{key:page.id},
        h('button',{type:'button', className:'bk-pick__row', 'data-pick-page':page.id, disabled:busy, onClick:() => void send(page.id)},h('span',{dir:'auto'},page.title || 'Untitled'))))),
    busy && h('p',{className:'bk-pick__line', role:'status'},'Sending…'),
    problem && h('p',{className:'bk-pick__line', role:'alert', 'data-pick-problem':''},problem));
}
