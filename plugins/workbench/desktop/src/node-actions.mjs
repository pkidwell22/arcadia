// Rename, Move and Trash for a doc or a folder, with their dialogs, shared by Artifacts and the doc view.
// `changed(what, node, ...)` lets the view reread.
import { createElement as h, useState } from 'react';
import { CreateDialog, MoveDialog, RenameDialog, TrashDialog } from './dialogs.mjs';
import { focusHome, useApp } from './ui.mjs';

export function useNodeActions(changed) {
  const app = useApp(), {api} = app, [dialog,setDialog] = useState(null);
  const close = () => setDialog(null);
  // The dialogs need the whole node (its path, what it holds), which a row or a card does not have.
  async function open(type, {id}) {
    try { const node = await api.node(id); setDialog({type, node}) }
    catch (problem) { if (problem?.unreachable) app.setDown(problem); else app.host.notify?.({kind:'error', message:problem?.message || "Couldn't open that."}) }
  }
  const items = node => [
    node.kind !== 'page' && {label:'Rename…', icon:'edit', onSelect:() => void open('rename',node)},
    node.kind !== 'space' && {label:'Move…', icon:'move', onSelect:() => void open('move',node)},
    {label:'Move to Trash…', icon:'trash', onSelect:() => void open('trash',node)}
  ].filter(Boolean);
  // A moved or trashed row leaves the list, so focus goes to the view's heading rather than nowhere.
  const done = what => (...args) => { const node = dialog.node; close(); changed(what,node,...args); if (what === 'move' || what === 'trash') setTimeout(focusHome,0) };
  const element = !dialog ? null
    : dialog.type === 'rename' ? h(RenameDialog,{node:dialog.node, onClose:close, onDone:done('rename')})
    : dialog.type === 'move' ? h(MoveDialog,{node:dialog.node, onClose:close, onDone:done('move')})
    : dialog.type === 'trash' ? h(TrashDialog,{node:dialog.node, onClose:close, onDone:done('trash')})
    : h(CreateDialog,{kind:dialog.kind, parent:dialog.parent ?? null, onClose:close, onCreated:node => { close(); app.created(node) }});
  return {items, element, create:(kind, parent) => setDialog({type:'create', kind, parent})};
}
