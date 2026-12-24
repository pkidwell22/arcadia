// The two save dialogs opened from chat. The app renders the buttons and hands over a frozen snapshot; the
// dialog lives in a host this plugin mounts once (a render contribution that draws nothing until a save is
// open) and is drawn in the app's own modal (the SDK Dialog, portalled over the window, with its focus trap,
// Escape and focus return). Only the first mounted host draws, so several composers never stack two dialogs.
import { host } from '@hermes/plugin-sdk';
// Read through the namespace, so a stand-in SDK without the modal still loads this plugin (it then offers nothing).
import * as sdk from '@hermes/plugin-sdk';
import { createElement as h, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { newOperationId } from './api.mjs';
import {
  canSaveMessage, canSavePreview, cleanTitle, MESSAGE_ACTIONS_AREA, pageBodyOf, PREVIEW_ACTIONS_AREA,
  previewOperationId, saveArtifact, savePage, saveProblemText, savesSelection, titleFromMarkdown, utf8Bytes
} from './chat-save.mjs';
import { PlaceChooser } from './dialogs.mjs';
import { buildRoute } from './route.mjs';
import { css } from './style.mjs';
import { App, pathText } from './ui.mjs';

const DialogTitle = props => h(sdk.DialogTitle,props);
const DialogDescription = props => h(sdk.DialogDescription,props);
export const hasModal = () => ['Dialog','DialogContent','DialogTitle','DialogDescription'].every(name => sdk[name] !== undefined && sdk[name] !== null);

// ---- the one open request, shared by every mounted host -------------------------------------------------
let open = null, turn = 0;
const watchers = new Set(), hosts = [];
const emit = () => watchers.forEach(fn => fn());
const subscribe = fn => { watchers.add(fn); return () => watchers.delete(fn) };
export const currentSave = () => open;
export const closeSave = () => { open = null; emit() };
export function openSave(kind, snapshot) {
  if (!hosts.length) { host.notify?.({kind:'warning', message:'Open a chat window to save from it.'}); return false }
  // The app's button that was pressed: focus goes back to it when the dialog closes.
  const opener = typeof document !== 'undefined' && document.activeElement !== document.body ? document.activeElement : null;
  open = {id:++turn, kind, snapshot, opener}; emit();
  return true;
}
export const saveHostCount = () => hosts.length;

// Focus follows the dialog's state: the title field to start, Open once saved, the action after a failure.
// (The first focus, on open, is the dialog's own: see SaveHost.)
function useFocusMark(phase) {
  const box = useRef(null), first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return }
    if (phase === 'saving' || phase === 'checking') return;
    const target = box.current?.querySelector(phase === 'failed' ? '[data-retry]' : '[data-autofocus]');
    if (target && !target.disabled) target.focus(); else box.current?.querySelector('[data-autofocus]')?.focus();
  },[phase]);
  return box;
}

const kib = bytes => (bytes < 1024 ? `${bytes} bytes` : `${Math.max(1,Math.round(bytes / 1024))} KB`);

function folderOptions(folders = []) {
  const byParent = new Map();
  for (const row of folders) {
    const key = row.parentId ?? '';
    if (!byParent.has(key)) byParent.set(key,[]);
    byParent.get(key).push(row);
  }
  const out = [];
  const walk = (parentKey, prefix) => {
    for (const row of byParent.get(parentKey) ?? []) {
      out.push({id:row.id, label:prefix ? `${prefix} / ${row.title}` : row.title});
      walk(row.id,prefix ? `${prefix} / ${row.title}` : row.title);
    }
  };
  walk('', '');
  return out;
}

function SaveArtifactBody({snapshot, api, onClose}) {
  const [title,setTitle] = useState(() => cleanTitle(snapshot.title,'Untitled doc'));
  const [mode,setMode] = useState('new'); // 'new' | 'update'
  const [folderId,setFolderId] = useState('');
  const [targetId,setTargetId] = useState('');
  const [folders,setFolders] = useState([]);
  const [existing,setExisting] = useState([]);
  // {phase:'edit'|'saving'|'checking'|'saved'|'replayed'|'failed', result?, message?, copy?}
  const [state,setState] = useState({phase:'edit'});
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    api.get('/drive/tree').then(out => { if (live.current && Array.isArray(out?.folders)) setFolders(folderOptions(out.folders)) },() => {});
    api.get('/canvas').then(out => {
      if (!live.current) return;
      const items = Array.isArray(out?.items) ? out.items : [];
      setExisting(items);
      if (items.length) setTargetId(cur => cur || items[0].id);
    },() => {});
    return () => { live.current = false };
  },[api]);
  const operationId = useMemo(() => previewOperationId(snapshot),[snapshot]);
  const updateOpId = useMemo(() => newOperationId(),[snapshot,targetId,mode]);
  const busy = state.phase === 'saving' || state.phase === 'checking';
  const box = useFocusMark(state.phase);
  const picked = existing.find(row => row.id === targetId) ?? null;

  async function save(event, {copy = false} = {}) {
    event?.preventDefault();
    if (busy) return;
    const isUpdate = !copy && mode === 'update' && Boolean(picked);
    const clean = cleanTitle(title || picked?.title,'Untitled doc');
    setState({phase:'saving', copy});
    const op = copy ? newOperationId() : isUpdate ? updateOpId : operationId;
    const out = await saveArtifact(api,snapshot,clean,{
      operationId:op,
      canvasId:isUpdate ? picked.id : null,
      expectedRevision:isUpdate ? picked.latest : null,
      folderId:!isUpdate && folderId ? folderId : null,
      onChecking:() => live.current && setState({phase:'checking', copy})
    });
    if (!live.current) return;
    if (out.ok) {
      // A replay after this dialog's own answer went missing is this save, not an earlier one.
      setState({phase:out.value.replayed && !out.lost && !copy && !isUpdate ? 'replayed' : 'saved', result:out.value, copy, updated:isUpdate});
    } else setState({phase:'failed', message:saveProblemText(out.problem,'artifact'), code:out.problem?.code, copy});
  }
  const openIt = () => { const {canvasId, revision} = state.result; onClose(); host.navigate(`/artifact-view?id=${encodeURIComponent(canvasId)}&rev=${revision}`) };
  if (state.phase === 'saved' || state.phase === 'replayed') {
    const {title:savedTitle, revision} = state.result, again = state.phase === 'replayed';
    return h('div',{ref:box, 'data-chat-save':again ? 'replayed' : 'saved'},
      h(DialogTitle,{className:'wb-dialog__title'},again ? 'Already saved' : state.updated ? 'Updated doc' : state.copy ? 'Saved a copy to Docs' : 'Saved to Docs'),
      h(DialogDescription,{className:'wb-dialog__text', role:'status'},again
        ? `This version is already in Docs as “${savedTitle}”, version ${revision}. Nothing new was made.`
        : `“${savedTitle}” is saved as version ${revision}. It is private to you.`),
      h('div',{className:'wb-dialog__acts'},
        again && h('button',{type:'button', className:'wb-btn', onClick:event => save(event,{copy:true})},'Save a copy'),
        h('button',{type:'button', className:'wb-btn', onClick:onClose},'Close'),
        h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-autofocus':'', onClick:openIt},'Open')));
  }
  const status = state.phase === 'checking' ? 'Couldn’t confirm the save. Checking…' : state.phase === 'saving' ? 'Saving…' : null;
  const blocked = (!title.trim() && mode === 'new') || (mode === 'update' && !picked) || state.code === 'size_limit' || state.code === 'unsupported_owner';
  return h('form',{ref:box, onSubmit:save, 'data-chat-save':state.phase, 'aria-busy':busy},
    h(DialogTitle,{className:'wb-dialog__title'},'Save to Docs'),
    h(DialogDescription,{className:'wb-dialog__text'},'Saves this exact version of the preview as a private doc you can open again later.'),
    existing.length > 0 && h('div',{className:'wb-save-mode', role:'radiogroup', 'aria-label':'Save mode'},
      h('label',{className:'wb-save-mode__opt'},
        h('input',{type:'radio', name:'wb-save-mode', checked:mode === 'new', disabled:busy, onChange:() => setMode('new')}),
        h('span',null,'Save as new doc')),
      h('label',{className:'wb-save-mode__opt'},
        h('input',{type:'radio', name:'wb-save-mode', checked:mode === 'update', disabled:busy, onChange:() => { setMode('update'); if (picked) setTitle(picked.title) }}),
        h('span',null,'Update existing doc as next version'))),
    mode === 'update' && existing.length > 0 && h('label',{className:'wb-field'},
      h('span',{className:'wb-field__label'},'Existing doc'),
      h('select',{className:'wb-field__input', value:targetId, disabled:busy, onChange:event => {
        const nextId = event.target.value; setTargetId(nextId);
        const match = existing.find(row => row.id === nextId);
        if (match) setTitle(match.title);
      }}, existing.map(row => h('option',{key:row.id, value:row.id},`${row.title} (v${row.latest})`)))),
    h('label',{className:'wb-field'},h('span',{className:'wb-field__label'},'Title'),
      h('input',{className:'wb-field__input', 'data-autofocus':'', value:title, maxLength:100, required:true, readOnly:busy, onChange:event => setTitle(event.target.value)})),
    mode === 'new' && folders.length > 0 && h('label',{className:'wb-field'},
      h('span',{className:'wb-field__label'},'Destination folder'),
      h('select',{className:'wb-field__input', value:folderId, disabled:busy, onChange:event => setFolderId(event.target.value)},
        h('option',{value:''},'Top level (Artifacts root)'),
        folders.map(f => h('option',{key:f.id, value:f.id},f.label)))),
    h('dl',{className:'wb-path'},h('dt',null,'Saves'),h('dd',null,mode === 'update' && picked
      ? `HTML preview as v${picked.latest + 1} of “${picked.title}”, ${kib(utf8Bytes(snapshot.source))}`
      : `HTML preview, ${kib(utf8Bytes(snapshot.source))}`)),
    status && h('p',{className:'wb-dialog__warn', role:'status', 'data-chat-save-status':state.phase},status),
    state.phase === 'failed' && h('p',{className:'wb-dialog__warn', role:'alert', 'data-chat-save-error':state.code ?? ''},state.message),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'),
      // Not disabled while saving (aria-disabled instead), so keyboard focus stays on it.
      h('button',{type:'submit', className:'wb-btn wb-btn--go', 'data-retry':'', disabled:blocked, 'aria-disabled':busy || undefined},
        busy ? 'Saving…' : state.phase === 'failed' && state.code !== 'invalid_input' ? 'Try again' : mode === 'update' ? 'Save next version' : 'Save')));
}

function SavePageBody({snapshot, api, onClose}) {
  const [title,setTitle] = useState(() => titleFromMarkdown(snapshot.source));
  const [dest,setDest] = useState({place:null, epoch:undefined}), [choosing,setChoosing] = useState(false);
  const [state,setState] = useState({phase:'edit'});
  const live = useRef(true);
  useEffect(() => () => { live.current = false },[]);
  // One operation for this dialog: a retry (or a lost answer) can only reach the one Page it names.
  const operationId = useMemo(() => newOperationId(),[]);
  // Once a try may have reached the backend, the request is fixed: a retry must send the same body.
  const [sent,setSent] = useState(false);
  const busy = state.phase === 'saving' || state.phase === 'checking';
  const box = useFocusMark(state.phase);
  const selection = savesSelection(snapshot), body = pageBodyOf(snapshot);
  const app = useMemo(() => ({api, host, setDown:problem => setState({phase:'failed', message:saveProblemText(problem,'page'), code:problem?.code})}),[api]);
  async function save(event) {
    event?.preventDefault();
    if (busy) return;
    setSent(true); setState({phase:'saving'}); setChoosing(false);
    const out = await savePage(api,snapshot,{title:cleanTitle(title,'Saved from chat'), parentId:dest.place?.id ?? null, operationId,
      onChecking:() => live.current && setState({phase:'checking'})});
    if (!live.current) return;
    if (out.ok) setState({phase:'saved', nodeId:out.value.nodeId, node:out.node});
    else setState({phase:'failed', message:saveProblemText(out.problem,'page'), code:out.problem?.code});
  }
  const where = dest.place ? pathText(dest.place.breadcrumb,dest.place.title).replace(/^Top level \/ /,'') : 'Unfiled';
  if (state.phase === 'saved') {
    const openIt = () => { onClose(); host.navigate(buildRoute({page:state.nodeId})) };
    return h('div',{ref:box, 'data-chat-save':'saved'},
      h(DialogTitle,{className:'wb-dialog__title'},'Saved as a doc'),
      h(DialogDescription,{className:'wb-dialog__text', role:'status'},`“${state.node?.title ?? cleanTitle(title)}” is in ${state.node ? (state.node.breadcrumb?.length ? state.node.breadcrumb.map(n => n.title).join(' / ') : 'Unfiled') : where}. It is private to you.`),
      h('div',{className:'wb-dialog__acts'},
        h('button',{type:'button', className:'wb-btn', onClick:onClose},'Close'),
        h('button',{type:'button', className:'wb-btn wb-btn--go', 'data-autofocus':'', onClick:openIt},'Open')));
  }
  const status = state.phase === 'checking' ? 'Couldn’t confirm the save. Checking…' : state.phase === 'saving' ? 'Saving…' : null;
  const fixed = busy || sent;
  return h(App.Provider,{value:app},h('form',{ref:box, onSubmit:save, 'data-chat-save':state.phase, 'aria-busy':busy},
    h(DialogTitle,{className:'wb-dialog__title'},'Save as Doc'),
    h(DialogDescription,{className:'wb-dialog__text', 'data-chat-save-scope':selection ? 'selection' : 'response'},selection
      ? 'Saves only the text you selected, as a private doc. Attachments, tool output and the rest of the chat are left out.'
      : 'Saves the whole response as a private doc. Attachments, tool output and the rest of the chat are left out.'),
    h('label',{className:'wb-field'},h('span',{className:'wb-field__label'},'Title'),
      h('input',{className:'wb-field__input', 'data-autofocus':'', value:title, maxLength:100, required:true, readOnly:fixed, onChange:event => setTitle(event.target.value)})),
    h('dl',{className:'wb-path'},h('dt',null,'In'),h('dd',{'data-chat-save-place':''},where,
      !fixed && !choosing && h('button',{type:'button', className:'wb-btn', style:{marginLeft:14}, onClick:() => setChoosing(true)},'Change'))),
    choosing && !fixed && h(PlaceChooser,{kind:'page', value:dest, onChange:setDest}),
    h('p',{className:'wb-field__label wb-chat__excerpt-label', id:'wb-chat-save-excerpt-label'},selection ? 'Selected text' : 'Response'),
    h('pre',{className:'wb-chat__excerpt', 'aria-labelledby':'wb-chat-save-excerpt-label', tabIndex:0},body),
    status && h('p',{className:'wb-dialog__warn', role:'status', 'data-chat-save-status':state.phase},status),
    state.phase === 'failed' && h('p',{className:'wb-dialog__warn', role:'alert', 'data-chat-save-error':state.code ?? ''},state.message),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'),
      h('button',{type:'submit', className:'wb-btn wb-btn--go', 'data-retry':'', disabled:!title.trim() || state.code === 'receipt_mismatch', 'aria-disabled':busy || undefined},
        busy ? 'Saving…' : state.phase === 'failed' ? 'Try again' : 'Save'))));
}

// Mounted (once per composer) by the app; draws only while a save is open, and only in the first host.
export function SaveHost({api}) {
  const token = useRef(null);
  if (!token.current) token.current = {};
  const current = useSyncExternalStore(subscribe,currentSave,currentSave);
  const [,repaint] = useState(0);
  useEffect(() => {
    hosts.push(token.current); emit();
    const watch = () => repaint(n => n + 1);
    watchers.add(watch);
    return () => { watchers.delete(watch); hosts.splice(hosts.indexOf(token.current),1); emit() };
  },[]);
  // Another owner, or the plugin's own check failing now, closes it: nothing is saved for anyone else.
  useEffect(() => api.onOwnerChange(() => closeSave()),[api]);
  if (!current || hosts[0] !== token.current) return null;
  const Body = current.kind === 'page' ? SavePageBody : SaveArtifactBody;
  return h(sdk.Dialog,{open:true, onOpenChange:next => { if (!next) closeSave() }},
    h(sdk.DialogContent,{className:'wb-chat-dialog', showCloseButton:false,
      onOpenAutoFocus:event => { event.preventDefault(); event.currentTarget?.querySelector?.('[data-autofocus]')?.focus() },
      onCloseAutoFocus:event => { event.preventDefault(); if (current.opener?.isConnected) current.opener.focus() }},
      h('div',{className:'wb-chat', 'data-chat-save-kind':current.kind},h('style',null,css),
        h(Body,{key:current.id, snapshot:current.snapshot, api, onClose:closeSave}))));
}

// The two actions, as the app's areas take them: {label, when(snapshot), run(snapshot)}.
export function chatSaveActions(api, caps) {
  const out = [];
  if (caps.has('canvas.save-preview.v1')) out.push({id:'save-to-artifacts', area:PREVIEW_ACTIONS_AREA, data:{
    label:'Save to Docs', when:snapshot => canSavePreview(host,snapshot),
    run:snapshot => { if (canSavePreview(host,snapshot)) openSave('artifact',snapshot) }}});
  if (caps.has('pages.v1')) out.push({id:'save-as-page', area:MESSAGE_ACTIONS_AREA, data:{
    label:'Save as Doc', when:snapshot => canSaveMessage(host,snapshot),
    run:snapshot => { if (canSaveMessage(host,snapshot)) openSave('page',snapshot) }}});
  return out;
}
