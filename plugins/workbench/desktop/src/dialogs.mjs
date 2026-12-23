// Create, Rename, Move, Trash and Restore. All of them are keyboard dialogs; nothing is dragged.
// The server decides what is allowed. The chooser only leaves out places that can never be right.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { newOperationId } from './api.mjs';
import { IconButton } from './icons.mjs';
import { Dialog, ListState, kindLabel, pathText, plural, useApp, useList } from './ui.mjs';

const HOLDS = {page:['space','folder','page'], folder:['space','folder']};   // what may hold this kind (besides the top level, for a doc)
const allowedIn = (kind, place) => (place ? HOLDS[kind]?.includes(place.kind) : kind === 'page' || kind === 'space');

// A retry of the same request keeps its operation ID; a changed request is a new command.
function useOperation() {
  const last = useRef({key:null, id:null});
  return request => {
    const key = JSON.stringify(request);
    if (last.current.key !== key) last.current = {key, id:newOperationId()};
    return last.current.id;
  };
}

// Browse to a destination. `value` is {place: node|null, epoch}. `reload` changes when the tree must be read again.
export function PlaceChooser({kind, movingId = null, value, onChange, reload = 0}) {
  const app = useApp(), {api} = app, place = value.place;
  const kinds = kind === 'folder' ? 'space,folder' : 'space,folder,page';
  const list = useList(cursor => api.get('/nodes',{parent:place?.id ?? null, kinds, cursor, limit:30}),[place?.id ?? null,reload]);
  const [note,setNote] = useState(null);
  useEffect(() => { if (list.extra?.treeEpoch !== undefined && list.extra.treeEpoch !== value.epoch) onChange({...value, epoch:list.extra.treeEpoch}) },[list.extra]);
  // After a reload the chosen place is read again: it may have moved, or gone to the Trash.
  useEffect(() => {
    if (!reload || !place) return;
    let live = true;
    api.node(place.id).then(node => {
      if (!live) return;
      if (node.trashed) { setNote(`“${node.title}” is now in the Trash. Choose another place.`); onChange({...value, place:null}) }
      else onChange({...value, place:node});
    },() => { if (live) { setNote('That place is no longer available. Choose another.'); onChange({...value, place:null}) } });
    return () => { live = false };
  },[reload]);
  const rows = list.items.filter(node => node.id !== movingId);
  const up = () => { setNote(null); const parent = place.breadcrumb.at(-1); onChange({...value, place:parent ? {...parent, breadcrumb:place.breadcrumb.slice(0,-1)} : null}) };
  return h('div',{role:'group', 'aria-label':'Choose a place'},
    note && h('p',{className:'wb-dialog__warn', role:'alert'},note),
    h('p',{className:'wb-state', style:{margin:'0 0 8px'}},
      h('span',null,`Inside ${place ? `“${place.title}”` : 'the top level'}:`),
      place && h(IconButton,{icon:'up', label:'Up one level', onClick:up})),
    rows.length > 0 && h('ul',{className:'wb-pick'},rows.map(node => h('li',{key:node.id},
      h('button',{type:'button', className:'wb-pick__row', 'aria-label':`Go into ${node.title}, ${kindLabel(node.kind)}`, onClick:() => { setNote(null); onChange({...value, place:node}) }},
        h('span',null,node.title),h('span',{className:'wb-pick__kind'},kindLabel(node.kind)))))),
    h(ListState,{list:{...list, items:rows}, empty:'Nothing else to go into here.', noun:'places'}));
}
const placePath = place => (place ? pathText(place.breadcrumb,place.title) : 'Top level');

export function CreateDialog({kind, parent = null, onClose, onCreated}) {
  const app = useApp(), {api} = app, operation = useOperation();
  const [title,setTitle] = useState(''), [description,setDescription] = useState(''), [dest,setDest] = useState({place:parent, epoch:undefined});
  const [choosing,setChoosing] = useState(false), [busy,setBusy] = useState(false), [error,setError] = useState(null);
  const ok = allowedIn(kind,dest.place);
  async function create(event) {
    event.preventDefault();
    if (busy || !title.trim() || !ok) return;
    setBusy(true); setError(null);
    const body = {title:title.trim(), ...(kind === 'space' ? {description:description.trim()} : {parentId:dest.place?.id ?? null})};
    try {
      const receipt = await api.command(`create_${kind}`,body,operation(body));
      const node = await api.node(receipt.nodeId);   // read back what was made before opening it
      onCreated(node);
    } catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setError(problem?.message || "Couldn't create it."); setBusy(false);
    }
  }
  return h(Dialog,{title:`New ${kindLabel(kind)}`, onClose},h('form',{onSubmit:create},
    h('label',{className:'wb-field'},h('span',{className:'wb-field__label'},'Title'),
      h('input',{className:'wb-field__input', 'data-autofocus':'', value:title, maxLength:100, required:true, onChange:event => setTitle(event.target.value)})),
    kind === 'space' && h('label',{className:'wb-field'},h('span',{className:'wb-field__label'},'Description (optional)'),
      h('input',{className:'wb-field__input', value:description, maxLength:500, onChange:event => setDescription(event.target.value)})),
    h('dl',{className:'wb-path'},h('dt',null,'In'),h('dd',{'data-create-place':''},kind === 'space' ? 'Top level' : placePath(dest.place),
      kind !== 'space' && !choosing && h('button',{type:'button', className:'wb-btn', style:{marginLeft:14}, onClick:() => setChoosing(true)},'Change'))),
    choosing && h(PlaceChooser,{kind, value:dest, onChange:setDest}),
    !ok && h('p',{className:'wb-dialog__warn', role:'status'},kind === 'folder' ? 'A folder goes inside a Space or another folder. Choose one.' : 'Choose a place.'),
    error && h('p',{className:'wb-dialog__warn', role:'alert'},error),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'),
      h('button',{type:'submit', className:'wb-btn wb-btn--go', disabled:busy || !title.trim() || !ok},busy ? 'Creating…' : 'Create'))));
}

export function RenameDialog({node, onClose, onDone}) {
  const app = useApp(), {api} = app, operation = useOperation();
  const [title,setTitle] = useState(node.title), [description,setDescription] = useState(node.description ?? ''), [busy,setBusy] = useState(false), [error,setError] = useState(null);
  async function save(event) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true); setError(null);
    const body = {nodeId:node.id, title:title.trim(), ...(node.kind === 'space' ? {description:description.trim()} : {})};
    try { await api.command('rename_container',body,operation(body)); onDone() }
    catch (problem) { if (problem?.unreachable) { app.setDown(problem); return } setError(problem?.message || "Couldn't rename it."); setBusy(false) }
  }
  return h(Dialog,{title:`Rename ${kindLabel(node.kind).toLowerCase()}`, onClose},h('form',{onSubmit:save},
    h('label',{className:'wb-field'},h('span',{className:'wb-field__label'},'Title'),
      h('input',{className:'wb-field__input', 'data-autofocus':'', value:title, maxLength:100, required:true, onChange:event => setTitle(event.target.value)})),
    node.kind === 'space' && h('label',{className:'wb-field'},h('span',{className:'wb-field__label'},'Description'),
      h('input',{className:'wb-field__input', value:description, maxLength:500, onChange:event => setDescription(event.target.value)})),
    error && h('p',{className:'wb-dialog__warn', role:'alert'},error),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'),
      h('button',{type:'submit', className:'wb-btn wb-btn--go', disabled:busy || !title.trim()},busy ? 'Saving…' : 'Rename'))));
}

export function MoveDialog({node, onClose, onDone}) {
  const app = useApp(), {api} = app, operation = useOperation();
  const parent = node.breadcrumb.at(-1), start = parent ? {...parent, breadcrumb:node.breadcrumb.slice(0,-1)} : null;
  const [dest,setDest] = useState({place:start, epoch:undefined}), [reload,setReload] = useState(0), [busy,setBusy] = useState(false), [error,setError] = useState(null);
  const here = (dest.place?.id ?? null) === (node.parentId ?? null), ok = allowedIn(node.kind,dest.place) && !here;
  async function move() {
    if (busy || !ok) return;
    setBusy(true); setError(null);
    const body = {nodeId:node.id, parentId:dest.place?.id ?? null, expectedTreeEpoch:dest.epoch};
    try { await api.command('move',body,operation(body)); onDone(dest.place) }
    catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setBusy(false);
      if (problem?.code === 'stale_tree') { setError('The tree changed while this was open. Check the destination and confirm again.'); setReload(n => n + 1) }
      else setError(problem?.message || "Couldn't move it.");
    }
  }
  return h(Dialog,{title:`Move “${node.title}”`, onClose},
    h('dl',{className:'wb-path'},
      h('dt',null,'From'),h('dd',{'data-move-from':''},pathText(node.breadcrumb)),
      h('dt',null,'To'),h('dd',{'data-move-to':''},placePath(dest.place))),
    h(PlaceChooser,{kind:node.kind, movingId:node.id, value:dest, onChange:setDest, reload}),
    h('p',{className:'wb-dialog__warn', role:error ? 'alert' : 'status'},error ?? (here ? 'It is already here. Choose another place.' : !allowedIn(node.kind,dest.place) ? `A ${kindLabel(node.kind).toLowerCase()} cannot go here.` : '')),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'),
      h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:busy || !ok || dest.epoch === undefined, onClick:move},busy ? 'Moving…' : 'Move here')));
}

const countText = counts => {
  const parts = [counts.space && plural(counts.space,'Space'),counts.folder && plural(counts.folder,'folder'),counts.page && plural(counts.page,'doc')].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0,-1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? 'nothing';
};
export function TrashDialog({node, onClose, onDone}) {
  const app = useApp(), {api} = app, operation = useOperation();
  const [preview,setPreview] = useState(null), [busy,setBusy] = useState(false), [error,setError] = useState(null), [changed,setChanged] = useState(false);
  useEffect(() => {
    let live = true;
    api.get(`/trash/preview/${node.id}`).then(row => { if (live) setPreview(row) },problem => { if (!live) return; if (problem?.unreachable) app.setDown(problem); else setError(problem?.message || 'Unavailable.') });
    return () => { live = false };
  },[]);
  async function confirm() {
    if (busy || !preview) return;
    setBusy(true); setError(null);
    const body = {nodeId:node.id, token:preview.token};
    try { await api.command('trash',body,operation(body)); onDone() }
    catch (problem) {
      if (problem?.unreachable) { app.setDown(problem); return }
      setBusy(false);
      // The contents changed in another window: show what would move now, and ask again.
      if (problem?.code === 'stale_tree' && problem.detail?.preview) { setPreview(problem.detail.preview); setChanged(true) }
      else setError(problem?.message || "Couldn't move it to the Trash.");
    }
  }
  return h(Dialog,{title:`Move “${node.title}” to the Trash?`, onClose},
    changed && h('p',{className:'wb-dialog__warn', role:'alert'},'The contents changed. Review what will move to the Trash.'),
    h('p',{className:'wb-dialog__text', role:'status', 'data-trash-counts':''},preview ? `This moves ${countText(preview.counts)} to the Trash. You can restore from the Trash later; nothing is deleted.` : error ? '' : 'Counting what will move…'),
    error && h('p',{className:'wb-dialog__warn', role:'alert'},error),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', 'data-autofocus':'', onClick:onClose},'Cancel'),
      h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:busy || !preview, onClick:confirm},busy ? 'Moving…' : 'Move to Trash')));
}

// Restore from the Trash. The first try uses the old place; if that has gone, the user picks one.
export function RestoreDialog({node, reason, onClose, onDone}) {
  const app = useApp(), {api} = app, operation = useOperation();
  const [dest,setDest] = useState({place:null, epoch:undefined}), [busy,setBusy] = useState(false), [error,setError] = useState(null);
  const ok = allowedIn(node.kind,dest.place);
  async function restore() {
    if (busy || !ok) return;
    setBusy(true); setError(null);
    const body = {nodeId:node.id, ...(dest.place ? {destinationId:dest.place.id} : {toRoot:true})};
    try { await api.command('restore_node',body,operation(body)); onDone() }
    catch (problem) { if (problem?.unreachable) { app.setDown(problem); return } setBusy(false); setError(problem?.message || "Couldn't restore it.") }
  }
  return h(Dialog,{title:`Restore “${node.title}”`, onClose},
    h('p',{className:'wb-dialog__text'},`Choose where to restore this. ${reason ? `Its old place can't be used: ${reason}` : 'Its old place is no longer available.'}`),
    h('dl',{className:'wb-path'},h('dt',null,'To'),h('dd',{'data-restore-to':''},placePath(dest.place))),
    h(PlaceChooser,{kind:node.kind, movingId:node.id, value:dest, onChange:setDest}),
    h('p',{className:'wb-dialog__warn', role:error ? 'alert' : 'status'},error ?? (ok ? '' : `A ${kindLabel(node.kind).toLowerCase()} cannot go here. Go into a Space or folder.`)),
    h('div',{className:'wb-dialog__acts'},
      h('button',{type:'button', className:'wb-btn', onClick:onClose},'Cancel'),
      h('button',{type:'button', className:'wb-btn wb-btn--go', disabled:busy || !ok, onClick:restore},busy ? 'Restoring…' : 'Restore here')));
}
