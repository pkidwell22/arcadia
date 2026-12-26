// One Page: read, edit, history, artifact links, and the Ask rail beside it.
import { writeClipboardText } from '@hermes/plugin-sdk';
import { createElement as h, forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { newOperationId, newRefId } from './api.mjs';
import { AskRail } from './ask-rail.mjs';
import { createAutosave } from './autosave.mjs';
import { canContinueInChat, continueInChat } from './chat.mjs';
import { createDriveApi } from './drive-api.mjs';
import { ProposeRail } from './propose-rail.mjs';
import { diffLines, diffSummary } from './diff.mjs';
import { REF_SCHEME, parseMarkdown, renderMarkdown } from './markdown.mjs';
import { onNews } from './drive-news.mjs';
import { buildRoute } from './route.mjs';
import { ICONS, IconButton } from './icons.mjs';
import { Crumbs, Dialog, ListState, Menu, Row, fmtDate, kindLabel, plural, useApp, useList } from './ui.mjs';
import { useNodeActions } from './node-actions.mjs';

const CANVAS = /^canvas:v(\d+)$/;
const usedRefs = (markdown, refs) => refs.filter(ref => markdown.includes(REF_SCHEME + ref.refId));
const cleanAlias = text => String(text ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,100);
const asText = revision => `${revision.title}\n\n${revision.markdown}`;

// A textarea that is as tall as its text: no inner scrollbar or grip; past the window, the page scrolls.
const GrowingText = forwardRef(function GrowingText(props, outer) {
  const inner = useRef(null);
  const fit = () => { const box = inner.current; if (!box) return; box.style.height = 'auto'; box.style.height = `${box.scrollHeight}px` };
  useLayoutEffect(fit,[props.value]);
  // A narrower column rewraps the text: fit again when the width changes (never on its own height change).
  useEffect(() => {
    const box = inner.current;
    if (!box || typeof ResizeObserver !== 'function') return;
    let width = box.clientWidth;
    const watch = new ResizeObserver(() => { if (box.clientWidth !== width) { width = box.clientWidth; requestAnimationFrame(fit) } });
    watch.observe(box);
    return () => watch.disconnect();
  },[]);
  return h('textarea',{...props, rows:1, ref:node => { inner.current = node; if (typeof outer === 'function') outer(node); else if (outer) outer.current = node }});
});

// A link to one exact artifact revision. It is shown as available only after the owner has read that revision now.
function RefCard({refRow, label, from}) {
  const app = useApp(), number = Number(CANVAS.exec(refRow.revisionId)?.[1] ?? 0), [state,setState] = useState('checking'), [turn,setTurn] = useState(0);
  const name = refRow.displayAlias || label || 'Document';
  useEffect(() => {
    let live = true;
    setState('checking');
    app.api.canvasRevision(refRow.canvasId,number).then(row => { if (live) setState(row?.revision === number ? 'ok' : 'missing') },
      problem => { if (live) setState(problem?.status === 404 || problem?.code === 'unsupported_owner' ? 'missing' : 'unknown') });
    return () => { live = false };
  },[refRow.canvasId,number,turn]);
  const open = () => app.go(`/artifact-view?id=${encodeURIComponent(refRow.canvasId)}&rev=${number}&from=${encodeURIComponent(from)}`);
  return h('span',{className:'wb-ref', 'data-ref':refRow.refId, 'data-ref-state':state},
    h('span',{className:'wb-ref__label'},'Related document:'),
    h('span',{className:'wb-ref__name'},`${name} · v${number}`),
    state === 'ok' ? h('button',{type:'button', className:'wb-btn', 'aria-label':`Open document ${name}, version ${number}`, onClick:open},'Open document')
      : h('span',{className:'wb-ref__state', role:'status'},state === 'checking' ? 'Checking this version…' : state === 'missing' ? 'This version is unavailable.' : "Couldn't check this version."),
    state === 'unknown' && h('button',{type:'button', className:'wb-btn', onClick:() => setTurn(n => n + 1)},'Retry'));
}

function Read({revision, from}) {
  const app = useApp();
  const body = useMemo(() => renderMarkdown(parseMarkdown(revision.markdown),h,{refs:revision.refs,
    onExternal:href => { void app.ctx.os?.openExternal?.(href) },
    renderRef:(refRow, label, key) => h(RefCard,{key, refRow, label, from})}),[revision.revisionId,revision.markdown,from]);
  return revision.markdown.trim() ? h('div',{className:'wb-md', 'data-page-text':''},body) : h('p',{className:'wb-state', 'data-page-text':''},'This doc is empty.');
}

function ArtifactPicker({onClose, onInsert}) {
  const app = useApp(), {api} = app, [chosen,setChosen] = useState(null), [number,setNumber] = useState(1), [busy,setBusy] = useState(false), [error,setError] = useState(null);
  const list = useList(async () => api.get('/canvas'),[]);
  const item = list.items.find(row => row.id === chosen) ?? null;
  async function insert() {
    if (!item || busy) return;
    setBusy(true); setError(null);
    try {
      const row = await api.canvasRevision(item.id,number);
      if (row.revision !== number) throw Object.assign(new Error('That document version is unavailable, so it was not linked.'),{status:404});
      onInsert({refId:newRefId(), canvasId:item.id, revisionId:`canvas:v${number}`, displayAlias:cleanAlias(row.title || item.title) || item.id});
    } catch (problem) {
      if (problem?.unreachable && problem.code !== 'unsupported_owner') { app.setDown(problem); return }
      setBusy(false); setError(problem?.status === 404 ? 'That document version is unavailable, so it was not linked.' : problem?.message || "Couldn't check that version.");
    }
  }
  return h(Dialog,{title:'Link a document', onClose},
    h('p',{className:'wb-dialog__text'},'A link points at one exact version of a saved document. It never follows later versions.'),
    list.items.length > 0 && h('fieldset',{style:{border:0, margin:0, padding:0}},h('legend',{className:'wb-field__label'},'Saved documents'),
      h('ul',{className:'wb-pick'},list.items.map(row => h('li',{key:row.id},h('label',{className:'wb-pick__row'},
        h('input',{type:'radio', name:'wb-artifact', checked:chosen === row.id, onChange:() => { setChosen(row.id); setNumber(row.latest); setError(null) }}),
        h('span',null,row.title),h('span',{className:'wb-pick__kind'},`Latest v${row.latest}`)))))),
    h(ListState,{list, empty:'No saved documents.', noun:'documents'}),
    item && h('label',{className:'wb-field', style:{marginTop:16}},h('span',{className:'wb-field__label'},'Version'),
      h('select',{className:'wb-field__input', value:number, onChange:event => { setNumber(Number(event.target.value)); setError(null) }},
        Array.from({length:item.latest},(_,i) => item.latest - i).map(n => h('option',{key:n, value:n},n === item.latest ? `v${n} (latest now)` : `v${n}`)))),
    item && h('p',{className:'wb-dialog__warn', role:'status', 'data-link-statement':''},`This links “${item.title}” at exactly v${number}.${number === item.latest ? '' : ` The latest is v${item.latest}.`}`),
    error && h('p',{className:'wb-dialog__warn', role:'alert'},error),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'),
      h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:!item || busy, onClick:insert},busy ? 'Checking…' : item ? `Insert link to v${number}` : 'Insert link')));
}

function Compare({title, mine, theirs, theirsLabel, onClose}) {
  return h(Dialog,{title, onClose, wide:true},
    h('div',{className:'wb-compare'},
      h('div',null,h('h3',null,'Your draft'),h('pre',{'data-compare':'mine', tabIndex:0},mine)),
      h('div',null,h('h3',null,theirsLabel),h('pre',{'data-compare':'theirs', tabIndex:0},theirs ?? 'Loading…'))),
    h('div',{className:'wb-dialog__acts'},h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-autofocus':'', onClick:onClose},'Close')));
}

function History({pageId, viewing, turn, onClose, lead}) {
  const app = useApp();
  const list = useList(async () => { const out = await app.api.get(`/nodes/${pageId}/revisions`); return {items:out.revisions, head:out.head, scopeComplete:true} },[pageId,turn]);
  const head = list.extra?.head, bySeq = id => list.items.find(row => row.revisionId === id)?.sequence;
  const reason = row => (row.reason === 'create' ? 'Created' : row.reason === 'restore' ? `Restored from version ${bySeq(row.restoredFrom) ?? 'an earlier one'}`
    : row.reason === 'proposal' ? 'Applied a proposed change' : 'Edited');
  // The instruction of an applied proposal, as the user wrote it (text, never markup), shortened for the list.
  const asked = row => { const said = row.reason === 'proposal' && typeof row.provenance?.instruction === 'string' ? row.provenance.instruction.replace(/\s+/g,' ').trim() : ''; return said.length > 140 ? `${said.slice(0,139)}…` : said };
  return h('aside',{className:'wb-side', 'aria-label':'History', 'data-side':'history'},
    h('div',{className:'wb-side__head'},h('h2',{className:'wb-side__title', tabIndex:-1, ref:lead},'History'),h(IconButton,{icon:'close', label:'Close', title:'Close History', onClick:onClose})),
    list.items.length > 0 && h('ol',{className:'wb-hist', reversed:true},list.items.map(row => {
      const current = row.revisionId === head, shown = viewing ? row.revisionId === viewing : current;
      return h('li',{key:row.revisionId},h('button',{type:'button', className:'wb-hist__row', 'aria-current':shown ? 'true' : undefined, 'data-seq':row.sequence,
        onClick:() => app.go(buildRoute({page:pageId, rev:current ? null : row.revisionId}))},
        h('span',null,`Version ${row.sequence}`),current && h('span',{className:'wb-tag'},'Current'),shown && !current && h('span',{className:'wb-tag'},`Viewing v${row.sequence}`),
        h('span',{className:'wb-hist__meta'},`${fmtDate(row.createdAt,true)} · ${reason(row)}`),
        asked(row) && h('span',{className:'wb-hist__meta wb-hist__asked', 'data-hist-instruction':'', title:row.provenance.instruction},`“${asked(row)}”`)));
    })),
    h(ListState,{list, empty:'No versions.'}));
}

const HINT = 'Markdown. The title and the text are saved together as one version.';
const STATUS = {clean:'Editing. Changes save as you type.', dirty:'Unsaved changes', saving:'Saving…', draft_kept:'Draft kept', saved:'Saved', needs_title:'Add a title to save.'};

export function PageView({pageId, rev}) {
  const app = useApp(), {api} = app;
  const [load,setLoad] = useState({phase:'loading'}), [turn,setTurn] = useState(0), [old,setOld] = useState(null);
  const [side,setSide] = useState(null), [historyTurn,setHistoryTurn] = useState(0), [showDiff,setShowDiff] = useState(false);
  const [edit,setEdit] = useState(null), [snap,setSnap] = useState(null), [form,setForm] = useState(null);
  const [drafts,setDrafts] = useState([]), [railDialog,setRailDialog] = useState(null), [dialog,setDialog] = useState(null), [notice,setNotice] = useState(null), [busy,setBusy] = useState(false);
  const askButton = useRef(null), proposeButton = useRef(null), proposeMemory = useRef(null), historyButton = useRef(null), editButton = useRef(null), sideLead = useRef(null), area = useRef(null), titleField = useRef(null), select = useRef(null), opened = useRef(null), wantTitle = useRef(false), editRef = useRef(null), formRef = useRef(null);
  editRef.current = edit; formRef.current = form;
  const here = buildRoute({page:pageId, rev:rev && rev !== 'invalid' ? rev : null});
  const reread = useCallback(() => setTurn(n => n + 1),[]);
  useEffect(() => onNews(() => { if (!editRef.current && !document.hidden) reread() }),[reread]);   // something may have been saved in a chat

  // The Page and its current version.
  useEffect(() => {
    let live = true;
    api.node(pageId).then(node => { if (live) setLoad(node.kind === 'page' ? {phase:'ready', node} : {phase:'missing'}) },
      problem => { if (!live) return; if (problem?.unreachable) app.setDown(problem); else setLoad(problem?.code === 'unavailable' ? {phase:'missing'} : {phase:'error', problem}) });
    return () => { live = false };
  },[pageId,turn]);
  // One exact older version, when the route names it. It is never swapped for the latest.
  useEffect(() => {
    setShowDiff(false);
    if (!rev) { setOld(null); return }
    if (rev === 'invalid') { setOld({phase:'missing'}); return }
    let live = true;
    setOld({phase:'loading'});
    api.get(`/nodes/${pageId}/revisions/${rev}`).then(revision => { if (live) setOld({phase:'ready', revision}) },
      problem => { if (!live) return; if (problem?.unreachable) app.setDown(problem); else setOld({phase:'missing'}) });
    return () => { live = false };
  },[pageId,rev,turn]);
  const node = load.phase === 'ready' ? load.node : null, head = node?.revision ?? null;
  // Drafts left behind by a crash or a lost save.
  useEffect(() => {
    if (!node || node.trashed) return;
    let live = true;
    api.get(`/pages/${pageId}/drafts`).then(out => {
      if (!live) return;
      const mine = editRef.current?.slot;
      setDrafts(out.items.filter(row => row.slot !== mine && (row.title !== node.revision.title || row.markdown !== node.revision.markdown || JSON.stringify(row.refs) !== JSON.stringify(node.revision.refs))));
    },() => {});
    return () => { live = false };
  },[pageId,node?.head]);
  // "Opened" is recorded once the Page has resolved and is on screen, never from a list or a search.
  useEffect(() => {
    if (!node || node.trashed || rev || app.readOnly || opened.current === pageId) return;
    opened.current = pageId;
    api.post(`/view/${pageId}/opened`).catch(() => {});
  },[node?.id,rev]);

  // ---- editing -------------------------------------------------------------------
  const endEdit = useCallback(async (discardSlot = true) => {
    const current = editRef.current;
    if (!current) return;
    current.machine.stop();
    if (discardSlot) api.del(`/pages/${pageId}/drafts/${current.slot}`).catch(() => {});
    setEdit(null); setSnap(null); setForm(null); app.setLeaveGuard(null); setHistoryTurn(n => n + 1); reread();
  },[pageId]);
  async function startEdit(seed = null) {
    if (busy || edit || !node) return;
    setBusy(true); setNotice(null);
    try {
      const slot = await api.post(`/pages/${pageId}/drafts`);
      let base = node;
      if (slot.base !== base.head) { base = await api.node(pageId); setLoad({phase:'ready', node:base}) }
      const content = {title:base.revision.title, markdown:base.revision.markdown, refs:base.revision.refs};
      let seedSlot = seed?.slot ?? null;
      const machine = createAutosave({slot:slot.slot, head:base.head, content, newOperationId,
        transport:{
          putDraft:body => api.put(`/pages/${pageId}/drafts/${body.slot}`,{generation:body.generation, title:body.title, markdown:body.markdown, refs:body.refs}),
          commit:body => api.post(`/pages/${pageId}/commit`,body),
          openDraft:() => api.post(`/pages/${pageId}/drafts`)
        },
        onChange:next => {
          setSnap(next);
          // The recovered draft now lives in this editor's own slot (or is saved): the old slot can go.
          if (seedSlot && (next.draftKept || next.status === 'saved')) { api.del(`/pages/${pageId}/drafts/${seedSlot}`).catch(() => {}); seedSlot = null; setDrafts(rows => rows.filter(row => row.slot !== seed.slot)) }
        }});
      setEdit({machine, slot:slot.slot}); setSnap(machine.snapshot());
      const first = seed ? {title:seed.title, markdown:seed.markdown, refs:seed.refs ?? []} : content;
      setForm(first);
      if (seed) machine.edit({...first, refs:usedRefs(first.markdown,first.refs)});
      app.setLeaveGuard(leave);
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem); else setNotice({tone:'alert', text:problem?.message || "Couldn't start editing."});
    } finally { setBusy(false) }
  }
  // Leaving: save first. If that cannot finish, the text stays and the user decides.
  // `stay`: the doc itself comes next (Done), so its new version is here before the editor goes. Over the network the
  // one from before would else be on screen until the new one came. Words typed while it is on its way are saved too.
  const leave = useCallback(async ({stay = false} = {}) => {
    const current = editRef.current, fine = status => status === 'saved' || status === 'clean';
    if (!current) return true;
    let status = await current.machine.flush(), next = null;
    while (stay && fine(status) && next?.head !== current.machine.snapshot().head) {
      const asked = current.machine.snapshot().head;
      next = await api.node(pageId).catch(() => null);
      if (editRef.current !== current) return true;
      if (!next) break;
      const now = current.machine.snapshot();
      if (now.dirty) status = await current.machine.flush();
      else if (now.head === asked) break;   // the new version, or one saved elsewhere since
    }
    if (fine(status)) { if (next) setLoad({phase:'ready', node:next}); await endEdit(); return true }
    return new Promise(resolve => setDialog({type:'leave', resolve}));
  },[endEdit]);
  useEffect(() => () => {
    // The route changed from outside (sidebar, Back): save what there is; the draft slot stays for recovery if it fails.
    const current = editRef.current;
    app.setLeaveGuard(null);
    if (current) current.machine.flush().then(status => { current.machine.stop(); if (status === 'saved' || status === 'clean') api.del(`/pages/${pageId}/drafts/${current.slot}`).catch(() => {}) },() => current.machine.stop());
  },[pageId]);
  // A Page that was just created opens in its editor, with the title selected.
  useEffect(() => { if (node && !rev && app.takeIntent(pageId)) { wantTitle.current = true; void startEdit() } },[node?.id]);
  useEffect(() => { if (!edit) return; const field = wantTitle.current ? titleField.current : area.current; wantTitle.current = false; field?.focus(); if (field === titleField.current) field?.select() },[Boolean(edit)]);
  // A saved commit moves the head: keep the read copy (and the Ask subject) in step.
  useEffect(() => { if (snap && node && snap.head !== node.head && snap.status === 'saved') api.node(pageId).then(next => setLoad({phase:'ready', node:next}),() => {}) },[snap?.head,snap?.status]);
  // An older version is read only: saving happens before the editor closes.
  useEffect(() => { if (rev && editRef.current) void leave() },[rev]);

  const change = next => { setForm(next); editRef.current?.machine.edit({...next, refs:usedRefs(next.markdown,next.refs)}) };
  useLayoutEffect(() => { if (select.current && area.current) { area.current.focus(); area.current.setSelectionRange(select.current[0],select.current[1]); select.current = null } });
  function insert(kind, extra) {
    const box = area.current, value = form.markdown, from = box.selectionStart, to = box.selectionEnd, picked = value.slice(from,to);
    const lineStart = value.lastIndexOf('\n',from - 1) + 1;
    let next = value, range = [from,to], refs = form.refs;
    if (kind === 'heading') { next = value.slice(0,lineStart) + '## ' + value.slice(lineStart); range = [from + 3,to + 3] }
    else if (kind === 'list') {
      const block = value.slice(lineStart,to).split('\n').map(line => `- ${line}`).join('\n');
      next = value.slice(0,lineStart) + block + value.slice(to); range = [lineStart + 2,lineStart + block.length];
    } else if (kind === 'link') { const label = picked || 'link text'; next = `${value.slice(0,from)}[${label}](https://)${value.slice(to)}`; range = [from + label.length + 3,from + label.length + 11] }
    else if (kind === 'code') {
      const pad = from > 0 && value[from - 1] !== '\n' ? '\n' : '', body = picked || 'code';
      next = `${value.slice(0,from)}${pad}\`\`\`\n${body}\n\`\`\`\n${value.slice(to)}`; range = [from + pad.length + 4,from + pad.length + 4 + body.length];
    } else if (kind === 'ref') {
      const label = extra.displayAlias.replace(/([\[\]\\])/g,'\\$1'), pad = from > 0 && value[from - 1] !== '\n' ? '\n\n' : '', text = `${pad}[${label}](${REF_SCHEME}${extra.refId})\n`;
      next = value.slice(0,from) + text + value.slice(to); range = [from + text.length,from + text.length]; refs = [...refs,extra];
    }
    select.current = range;
    change({...form, markdown:next, refs});
  }
  const copyDraft = async text => { await writeClipboardText(text); setNotice({tone:'status', text:'Draft copied.'}) };
  async function saveAsAnother(content, afterwards) {
    if (busy) return;
    setBusy(true);
    try {
      const body = {title:(content.title.trim() || 'Untitled').slice(0,100), parentId:node.parentId, markdown:content.markdown, refs:usedRefs(content.markdown,content.refs ?? [])};
      const receipt = await api.command('create_page',body);
      await afterwards?.();
      app.go(buildRoute({page:receipt.nodeId}),{force:true});
    } catch (problem) {
      if (problem?.unreachable) app.setDown(problem); else setNotice({tone:'alert', text:problem?.message || "Couldn't save it as another doc."});
    } finally { setBusy(false) }
  }
  async function compareWith(mine) {
    setDialog({type:'compare', mine, theirs:null});
    try { const latest = await api.node(pageId); setDialog(current => (current?.type === 'compare' ? {...current, theirs:asText(latest.revision), label:`Saved version ${latest.revision.sequence}`} : current)) }
    catch { setDialog(current => (current?.type === 'compare' ? {...current, theirs:"Couldn't load the saved version."} : current)) }
  }
  async function restore() {
    const target = old.revision;
    setBusy(true);
    try {
      const receipt = await api.post(`/pages/${pageId}/restore`,{operationId:dialog.operationId, revisionId:target.revisionId, expectedHead:node.head});
      const fresh = await api.node(pageId);   // read the new head back before saying so
      setDialog(null); setLoad({phase:'ready', node:fresh}); setHistoryTurn(n => n + 1);
      setNotice({tone:'status', text:fresh.head === receipt.head ? `Version ${target.sequence} was restored as version ${fresh.revision.sequence}.` : 'Restored. A newer version has been saved since.'});
      app.go(buildRoute({page:pageId}),{force:true});
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setDialog(null); setNotice({tone:'alert', text:problem?.message || "Couldn't restore that version."}); setHistoryTurn(n => n + 1); reread();
    } finally { setBusy(false) }
  }
  const acts = useNodeActions((what, target) => {
    if (what === 'trash' && target.id === pageId) app.go(target.breadcrumb.length ? app.routeFor(target.breadcrumb.at(-1)) : '/drive',{force:true});
    else { reread(); setSubTurn(n => n + 1) }
  });
  const [subTurn,setSubTurn] = useState(0);
  const subpages = useList(cursor => api.get('/nodes',{parent:pageId, cursor, limit:30}),[pageId,subTurn,node?.childCount ?? 0]);
  const closeSide = () => { const opener = side === 'ask' ? askButton : side === 'propose' ? proposeButton : historyButton; setSide(null); queueMicrotask(() => opener.current?.focus()) };
  const openSide = which => { setSide(current => (current === which ? null : which)); if (which === 'history') queueMicrotask(() => sideLead.current?.focus()) };

  if (load.phase === 'loading') return h('div',{className:'wb__inner'},h('p',{className:'wb-state wb-state--big', role:'status'},'Opening…'));
  if (!node) return h('div',{className:'wb__inner'},h(Crumbs,{}),
    h('p',{className:'wb-state wb-state--big', role:'alert'},h('span',null,load.phase === 'missing' ? 'This doc is unavailable.' : "Couldn't open this doc."),
      load.phase === 'error' && h('button',{type:'button', className:'wb-btn', onClick:reread},'Retry')));

  const past = rev ? old : null, shown = past?.phase === 'ready' ? past.revision : head;
  const subject = {kind:'page', id:pageId, revision:shown.revisionId, title:shown.title, digest:shown.digest, label:`v${shown.sequence}`};
  // Read through the context route: it answers only while the Page is not in the Trash, so a question
  // pending in the rail about a Page someone has since removed sends nothing.
  const getText = async () => {
    const row = await api.get(`/context/pages/${pageId}/revisions/${subject.revision}`);
    if (row.digest !== subject.digest) throw new Error('changed');
    return {text:row.markdown.trim() ? `# ${row.title}\n\n${row.markdown}` : ''};
  };
  const status = snap?.status, conflict = status === 'conflict', failed = status === 'failed';
  const mineText = form ? asText(form) : '';
  const canLink = app.caps.has('canvas.exact-read.v1');
  const tool = (label, kind, icon, title) => h(IconButton,{icon, label, title:title ?? label, onClick:() => insert(kind)});
  const key = event => {
    if (event.key === 'Escape' && side && !event.defaultPrevented) { event.preventDefault(); closeSide() }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && edit) { event.preventDefault(); void edit.machine.flush() }
  };
  const draftBanner = draft => h('div',{className:'wb-banner', key:draft.slot, role:'group', 'aria-label':'Unsaved draft', 'data-draft':draft.slot},
    h('p',{className:'wb-banner__text'},draft.behind ? `A draft from ${fmtDate(draft.updatedAt,true)} was kept. It was written on an older version, so it can't be saved over this one.` : `A draft from ${fmtDate(draft.updatedAt,true)} was kept but not saved.`),
    !draft.behind && !app.readOnly && h('button',{type:'button', className:'wb-btn', disabled:busy, onClick:() => void startEdit(draft)},'Resume draft'),
    h('button',{type:'button', className:'wb-btn', onClick:() => void compareWith(asText(draft))},'Compare'),
    h('button',{type:'button', className:'wb-btn', onClick:() => void copyDraft(draft.markdown)},'Copy draft'),
    draft.behind && !app.readOnly && h('button',{type:'button', className:'wb-btn', disabled:busy, onClick:() => void saveAsAnother(draft,() => api.del(`/pages/${pageId}/drafts/${draft.slot}`).catch(() => {}))},'Save as another doc'),
    !app.readOnly && h('button',{type:'button', className:'wb-btn', onClick:() => { api.del(`/pages/${pageId}/drafts/${draft.slot}`).then(() => setDrafts(rows => rows.filter(row => row.slot !== draft.slot)),() => {}) }},'Discard draft'));

  let body;
  if (edit && form) {
    // Typing on the page: the title and the text share the reading column, in the reading face and size, with no
    // box behind them. The text grows with its content, so the page scrolls rather than a box inside it.
    body = h('div',{className:'wb-edit', 'data-editor':''},
      h('label',{className:'wb-sr', htmlFor:'wb-title'},'Title'),
      h('input',{id:'wb-title', ref:titleField, className:'wb-edit__title', value:form.title, maxLength:100, placeholder:'Title', onChange:event => change({...form, title:event.target.value})}),
      h('div',{className:'wb-edit__bar', role:'toolbar', 'aria-label':'Insert'},tool('Heading','heading','heading','Heading: start this line with ##'),tool('List','list','list','List: a bullet before each selected line'),
        tool('Link','link','link'),tool('Code','code','code','Code block'),
        canLink && h(IconButton,{icon:'docLink', label:'Document link', title:'Document link: link one exact version of a saved document', onClick:() => setDialog({type:'artifact'})}),
        h('span',{className:'wb-edit__info', role:'img', 'aria-label':HINT, title:HINT},ICONS.info())),
      h('label',{className:'wb-sr', htmlFor:'wb-text'},'Doc text, in Markdown'),
      h(GrowingText,{id:'wb-text', ref:area, className:'wb-edit__text', value:form.markdown, spellCheck:true, 'aria-describedby':'wb-text-hint', onChange:event => change({...form, markdown:event.target.value})}),
      h('p',{id:'wb-text-hint', className:'wb-sr'},HINT));
  } else if (rev && past?.phase !== 'ready') {
    body = h('p',{className:'wb-state wb-state--big', role:past?.phase === 'missing' ? 'alert' : 'status'},
      h('span',null,past?.phase === 'missing' ? 'This version is unavailable.' : 'Opening this version…'),
      past?.phase === 'missing' && h('button',{type:'button', className:'wb-btn', onClick:() => app.go(buildRoute({page:pageId}))},'Open latest'));
  } else if (rev && showDiff) {
    const rows = diffLines(asText(shown),asText(head)), sum = diffSummary(rows);
    body = h('div',null,h('p',{className:'wb-state', style:{margin:'0 0 10px'}},`From version ${shown.sequence} to the current version ${head.sequence}: ${plural(sum.added,'line')} added, ${plural(sum.removed,'line')} removed.`),
      h('div',{className:'wb-diff', role:'group', 'aria-label':'Changes', tabIndex:0},rows.map((row,i) => h('div',{key:i, className:'wb-diff__line', 'data-op':row.op},
        h('span',{className:'wb-diff__mark', 'aria-hidden':'true'},row.op === 'added' ? '+' : row.op === 'removed' ? '−' : ''),
        h('span',null,row.op === 'same' ? null : h('span',{className:'wb-sr'},row.op === 'added' ? 'Added: ' : 'Removed: '),row.text)))));
  } else body = h(Read,{revision:shown, from:here});

  return h('div',{className:'wb__inner wb__inner--page', onKeyDown:key},
    h(Crumbs,{trail:node.breadcrumb, current:node.title}),
    h('div',{className:'wb-page', 'data-side':side ?? undefined},
      h('div',{className:'wb-page__main'},
        h('div',{className:'wb-head'},
          h('div',{className:'wb-head__text'},
            // While editing, the title field below is the visible title; the heading stays for structure.
            h('h1',{className:edit ? 'wb-sr' : 'wb-head__title', tabIndex:-1, 'data-focus-home':'', 'data-page-title':''},edit ? `Editing ${form?.title.trim() || 'Untitled'}` : shown.title),
            h('div',{className:'wb-status', style:edit ? {marginTop:0} : undefined, role:'status', 'aria-live':'polite', 'data-save-status':status ?? 'read'},
              edit ? [h('span',{key:'s'},conflict ? 'Draft kept. Not saved.' : failed ? `Couldn't save. Your text is still here.${snap.draftKept ? ' Draft kept.' : ''}` : STATUS[status] ?? ''),
                    failed && h('button',{key:'r', type:'button', className:'wb-btn', onClick:() => void edit.machine.retry()},'Retry'),
                    failed && h('button',{key:'c', type:'button', className:'wb-btn', onClick:() => void copyDraft(form.markdown)},'Copy draft')]
                : rev ? `Version ${shown.sequence} · Read only` : `Private · Edited ${fmtDate(node.modifiedAt,true)} · Version ${head.sequence}`)),
          h('div',{className:'wb-head__acts'},
            !node.trashed && !rev && !app.readOnly && h(IconButton,{icon:edit ? 'done' : 'edit', label:edit ? 'Done' : 'Edit', title:edit ? 'Done editing' : 'Edit', ref:editButton, disabled:busy, onClick:() => (edit ? void leave({stay:true}) : void startEdit())}),
            app.caps.has('context.ask.v1') && !node.trashed && h(IconButton,{icon:'ask', label:'Ask', title:'Ask about this doc', ref:askButton, 'aria-pressed':side === 'ask', onClick:() => openSide('ask')}),
            app.caps.has('context.ask.v1') && app.can('pages.v1') && !node.trashed && h(IconButton,{icon:'propose', label:'Propose change', ref:proposeButton, 'aria-pressed':side === 'propose', onClick:() => openSide('propose')}),
            h(IconButton,{icon:'history', label:'History', ref:historyButton, 'aria-pressed':side === 'history', onClick:() => openSide('history')}),
            !node.trashed && !app.readOnly && h(Menu,{className:'bk-icon', ariaLabel:`More actions for ${node.title}`, align:'end', items:[
              ...acts.items(node),
              {label:'New subpage', icon:'add', onSelect:() => acts.create('page',node)},
              app.can('drive.v1') && {label:'Star in Artifacts', icon:'star', onSelect:() => { void createDriveApi(api).star({kind:'page', id:pageId, starred:true}).then(() => setNotice({tone:'status', text:'Starred in Artifacts.'}),() => setNotice({tone:'alert', text:"Couldn't star this doc."})) }},
              app.can('drive.v1') && {label:'Pin to Space context', icon:'pin', onSelect:() => { void createDriveApi(api).contextPin({kind:'page', id:pageId, pinned:true}).then(() => setNotice({tone:'status', text:'Pinned to Space context.'}),() => setNotice({tone:'alert', text:"Couldn't pin to Space context."})) }},
              canContinueInChat(app.host) && {label:'Open in chat', icon:'toChat', onSelect:() => { void continueInChat(app.host,{subject}).then(out => { if (!out.ok) setNotice({tone:'alert', text:"Couldn't attach this doc to a new chat."}) }) }}
            ].filter(Boolean)},ICONS.more()))),
        notice && h('p',{className:'wb-state', role:notice.tone === 'alert' ? 'alert' : 'status', 'data-page-notice':''},notice.text),
        node.trashed && h('div',{className:'wb-banner', role:'status'},h('p',{className:'wb-banner__text'},'This doc is in the Trash.'),h('button',{type:'button', className:'wb-btn', onClick:() => app.go('/drive?view=trash')},'Open Trash')),
        conflict && h('div',{className:'wb-banner', role:'alert', 'data-conflict':''},
          h('p',{className:'wb-banner__text'},'A newer version was saved. Your draft is still here.'),
          h('button',{type:'button', className:'wb-btn', onClick:() => void compareWith(mineText)},'Compare'),
          h('button',{type:'button', className:'wb-btn', onClick:() => void copyDraft(form.markdown)},'Copy draft'),
          h('button',{type:'button', className:'wb-btn', disabled:busy, onClick:() => void saveAsAnother(form,() => endEdit())},'Save as another doc'),
          h('button',{type:'button', className:'wb-btn', onClick:() => setDialog({type:'discard'})},'Discard my draft')),
        !edit && !rev && drafts.map(draftBanner),
        rev && past?.phase === 'ready' && h('div',{className:'wb-banner', role:'group', 'aria-label':'Older version', 'data-viewing':shown.sequence},
          h('p',{className:'wb-banner__text'},past.revision.current ? `Viewing version ${shown.sequence}, the current version.` : `Viewing version ${shown.sequence}, saved ${fmtDate(shown.createdAt,true)}. The current version is ${head.sequence}.`),
          !past.revision.current && h('button',{type:'button', className:'wb-btn', 'aria-pressed':showDiff, onClick:() => setShowDiff(value => !value)},'Show changes'),
          h('button',{type:'button', className:'wb-btn', onClick:() => app.go(buildRoute({page:pageId}))},'Back to latest'),
          !past.revision.current && !node.trashed && !app.readOnly && h('button',{type:'button', className:'wb-btn', onClick:() => setDialog({type:'restore', operationId:newOperationId()})},'Restore this version')),
        h('div',{className:'wb-page__body'},body),
        !edit && !rev && (node.childCount > 0 || subpages.items.length > 0) && h('section',{className:'wb-sec', 'aria-label':'Subpages'},
          h('div',{className:'wb-sec__head'},h('h2',{className:'wb-sec__title'},'Subpages')),
          subpages.items.length > 0 && h('ul',{className:'wb-list'},subpages.items.map(child => h(Row,{key:child.id, node:child, meta:`Edited ${fmtDate(child.modifiedAt)}`, actions:app.readOnly ? null : acts.items}))),
          h(ListState,{list:subpages, empty:'No subpages.', noun:'subpages'}))),
      side === 'history' && h(History,{pageId, viewing:rev && rev !== 'invalid' ? rev : null, turn:historyTurn, onClose:closeSide, lead:sideLead}),
      side === 'ask' && h('aside',{className:'wb-side', 'data-side':'ask'},h(AskRail,{subject, getText, caps:app.caps, api:app.api, onClose:closeSide, openExternal:href => { void app.ctx.os?.openExternal?.(href) }})),
      // One side rail at a time: Ask, Propose change and History share this slot and are never mounted together.
      side === 'propose' && !node.trashed && h('aside',{className:'wb-side', 'data-side':'propose'},h(ProposeRail,{api, pageId, head, viewing:rev && past?.phase === 'ready' ? shown.sequence : null,
        editorDirty:Boolean(edit && snap?.dirty), onSaveEditor:edit ? () => edit.machine.flush() : null, memory:proposeMemory, refsFor:usedRefs, onClose:closeSide, showDialog:setRailDialog,
        onStale:fresh => { if (fresh?.kind === 'page') setLoad({phase:'ready', node:fresh}); setHistoryTurn(n => n + 1) },
        onApplied:fresh => { setLoad({phase:'ready', node:fresh}); setHistoryTurn(n => n + 1); if (editRef.current) void endEdit() }}))),
    acts.element,
    side === 'propose' && railDialog,
    dialog?.type === 'artifact' && h(ArtifactPicker,{onClose:() => setDialog(null), onInsert:refRow => { setDialog(null); insert('ref',refRow) }}),
    dialog?.type === 'compare' && h(Compare,{title:'Compare your draft with the saved version', mine:dialog.mine, theirs:dialog.theirs, theirsLabel:dialog.label ?? 'Saved version', onClose:() => setDialog(null)}),
    dialog?.type === 'discard' && h(Dialog,{title:'Discard your draft?', onClose:() => setDialog(null)},
      h('p',{className:'wb-dialog__text'},'Your unsaved text will be removed and the latest saved version will open. Copy the draft first if you may want it.'),
      h('div',{className:'wb-dialog__acts'},h('button',{type:'button', className:'wb-btn', 'data-autofocus':'', onClick:() => setDialog(null)},'Keep editing'),
        h('button',{type:'button', className:'wb-btn', onClick:() => void copyDraft(form.markdown)},'Copy draft'),
        h('button',{type:'button', className:'wb-btn wb-btn--go', onClick:() => { setDialog(null); void endEdit() }},'Discard draft'))),
    dialog?.type === 'leave' && h(Dialog,{title:'Your changes are not saved', onClose:() => { dialog.resolve(false); setDialog(null) }},
      h('p',{className:'wb-dialog__text'},conflict ? 'A newer version was saved, so this draft was not. Stay to compare or copy it.' : 'The save did not go through. Stay to retry or copy your text. The last draft the server acknowledged is kept and offered when the doc is next opened.'),
      h('div',{className:'wb-dialog__acts'},h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-autofocus':'', onClick:() => { dialog.resolve(false); setDialog(null) }},'Stay'),
        h('button',{type:'button', className:'wb-btn', onClick:() => void copyDraft(form.markdown)},'Copy draft'),
        h('button',{type:'button', className:'wb-btn', onClick:() => { const done = dialog.resolve; setDialog(null); void endEdit(false).then(() => done(true)) }},'Leave without saving'))),
    dialog?.type === 'restore' && past?.phase === 'ready' && h(Dialog,{title:`Restore version ${shown.sequence}?`, onClose:() => setDialog(null)},
      h('p',{className:'wb-dialog__text'},`This saves the text of version ${shown.sequence} (${fmtDate(shown.createdAt,true)}) as a new version ${head.sequence + 1}. The current version ${head.sequence} stays in History.`),
      h('div',{className:'wb-dialog__acts'},h('button',{type:'button', className:'wb-btn', 'data-autofocus':'', onClick:() => setDialog(null)},'Cancel'),
        h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:busy, onClick:() => void restore()},busy ? 'Restoring…' : 'Restore this version'))));
}
